"use client";

import { hasSpeakableWords } from "./studio-voices";

/**
 * Browser-side Smart PDF Text, Sentence & Auto-TOC Model (using pdfjs-dist).
 * Ports Chapter Reader Studio's `book.py` intelligence into the unified web/PWA reader:
 *  - Detects & strips repeating running headers, footers, copyright lines, and page folios
 *  - Merges hyphenated line-wraps and decorative paragraph drop-caps
 *  - Synthesizes a Smart Auto-TOC when a PDF has no embedded outline bookmarks
 *  - Splits pages into speakable sentences with normalized page coordinates for highlighting
 */

export interface StudioSentence {
  index: number;
  text: string;
  words: string[];
  /** Normalized bounding box [x0, y0, x1, y1] (0..1 of page width/height) covering the sentence. */
  bbox: [number, number, number, number];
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

function marginNorm(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(?:page|pg|p)\.?\s*\d+\b/g, " ")
    .replace(/[\d\W_]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

interface RawLine {
  yTop: number; // normalized 0..1 from top
  yBottom: number;
  xLeft: number;
  xRight: number;
  text: string;
}

async function extractPageLines(
  doc: PdfJsDocLike,
  pageNumber: number,
): Promise<RawLine[]> {
  const page = await doc.getPage(pageNumber);
  const vp = page.getViewport({ scale: 1 });
  const pw = Math.max(1, vp.width);
  const ph = Math.max(1, vp.height);
  const tc = await page.getTextContent();

  interface TokenItem {
    str: string;
    x0: number;
    x1: number;
    yTop: number;
    yBottom: number;
  }

  const tokens: TokenItem[] = [];
  for (const item of tc.items) {
    const str = cleanStr(item.str ?? "").trim();
    if (!str || !item.transform) continue;
    const tx = item.transform[4] ?? 0;
    const ty = item.transform[5] ?? 0; // PDF bottom-up origin
    const h = Math.max(8, Math.abs(item.height || item.transform[3] || 11));
    const w = Math.max(4, item.width || str.length * (h * 0.45));
    const yBottomPdf = ty;
    const yTopPdf = ty + h;
    const yTop = Math.max(0, Math.min(1, 1 - yTopPdf / ph));
    const yBottom = Math.max(0, Math.min(1, 1 - yBottomPdf / ph));
    const x0 = Math.max(0, Math.min(1, tx / pw));
    const x1 = Math.max(0, Math.min(1, (tx + w) / pw));
    tokens.push({ str, x0, x1, yTop, yBottom });
  }

  if (tokens.length === 0) return [];

  // Sort top-to-bottom, then left-to-right
  tokens.sort((a, b) => {
    if (Math.abs(a.yTop - b.yTop) > 0.008) return a.yTop - b.yTop;
    return a.x0 - b.x0;
  });

  // Group into horizontal lines
  const lines: RawLine[] = [];
  let cur: TokenItem[] = [tokens[0]];
  for (let i = 1; i < tokens.length; i++) {
    const prev = cur[cur.length - 1];
    const tok = tokens[i];
    if (Math.abs(tok.yTop - prev.yTop) <= 0.011) {
      cur.push(tok);
    } else {
      cur.sort((a, b) => a.x0 - b.x0);
      lines.push({
        yTop: Math.min(...cur.map((c) => c.yTop)),
        yBottom: Math.max(...cur.map((c) => c.yBottom)),
        xLeft: Math.min(...cur.map((c) => c.x0)),
        xRight: Math.max(...cur.map((c) => c.x1)),
        text: cur.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim(),
      });
      cur = [tok];
    }
  }
  if (cur.length > 0) {
    cur.sort((a, b) => a.x0 - b.x0);
    lines.push({
      yTop: Math.min(...cur.map((c) => c.yTop)),
      yBottom: Math.max(...cur.map((c) => c.yBottom)),
      xLeft: Math.min(...cur.map((c) => c.x0)),
      xRight: Math.max(...cur.map((c) => c.x1)),
      text: cur.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim(),
    });
  }

  return lines;
}

function isHeaderOrFooterLine(
  ln: RawLine,
  pageNumber: number,
  repeatedMargins: Set<string>,
): boolean {
  const inTop = ln.yTop < 0.115;
  const inBottom = ln.yBottom > 0.885;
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

export class StudioPdfModel {
  private doc: PdfJsDocLike;
  private repeatedMarginsCache: Set<string> = new Set();
  private repeatedMarginsStarted = false;
  private sentenceCache = new Map<number, StudioSentence[]>();
  private smartTocPromise: Promise<SmartTocEntry[]> | null = null;

  constructor(doc: PdfJsDocLike) {
    this.doc = doc;
  }

  get numPages(): number {
    return this.doc.numPages;
  }

  /**
   * Kick off lightweight background margin sampling AFTER first page plays,
   * never blocking immediate first-sentence playback!
   */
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
            if (ln.yTop < 0.115 || ln.yBottom > 0.885) {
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
      if (out.size > 0) {
        this.repeatedMarginsCache = out;
      }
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
    interface WordWithBox {
      word: string;
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    }

    const words: WordWithBox[] = [];
    for (let li = 0; li < bodyLines.length; li++) {
      const ln = bodyLines[li];
      const parts = ln.text.split(/\s+/).filter(Boolean);
      if (parts.length === 0) continue;
      const lineW = Math.max(0.02, ln.xRight - ln.xLeft);
      const totalChars = Math.max(1, parts.reduce((acc, w) => acc + w.length, 0));
      let charAcc = 0;

      for (let wi = 0; wi < parts.length; wi++) {
        const w = parts[wi];
        const wx0 = ln.xLeft + (charAcc / totalChars) * lineW;
        charAcc += w.length;
        const wx1 = ln.xLeft + (charAcc / totalChars) * lineW;

        const prev = words[words.length - 1];
        const isHyphenWrap =
          wi === 0 &&
          prev &&
          prev.word.endsWith("-") &&
          /^[a-z]/.test(w);
        // Merge decorative chapter drop-caps (e.g. "T" + "he" -> "The") whether at top of page OR after a heading!
        const prevWasDropCapStart =
          prev &&
          prev.word.length === 1 &&
          /^[A-Z]$/.test(prev.word) &&
          /^[a-z]/.test(w) &&
          prev.word !== "I" &&
          (prev.word !== "A" ||
            DROP_CAP_A_TAILS.has(w.replace(/[.,;:!?]+$/, "").toLowerCase())) &&
          (words.length === 1 ||
            wi <= 1 ||
            Math.abs(ln.yTop - prev.y0) < 0.045);
        const isDropCap = Boolean(prevWasDropCapStart);

        if (isHyphenWrap && prev) {
          prev.word = prev.word.slice(0, -1) + w;
          prev.x0 = Math.min(prev.x0, wx0);
          prev.x1 = Math.max(prev.x1, wx1);
          prev.y1 = Math.max(prev.y1, ln.yBottom);
        } else if (isDropCap && prev) {
          prev.word = prev.word + w;
          prev.x1 = Math.max(prev.x1, wx1);
          prev.y1 = Math.max(prev.y1, ln.yBottom);
        } else {
          words.push({
            word: w,
            x0: wx0,
            y0: ln.yTop,
            x1: wx1,
            y1: ln.yBottom,
          });
        }
      }
    }

    const sentences: StudioSentence[] = [];
    let chunk: WordWithBox[] = [];

    const flushChunk = () => {
      if (chunk.length === 0) return;
      const text = chunk.map((c) => c.word).join(" ").trim();
      if (hasSpeakableWords(text)) {
        sentences.push({
          index: sentences.length,
          text,
          words: chunk.map((c) => c.word),
          bbox: [
            Math.min(...chunk.map((c) => c.x0)),
            Math.min(...chunk.map((c) => c.y0)),
            Math.max(...chunk.map((c) => c.x1)),
            Math.max(...chunk.map((c) => c.y1)),
          ],
        });
      }
      chunk = [];
    };

    for (let i = 0; i < words.length; i++) {
      const item = words[i];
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
      const verticalGap = nextWord ? nextWord.y0 - item.y1 : 0;
      const bigVerticalGap =
        nextWord &&
        ((verticalGap > 0.024 && chunk.length >= 3) ||
          (verticalGap > 0.032 && chunk.length >= 1));

      if (
        isEnd ||
        bigVerticalGap ||
        (chunk.length >= 34 && /[,;:—–]$/.test(token)) ||
        chunk.length >= 52
      ) {
        flushChunk();
      }
    }
    flushChunk();

    this.sentenceCache.set(pageNumber, sentences);
    return sentences;
  }

  /**
   * Synthesize a Smart Auto-TOC when the PDF lacks embedded bookmarks.
   */
  async extractSmartOutline(): Promise<SmartTocEntry[]> {
    if (this.smartTocPromise) return this.smartTocPromise;
    this.smartTocPromise = (async () => {
      const found: SmartTocEntry[] = [];
      const seen = new Set<string>();
      const maxScan = Math.min(this.doc.numPages, 380);
      const step = this.doc.numPages <= 280 ? 1 : 2;

      for (let p = 1; p <= maxScan; p += step) {
        try {
          if (p % 8 === 0) {
            await new Promise((r) => setTimeout(r, 15));
          }
          const lines = await extractPageLines(this.doc, p);
          for (let li = 0; li < Math.min(12, lines.length); li++) {
            const txt = lines[li].text.trim();
            if (txt.length < 4 || txt.length > 92) continue;
            for (const pat of HEADING_PATTERNS) {
              if (pat.re.test(txt)) {
                let title = txt;
                if (txt.split(/\s+/).length <= 2 && li + 1 < lines.length) {
                  const nxt = lines[li + 1].text.trim();
                  if (nxt.length >= 3 && nxt.length <= 68 && !/^[a-z]/.test(nxt)) {
                    title = `${txt}: ${nxt}`;
                  }
                }
                const norm = title.toLowerCase().replace(/\W+/g, "");
                if (!seen.has(norm)) {
                  seen.add(norm);
                  found.push({
                    level: pat.level,
                    title: title.slice(0, 86),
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

  /**
   * Full-document search returning snippet + page + chapter context (Chapter Reader Studio Find in Book).
   */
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
        const lines = await extractPageLines(this.doc, p);
        const full = lines.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim();
        const low = full.toLowerCase();
        let pos = low.indexOf(q);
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
