"use client";

import { hasSpeakableWords } from "./studio-voices";

/**
 * Browser-side Smart PDF Text, Per-Word Geometry, Sentence & Auto-TOC Model.
 * Mirrors Chapter Reader Studio's `book.py` word-level karaoke geometry:
 *  - Exact per-word bounding boxes [x0, y0, x1, y1] (0..1 normalized) for golden word-pill tracking
 *  - Tight per-line bounding bands [x0, y0, x1, y1] for soft blue sentence ribbons
 *  - Merges hyphenated line-wraps and decorative drop-caps (e.g. "T" + "he" -> "The")
 *  - Strips running headers, footers, copyright lines, and page folios
 *  - Synthesizes a Smart Auto-TOC lazily when a PDF has no embedded outline
 */

export type NormRect = [number, number, number, number]; // [x0, y0, x1, y1] in 0..1 page coords

export interface StudioSentence {
  index: number;
  text: string;
  words: string[];
  /** Exact 1-to-1 normalized bounding box for each word in `words` (drives golden .word-pill). */
  wordRects: NormRect[];
  /** Tight per-line normalized bounding boxes for this sentence (drives soft blue .sent-band). */
  lineRects: NormRect[];
  /** Overall normalized bounding box covering the whole sentence. */
  bbox: NormRect;
  /** Typography & layout metadata for Liquid Mode editorial reflow. */
  avgFontSize?: number;
  isBold?: boolean;
  isItalic?: boolean;
  breakBefore?: boolean;
  xLeft?: number;
}

export interface LiquidBlock {
  id: string;
  page: number;
  kind: "h1" | "h2" | "quote" | "paragraph";
  sentences: StudioSentence[];
}

export interface SmartTocEntry {
  level: 1 | 2;
  title: string;
  page: number; // 1-indexed PDF page
}

export interface PdfJsPageLike {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  getTextContent: () => Promise<{
    items: Array<{
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
      hasEOL?: boolean;
      fontName?: string;
    }>;
  }>;
}

export interface PdfJsDocLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfJsPageLike>;
}

const DROP_CAP_A_TAILS = new Set([
  "bove", "bout", "ccording", "cross", "fter", "gain", "gainst", "go", "head", "ll",
  "lmost", "lone", "long", "lready", "lso", "lthough", "lways", "m", "mong", "mount",
  "nd", "nother", "nswer", "ny", "nyone", "nything", "part", "ppear", "re", "round",
  "s", "sk", "t", "way",
]);

const ABBREVIATIONS = new Set([
  "fig.", "eq.", "e.g.", "i.e.", "dr.", "mr.", "mrs.", "ms.", "vs.", "ch.",
  "sec.", "no.", "vol.", "et.", "al.", "st.", "pst.", "rev.", "prof.",
  "rom.", "cor.", "gal.", "eph.", "phil.", "col.", "tim.", "tit.", "heb.",
  "jas.", "pet.", "gen.", "exod.", "matt.", "ps.", "prov.", "isa.",
]);

const HEADING_PATTERNS: Array<{ level: 1 | 2; re: RegExp }> = [
  {
    level: 1,
    re: /^(?:CHAPTER|UNIT|MODULE|PART|BOOK)\s+(?:[IVXLCDM]+|\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE)\b[:.\s-]*.*$/i,
  },
  {
    level: 1,
    re: /^(?:PROLOGUE|EPILOGUE|INTRODUCTION|PREFACE|FOREWORD|AFTERWORD|CONCLUSION|APPENDIX(?:\s+[A-Z1-9])?)\b[:.\s-]*.*$/i,
  },
  {
    level: 2,
    re: /^(?:SECTION\s+[A-Z1-9]|LESSON\s+\d+|PRINCIPLE\s+\d+|LAW\s+\d+|STEP\s+\d+)\b[:.\s-]*.*$/i,
  },
  {
    level: 2,
    re: /^\d+\.\d+(?:\.\d+)?\s+[A-Z][A-Za-z0-9 ,\-–—/()]{3,75}$/,
  },
];

function cleanStr(s: string): string {
  return s
    .replace(/[\x00-\x1f\x7f-\x9f\u00ad\ue000-\uf8ff]/g, "")
    .replace(/ﬁ/g, "fi")
    .replace(/ﬂ/g, "fl")
    .replace(/ﬀ/g, "ff")
    .replace(/ﬃ/g, "ffi")
    .replace(/ﬄ/g, "ffl");
}

function cleanOutlineTitle(raw: string): string {
  return cleanStr(raw || "")
    .replace(/[\u2060\ufeff\u200b\u200c\u200d]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\s.·•…_–—-]{2,}\s*(?:\d+|[ivxlcdm]+)\s*$/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s:–—•·.-]+|[\s:–—•·.-]+$/g, "");
}

const OUTLINE_PREFIX_ONLY_RE =
  /^(?:chapter|chap\.?|ch\.?|part|unit|module|section|sec\.?|lesson|week|day|book|appendix|phase|stage|step|secret|law|principle|rule|habit|key)\s+(?:#?\d{1,3}|[ivxlcdm]{1,6}|[a-z]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ]?(?:one|two|three|four|five|six|seven|eight|nine))?|thirty)$/i;

const OUTLINE_BARE_NUM_RE =
  /^(?:[1-9]\d{0,2}|(?:ii|iii|iv|vi|vii|viii|ix|xi|xii|xiii|xiv|xv|xvi|xvii|xviii|xix|xx))$/i;

const OUTLINE_OWN_SECTION_RE =
  /^(?:(?:chapter|chap\.?|ch\.?|part|unit|module|section|sec\.?|lesson|week|day|book|appendix)\b|\d{1,4}(?:\.\d+)?(?:[\s.):–—-]+|$))/i;

const OUTLINE_TRAILING_CONNECTOR_RE =
  /\b(?:the|and|or|of|in|to|for|with|on|at|from|by|a|an|your|our|their|his|her|its|as|into|onto|about)$/i;

export function isBareChapterNumber(text: string): boolean {
  if (!OUTLINE_BARE_NUM_RE.test(text)) return false;
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    return n >= 1 && n <= 199;
  }
  return true;
}

export function isPrefixOnlyHeading(text: string): boolean {
  return OUTLINE_PREFIX_ONLY_RE.test(text);
}

export function isOwnSectionHeading(text: string): boolean {
  return (
    OUTLINE_OWN_SECTION_RE.test(text) ||
    isBareChapterNumber(text) ||
    isPrefixOnlyHeading(text)
  );
}

export function looksWrappedHeadingContinuation(
  prevRaw: string,
  prevClean: string,
  nextClean: string,
): boolean {
  const hadColon = prevRaw.trimEnd().endsWith(":");
  const startsLowerWord = /^[a-z]{2}/.test(nextClean);
  return (
    hadColon ||
    OUTLINE_TRAILING_CONNECTOR_RE.test(prevClean) ||
    startsLowerWord
  );
}

export { cleanOutlineTitle };

function marginNorm(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(?:page|pg|p)\.?\s*\d+\b/g, " ")
    .replace(/[\d\W_]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

interface RawWordToken {
  word: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
}

interface RawLine {
  yTop: number;
  yBottom: number;
  xLeft: number;
  xRight: number;
  text: string;
  words: RawWordToken[];
}

let _measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!_measureCtx) {
    const canvas = document.createElement("canvas");
    _measureCtx = canvas.getContext("2d");
  }
  return _measureCtx;
}

/** Fallback proportional glyph weight when offscreen Canvas is unavailable. */
function charWeight(ch: string): number {
  if ("ilIjtf.,;:'\"!|()[]` ".includes(ch)) return 0.42;
  if ("r-–".includes(ch)) return 0.56;
  if ("MWmwGOQD@—".includes(ch)) return 1.38;
  if (ch >= "A" && ch <= "Z") return 1.12;
  return 0.88;
}

/**
 * Compute proportional cumulative width fractions [0..1] for each character index
 * inside a PDF.js text run so word boxes hug the exact glyph boundaries in serif/sans fonts.
 */
function computeCharFractions(raw: string, fontName?: string): number[] {
  const n = raw.length;
  const fracs = new Array<number>(n + 1);
  fracs[0] = 0;

  const ctx = getMeasureCtx();
  if (ctx) {
    const isSans = Boolean(
      fontName && /sans|arial|helv|calibri|inter|goth|verd/i.test(fontName),
    );
    ctx.font = isSans
      ? "16px -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif"
      : "16px Georgia, 'Times New Roman', Cambria, serif";
    const totalW = Math.max(0.01, ctx.measureText(raw).width);
    for (let i = 1; i <= n; i++) {
      fracs[i] = Math.min(1, ctx.measureText(raw.slice(0, i)).width / totalW);
    }
    fracs[n] = 1;
    return fracs;
  }

  let acc = 0;
  const weights = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const w = charWeight(raw[i]);
    weights[i] = w;
    acc += w;
  }
  const total = Math.max(0.01, acc);
  let cur = 0;
  for (let i = 0; i < n; i++) {
    cur += weights[i];
    fracs[i + 1] = cur / total;
  }
  fracs[n] = 1;
  return fracs;
}

/**
 * Extract horizontal lines WITH exact proportional per-word bounding boxes derived
 * directly from each PDF.js text item and real proportional font advance widths.
 */
async function extractPageLines(
  doc: PdfJsDocLike,
  pageNumber: number,
): Promise<RawLine[]> {
  const page = await doc.getPage(pageNumber);
  const vp = page.getViewport({ scale: 1 });
  const pw = Math.max(1, vp.width);
  const ph = Math.max(1, vp.height);
  const tc = await page.getTextContent();

  const rawWords: RawWordToken[] = [];
  for (const item of tc.items) {
    const raw = cleanStr(item.str ?? "");
    if (!raw.trim() || !item.transform) continue;
    const tx = item.transform[4] ?? 0;
    const ty = item.transform[5] ?? 0; // PDF bottom-up origin
    const fontScaleY = Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 0);
    const h = Math.max(7, Math.abs(item.height || fontScaleY || 11));
    const w = Math.max(2, item.width || raw.length * (h * 0.48));

    // Tight visual glyph box (slight vertical padding for descenders/ascenders)
    const yBottomPdf = ty - h * 0.16;
    const yTopPdf = ty + h * 0.94;
    const y0 = Math.max(0, Math.min(1, 1 - yTopPdf / ph));
    const y1 = Math.max(0, Math.min(1, 1 - yBottomPdf / ph));
    const itemX0 = Math.max(0, Math.min(1, tx / pw));
    const itemX1 = Math.max(0, Math.min(1, (tx + w) / pw));
    const itemW = Math.max(0.002, itemX1 - itemX0);

    const fnStr = String(item.fontName ?? "");
    const isBold = /bold|black|heavy|semibold|demi/i.test(fnStr);
    const isItalic = /ital|obliq|slant/i.test(fnStr);

    // Split text run into words using exact proportional character width fractions!
    const fracs = computeCharFractions(raw, item.fontName);
    const wordRe = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = wordRe.exec(raw)) !== null) {
      const startFrac = fracs[m.index] ?? 0;
      const endFrac = fracs[m.index + m[0].length] ?? 1;
      rawWords.push({
        word: m[0],
        x0: itemX0 + startFrac * itemW,
        x1: itemX0 + endFrac * itemW,
        y0,
        y1,
        fontSize: h,
        isBold,
        isItalic,
      });
    }
  }

  if (rawWords.length === 0) return [];

  // Sort top-to-bottom (by vertical midpoint), then left-to-right
  rawWords.sort((a, b) => {
    const ay = (a.y0 + a.y1) * 0.5;
    const by = (b.y0 + b.y1) * 0.5;
    if (Math.abs(ay - by) > 0.008) return ay - by;
    return a.x0 - b.x0;
  });

  // Group into horizontal lines (keeping drop-caps aligned if they overlap vertically with the first line!)
  const lines: RawLine[] = [];
  let cur: RawWordToken[] = [rawWords[0]];
  let curMidY = (rawWords[0].y0 + rawWords[0].y1) * 0.5;

  const flushLine = () => {
    cur.sort((a, b) => a.x0 - b.x0);
    // Merge fragments that touch horizontally with zero space (PDF.js splits kerning/ligatures!)
    const merged: RawWordToken[] = [];
    for (const tok of cur) {
      const prev = merged[merged.length - 1];
      const lineH = Math.max(0.01, tok.y1 - tok.y0);
      const gap = prev ? tok.x0 - prev.x1 : 1;
      if (prev && gap >= -0.004 && gap < lineH * 0.14) {
        prev.word += tok.word;
        prev.x1 = Math.max(prev.x1, tok.x1);
        prev.y0 = Math.min(prev.y0, tok.y0);
        prev.y1 = Math.max(prev.y1, tok.y1);
      } else {
        merged.push({ ...tok });
      }
    }

    lines.push({
      yTop: Math.min(...merged.map((c) => c.y0)),
      yBottom: Math.max(...merged.map((c) => c.y1)),
      xLeft: Math.min(...merged.map((c) => c.x0)),
      xRight: Math.max(...merged.map((c) => c.x1)),
      text: merged.map((c) => c.word).join(" ").trim(),
      words: merged,
    });
  };

  for (let i = 1; i < rawWords.length; i++) {
    const tok = rawWords[i];
    const midY = (tok.y0 + tok.y1) * 0.5;
    if (Math.abs(midY - curMidY) <= 0.011) {
      cur.push(tok);
      curMidY =
        cur.reduce((acc, c) => acc + (c.y0 + c.y1) * 0.5, 0) / cur.length;
    } else {
      flushLine();
      cur = [tok];
      curMidY = midY;
    }
  }
  if (cur.length > 0) flushLine();

  return lines;
}

function isHeaderOrFooterLine(
  ln: RawLine,
  pageNumber: number,
  repeatedMargins: Set<string>,
): boolean {
  const inTop = ln.yTop < 0.11;
  const inBottom = ln.yBottom > 0.89;
  if (!inTop && !inBottom) return false;

  const txt = ln.text.trim();
  if (!txt) return true;

  const norm = marginNorm(txt);
  if (norm && repeatedMargins.has(norm)) return true;

  const low = txt.toLowerCase();
  if (
    low.includes("copyright") ||
    low.includes("all rights reserved") ||
    low.includes("unlawful distribution") ||
    low.includes("downloaded from") ||
    low.includes("oceanofpdf") ||
    low.includes("www.") ||
    low.includes("http://") ||
    low.includes("https://") ||
    txt.includes("©")
  ) {
    return true;
  }

  const inOuterEdge = ln.yBottom < 0.085 || ln.yTop > 0.915;
  if (inOuterEdge) {
    if (
      txt === String(pageNumber) ||
      /^[-–—|\s]*(?:page\s*)?(?:\d+|[ivxlcdm]+)(?:\s*(?:of|\/)\s*\d+)?[-–—|\s]*$/i.test(
        low,
      )
    ) {
      return true;
    }
  }

  return false;
}

/** Group word rects of a sentence into crisp tight per-line bands (matching Chapter Reader `.sent-band`). */
function buildLineRects(words: RawWordToken[]): NormRect[] {
  if (words.length === 0) return [];
  const bands: NormRect[] = [];
  let cur: NormRect = [words[0].x0, words[0].y0, words[0].x1, words[0].y1];
  let curMidY = (words[0].y0 + words[0].y1) * 0.5;

  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    const midY = (w.y0 + w.y1) * 0.5;
    if (Math.abs(midY - curMidY) <= 0.014) {
      cur = [
        Math.min(cur[0], w.x0),
        Math.min(cur[1], w.y0),
        Math.max(cur[2], w.x1),
        Math.max(cur[3], w.y1),
      ];
    } else {
      bands.push(cur);
      cur = [w.x0, w.y0, w.x1, w.y1];
      curMidY = midY;
    }
  }
  bands.push(cur);
  return bands;
}

export class StudioPdfModel {
  private doc: PdfJsDocLike;
  private repeatedMarginsCache: Set<string> = new Set();
  private repeatedMarginsStarted = false;
  private sentenceCache = new Map<number, StudioSentence[]>();
  private liquidBlockCache = new Map<number, LiquidBlock[]>();
  private bodyFontSizeCache: number | null = null;
  private smartTocPromise: Promise<SmartTocEntry[]> | null = null;

  constructor(doc: PdfJsDocLike) {
    this.doc = doc;
  }

  get numPages(): number {
    return this.doc.numPages;
  }

  private warmRepeatedMarginsInBackground(): void {
    if (this.repeatedMarginsStarted || this.doc.numPages < 6) return;
    this.repeatedMarginsStarted = true;
    void (async () => {
      const interior: number[] = [];
      for (let p = 3; p < this.doc.numPages; p++) interior.push(p);
      const step = Math.max(1, Math.floor(interior.length / 8));
      const sampled = interior.filter((_, idx) => idx % step === 0).slice(0, 8);

      const counts = new Map<string, number>();
      for (const p of sampled) {
        try {
          await new Promise((r) => setTimeout(r, 80));
          const lines = await extractPageLines(this.doc, p);
          const seen = new Set<string>();
          for (const ln of lines) {
            if (ln.yTop < 0.11 || ln.yBottom > 0.89) {
              const norm = marginNorm(ln.text);
              if (norm.length >= 4) seen.add(norm);
            }
          }
          for (const norm of seen) {
            counts.set(norm, (counts.get(norm) ?? 0) + 1);
          }
        } catch {}
      }

      const threshold = sampled.length <= 5 ? 2 : 3;
      const out = new Set<string>();
      for (const [norm, c] of counts.entries()) {
        if (c >= threshold) out.add(norm);
      }
      if (out.size > 0) this.repeatedMarginsCache = out;
    })();
  }

  async getPageSentences(pageNumber: number): Promise<StudioSentence[]> {
    if (pageNumber < 1 || pageNumber > this.doc.numPages) return [];
    const hit = this.sentenceCache.get(pageNumber);
    if (hit) return hit;

    this.warmRepeatedMarginsInBackground();
    const repeated = this.repeatedMarginsCache;
    const rawLines = await extractPageLines(this.doc, pageNumber);
    const bodyLines = rawLines.filter(
      (ln) => !isHeaderOrFooterLine(ln, pageNumber, repeated),
    );

    if (bodyLines.length === 0) {
      this.sentenceCache.set(pageNumber, []);
      return [];
    }

    // Merge hyphenated line-wraps and decorative drop-caps across lines
    const words: RawWordToken[] = [];
    for (let li = 0; li < bodyLines.length; li++) {
      const ln = bodyLines[li];
      for (let wi = 0; wi < ln.words.length; wi++) {
        const tok = ln.words[wi];
        const w = tok.word;
        const prev = words[words.length - 1];

        const isHyphenWrap =
          wi === 0 && prev && prev.word.endsWith("-") && /^[a-z]/.test(w);

        const isDropCap = Boolean(
          prev &&
            prev.word.length === 1 &&
            /^[A-Z]$/.test(prev.word) &&
            /^[a-z]/.test(w) &&
            prev.word !== "I" &&
            (prev.word !== "A" ||
              DROP_CAP_A_TAILS.has(w.replace(/[.,;:!?]+$/, "").toLowerCase())) &&
            (words.length === 1 ||
              wi <= 1 ||
              Math.abs(tok.y0 - prev.y0) < 0.045),
        );

        if (isHyphenWrap && prev) {
          prev.word = prev.word.slice(0, -1) + w;
          prev.x0 = Math.min(prev.x0, tok.x0);
          prev.x1 = Math.max(prev.x1, tok.x1);
          prev.y1 = Math.max(prev.y1, tok.y1);
        } else if (isDropCap && prev) {
          prev.word = prev.word + w;
          prev.x0 = Math.min(prev.x0, tok.x0);
          prev.x1 = Math.max(prev.x1, tok.x1);
          prev.y0 = Math.min(prev.y0, tok.y0);
          prev.y1 = Math.max(prev.y1, tok.y1);
        } else {
          words.push({ ...tok });
        }
      }
    }

    const sentences: StudioSentence[] = [];
    let chunk: RawWordToken[] = [];
    let chunkBreakBefore = true;

    const flushChunk = (nextBreak: boolean) => {
      if (chunk.length === 0) {
        if (nextBreak) chunkBreakBefore = true;
        return;
      }
      const text = chunk.map((c) => c.word).join(" ").trim();
      if (hasSpeakableWords(text)) {
        const wordRects: NormRect[] = chunk.map((c) => [c.x0, c.y0, c.x1, c.y1]);
        const lineRects = buildLineRects(chunk);
        const avgFontSize =
          chunk.reduce((acc, c) => acc + c.fontSize, 0) / Math.max(1, chunk.length);
        let boldChars = 0;
        let italicChars = 0;
        let totalChars = 0;
        for (const c of chunk) {
          const len = c.word.length;
          totalChars += len;
          if (c.isBold) boldChars += len;
          if (c.isItalic) italicChars += len;
        }
        sentences.push({
          index: sentences.length,
          text,
          words: chunk.map((c) => c.word),
          wordRects,
          lineRects,
          bbox: [
            Math.min(...chunk.map((c) => c.x0)),
            Math.min(...chunk.map((c) => c.y0)),
            Math.max(...chunk.map((c) => c.x1)),
            Math.max(...chunk.map((c) => c.y1)),
          ],
          avgFontSize: Number(avgFontSize.toFixed(2)),
          isBold: totalChars > 0 && boldChars / totalChars >= 0.65,
          isItalic: totalChars > 0 && italicChars / totalChars >= 0.65,
          breakBefore: chunkBreakBefore,
          xLeft: chunk[0]?.x0 ?? 0,
        });
      }
      chunk = [];
      chunkBreakBefore = nextBreak;
    };

    let lineStartX = words[0]?.x0 ?? 0;
    for (let i = 0; i < words.length; i++) {
      const item = words[i];
      if (i > 0 && item.y0 - words[i - 1].y1 > 0.002) {
        lineStartX = item.x0;
      }
      chunk.push(item);
      const token = item.word.replace(/["”’)\]]+$/g, "");
      const strippedRef = token.replace(
        /(?:[1-3]?[A-Za-z]{2,8}\.?\d+:\d+(?:-\d+)?|\d{1,3})$/,
        "",
      );
      const checkTok = /[.?!]$/.test(strippedRef) ? strippedRef : token;
      const isEnd =
        /[.?!]$/.test(checkTok) && !ABBREVIATIONS.has(checkTok.toLowerCase());
      const nextWord = words[i + 1];
      const isLineBreak = Boolean(nextWord && nextWord.y0 > item.y1 - 0.004 && Math.abs(nextWord.y0 - item.y0) > 0.009);
      const verticalGap = nextWord ? nextWord.y0 - item.y1 : 0;
      const afterBreakPunct = /[:.?!;"”’]$/.test(item.word.trim());
      const isScriptureLineEnd =
        isLineBreak && /\b\d{1,3}:\d{1,3}(?:[-–]\d{1,3})?\)?$/.test(item.word.trim());
      const isIndentShift =
        isLineBreak &&
        nextWord &&
        verticalGap > 0.004 &&
        Math.abs(nextWord.x0 - lineStartX) > 0.028;
      const fontJump = Boolean(
        nextWord &&
          isLineBreak &&
          Math.abs(nextWord.fontSize - item.fontSize) >= 2.2,
      );
      const bigVerticalGap =
        nextWord &&
        ((verticalGap > 0.013 && afterBreakPunct && chunk.length >= 2) ||
          (verticalGap > 0.017 && chunk.length >= 2) ||
          (verticalGap > 0.024 && chunk.length >= 1));

      if (
        isEnd ||
        isScriptureLineEnd ||
        isIndentShift ||
        fontJump ||
        bigVerticalGap ||
        (chunk.length >= 34 && /[,;:—–]$/.test(token)) ||
        chunk.length >= 52
      ) {
        // True paragraph break when there's a noticeable vertical gap, indent shift, font jump, or scripture break
        const startsNewPara = Boolean(
          bigVerticalGap || isIndentShift || fontJump || isScriptureLineEnd || (isLineBreak && verticalGap > 0.011 && isEnd),
        );
        flushChunk(startsNewPara);
      }
    }
    flushChunk(true);

    this.sentenceCache.set(pageNumber, sentences);
    return sentences;
  }

  /** Estimate median body font size across pages for accurate Liquid Mode heading hierarchy. */
  private estimateBodyFontSize(sampleSents: StudioSentence[]): number {
    if (this.bodyFontSizeCache !== null) return this.bodyFontSizeCache;
    const sizes: number[] = [];
    for (const s of sampleSents) {
      if (s.words.length >= 6 && typeof s.avgFontSize === "number" && s.avgFontSize >= 7 && s.avgFontSize <= 22) {
        sizes.push(s.avgFontSize);
      }
    }
    if (sizes.length >= 3) {
      sizes.sort((a, b) => a - b);
      this.bodyFontSizeCache = sizes[Math.floor(sizes.length / 2)];
      return this.bodyFontSizeCache;
    }
    return 11.5;
  }

  /**
   * Build clean, reflowable editorial blocks (headings, quotes, paragraphs) for Liquid Mode.
   * Every sentence retains its exact 1-to-1 `StudioSentence` index and PDF `lineRects` so
   * highlights & voice karaoke sync 100% faithfully with the original PDF!
   */
  async getPageLiquidBlocks(pageNumber: number): Promise<LiquidBlock[]> {
    if (pageNumber < 1 || pageNumber > this.doc.numPages) return [];
    const hit = this.liquidBlockCache.get(pageNumber);
    if (hit) return hit;

    const sents = await this.getPageSentences(pageNumber);
    if (sents.length === 0) {
      this.liquidBlockCache.set(pageNumber, []);
      return [];
    }

    const bodyFont = this.estimateBodyFontSize(sents);
    // Estimate left prose margin for blockquote/indented-callout detection
    const lefts = sents
      .filter((s) => s.words.length >= 6)
      .map((s) => s.bbox[0])
      .sort((a, b) => a - b);
    const baseLeft = lefts.length > 0 ? lefts[Math.floor(lefts.length * 0.25)] : 0.1;

    const classifySentence = (s: StudioSentence): LiquidBlock["kind"] => {
      const txt = s.text.trim();
      const fSize = s.avgFontSize ?? bodyFont;
      const wordCount = s.words.length;
      const endsWithCommaOrSemi = /[,;]$/.test(txt);

      // Pattern-matched major headings
      for (const pat of HEADING_PATTERNS) {
        if (pat.re.test(txt) && wordCount <= 18) {
          return pat.level === 1 ? "h1" : "h2";
        }
      }

      // Typography-detected headings (large or bold standalone short line)
      if (wordCount <= 14 && !endsWithCommaOrSemi) {
        if (fSize >= bodyFont * 1.28) return "h1";
        if (
          (fSize >= bodyFont * 1.13 || (s.isBold && s.breakBefore && !/[.!?]$/.test(txt))) &&
          wordCount <= 12
        ) {
          return "h2";
        }
      }

      // Indented blockquote / scripture / italic reflection block
      const isIndented = s.bbox[0] > baseLeft + 0.045 && s.bbox[2] < 0.94;
      const looksScripture = /\b[1-3]?\s?[A-Z][a-z]+\.?\s+\d{1,3}:\d{1,3}/.test(txt);
      if ((isIndented && (s.isItalic || looksScripture || wordCount >= 5)) || (s.isItalic && s.breakBefore && wordCount >= 8)) {
        return "quote";
      }

      return "paragraph";
    };

    const blocks: LiquidBlock[] = [];
    for (const s of sents) {
      const kind = classifySentence(s);
      const prev = blocks[blocks.length - 1];
      const canMerge =
        prev &&
        prev.kind === kind &&
        kind !== "h1" &&
        kind !== "h2" &&
        !s.breakBefore &&
        prev.sentences.length < (kind === "quote" ? 6 : 7);

      if (canMerge) {
        prev.sentences.push(s);
      } else {
        blocks.push({
          id: `lb-${pageNumber}-${blocks.length}`,
          page: pageNumber,
          kind,
          sentences: [s],
        });
      }
    }

    this.liquidBlockCache.set(pageNumber, blocks);
    return blocks;
  }

  /** Lazily synthesize a Smart Auto-TOC when the PDF lacks embedded bookmarks. */
  async extractSmartOutline(): Promise<SmartTocEntry[]> {
    if (this.smartTocPromise) return this.smartTocPromise;
    this.smartTocPromise = (async () => {
      const found: SmartTocEntry[] = [];
      const seen = new Set<string>();
      const maxScan = Math.min(this.doc.numPages, 380);
      const step = this.doc.numPages <= 280 ? 1 : 2;

      for (let p = 1; p <= maxScan; p += step) {
        try {
          if (p % 8 === 0) await new Promise((r) => setTimeout(r, 15));
          const lines = await extractPageLines(this.doc, p);
          for (let li = 0; li < Math.min(12, lines.length); li++) {
            const rawTxt = lines[li].text.trim();
            const txt = cleanOutlineTitle(rawTxt) || rawTxt;
            if (!txt || txt.length > 92) continue;

            // Handle bare chapter numbers at top of page (e.g. "3" followed by "Controlling Powers")
            if (isBareChapterNumber(txt) && li + 1 < lines.length && lines[li].yTop < 0.45) {
              const nxtRaw = lines[li + 1].text.trim();
              const nxt = cleanOutlineTitle(nxtRaw) || nxtRaw;
              if (
                nxt.length >= 3 &&
                nxt.length <= 72 &&
                !isOwnSectionHeading(nxt) &&
                !/^[a-z]/.test(nxt)
              ) {
                const title = `Chapter ${txt}: ${nxt}`;
                const norm = title.toLowerCase().replace(/\W+/g, "");
                if (!seen.has(norm)) {
                  seen.add(norm);
                  found.push({ level: 1, title: title.slice(0, 96), page: p });
                }
                li++;
                continue;
              }
            }

            if (txt.length < 4) continue;
            for (const pat of HEADING_PATTERNS) {
              if (pat.re.test(txt)) {
                let title = txt;
                if (
                  (isPrefixOnlyHeading(txt) || txt.split(/\s+/).length <= 2) &&
                  li + 1 < lines.length
                ) {
                  const nxt = cleanOutlineTitle(lines[li + 1].text.trim());
                  if (
                    nxt.length >= 3 &&
                    nxt.length <= 72 &&
                    !isOwnSectionHeading(nxt) &&
                    !/^[a-z]/.test(nxt)
                  ) {
                    title = `${txt}: ${nxt}`;
                    li++;
                  }
                }
                const norm = title.toLowerCase().replace(/\W+/g, "");
                if (!seen.has(norm)) {
                  seen.add(norm);
                  found.push({
                    level: pat.level,
                    title: title.slice(0, 96),
                    page: p,
                  });
                }
                break;
              }
            }
          }
          if (found.length >= 120) break;
        } catch {}
      }
      return found;
    })();
    return this.smartTocPromise;
  }

  /** Full-document search returning snippet + page + chapter context. */
  async searchDocument(
    query: string,
    chapters?: Array<{ title: string; page: number }>,
    maxHits = 80,
  ): Promise<
    Array<{
      page: number;
      chapter: string;
      count: number;
      snippet: string;
    }>
  > {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{
      page: number;
      chapter: string;
      count: number;
      snippet: string;
    }> = [];

    for (let p = 1; p <= this.doc.numPages; p++) {
      try {
        if (p % 10 === 0) await new Promise((r) => setTimeout(r, 10));
        const lines = await extractPageLines(this.doc, p);
        const full = lines.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim();
        const low = full.toLowerCase();
        const pos = low.indexOf(q);
        if (pos < 0) continue;

        let count = 0;
        let idx = pos;
        while (idx >= 0) {
          count++;
          idx = low.indexOf(q, idx + q.length);
        }

        const s0 = Math.max(0, pos - 55);
        const s1 = Math.min(full.length, pos + q.length + 75);
        const snippet =
          (s0 > 0 ? "…" : "") +
          full.slice(s0, s1) +
          (s1 < full.length ? "…" : "");

        let chTitle = `Page ${p}`;
        if (chapters && chapters.length > 0) {
          for (let ci = chapters.length - 1; ci >= 0; ci--) {
            if (chapters[ci].page <= p) {
              chTitle = chapters[ci].title;
              break;
            }
          }
        }

        results.push({ page: p, chapter: chTitle, count, snippet });
        if (results.length >= maxHits) break;
      } catch {}
    }
    return results;
  }
}
