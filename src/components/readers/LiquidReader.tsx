"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlignJustify,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Highlighter,
  Link2,
  Loader2,
  Minus,
  PenLine,
  Plus,
  Redo2,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Volume2,
  X as XIcon,
} from "lucide-react";
import { useBookKaraoke } from "@/components/audio/BookAudioProvider";
import { HIGHLIGHT_COLORS, normalizeHighlightHex } from "@/lib/notes";
import type {
  LiquidBlock,
  NormRect,
  StudioPdfModel,
  StudioSentence,
} from "@/lib/studio-pdf-model";
import type { Note, NoteRect, NoteType } from "@/lib/types";

export interface LiquidPrefs {
  fontSize: number; // 15..28 px
  lineHeight: "snug" | "balanced" | "airy";
  fontFamily: "serif" | "sans" | "book";
}

const DEFAULT_LIQUID_PREFS: LiquidPrefs = {
  fontSize: 19,
  lineHeight: "balanced",
  fontFamily: "serif",
};

const LIQUID_PREFS_KEY = "ml.liquid.prefs.v1";

function loadLiquidPrefs(): LiquidPrefs {
  if (typeof window === "undefined") return DEFAULT_LIQUID_PREFS;
  try {
    const raw = window.localStorage.getItem(LIQUID_PREFS_KEY);
    if (!raw) return DEFAULT_LIQUID_PREFS;
    const p = JSON.parse(raw) as Partial<LiquidPrefs>;
    return {
      fontSize:
        typeof p.fontSize === "number" && p.fontSize >= 15 && p.fontSize <= 28
          ? Math.round(p.fontSize)
          : DEFAULT_LIQUID_PREFS.fontSize,
      lineHeight:
        p.lineHeight === "snug" || p.lineHeight === "balanced" || p.lineHeight === "airy"
          ? p.lineHeight
          : DEFAULT_LIQUID_PREFS.lineHeight,
      fontFamily:
        p.fontFamily === "serif" || p.fontFamily === "sans" || p.fontFamily === "book"
          ? p.fontFamily
          : DEFAULT_LIQUID_PREFS.fontFamily,
    };
  } catch {
    return DEFAULT_LIQUID_PREFS;
  }
}

function saveLiquidPrefs(prefs: LiquidPrefs): void {
  try {
    window.localStorage.setItem(LIQUID_PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

function normRectsToNoteRects(rects: NormRect[]): NoteRect[] {
  const out: NoteRect[] = [];
  for (const r of rects) {
    const x = Math.max(0, Math.min(1, r[0]));
    const y = Math.max(0, Math.min(1, r[1]));
    const w = Math.max(0, Math.min(1 - x, r[2] - r[0]));
    const h = Math.max(0, Math.min(1 - y, r[3] - r[1]));
    if (w > 0.002 && h > 0.002) {
      out.push({
        x: Number(x.toFixed(4)),
        y: Number(y.toFixed(4)),
        w: Number(w.toFixed(4)),
        h: Number(h.toFixed(4)),
      });
    }
  }
  return out.slice(0, 80);
}

function rectsOverlap(a: NoteRect, b: NormRect): boolean {
  const ax1 = a.x + a.w;
  const ay1 = a.y + a.h;
  const ox = Math.min(ax1, b[2]) - Math.max(a.x, b[0]);
  const oy = Math.min(ay1, b[3]) - Math.max(a.y, b[1]);
  if (ox <= 0 || oy <= 0) return false;
  const minH = Math.max(0.001, Math.min(a.h, b[3] - b[1]));
  return oy >= minH * 0.35;
}

function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findMatchingNoteForSentence(
  sent: StudioSentence,
  pageNotes: Note[],
): Note | null {
  if (!pageNotes.length) return null;
  const sentNorm = normalizeForMatch(sent.text);

  // 1. Prefer geometry overlap against PDF highlight rects
  for (const n of pageNotes) {
    const rects = n.anchor.rects;
    if (rects && rects.length > 0 && sent.lineRects.length > 0) {
      for (const nr of rects) {
        for (const lr of sent.lineRects) {
          if (rectsOverlap(nr, lr)) return n;
        }
      }
    }
  }

  // 2. Fallback quote containment match
  if (sentNorm.length >= 12) {
    const probe = sentNorm.slice(0, 48);
    for (const n of pageNotes) {
      const qn = normalizeForMatch(n.quote || "");
      if (!qn) continue;
      if (qn.includes(probe) || (qn.length >= 12 && sentNorm.includes(qn.slice(0, 48)))) {
        return n;
      }
    }
  }
  return null;
}

export interface LiquidReaderProps {
  studioModel: StudioPdfModel | null;
  numPages: number;
  currentPage: number;
  jumpSignal: { page: number; seq: number } | null;
  locateSignal?: { page: number; sentenceIndex?: number | null; seq: number } | null;
  onVisiblePageChange: (page: number) => void;
  onSwitchToPdf: (page: number) => void;
  notes: Note[];
  isGuest: boolean;
  brushColorHex: string;
  onSaveHighlight: (
    color: string | null,
    body: string,
    snap: { text: string; rects: NoteRect[]; page: number },
    opts?: { underline?: boolean; noteType?: NoteType },
  ) => Promise<void>;
  onOpenNoteComposer: (snap: {
    text: string;
    rects: NoteRect[];
    page: number;
    defaultType?: NoteType;
  }) => void;
  onUpdateHighlight: (
    note: Note,
    patch: { color?: string; underline?: boolean; box?: boolean; body?: string },
  ) => Promise<void>;
  onJoinHighlights?: (primary: Note, secondary: Note) => Promise<void>;
  onRemoveHighlight: (noteId: string) => Promise<void>;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onPlayFromPage?: (page: number, snippet?: string) => void;
  onSeekToSentence?: (page: number, sentenceIndex: number) => void;
  onAskBookPassage?: (passage: string, page: number) => void;
  userDetachedFollow: boolean;
  onUserDetachFollow?: (detached: boolean) => void;
  dockMinimized: boolean;
  zenMode: boolean;
  paperTint: "crisp" | "warm" | "dim" | "oled";
  onPaperTintChange?: (tint: "crisp" | "warm" | "dim" | "oled") => void;
  onToast?: (msg: string) => void;
}

interface SelectedRange {
  page: number;
  startIdx: number;
  endIdx: number;
}

export function LiquidReader({
  studioModel,
  numPages,
  currentPage,
  jumpSignal,
  locateSignal,
  onVisiblePageChange,
  onSwitchToPdf,
  notes,
  isGuest,
  brushColorHex,
  onSaveHighlight,
  onOpenNoteComposer,
  onUpdateHighlight,
  onJoinHighlights,
  onRemoveHighlight,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onPlayFromPage,
  onSeekToSentence,
  onAskBookPassage,
  userDetachedFollow,
  onUserDetachFollow,
  dockMinimized,
  zenMode,
  paperTint,
  onPaperTintChange,
  onToast,
}: LiquidReaderProps) {
  const karaoke = useBookKaraoke();
  const [prefs, setPrefs] = useState<LiquidPrefs>(() => loadLiquidPrefs());
  const [brushMode, setBrushMode] = useState<boolean>(false);
  const [brushUnderline, setBrushUnderline] = useState<boolean>(false);
  const [brushColor, setBrushColor] = useState<string>(brushColorHex || "#E8C766");
  const [typoOpen, setTypoOpen] = useState<boolean>(false);

  // Dynamic continuous page window around current reading location (always includes 1 page before for smooth scrolling up!)
  const [windowStart, setWindowStart] = useState<number>(() =>
    Math.max(1, currentPage - 1),
  );
  const [windowEnd, setWindowEnd] = useState<number>(() =>
    Math.min(numPages, currentPage + 3),
  );
  const [blocksByPage, setBlocksByPage] = useState<Map<number, LiquidBlock[]>>(
    () => new Map(),
  );
  const [sentsByPage, setSentsByPage] = useState<Map<number, StudioSentence[]>>(
    () => new Map(),
  );
  const [loadingPages, setLoadingPages] = useState<Set<number>>(() => new Set());
  const [locatePulseKey, setLocatePulseKey] = useState<string | null>(null);
  const [joinPickerOpen, setJoinPickerOpen] = useState<boolean>(false);

  // 1-Tap Sentence Selection OR Native Phrase Selection OR Existing Highlight Inspector
  const [selectedRange, setSelectedRange] = useState<SelectedRange | null>(null);
  const [nativePhraseSnap, setNativePhraseSnap] = useState<{
    page: number;
    startIdx: number;
    text: string;
    rects: NoteRect[];
  } | null>(null);
  const [activeHighlightNote, setActiveHighlightNote] = useState<{
    page: number;
    note: Note;
  } | null>(null);
  const [editingNoteDraft, setEditingNoteDraft] = useState<string | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const fetchedPagesRef = useRef<Set<number>>(new Set());
  const modelGenRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  // Always resolve the freshest version of the inspected highlight from live `notes`
  const resolvedActiveHighlight = useMemo(() => {
    if (!activeHighlightNote) return null;
    const live = notes.find((n) => n.id === activeHighlightNote.note.id);
    return {
      page: activeHighlightNote.page,
      note: live ?? activeHighlightNote.note,
    };
  }, [activeHighlightNote, notes]);

  const pageElsRef = useRef<Map<number, HTMLElement>>(new Map());
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const topSentinelRef = useRef<HTMLDivElement | null>(null);
  const programmaticScrollUntilRef = useRef<number>(
    currentPage > 1 ? Date.now() + 1200 : 0,
  );
  const initialAnchoredRef = useRef<boolean>(currentPage <= 1);
  const pendingScrollTargetRef = useRef<{
    page: number;
    sentenceIndex?: number | null;
    pulse?: boolean;
    smooth?: boolean;
  } | null>(
    currentPage > 1
      ? { page: currentPage, sentenceIndex: null, pulse: false, smooth: false }
      : null,
  );
  const lastReportedPageRef = useRef<number>(currentPage);
  const lastJumpSeqRef = useRef<number>(jumpSignal?.seq ?? 0);
  const lastLocateSeqRef = useRef<number>(locateSignal?.seq ?? 0);
  const lastScrolledSentKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (brushColorHex) setBrushColor(brushColorHex);
  }, [brushColorHex]);

  const updatePrefs = useCallback((patch: Partial<LiquidPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveLiquidPrefs(next);
      return next;
    });
  }, []);

  // Scroll cleanly to a specific page (and exact sentence if provided!) once its blocks exist in DOM
  const executePendingScroll = useCallback(
    (target: {
      page: number;
      sentenceIndex?: number | null;
      pulse?: boolean;
      smooth?: boolean;
    }): boolean => {
      const vpTop = zenMode ? 20 : 124;
      const vpBot = window.innerHeight - (dockMinimized ? 44 : 118);

      if (typeof target.sentenceIndex === "number" && target.sentenceIndex >= 0) {
        const sentEl = document.querySelector(
          `[data-liquid-sent="${target.page}-${target.sentenceIndex}"]`,
        ) as HTMLElement | null;
        if (sentEl) {
          const rect = sentEl.getBoundingClientRect();
          const desiredTop = vpTop + Math.max(36, (vpBot - vpTop) * 0.32);
          const targetY = rect.top + window.scrollY - desiredTop;
          programmaticScrollUntilRef.current = Date.now() + 950;
          window.scrollTo({
            top: Math.max(0, targetY),
            behavior: target.smooth ? "smooth" : "auto",
          });
          if (target.pulse) {
            const pKey = `${target.page}-${target.sentenceIndex}`;
            setLocatePulseKey(pKey);
            window.setTimeout(() => {
              setLocatePulseKey((cur) => (cur === pKey ? null : cur));
            }, 1400);
          }
          return true;
        }
      }

      const pageEl = pageElsRef.current.get(target.page);
      if (pageEl) {
        const y = pageEl.getBoundingClientRect().top + window.scrollY - vpTop;
        programmaticScrollUntilRef.current = Date.now() + 950;
        window.scrollTo({
          top: Math.max(0, y),
          behavior: target.smooth ? "smooth" : "auto",
        });
        return true;
      }
      return false;
    },
    [zenMode, dockMinimized],
  );

  // Re-center window & scroll cleanly whenever user jumps via Contents / Page Input / Search / Bookmarks
  useEffect(() => {
    if (!jumpSignal || jumpSignal.seq === lastJumpSeqRef.current) return;
    lastJumpSeqRef.current = jumpSignal.seq;
    const target = Math.max(1, Math.min(numPages, jumpSignal.page));
    setSelectedRange(null);
    setNativePhraseSnap(null);
    setActiveHighlightNote(null);
    setEditingNoteDraft(null);
    setJoinPickerOpen(false);
    lastReportedPageRef.current = target;
    lastScrolledSentKeyRef.current = null;
    pendingScrollTargetRef.current = { page: target, sentenceIndex: null, pulse: false, smooth: false };
    programmaticScrollUntilRef.current = Date.now() + 1100;
    setWindowStart(Math.max(1, target - 1));
    setWindowEnd(Math.min(numPages, target + 3));
  }, [jumpSignal, numPages]);

  // Dedicated Locate Speech handler — ALWAYS centers the exact spoken sentence (even if re-locating the same sentence!)
  useEffect(() => {
    if (!locateSignal || locateSignal.seq === lastLocateSeqRef.current) return;
    lastLocateSeqRef.current = locateSignal.seq;
    const targetPg = Math.max(1, Math.min(numPages, locateSignal.page));
    const targetSent =
      typeof locateSignal.sentenceIndex === "number"
        ? locateSignal.sentenceIndex
        : karaoke.spokenPage === targetPg
          ? karaoke.sentenceIndex
          : 0;
    lastReportedPageRef.current = targetPg;
    lastScrolledSentKeyRef.current = null;
    pendingScrollTargetRef.current = {
      page: targetPg,
      sentenceIndex: targetSent,
      pulse: true,
      smooth: true,
    };
    programmaticScrollUntilRef.current = Date.now() + 1100;

    if (targetPg < windowStart || targetPg > windowEnd) {
      setWindowStart(Math.max(1, targetPg - 1));
      setWindowEnd(Math.min(numPages, targetPg + 3));
    } else if (blocksByPage.has(targetPg)) {
      requestAnimationFrame(() => {
        if (pendingScrollTargetRef.current) {
          const ok = executePendingScroll(pendingScrollTargetRef.current);
          if (ok) pendingScrollTargetRef.current = null;
        }
      });
    }
  }, [locateSignal, numPages, windowStart, windowEnd, blocksByPage, karaoke.spokenPage, karaoke.sentenceIndex, executePendingScroll]);

  // Fulfill any pending jump/locate/initial anchor as soon as that page's blocks finish rendering!
  useEffect(() => {
    const pending = pendingScrollTargetRef.current;
    if (!pending) return;
    if (!blocksByPage.has(pending.page)) return;
    const raf = requestAnimationFrame(() => {
      const ok = executePendingScroll(pending);
      if (ok) {
        pendingScrollTargetRef.current = null;
        initialAnchoredRef.current = true;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [blocksByPage, windowStart, windowEnd, executePendingScroll]);

  // Expand window automatically if voice playback advances beyond windowEnd or jumps to another page
  useEffect(() => {
    if (!karaoke.playing || !karaoke.spokenPage) return;
    const sp = karaoke.spokenPage;
    if (sp < windowStart || sp > windowEnd) {
      setWindowStart(Math.max(1, sp - 1));
      setWindowEnd(Math.min(numPages, sp + 3));
    } else if (sp >= windowEnd - 1 && windowEnd < numPages) {
      setWindowEnd((prev) => Math.min(numPages, prev + 3));
    }
  }, [karaoke.playing, karaoke.spokenPage, windowStart, windowEnd, numPages]);

  // Reset page caches when switching books/models
  useEffect(() => {
    modelGenRef.current += 1;
    fetchedPagesRef.current.clear();
    setBlocksByPage(new Map());
    setSentsByPage(new Map());
    setLoadingPages(new Set());
  }, [studioModel]);

  // Load liquid blocks & sentences for all pages inside [windowStart, windowEnd].
  // Uses fetchedPagesRef + modelGenRef so expanding the scroll window NEVER cancels
  // in-flight fetches for earlier pages (preventing permanently stuck skeleton loaders).
  useEffect(() => {
    if (!studioModel) return;
    const myModelGen = modelGenRef.current;
    const toFetch: number[] = [];
    for (let p = windowStart; p <= windowEnd; p++) {
      if (!fetchedPagesRef.current.has(p)) {
        fetchedPagesRef.current.add(p);
        toFetch.push(p);
      }
    }
    if (toFetch.length === 0) return;

    setLoadingPages((prev) => {
      const next = new Set(prev);
      for (const p of toFetch) next.add(p);
      return next;
    });

    void (async () => {
      const isStale = () =>
        unmountedRef.current || myModelGen !== modelGenRef.current;
      for (const p of toFetch) {
        if (isStale()) return;
        try {
          const [blocks, sents] = await Promise.all([
            studioModel.getPageLiquidBlocks(p),
            studioModel.getPageSentences(p),
          ]);
          if (isStale()) return;
          setBlocksByPage((prev) => {
            if (prev.has(p)) return prev;
            const next = new Map(prev);
            next.set(p, blocks);
            return next;
          });
          setSentsByPage((prev) => {
            if (prev.has(p)) return prev;
            const next = new Map(prev);
            next.set(p, sents);
            return next;
          });
        } catch {
          if (isStale()) return;
          setBlocksByPage((prev) => {
            const next = new Map(prev);
            next.set(p, []);
            return next;
          });
        } finally {
          if (!isStale()) {
            setLoadingPages((prev) => {
              if (!prev.has(p)) return prev;
              const next = new Set(prev);
              next.delete(p);
              return next;
            });
          }
        }
      }
    })();
  }, [studioModel, windowStart, windowEnd]);

  // Infinite smooth scroll loading of upcoming pages
  useEffect(() => {
    const sentinel = bottomSentinelRef.current;
    if (!sentinel || windowEnd >= numPages) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setWindowEnd((prev) => Math.min(numPages, prev + 3));
        }
      },
      { rootMargin: "520px 0px" },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [windowEnd, numPages]);

  // Track exact page under the reading line (32% down viewport) on scroll — 100% immune to short vs. tall pages!
  useEffect(() => {
    let raf = 0;
    const detectVisiblePage = () => {
      raf = 0;
      if (
        !initialAnchoredRef.current ||
        pendingScrollTargetRef.current !== null ||
        Date.now() < programmaticScrollUntilRef.current
      ) {
        return;
      }
      const anchorY = window.innerHeight * 0.32;
      let chosenPg: number | null = null;
      let bestDist = Infinity;
      pageElsRef.current.forEach((el, pg) => {
        const r = el.getBoundingClientRect();
        if (r.height <= 0) return;
        if (r.top <= anchorY && r.bottom >= anchorY) {
          chosenPg = pg;
          bestDist = -1;
        } else if (bestDist >= 0) {
          const d = r.top > anchorY ? r.top - anchorY : anchorY - r.bottom;
          if (d < bestDist) {
            bestDist = d;
            chosenPg = pg;
          }
        }
      });
      if (chosenPg !== null && chosenPg !== lastReportedPageRef.current) {
        lastReportedPageRef.current = chosenPg;
        onVisiblePageChange(chosenPg);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(detectVisiblePage);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [windowStart, windowEnd, onVisiblePageChange]);

  // Auto-scroll spoken sentence smoothly into view in Liquid Mode
  useEffect(() => {
    if (
      !karaoke.playing ||
      !karaoke.followSpeech ||
      userDetachedFollow ||
      !karaoke.spokenPage ||
      karaoke.sentenceIndex === null
    ) {
      return;
    }
    const key = `${karaoke.spokenPage}:${karaoke.sentenceIndex}`;
    if (lastScrolledSentKeyRef.current === key) return;
    const el = document.querySelector(
      `[data-liquid-sent="${karaoke.spokenPage}-${karaoke.sentenceIndex}"]`,
    ) as HTMLElement | null;
    if (!el) return;
    lastScrolledSentKeyRef.current = key;
    const rect = el.getBoundingClientRect();
    const vpTop = zenMode ? 24 : 124;
    const vpBot = window.innerHeight - (dockMinimized ? 44 : 124);
    if (rect.top < vpTop + 28 || rect.bottom > vpBot - 36) {
      const targetY =
        rect.top + window.scrollY - (vpTop + (vpBot - vpTop) * 0.32);
      programmaticScrollUntilRef.current = Date.now() + 750;
      window.scrollTo({ top: Math.max(0, targetY), behavior: "smooth" });
    }
  }, [
    karaoke.playing,
    karaoke.followSpeech,
    karaoke.spokenPage,
    karaoke.sentenceIndex,
    blocksByPage,
    userDetachedFollow,
    zenMode,
    dockMinimized,
  ]);

  // Index notes by PDF page for instant inline highlight lookup
  const notesByPage = useMemo(() => {
    const map = new Map<number, Note[]>();
    for (const n of notes) {
      if (n.anchor.page) {
        const list = map.get(n.anchor.page) ?? [];
        list.push(n);
        map.set(n.anchor.page, list);
      }
    }
    return map;
  }, [notes]);

  const loadEarlierPages = useCallback(() => {
    if (windowStart <= 1) return;
    const prevScrollH = document.documentElement.scrollHeight;
    const prevScrollY = window.scrollY;
    const nextStart = Math.max(1, windowStart - 3);
    programmaticScrollUntilRef.current = Date.now() + 700;
    setWindowStart(nextStart);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const delta = document.documentElement.scrollHeight - prevScrollH;
        if (delta > 0) {
          window.scrollTo({ top: prevScrollY + delta, behavior: "auto" });
        }
      });
    });
  }, [windowStart]);

  // Smoothly auto-prepend earlier pages when user scrolls near the top of Liquid Mode (no hard wall!)
  useEffect(() => {
    const sentinel = topSentinelRef.current;
    if (!sentinel || windowStart <= 1) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!initialAnchoredRef.current) return;
        if (Date.now() < programmaticScrollUntilRef.current) return;
        if (entries.some((e) => e.isIntersecting)) {
          loadEarlierPages();
        }
      },
      { rootMargin: "220px 0px 0px 0px" },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [windowStart, loadEarlierPages]);

  // Support native partial-phrase text selection inside Liquid Mode (long-press drag on large crisp text!)
  useEffect(() => {
    if (isGuest) return;
    const onSelChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setNativePhraseSnap(null);
        return;
      }
      const text = sel.toString().trim();
      if (text.length < 3) {
        setNativePhraseSnap(null);
        return;
      }
      const node = sel.anchorNode;
      if (!node || !articleRef.current?.contains(node)) return;
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      const sentEl = el?.closest("[data-liquid-sent]") as HTMLElement | null;
      if (!sentEl) return;
      const parts = (sentEl.dataset.liquidSent || "").split("-");
      const pg = Number(parts[0]);
      const sIdx = Number(parts[1]);
      if (!Number.isFinite(pg) || !Number.isFinite(sIdx)) return;

      const fNode = sel.focusNode;
      const fEl =
        fNode && fNode.nodeType === 1
          ? (fNode as Element)
          : fNode?.parentElement;
      const fSentEl = fEl?.closest("[data-liquid-sent]") as HTMLElement | null;
      let endIdx = sIdx;
      if (fSentEl) {
        const fParts = (fSentEl.dataset.liquidSent || "").split("-");
        if (Number(fParts[0]) === pg && Number.isFinite(Number(fParts[1]))) {
          endIdx = Number(fParts[1]);
        }
      }
      const lo = Math.min(sIdx, endIdx);
      const hi = Math.max(sIdx, endIdx);
      const pageSents = sentsByPage.get(pg) ?? [];
      const rawRects: NormRect[] = [];
      for (let i = lo; i <= hi && i < pageSents.length; i++) {
        rawRects.push(...(pageSents[i]?.lineRects ?? []));
      }
      setSelectedRange(null);
      setActiveHighlightNote(null);
      setNativePhraseSnap({
        page: pg,
        startIdx: lo,
        text,
        rects: normRectsToNoteRects(rawRects),
      });
    };
    document.addEventListener("selectionchange", onSelChange);
    return () => document.removeEventListener("selectionchange", onSelChange);
  }, [isGuest, sentsByPage]);

  // Build clean snapshot { text, rects, page } for the currently selected sentence range or native phrase
  const selectedSnapshot = useMemo(() => {
    if (nativePhraseSnap) {
      return {
        page: nativePhraseSnap.page,
        startIdx: nativePhraseSnap.startIdx,
        endIdx: nativePhraseSnap.startIdx,
        totalOnPage: (sentsByPage.get(nativePhraseSnap.page) ?? []).length,
        text: nativePhraseSnap.text,
        rects: nativePhraseSnap.rects,
        isNativePhrase: true,
      };
    }
    if (!selectedRange) return null;
    const sents = sentsByPage.get(selectedRange.page) ?? [];
    const lo = Math.max(0, Math.min(selectedRange.startIdx, selectedRange.endIdx));
    const hi = Math.min(
      sents.length - 1,
      Math.max(selectedRange.startIdx, selectedRange.endIdx),
    );
    if (lo > hi || !sents.length) return null;
    const slice = sents.slice(lo, hi + 1);
    const text = slice.map((s) => s.text).join(" ").trim();
    const rawRects: NormRect[] = [];
    for (const s of slice) rawRects.push(...s.lineRects);
    const rects = normRectsToNoteRects(rawRects);
    return {
      page: selectedRange.page,
      startIdx: lo,
      endIdx: hi,
      totalOnPage: sents.length,
      text,
      rects,
      isNativePhrase: false,
    };
  }, [selectedRange, nativePhraseSnap, sentsByPage]);

  const clearLiquidSelection = useCallback(() => {
    setSelectedRange(null);
    setNativePhraseSnap(null);
    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
  }, []);

  const handleTapSentence = useCallback(
    (page: number, sent: StudioSentence, matchedNote: Note | null) => {
      // If user has an active native browser partial-text selection, let native selection handle it
      const nativeSel = window.getSelection();
      if (nativeSel && !nativeSel.isCollapsed && nativeSel.toString().trim().length >= 3) {
        return;
      }

      if (brushMode && !isGuest) {
        if (matchedNote) {
          setSelectedRange(null);
          setActiveHighlightNote({ page, note: matchedNote });
          return;
        }
        const rects = normRectsToNoteRects(sent.lineRects);
        void onSaveHighlight(
          brushColor,
          "",
          { text: sent.text, rects, page },
          { underline: brushUnderline },
        );
        return;
      }

      // If tapping an already highlighted sentence when nothing is selected -> inspect/edit it!
      if (matchedNote && !selectedRange) {
        setActiveHighlightNote({ page, note: matchedNote });
        return;
      }

      setActiveHighlightNote(null);

      // Tapping the same single selected sentence deselects it
      if (
        selectedRange &&
        selectedRange.page === page &&
        selectedRange.startIdx === sent.index &&
        selectedRange.endIdx === sent.index
      ) {
        setSelectedRange(null);
        return;
      }

      // If tapping another sentence on the SAME page while a selection is open, span cleanly between them!
      if (selectedRange && selectedRange.page === page) {
        const lo = Math.min(selectedRange.startIdx, sent.index);
        const hi = Math.max(selectedRange.endIdx, sent.index);
        // Keep accidental distant taps intuitive (within 12 sentences extends; further starts fresh)
        if (hi - lo <= 12) {
          setSelectedRange({ page, startIdx: lo, endIdx: hi });
          return;
        }
      }

      setSelectedRange({ page, startIdx: sent.index, endIdx: sent.index });
    },
    [brushMode, brushColor, brushUnderline, isGuest, onSaveHighlight, selectedRange],
  );

  // Surface styling tokens per Paper Tint (true OLED pure black, warm archival sepia, soft midnight, crisp daylight)
  const surfaceStyles = useMemo(() => {
    if (paperTint === "oled") {
      return {
        outerBg: "bg-black",
        paperBg: "bg-black",
        textMain: "text-[#E7E9EE]",
        textHeading: "text-white",
        textMuted: "text-[#8A94A6]",
        quoteBorder: "border-amber-400/60 bg-white/[0.04] text-[#D7DCE6]",
        dividerLine: "border-white/15",
        barBg: "bg-[#0B0F17]/95 border-white/15 text-[#E7E9EE]",
      };
    }
    if (paperTint === "dim") {
      return {
        outerBg: "bg-[#0F1520]",
        paperBg: "bg-[#151C28]",
        textMain: "text-[#DFE6F0]",
        textHeading: "text-[#F8FAFC]",
        textMuted: "text-[#8A9BB5]",
        quoteBorder: "border-blue-400/50 bg-white/[0.04] text-[#CBD5E1]",
        dividerLine: "border-white/10",
        barBg: "bg-[#192231]/95 border-white/10 text-[#E2E8F0]",
      };
    }
    if (paperTint === "warm") {
      return {
        outerBg: "bg-[#EFE7D8]",
        paperBg: "bg-[#FBF6EC]",
        textMain: "text-[#2A2118]",
        textHeading: "text-[#19120B]",
        textMuted: "text-[#7A6A57]",
        quoteBorder: "border-[#B47D3B]/50 bg-[#F3E9D6]/75 text-[#3B2E22]",
        dividerLine: "border-[#D9CCB5]",
        barBg: "bg-[#FBF6EC]/95 border-[#DECFA8] text-[#2A2118]",
      };
    }
    return {
      outerBg: "bg-parchment-100/75",
      paperBg: "bg-surface",
      textMain: "text-ink-900",
      textHeading: "text-ink-900",
      textMuted: "text-ink-500",
      quoteBorder: "border-oxblood-600/45 bg-parchment-50 text-ink-800",
      dividerLine: "ml-hairline",
      barBg: "bg-surface/95 ml-hairline text-ink-900",
    };
  }, [paperTint]);

  const fontFamilyClass =
    prefs.fontFamily === "sans"
      ? "font-sans"
      : prefs.fontFamily === "book"
        ? "font-serif tracking-[0.005em]"
        : "font-serif";

  const lineHeightVal =
    prefs.lineHeight === "snug"
      ? 1.56
      : prefs.lineHeight === "airy"
        ? 2.02
        : 1.78;

  const visiblePageList = useMemo(() => {
    const arr: number[] = [];
    for (let p = windowStart; p <= windowEnd; p++) arr.push(p);
    return arr;
  }, [windowStart, windowEnd]);

  const bottomBarOffset = dockMinimized ? "bottom-16" : "bottom-[104px] sm:bottom-[92px]";

  return (
    <div
      className={
        "relative min-h-[calc(100vh-140px)] w-full transition-colors " +
        surfaceStyles.outerBg
      }
      onClick={(e) => {
        // Dismiss selection when clicking whitespace outside sentences/action sheet
        if (
          e.target === e.currentTarget ||
          (e.target instanceof HTMLElement &&
            !e.target.closest("[data-liquid-sent]") &&
            !e.target.closest("[data-liquid-ui]"))
        ) {
          if (selectedRange || nativePhraseSnap) clearLiquidSelection();
          if (activeHighlightNote) {
            setActiveHighlightNote(null);
            setEditingNoteDraft(null);
          }
        }
      }}
    >
      {/* Whisper-quiet Sticky Liquid Typography & Tap-Highlight Strip */}
      {!zenMode && (
        <div
          data-liquid-ui="true"
          className={
            "sticky top-[92px] z-10 border-b px-3 py-1.5 backdrop-blur-md sm:top-[92px] " +
            surfaceStyles.barBg
          }
        >
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
            {/* Instant Font Size Stepper (A- / size / A+) */}
            <div className="flex items-center gap-1 rounded-xl border ml-hairline bg-parchment-50/70 p-0.5 dark:bg-white/5">
              <button
                type="button"
                onClick={() => updatePrefs({ fontSize: Math.max(15, prefs.fontSize - 1) })}
                disabled={prefs.fontSize <= 15}
                aria-label="Decrease text size"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold hover:bg-surface/80 disabled:opacity-35"
              >
                <Minus size={12} />
              </button>
              <span className="min-w-[36px] text-center font-mono text-[11px] font-bold">
                {prefs.fontSize}px
              </span>
              <button
                type="button"
                onClick={() => updatePrefs({ fontSize: Math.min(28, prefs.fontSize + 1) })}
                disabled={prefs.fontSize >= 28}
                aria-label="Increase text size"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold hover:bg-surface/80 disabled:opacity-35"
              >
                <Plus size={12} />
              </button>
            </div>

            {/* 1-Tap Highlight Brush Mode + Undo / Redo */}
            {!isGuest && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setBrushMode((v) => !v);
                    setSelectedRange(null);
                    setActiveHighlightNote(null);
                    setJoinPickerOpen(false);
                  }}
                  className={
                    "inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-all " +
                    (brushMode
                      ? "border-transparent bg-oxblood-600 text-white shadow-sm"
                      : "ml-hairline bg-parchment-50/70 hover:bg-parchment-100 dark:bg-white/5")
                  }
                  title="Tap any sentence to highlight it immediately"
                >
                  <Highlighter size={13} />
                  <span>{brushMode ? "Brush ON" : "Tap Highlight"}</span>
                </button>
                {(onUndo || onRedo) && (
                  <div className="flex items-center rounded-xl border ml-hairline bg-parchment-50/70 p-0.5 dark:bg-white/5">
                    {onUndo && (
                      <button
                        type="button"
                        onClick={onUndo}
                        disabled={!canUndo}
                        aria-label="Undo last highlight or edit"
                        title="Undo (Ctrl+Z)"
                        className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-surface/80 disabled:opacity-30"
                      >
                        <Undo2 size={13} />
                      </button>
                    )}
                    {onRedo && (
                      <button
                        type="button"
                        onClick={onRedo}
                        disabled={!canRedo}
                        aria-label="Redo highlight or edit"
                        title="Redo (Ctrl+Y)"
                        className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-surface/80 disabled:opacity-30"
                      >
                        <Redo2 size={13} />
                      </button>
                    )}
                  </div>
                )}
                {brushMode && (
                  <div className="hidden items-center gap-1 sm:flex">
                    {HIGHLIGHT_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setBrushColor(c.hex)}
                        aria-label={c.label}
                        className={
                          "h-5 w-5 rounded-full border border-black/20 transition-transform " +
                          (brushColor === c.hex ? "scale-110 ring-2 ring-oxblood-600 ring-offset-1" : "")
                        }
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Compact Typography & Surface Popover Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setTypoOpen((v) => !v)}
                className={
                  "inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors " +
                  (typoOpen
                    ? "border-transparent bg-oxblood-600 text-white"
                    : "ml-hairline bg-parchment-50/70 hover:bg-parchment-100 dark:bg-white/5")
                }
                title="Liquid Mode typography & surface settings"
              >
                <Type size={13} />
                <span>Style</span>
              </button>

              {typoOpen && (
                <div
                  className="absolute right-0 top-10 z-40 w-72 max-w-[90vw] rounded-2xl border ml-hairline bg-surface p-4 text-ink-900 shadow-paper-lg"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b ml-hairline pb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-ink-600">
                      Liquid Typography
                    </span>
                    <button
                      type="button"
                      onClick={() => setTypoOpen(false)}
                      className="rounded-lg p-1 text-ink-500 hover:bg-parchment-100"
                    >
                      <XIcon size={14} />
                    </button>
                  </div>

                  {/* Font Family */}
                  <div className="mt-3">
                    <span className="text-[11px] font-semibold text-ink-500">Font Style</span>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "serif", label: "Serif" },
                          { id: "sans", label: "Clean Sans" },
                          { id: "book", label: "Editorial" },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => updatePrefs({ fontFamily: f.id })}
                          className={
                            "rounded-xl border py-1.5 text-xs font-semibold " +
                            (prefs.fontFamily === f.id
                              ? "border-transparent bg-oxblood-600 text-white"
                              : "ml-hairline bg-parchment-50 text-ink-800")
                          }
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Line Spacing */}
                  <div className="mt-3">
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-500">
                      <AlignJustify size={11} /> Line Spacing
                    </span>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "snug", label: "Snug" },
                          { id: "balanced", label: "Balanced" },
                          { id: "airy", label: "Airy" },
                        ] as const
                      ).map((lh) => (
                        <button
                          key={lh.id}
                          type="button"
                          onClick={() => updatePrefs({ lineHeight: lh.id })}
                          className={
                            "rounded-xl border py-1.5 text-xs font-semibold " +
                            (prefs.lineHeight === lh.id
                              ? "border-transparent bg-oxblood-600 text-white"
                              : "ml-hairline bg-parchment-50 text-ink-800")
                          }
                        >
                          {lh.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Surface Tint */}
                  {onPaperTintChange && (
                    <div className="mt-3">
                      <span className="text-[11px] font-semibold text-ink-500">Reading Surface</span>
                      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: "crisp", label: "Light" },
                            { id: "warm", label: "Sepia" },
                            { id: "dim", label: "Night" },
                            { id: "oled", label: "OLED" },
                          ] as const
                        ).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => onPaperTintChange(t.id)}
                            className={
                              "rounded-xl border py-1.5 text-xs font-semibold " +
                              (paperTint === t.id
                                ? "border-transparent bg-oxblood-600 text-white"
                                : "ml-hairline bg-parchment-50 text-ink-800")
                            }
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Brush Color Picker for Mobile */}
                  {!isGuest && (
                    <div className="mt-3 border-t ml-hairline pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-ink-500">
                          Tap-Brush Swatch
                        </span>
                        <button
                          type="button"
                          onClick={() => setBrushUnderline((u) => !u)}
                          className={
                            "rounded-lg border px-2 py-0.5 text-[11px] font-semibold " +
                            (brushUnderline
                              ? "border-transparent bg-oxblood-600 text-white"
                              : "ml-hairline bg-parchment-50 text-ink-700")
                          }
                        >
                          {brushUnderline ? "Underline Mode" : "Highlight Mode"}
                        </button>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        {HIGHLIGHT_COLORS.map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => setBrushColor(c.hex)}
                            aria-label={c.label}
                            className={
                              "h-6 w-6 rounded-full border border-black/20 " +
                              (brushColor === c.hex ? "ring-2 ring-oxblood-600 ring-offset-1" : "")
                            }
                            style={{ backgroundColor: c.hex }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Mobile Swatch Row when Tap Brush is ON */}
          {brushMode && !isGuest && (
            <div className="mx-auto mt-1.5 flex max-w-2xl items-center justify-between gap-2 border-t ml-hairline pt-1.5 sm:hidden">
              <span className="text-[11px] font-medium opacity-75">
                Tap any sentence to {brushUnderline ? "underline" : "highlight"}
              </span>
              <div className="flex items-center gap-1.5">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setBrushColor(c.hex)}
                    aria-label={c.label}
                    className={
                      "h-5 w-5 rounded-full border border-black/20 " +
                      (brushColor === c.hex ? "scale-110 ring-2 ring-oxblood-600 ring-offset-1" : "")
                    }
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Editorial Reading Column */}
      <article
        ref={articleRef}
        className={
          "mx-auto max-w-[700px] min-h-[calc(100vh-180px)] px-5 pb-40 pt-5 shadow-sm transition-colors sm:my-4 sm:rounded-2xl sm:px-10 sm:py-8 " +
          surfaceStyles.paperBg +
          " " +
          surfaceStyles.textMain +
          " " +
          fontFamilyClass
        }
        style={{
          fontSize: `${prefs.fontSize}px`,
          lineHeight: lineHeightVal,
        }}
      >
        {/* Auto-Load Earlier Pages Sentinel + Manual Button */}
        {windowStart > 1 && (
          <div ref={topSentinelRef} className="mb-6 flex justify-center">
            <button
              type="button"
              onClick={loadEarlierPages}
              className="inline-flex items-center gap-1.5 rounded-full border ml-hairline bg-parchment-50 px-4 py-2 font-sans text-xs font-semibold text-ink-700 shadow-sm hover:bg-parchment-100"
            >
              <ArrowUp size={13} />
              Load Earlier Pages (pp. {Math.max(1, windowStart - 3)}–{windowStart - 1})
            </button>
          </div>
        )}

        {/* Helpful first-time micro-hint */}
        {!brushMode && !selectedRange && !activeHighlightNote && (
          <p className={"mb-4 font-sans text-[11px] " + surfaceStyles.textMuted}>
            Liquid Mode · Tap any sentence to highlight, add a note, or read aloud from there.
          </p>
        )}

        {!studioModel ? (
          <div className="flex flex-col items-center gap-3 py-24 font-sans text-xs opacity-70">
            <Loader2 size={22} className="animate-spin text-oxblood-600" />
            Reflowing book text into Liquid Mode…
          </div>
        ) : (
          visiblePageList.map((pg, pageIdxInList) => {
            const blocks = blocksByPage.get(pg);
            const isLoading = loadingPages.has(pg) || !blocks;
            const pageNotes = notesByPage.get(pg) ?? [];

            return (
              <section
                key={pg}
                data-liquid-page={pg}
                ref={(el) => {
                  if (el) pageElsRef.current.set(pg, el);
                  else pageElsRef.current.delete(pg);
                }}
                className={pageIdxInList > 0 ? "mt-8" : ""}
              >
                {/* Clean Page Folio Divider (with 1-tap Original PDF peek) */}
                <div
                  className={
                    "mb-5 flex items-center gap-3 font-sans text-[11px] font-semibold " +
                    surfaceStyles.textMuted
                  }
                >
                  <span className={"h-px flex-1 border-t " + surfaceStyles.dividerLine} />
                  <span className="font-mono">Page {pg} of {numPages}</span>
                  <button
                    type="button"
                    onClick={() => onSwitchToPdf(pg)}
                    className="inline-flex items-center gap-1 rounded-full border ml-hairline px-2 py-0.5 text-[10.5px] font-semibold hover:border-oxblood-600/40 hover:text-oxblood-600"
                    title="View exact original PDF layout for this page"
                  >
                    <FileText size={10} />
                    Original PDF
                  </button>
                  <span className={"h-px flex-1 border-t " + surfaceStyles.dividerLine} />
                </div>

                {isLoading ? (
                  <div className="space-y-3 py-6">
                    <div className="h-4 w-11/12 animate-pulse rounded bg-current opacity-10" />
                    <div className="h-4 w-full animate-pulse rounded bg-current opacity-10" />
                    <div className="h-4 w-4/5 animate-pulse rounded bg-current opacity-10" />
                  </div>
                ) : blocks.length === 0 ? (
                  <div className="my-6 rounded-2xl border ml-hairline bg-parchment-50/70 p-6 text-center font-sans dark:bg-white/5">
                    <p className="text-sm font-semibold">
                      Visual or scanned page (Page {pg})
                    </p>
                    <p className={"mt-1 text-xs " + surfaceStyles.textMuted}>
                      This page contains artwork, a cover, a diagram, or scanned imagery.
                    </p>
                    <button
                      type="button"
                      onClick={() => onSwitchToPdf(pg)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-oxblood-600 px-4 py-2 text-xs font-semibold text-white hover:bg-oxblood-700"
                    >
                      <FileText size={13} />
                      View Page {pg} in Original PDF
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {blocks.map((blk) => {
                      const renderSentences = () =>
                        blk.sentences.map((sent, sIdx) => {
                          const matchedNote = findMatchingNoteForSentence(sent, pageNotes);
                          const isSelected = Boolean(
                            selectedRange &&
                              selectedRange.page === pg &&
                              sent.index >=
                                Math.min(selectedRange.startIdx, selectedRange.endIdx) &&
                              sent.index <=
                                Math.max(selectedRange.startIdx, selectedRange.endIdx),
                          );
                          const isSpoken =
                            (karaoke.playing || karaoke.paused) &&
                            karaoke.spokenPage === pg &&
                            karaoke.sentenceIndex === sent.index;

                          const normColor = matchedNote
                            ? normalizeHighlightHex(matchedNote.color)
                            : "#E8C766";
                          const hlBg =
                            matchedNote && !matchedNote.underline
                              ? `${normColor}${
                                  paperTint === "oled" || paperTint === "dim" ? "44" : "52"
                                }`
                              : undefined;
                          const hlBorder =
                            matchedNote && matchedNote.underline
                              ? `2.5px solid ${normColor}`
                              : undefined;

                          return (
                            <span
                              key={sent.index}
                              data-liquid-sent={`${pg}-${sent.index}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTapSentence(pg, sent, matchedNote);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                if (onSeekToSentence) {
                                  onSeekToSentence(pg, sent.index);
                                } else if (onPlayFromPage) {
                                  onPlayFromPage(pg, sent.text);
                                }
                              }}
                              className={
                                "cursor-pointer rounded-[4px] px-[2px] py-[1px] transition-colors " +
                                (locatePulseKey === `${pg}-${sent.index}`
                                  ? "bg-indigo-500/25 ring-2 ring-indigo-500"
                                  : isSelected
                                    ? "bg-oxblood-600/20 ring-2 ring-oxblood-600/60"
                                    : isSpoken
                                      ? "bg-blue-500/15 ring-1 ring-blue-500/35"
                                      : "hover:bg-current/[0.05]")
                              }
                              style={{
                                backgroundColor: !isSelected && !isSpoken ? hlBg : undefined,
                                borderBottom: hlBorder,
                              }}
                            >
                              {isSpoken && sent.words.length > 0 ? (
                                sent.words.map((w, wi) => (
                                  <span
                                    key={wi}
                                    className={
                                      karaoke.wordIndex === wi
                                        ? "rounded bg-amber-400/55 px-[2px] font-semibold text-inherit ring-1 ring-amber-500/70"
                                        : ""
                                    }
                                  >
                                    {w}
                                    {wi < sent.words.length - 1 ? " " : ""}
                                  </span>
                                ))
                              ) : (
                                sent.text
                              )}
                              {matchedNote?.body?.trim() && (
                                <span
                                  title={matchedNote.body}
                                  className="ml-1 inline-flex h-4 w-4 -translate-y-0.5 items-center justify-center rounded-full bg-amber-500/25 align-middle font-sans text-[9px] font-bold text-amber-700 dark:text-amber-300"
                                >
                                  ✎
                                </span>
                              )}
                              {sIdx < blk.sentences.length - 1 ? " " : ""}
                            </span>
                          );
                        });

                      if (blk.kind === "h1") {
                        return (
                          <h2
                            key={blk.id}
                            className={
                              "mt-6 pt-2 font-sans text-[1.32em] font-extrabold leading-snug tracking-tight " +
                              surfaceStyles.textHeading
                            }
                          >
                            {renderSentences()}
                          </h2>
                        );
                      }

                      if (blk.kind === "h2") {
                        return (
                          <h3
                            key={blk.id}
                            className={
                              "mt-5 font-sans text-[1.12em] font-bold leading-snug " +
                              surfaceStyles.textHeading
                            }
                          >
                            {renderSentences()}
                          </h3>
                        );
                      }

                      if (blk.kind === "quote") {
                        return (
                          <blockquote
                            key={blk.id}
                            className={
                              "my-4 rounded-r-xl border-l-[3.5px] px-4 py-3 italic " +
                              surfaceStyles.quoteBorder
                            }
                          >
                            {renderSentences()}
                          </blockquote>
                        );
                      }

                      return (
                        <p key={blk.id} className="text-pretty">
                          {renderSentences()}
                        </p>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })
        )}

        {/* Bottom Auto-Load Sentinel */}
        {windowEnd < numPages && (
          <div ref={bottomSentinelRef} className="mt-10 flex justify-center">
            <button
              type="button"
              onClick={() => setWindowEnd((prev) => Math.min(numPages, prev + 3))}
              className="inline-flex items-center gap-2 rounded-full border ml-hairline bg-parchment-50 px-5 py-2.5 font-sans text-xs font-semibold text-ink-700 hover:bg-parchment-100"
            >
              Load Next Pages (p. {windowEnd + 1}…)
            </button>
          </div>
        )}
      </article>

      {/* =================================================================
          ZERO-COLLISION BOTTOM ACTION BAR FOR 1-TAP SENTENCE HIGHLIGHTING
          Sits cleanly above Voice Dock — NEVER collides with OS Copy menu!
          ================================================================= */}
      {selectedSnapshot && !isGuest && (
        <div
          data-liquid-ui="true"
          className={
            "fixed inset-x-0 z-50 mx-auto max-w-xl px-3 " + bottomBarOffset
          }
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rounded-2xl border border-oxblood-600/25 bg-surface/98 p-3 text-ink-900 shadow-[0_12px_36px_rgba(15,23,42,0.28)] backdrop-blur-xl">
            {/* Row 1: Expand Range + Preview + Close */}
            <div className="flex items-center justify-between gap-2 border-b ml-hairline pb-2">
              {!selectedSnapshot.isNativePhrase ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={selectedSnapshot.startIdx <= 0}
                    onClick={() =>
                      setSelectedRange((prev) =>
                        prev
                          ? { ...prev, startIdx: Math.max(0, prev.startIdx - 1) }
                          : null,
                      )
                    }
                    className="inline-flex h-7 items-center gap-0.5 rounded-lg border ml-hairline bg-parchment-50 px-2 text-[11px] font-semibold text-ink-800 hover:bg-parchment-100 disabled:opacity-35"
                    title="Include previous sentence"
                  >
                    <ChevronLeft size={12} /> Prev
                  </button>
                  <button
                    type="button"
                    disabled={selectedSnapshot.endIdx >= selectedSnapshot.totalOnPage - 1}
                    onClick={() =>
                      setSelectedRange((prev) =>
                        prev
                          ? {
                              ...prev,
                              endIdx: Math.min(
                                selectedSnapshot.totalOnPage - 1,
                                prev.endIdx + 1,
                              ),
                            }
                          : null,
                      )
                    }
                    className="inline-flex h-7 items-center gap-0.5 rounded-lg border ml-hairline bg-parchment-50 px-2 text-[11px] font-semibold text-ink-800 hover:bg-parchment-100 disabled:opacity-35"
                    title="Include next sentence"
                  >
                    Next <ChevronRight size={12} />
                  </button>
                </div>
              ) : (
                <span className="shrink-0 rounded-md bg-oxblood-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-oxblood-700">
                  Selected Text
                </span>
              )}

              <span className="min-w-0 flex-1 truncate text-center font-serif text-[11.5px] italic text-ink-500">
                “{selectedSnapshot.text.slice(0, 64)}”
              </span>

              <button
                type="button"
                onClick={clearLiquidSelection}
                aria-label="Clear selection"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-parchment-100"
              >
                <XIcon size={14} />
              </button>
            </div>

            {/* Row 2: Generous Touch Swatches + Quick Actions */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={`Highlight ${c.label}`}
                    onClick={() => {
                      const snap = selectedSnapshot;
                      clearLiquidSelection();
                      void onSaveHighlight(
                        c.hex,
                        "",
                        { text: snap.text, rects: snap.rects, page: snap.page },
                        { underline: false },
                      );
                    }}
                    className="h-7 w-7 rounded-full border border-ink-900/20 shadow-sm transition-transform active:scale-95"
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => {
                    const snap = selectedSnapshot;
                    clearLiquidSelection();
                    void onSaveHighlight(
                      brushColor,
                      "",
                      { text: snap.text, rects: snap.rects, page: snap.page },
                      { underline: true },
                    );
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border ml-hairline bg-parchment-50 text-xs font-bold underline text-ink-800 hover:bg-parchment-100"
                  title="Underline passage"
                >
                  U
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const snap = selectedSnapshot;
                    clearLiquidSelection();
                    onOpenNoteComposer({
                      text: snap.text,
                      rects: snap.rects,
                      page: snap.page,
                      defaultType: "highlight",
                    });
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 text-xs font-semibold text-ink-800 hover:bg-parchment-100"
                >
                  <PenLine size={12} className="text-oxblood-600" />
                  Note
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const snap = selectedSnapshot;
                    clearLiquidSelection();
                    onOpenNoteComposer({
                      text: snap.text,
                      rects: snap.rects,
                      page: snap.page,
                      defaultType: "action",
                    });
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-forest-600/30 bg-forest-50 px-2.5 text-xs font-semibold text-forest-700 hover:bg-forest-100"
                >
                  <Check size={12} />
                  Action
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(selectedSnapshot.text);
                    clearLiquidSelection();
                    onToast?.("Copied passage");
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100"
                >
                  <Copy size={12} />
                </button>
                {(onSeekToSentence || onPlayFromPage) && (
                  <button
                    type="button"
                    onClick={() => {
                      const snap = selectedSnapshot;
                      clearLiquidSelection();
                      onUserDetachFollow?.(false);
                      if (onSeekToSentence) {
                        onSeekToSentence(snap.page, snap.startIdx);
                      } else {
                        onPlayFromPage?.(snap.page, snap.text);
                      }
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-xl bg-oxblood-600 px-3 text-xs font-semibold text-white hover:bg-oxblood-700"
                  >
                    <Volume2 size={12} />
                    Read Here
                  </button>
                )}
                {onAskBookPassage && (
                  <button
                    type="button"
                    onClick={() => {
                      const snap = selectedSnapshot;
                      clearLiquidSelection();
                      onAskBookPassage(snap.text, snap.page);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-xl bg-oxblood-50 px-2.5 text-xs font-semibold text-oxblood-700 hover:bg-oxblood-100"
                  >
                    <Sparkles size={12} />
                    Ask
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Highlight Inspector Bar (Recolor, Note, Read, Copy, Remove) */}
      {resolvedActiveHighlight && !isGuest && (
        <div
          data-liquid-ui="true"
          className={
            "fixed inset-x-0 z-50 mx-auto max-w-xl px-3 " + bottomBarOffset
          }
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rounded-2xl border border-amber-500/35 bg-surface/98 p-3 text-ink-900 shadow-[0_12px_36px_rgba(15,23,42,0.28)] backdrop-blur-xl">
            <div className="flex items-start justify-between gap-2 border-b ml-hairline pb-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-serif text-xs italic text-ink-600">
                  “{(resolvedActiveHighlight.note.quote || "Highlighted passage").slice(0, 90)}”
                </p>
                {resolvedActiveHighlight.note.body?.trim() && (
                  <p className="mt-1 line-clamp-2 font-sans text-xs font-medium text-ink-800">
                    ✎ {resolvedActiveHighlight.note.body}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveHighlightNote(null);
                  setEditingNoteDraft(null);
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-parchment-100"
              >
                <XIcon size={14} />
              </button>
            </div>

            {editingNoteDraft !== null && (
              <div className="mt-2.5 space-y-2 border-b ml-hairline pb-2.5">
                <textarea
                  rows={2}
                  autoFocus
                  value={editingNoteDraft}
                  onChange={(e) => setEditingNoteDraft(e.target.value)}
                  placeholder="Write your thought or reflection on this highlight…"
                  className="w-full rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 font-sans text-xs text-ink-900 focus:border-oxblood-600 focus:outline-none"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingNoteDraft(null)}
                    className="rounded-lg border ml-hairline px-2.5 py-1 text-xs font-medium text-ink-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = editingNoteDraft.trim();
                      void onUpdateHighlight(resolvedActiveHighlight.note, {
                        body: trimmed,
                      });
                      setActiveHighlightNote((prev) =>
                        prev
                          ? { ...prev, note: { ...prev.note, body: trimmed } }
                          : null,
                      );
                      setEditingNoteDraft(null);
                    }}
                    className="rounded-lg bg-oxblood-600 px-3 py-1 text-xs font-semibold text-white hover:bg-oxblood-700"
                  >
                    Save Note
                  </button>
                </div>
              </div>
            )}

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={c.label}
                    onClick={() => {
                      void onUpdateHighlight(resolvedActiveHighlight.note, {
                        color: c.hex,
                      });
                      setActiveHighlightNote((prev) =>
                        prev
                          ? { ...prev, note: { ...prev.note, color: c.hex } }
                          : null,
                      );
                    }}
                    className={
                      "h-6 w-6 rounded-full border border-black/20 " +
                      (normalizeHighlightHex(resolvedActiveHighlight.note.color).toLowerCase() === c.hex.toLowerCase()
                        ? "ring-2 ring-oxblood-600 ring-offset-1"
                        : "")
                    }
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setEditingNoteDraft(
                      editingNoteDraft !== null
                        ? null
                        : resolvedActiveHighlight.note.body || "",
                    )
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 text-xs font-semibold text-ink-800 hover:bg-parchment-100"
                >
                  <PenLine size={12} className="text-oxblood-600" />
                  {resolvedActiveHighlight.note.body?.trim() ? "Edit Note" : "Add Note"}
                </button>
                {onJoinHighlights && (
                  <button
                    type="button"
                    onClick={() => setJoinPickerOpen((v) => !v)}
                    className={
                      "inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold " +
                      (joinPickerOpen
                        ? "border-transparent bg-oxblood-600 text-white"
                        : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                    }
                    title="Join with another highlight"
                  >
                    <Link2 size={12} />
                    Join
                  </button>
                )}
                {onPlayFromPage && (
                  <button
                    type="button"
                    onClick={() => {
                      const pg = resolvedActiveHighlight.page;
                      const q = resolvedActiveHighlight.note.quote;
                      setActiveHighlightNote(null);
                      setEditingNoteDraft(null);
                      setJoinPickerOpen(false);
                      onPlayFromPage(pg, q);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 text-xs font-semibold text-ink-800 hover:bg-parchment-100"
                  >
                    <Volume2 size={12} className="text-oxblood-600" />
                    Read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      resolvedActiveHighlight.note.quote ||
                        resolvedActiveHighlight.note.body ||
                        "",
                    );
                    setActiveHighlightNote(null);
                    setEditingNoteDraft(null);
                    setJoinPickerOpen(false);
                    onToast?.("Copied highlight");
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100"
                >
                  <Copy size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = resolvedActiveHighlight.note.id;
                    setActiveHighlightNote(null);
                    setEditingNoteDraft(null);
                    setJoinPickerOpen(false);
                    void onRemoveHighlight(id);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-red-500/30 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                >
                  <Trash2 size={12} />
                  Remove
                </button>
              </div>
            </div>

            {joinPickerOpen && onJoinHighlights && (
              <div className="mt-2.5 max-h-36 space-y-1 overflow-y-auto rounded-xl border ml-hairline bg-parchment-50 p-1.5">
                {(() => {
                  const others = notes
                    .filter(
                      (n) =>
                        n.id !== resolvedActiveHighlight.note.id &&
                        n.anchor.medium === "pdf" &&
                        Boolean(n.quote?.trim() || n.anchor.rects?.length),
                    )
                    .sort(
                      (a, b) =>
                        Math.abs((a.anchor.page ?? 0) - resolvedActiveHighlight.page) -
                        Math.abs((b.anchor.page ?? 0) - resolvedActiveHighlight.page),
                    )
                    .slice(0, 10);
                  if (others.length === 0) {
                    return (
                      <p className="px-2 py-1 text-xs text-ink-500">
                        No other highlights to join yet.
                      </p>
                    );
                  }
                  return others.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => {
                        const primary = resolvedActiveHighlight.note;
                        setActiveHighlightNote(null);
                        setEditingNoteDraft(null);
                        setJoinPickerOpen(false);
                        void onJoinHighlights(primary, cand);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border ml-hairline bg-surface px-2.5 py-1.5 text-left text-xs text-ink-800 hover:border-oxblood-600 hover:bg-oxblood-50/40"
                    >
                      <span className="truncate">
                        “{(cand.quote || cand.body || "(Highlight)").slice(0, 72)}”
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] text-ink-500">
                        p.{cand.anchor.page ?? "?"}
                      </span>
                    </button>
                  ));
                })()}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
