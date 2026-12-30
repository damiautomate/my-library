"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import {
  ArrowLeft as HistoryBackIcon,
  ArrowRight as HistoryFwdIcon,
  Bookmark,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronRight as ChevronRightSmall,
  Copy,
  Download,
  Eraser,
  FastForward,
  FileText,
  Highlighter,
  Keyboard,
  Link2,
  Loader2,
  Maximize,
  Minimize,
  MousePointer,
  NotebookPen,
  PanelLeft,
  Pause,
  Pencil,
  PenLine,
  Play,
  Redo2,
  RefreshCw,
  Rewind,
  ScrollText,
  Search,
  Sparkles,
  Square,
  Trash2,
  Type,
  Underline as UnderlineIcon,
  Undo2,
  Volume2,
  Wand2,
  X as XIcon,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useBookKaraoke } from "@/components/audio/BookAudioProvider";
import { LiquidReader } from "@/components/readers/LiquidReader";
import { exportAnnotatedPdf } from "@/lib/annotated-pdf-export";
import {
  GUEST_USER_ID,
  flushReadingPositionKeepalive,
  getProgress,
  makeDebouncedSaver,
  recordReadingPosition,
} from "@/lib/progress";
import {
  chapterForPageIndex,
  createNote,
  deleteNote,
  emptyAnchor,
  HIGHLIGHT_COLORS,
  normalizeHighlightHex,
  updateNote,
  watchBookNotes,
} from "@/lib/notes";
import {
  StudioPdfModel,
  cleanOutlineTitle,
  isBareChapterNumber,
  isOwnSectionHeading,
  isPrefixOnlyHeading,
  looksWrappedHeadingContinuation,
  type NormRect,
  type PdfJsDocLike,
  type SmartTocEntry,
} from "@/lib/studio-pdf-model";
import type {
  EpubChapterMapping,
  Note,
  NoteRect,
  NoteType,
  StudioBookmark,
  StudioPageAnnotation,
} from "@/lib/types";

if (typeof window !== "undefined") {
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
}

type MarkupTool = "read" | "highlight" | "underline" | "box" | "ink" | "text" | "eraser";
type SwatchName = "yellow" | "green" | "blue" | "pink" | "violet";
type ViewMode = "liquid" | "scroll" | "single";
type ZoomMode = "percent" | "fit-width" | "fit-page";
type DockTab = "toc" | "notes" | "search";

const STUDIO_SWATCHES: Array<{ name: SwatchName; hex: string; label: string }> = [
  { name: "yellow", hex: "#E8C766", label: "Gold" },
  { name: "green", hex: "#10B981", label: "Mint" },
  { name: "blue", hex: "#3B82F6", label: "Blue" },
  { name: "pink", hex: "#F43F5E", label: "Coral" },
  { name: "violet", hex: "#8B5CF6", label: "Violet" },
];

const ZOOM_PRESETS = [0.75, 0.85, 1.0, 1.15, 1.3, 1.5, 1.75, 2.0, 2.5] as const;

export interface PDFReaderProps {
  url: string;
  userId: string;
  bookId: string;
  bookTitle?: string;
  initialPage?: number;
  onPercentChange?: (pct: number) => void;
  onPageChange?: (page: number) => void;
  onPdfDocReady?: (doc: PdfJsDocLike | null) => void;
  onRegisterLocate?: (
    fn: ((page: number, relY?: number, sentenceIndex?: number | null) => void) | null,
  ) => void;
  /** Currently spoken page (1-indexed) while voice is active */
  currentReadingPage?: number | null;
  /** Live Studio Neural spoken page regardless of follow toggle (for painting karaoke highlight) */
  spokenPage?: number | null;
  spokenSentenceIndex?: number | null;
  studioLineRects?: NormRect[];
  studioWordRect?: NormRect | null;
  studioVoiceBbox?: NormRect | null;
  followSpeech?: boolean;
  userDetachedFollow?: boolean;
  onUserDetachFollow?: (detached: boolean) => void;
  currentReadingParagraph?: {
    page: number;
    paragraphIndex: number;
    text: string;
    nextText?: string | null;
    nextIsSamePage?: boolean;
  } | null;
  voicePlaying?: boolean;
  voicePaused?: boolean;
  onVoiceTogglePlay?: () => void;
  onVoiceNudgeBackward?: () => void;
  onVoiceNudgeForward?: () => void;
  onPlayFromPage?: (page: number, snippet?: string) => void;
  onSeekToSentence?: (page: number, sentenceIndex: number) => void;
  onSyncVoiceToPage?: (page: number, opts?: { clearPaused?: boolean }) => void;
  onAskBookPassage?: (passage: string, page: number) => void;
  onRetryLoad?: () => void;
  chapterMap?: EpubChapterMapping[];
  compact?: boolean;
  zenMode?: boolean;
  dockMinimized?: boolean;
  paperTint?: "crisp" | "warm" | "dim" | "oled";
  onPaperTintChange?: (tint: "crisp" | "warm" | "dim" | "oled") => void;
  scheme?: "light" | "warm" | "dark";
  onSchemeChange?: (scheme: "light" | "warm" | "dark") => void;
}

interface TocNode {
  id: string;
  title: string;
  page?: number;
  children: TocNode[];
}

interface RawOutlineItem {
  title: string;
  dest?: string | unknown[];
  items?: RawOutlineItem[];
}

const MIN_SCALE = 0.55;
const MAX_SCALE = 2.6;
const SCALE_STEP = 0.15;

function normalizeSelectionRects(range: Range, pageRect: DOMRect): NoteRect[] {
  const rawRects: DOMRect[] = [];
  // Walk leaf Text nodes inside the selection range so PDF.js parent container spans NEVER create giant stray boxes!
  try {
    const root = range.commonAncestorContainer;
    if (root.nodeType === Node.TEXT_NODE) {
      rawRects.push(...Array.from(range.getClientRects()));
    } else {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let cur = walker.nextNode();
      while (cur) {
        if (range.intersectsNode(cur) && (cur.textContent ?? "").trim().length > 0) {
          const sub = document.createRange();
          sub.selectNodeContents(cur);
          if (cur === range.startContainer) sub.setStart(cur, range.startOffset);
          if (cur === range.endContainer) sub.setEnd(cur, range.endOffset);
          rawRects.push(...Array.from(sub.getClientRects()));
        }
        cur = walker.nextNode();
      }
    }
  } catch {
    rawRects.push(...Array.from(range.getClientRects()));
  }
  if (rawRects.length === 0) {
    rawRects.push(...Array.from(range.getClientRects()));
  }

  const clean: NoteRect[] = [];
  for (const r of rawRects) {
    if (r.width <= 1 || r.height <= 1) continue;
    let x = (r.left - pageRect.left) / pageRect.width;
    let y = (r.top - pageRect.top) / pageRect.height;
    let w = r.width / pageRect.width;
    let h = r.height / pageRect.height;
    if (x < -0.05 || x > 1.05 || y < -0.05 || y > 1.05) continue;
    if (x < 0) {
      w += x;
      x = 0;
    }
    if (y < 0) {
      h += y;
      y = 0;
    }
    if (x + w > 1) w = 1 - x;
    if (y + h > 1) h = 1 - y;
    // Reject anomalous giant wrapper boxes (>8.5% page height) or tiny specks
    if (h < 0.004 || h > 0.085 || w < 0.003) continue;
    clean.push({
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      w: Number(w.toFixed(4)),
      h: Number(h.toFixed(4)),
    });
  }

  // Sort visually top-to-bottom, left-to-right, and merge adjacent boxes on the same line into crisp bands
  clean.sort((a, b) => (Math.abs(a.y - b.y) > 0.01 ? a.y - b.y : a.x - b.x));
  const merged: NoteRect[] = [];
  for (const r of clean) {
    const prev = merged[merged.length - 1];
    const rMid = r.y + r.h * 0.5;
    const pMid = prev ? prev.y + prev.h * 0.5 : -1;
    if (
      prev &&
      Math.abs(rMid - pMid) < Math.max(r.h, prev.h) * 0.65 &&
      r.x <= prev.x + prev.w + 0.035
    ) {
      const nx0 = Math.min(prev.x, r.x);
      const ny0 = Math.min(prev.y, r.y);
      const nx1 = Math.max(prev.x + prev.w, r.x + r.w);
      const ny1 = Math.max(prev.y + prev.h, r.y + r.h);
      prev.x = Number(nx0.toFixed(4));
      prev.y = Number(ny0.toFixed(4));
      prev.w = Number((nx1 - nx0).toFixed(4));
      prev.h = Number((ny1 - ny0).toFixed(4));
    } else {
      merged.push({ ...r });
    }
    if (merged.length >= 80) break;
  }
  return merged;
}

interface FlatPdfWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
}

type UndoAction =
  | {
      kind: "create-note";
      noteId: string;
      input: Parameters<typeof createNote>[2];
    }
  | {
      kind: "delete-note";
      noteId: string;
      snapshot: Note;
    }
  | {
      kind: "update-note";
      noteId: string;
      prev: Partial<Pick<Note, "color" | "underline" | "box" | "body" | "quote" | "anchor">>;
      next: Partial<Pick<Note, "color" | "underline" | "box" | "body" | "quote" | "anchor">>;
    }
  | {
      kind: "join-notes";
      keptId: string;
      prevKept: Partial<Pick<Note, "quote" | "body" | "anchor">>;
      nextKept: Partial<Pick<Note, "quote" | "body" | "anchor">>;
      secondaryId: string;
      secondarySnapshot: Note;
    }
  | {
      kind: "ink-page";
      page: number;
      prev: StudioPageAnnotation[];
      next: StudioPageAnnotation[];
    };

function normalizeAndMergeTocNodes(rawNodes: TocNode[]): TocNode[] {
  // Recursively normalize children first
  const prepared = rawNodes.map((n) => ({
    ...n,
    rawTitle: n.title || "",
    title: cleanOutlineTitle(n.title || "") || (n.title || "").trim() || "(untitled)",
    children: n.children.length > 0 ? normalizeAndMergeTocNodes(n.children) : [],
  }));

  const out: TocNode[] = [];
  let i = 0;

  while (i < prepared.length) {
    const cur = prepared[i];
    const t1 = cur.title;
    const isBare = isBareChapterNumber(t1);
    const isPrefix = isPrefixOnlyHeading(t1);

    // Case 1: Prefix-only or bare-number parent whose FIRST child is its title on the exact same page
    // (e.g. "Chapter 1" (p.13) -> child "It's A Dispensation Of Knowledge" (p.13))
    if (
      (isBare || isPrefix) &&
      cur.page !== undefined &&
      cur.children.length > 0
    ) {
      const firstChild = cur.children[0];
      if (
        firstChild.page === cur.page &&
        firstChild.title &&
        !isOwnSectionHeading(firstChild.title)
      ) {
        const prefixLbl = isBare ? `Chapter ${t1}` : t1;
        const combined = `${prefixLbl}: ${firstChild.title}`;
        const nextChildren = [...firstChild.children, ...cur.children.slice(1)];
        out.push({
          id: cur.id,
          title: combined,
          page: cur.page,
          children: nextChildren,
        });
        i += 1;
        continue;
      }
    }

    // Case 2: Bare chapter number or prefix-only sibling followed by its title on same or next page
    // (e.g. "3" (p.38) + "Controlling Powers" (p.38) -> "Chapter 3: Controlling Powers")
    if (
      (isBare || isPrefix) &&
      cur.page !== undefined &&
      cur.children.length === 0 &&
      i + 1 < prepared.length
    ) {
      const nxt = prepared[i + 1];
      if (
        nxt.page !== undefined &&
        nxt.page >= cur.page &&
        nxt.page <= cur.page + 1 &&
        nxt.title &&
        !isOwnSectionHeading(nxt.title)
      ) {
        const prefixLbl = isBare ? `Chapter ${t1}` : t1;
        let combined = `${prefixLbl}: ${nxt.title}`;
        let children = nxt.children;
        let lastRaw = nxt.rawTitle;
        i += 2;

        // Absorb wrapped continuation sibling lines on the exact same page (e.g. Daring Greatly)
        if (nxt.page === cur.page && children.length === 0) {
          while (i < prepared.length) {
            const third = prepared[i];
            if (
              third.page === cur.page &&
              third.title &&
              !isOwnSectionHeading(third.title) &&
              combined.length + 2 + third.title.length <= 115
            ) {
              const sep3 = lastRaw.trimEnd().endsWith(":") ? ": " : " ";
              combined = `${combined}${sep3}${third.title}`;
              lastRaw = third.rawTitle;
              if (third.children.length > 0) {
                children = third.children;
                i += 1;
                break;
              }
              i += 1;
            } else {
              break;
            }
          }
        }

        out.push({
          id: cur.id,
          title: combined,
          page: cur.page,
          children,
        });
        continue;
      }
    }

    // Case 3: Wrapped non-numbered multi-line heading on exact same page
    // (e.g. "Introduction:" + "My Adventures in the Arena", "What It Means" + "to Dare Greatly")
    if (
      cur.page !== undefined &&
      cur.children.length === 0 &&
      i + 1 < prepared.length
    ) {
      const nxt = prepared[i + 1];
      if (
        nxt.page === cur.page &&
        nxt.title &&
        !isOwnSectionHeading(nxt.title) &&
        looksWrappedHeadingContinuation(cur.rawTitle, t1, nxt.title) &&
        t1.length + 2 + nxt.title.length <= 110
      ) {
        const sep = cur.rawTitle.trimEnd().endsWith(":") ? ": " : " ";
        out.push({
          id: cur.id,
          title: `${t1}${sep}${nxt.title}`,
          page: cur.page,
          children: nxt.children,
        });
        i += 2;
        continue;
      }
    }

    out.push({
      id: cur.id,
      title: t1,
      page: cur.page,
      children: cur.children,
    });
    i += 1;
  }

  return out;
}

function smartEntriesToTocNodes(entries: SmartTocEntry[]): TocNode[] {
  const roots: TocNode[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const node: TocNode = {
      id: `smart-${e.page}-${i}`,
      title: e.title,
      page: e.page,
      children: [],
    };
    if (e.level === 2 && roots.length > 0) {
      roots[roots.length - 1].children.push(node);
    } else {
      roots.push(node);
    }
  }
  return normalizeAndMergeTocNodes(roots);
}

function flattenTocNodes(nodes: TocNode[]): TocNode[] {
  const out: TocNode[] = [];
  for (const n of nodes) {
    out.push(n);
    if (n.children.length > 0) out.push(...flattenTocNodes(n.children));
  }
  return out;
}

export function PDFReader({
  url,
  userId,
  bookId,
  bookTitle = "Book",
  initialPage,
  onPercentChange,
  onPageChange,
  onPdfDocReady,
  onRegisterLocate,
  currentReadingPage,
  spokenPage,
  spokenSentenceIndex,
  studioLineRects,
  studioWordRect,
  studioVoiceBbox,
  followSpeech = true,
  userDetachedFollow = false,
  onUserDetachFollow,
  currentReadingParagraph,
  voicePlaying,
  voicePaused,
  onVoiceTogglePlay,
  onVoiceNudgeBackward,
  onVoiceNudgeForward,
  onPlayFromPage,
  onSeekToSentence,
  onSyncVoiceToPage,
  onAskBookPassage,
  onRetryLoad,
  chapterMap,
  compact = false,
  zenMode = false,
  dockMinimized = false,
  paperTint = "crisp",
  onPaperTintChange,
}: PDFReaderProps) {
  const isGuest = userId === GUEST_USER_ID;
  const pdfDocRef = useRef<PdfJsDocLike | null>(null);

  const [numPages, setNumPages] = useState<number | null>(null);
  const [page, setPage] = useState<number>(Math.max(1, initialPage ?? 1));
  const [naturalPagePt, setNaturalPagePt] = useState<{
    w: number;
    h: number;
  } | null>(null);
  const [pageMetricsReady, setPageMetricsReady] = useState<boolean>(false);
  const [pageAspectRatio, setPageAspectRatio] = useState<number>(1.38);
  const [containerWidth, setContainerWidth] = useState<number>(760);
  const [viewportHeight, setViewportHeight] = useState<number>(800);
  const [zoomMode, setZoomMode] = useState<ZoomMode>(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("ml.reader.zoomMode");
      if (saved === "percent" || saved === "fit-width" || saved === "fit-page") {
        return saved;
      }
    }
    return "percent";
  });
  const [scale, setScale] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const saved = Number(window.localStorage.getItem("ml.reader.zoomScale"));
      if (Number.isFinite(saved) && saved >= MIN_SCALE && saved <= MAX_SCALE) {
        return saved;
      }
      // On phones, 1.0 = exact 100% Fit Width so +/- zoom works immediately on every tap
      if (window.innerWidth < 680) return 1.0;
    }
    // 115% natural point scale on desktop matches Chapter Reader Studio's crisp paperback sizing
    return 1.15;
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (compact) return "scroll";
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("ml.reader.viewMode");
      if (saved === "liquid" || saved === "single" || saved === "scroll") {
        return saved;
      }
      // Auto-select Liquid Mode by default on phones for effortless mobile reading!
      if (window.innerWidth < 640) return "liquid";
    }
    return "scroll";
  });
  const [liquidJumpSignal, setLiquidJumpSignal] = useState<{
    page: number;
    seq: number;
  } | null>(null);
  const [liquidLocateSignal, setLiquidLocateSignal] = useState<{
    page: number;
    sentenceIndex?: number | null;
    seq: number;
  } | null>(null);
  const [explicitJumpBanner, setExplicitJumpBanner] = useState<{
    page: number;
    fromVoicePage: number;
  } | null>(null);
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [redoStack, setRedoStack] = useState<UndoAction[]>([]);
  const [liveWordDrag, setLiveWordDrag] = useState<{
    page: number;
    tool: "highlight" | "underline";
    words: FlatPdfWord[];
    anchorIdx: number;
    focusIdx: number;
    rects: NoteRect[];
  } | null>(null);
  const flatWordsCacheRef = useRef<Map<number, FlatPdfWord[]>>(new Map());
  const isOverlayDraggingRef = useRef<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Clear word-geometry cache whenever the PDF document changes
  useEffect(() => {
    flatWordsCacheRef.current.clear();
  }, [url, bookId]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pageInput, setPageInput] = useState<string>(String(initialPage ?? 1));

  // Jump history (Chapter Reader Studio Alt+Left / Alt+Right)
  const [historyBack, setHistoryBack] = useState<number[]>([]);
  const [historyFwd, setHistoryFwd] = useState<number[]>([]);

  // Unblurred Side-by-Side Docked Study Sidebar (Contents · Notes & Bookmarks · Find)
  const [dockOpen, setDockOpen] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<DockTab>("toc");
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);

  // Contents, Lazy Smart Auto-TOC, Chapter Mastery & Bookmarks
  const [outline, setOutline] = useState<TocNode[] | null>(null);
  const [hasEmbeddedOutline, setHasEmbeddedOutline] = useState(false);
  const [isSmartToc, setIsSmartToc] = useState(false);
  const [scanningSmartToc, setScanningSmartToc] = useState(false);
  const [studiedChapters, setStudiedChapters] = useState<string[]>([]);
  const [bookmarks, setBookmarks] = useState<StudioBookmark[]>([]);

  // Studio Model + Full-Book Search
  const [studioModel, setStudioModel] = useState<StudioPdfModel | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<
    Array<{ page: number; chapter: string; count: number; snippet: string }>
  >([]);

  // Studio Markup Tools
  const [showMarkupBar, setShowMarkupBar] = useState(false);
  const [activeTool, setActiveTool] = useState<MarkupTool>("read");
  const [activeColor, setActiveColor] = useState<SwatchName>("yellow");
  const [inkAnnotations, setInkAnnotations] = useState<
    Record<string, StudioPageAnnotation[]>
  >({});
  const [liveStroke, setLiveStroke] = useState<{
    page: number;
    points: Array<[number, number]>;
  } | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Selection, Notes, Highlight Popover, Callouts, Toast
  const [notes, setNotes] = useState<Note[]>([]);
  const [quickNoteDraft, setQuickNoteDraft] = useState("");
  const [quickNoteType, setQuickNoteType] = useState<NoteType>("reflection");
  const [savingQuickNote, setSavingQuickNote] = useState(false);

  const [selection, setSelection] = useState<{
    text: string;
    rect: DOMRect;
    rects: NoteRect[];
    page: number;
  } | null>(null);
  const [composer, setComposer] = useState<{
    text: string;
    rects: NoteRect[];
    page: number;
    defaultType?: NoteType;
  } | null>(null);
  const [textCalloutPrompt, setTextCalloutPrompt] = useState<{
    page: number;
    x: number;
    y: number;
  } | null>(null);
  const [calloutDraft, setCalloutDraft] = useState("");
  const [highlightPopover, setHighlightPopover] = useState<{
    x: number;
    y: number;
    page: number;
    note: Note;
  } | null>(null);
  const [joinPickerOpen, setJoinPickerOpen] = useState(false);
  const [liveBox, setLiveBox] = useState<{
    page: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pdfStackRef = useRef<HTMLDivElement>(null);
  const pageSlotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const programmaticScrollUntilRef = useRef<number>(
    (initialPage ?? 1) > 1 ? Date.now() + 3000 : 0,
  );
  const initialScrolledRef = useRef(false);
  const zoomAnchorRef = useRef<{ page: number; relY: number } | null>(null);
  const prevRenderSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const isPointerSelectingRef = useRef(false);
  const pendingSingleScrollRef = useRef<{
    page: number;
    relY?: number;
    forceCenter: boolean;
  } | null>(null);
  const pageRef = useRef<number>(page);
  pageRef.current = page;

  // Track pointer drags inside the reading stage so Follow NEVER yanks the scroll while selecting text!
  useEffect(() => {
    const onPointerUp = () => {
      isPointerSelectingRef.current = false;
    };
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, []);

  const saver = useMemo(
    () => makeDebouncedSaver(userId, bookId, 1200),
    [userId, bookId],
  );

  // Mobile-safe exit/background flush: ONLY flushes already-recorded dirty progress via keepalive API (NEVER invents stale page!)
  useEffect(() => {
    if (isGuest) return;
    const flushPending = () => {
      flushReadingPositionKeepalive(userId, bookId);
      void saver.flush();
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flushPending();
    };
    window.addEventListener("pagehide", flushPending);
    window.addEventListener("beforeunload", flushPending);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pagehide", flushPending);
      window.removeEventListener("beforeunload", flushPending);
      document.removeEventListener("visibilitychange", onVis);
      flushPending();
    };
  }, [isGuest, userId, bookId, saver]);

  // Hydrate progress extras
  useEffect(() => {
    if (isGuest) return;
    let cancelled = false;
    getProgress(userId, bookId)
      .then((p) => {
        if (cancelled || !p) return;
        if (Array.isArray(p.studied_chapters)) setStudiedChapters(p.studied_chapters);
        if (Array.isArray(p.bookmarks)) setBookmarks(p.bookmarks);
        if (p.ink_annotations && typeof p.ink_annotations === "object") {
          setInkAnnotations(p.ink_annotations);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, bookId, isGuest]);

  // Live notes watcher
  useEffect(() => {
    if (isGuest) return;
    return watchBookNotes(userId, bookId, setNotes);
  }, [userId, bookId, isGuest]);

  // Measure available stage width smoothly (auto-adjusts when docked sidebar opens/closes!)
  useLayoutEffect(() => {
    function measure() {
      if (!stageRef.current) return;
      const w = stageRef.current.clientWidth;
      const maxReadable = compact ? w - 12 : Math.min(1100, w - 28);
      setContainerWidth(Math.max(280, maxReadable));
      if (typeof window !== "undefined") {
        setViewportHeight(window.innerHeight);
      }
    }
    measure();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    if (ro && stageRef.current) ro.observe(stageRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [compact, dockOpen, zenMode]);

  // Capture exact scroll anchor on current page BEFORE any zoom/layout resize so zooming NEVER jumps pages!
  const captureZoomAnchor = useCallback(() => {
    if (viewMode !== "scroll" || !numPages) return;
    const curPg = pageRef.current;
    const slot = pageSlotRefs.current.get(curPg);
    const topOffset = compact ? 16 : isFullscreen ? 64 : 112;
    let relY = 0;
    if (slot) {
      const r = slot.getBoundingClientRect();
      relY = Math.max(
        0,
        Math.min(0.92, (topOffset - r.top) / Math.max(1, r.height)),
      );
    }
    zoomAnchorRef.current = { page: curPg, relY };
    programmaticScrollUntilRef.current = Date.now() + 1200;
  }, [viewMode, numPages, compact, isFullscreen]);

  const applyZoomPercent = useCallback(
    (nextScale: number) => {
      const clamped = Math.max(
        MIN_SCALE,
        Math.min(MAX_SCALE, Number(nextScale.toFixed(2))),
      );
      captureZoomAnchor();
      setZoomMode("percent");
      setScale(clamped);
      try {
        window.localStorage.setItem("ml.reader.zoomMode", "percent");
        window.localStorage.setItem("ml.reader.zoomScale", String(clamped));
      } catch {}
    },
    [captureZoomAnchor],
  );

  const applyZoomMode = useCallback(
    (mode: ZoomMode) => {
      captureZoomAnchor();
      setZoomMode(mode);
      try {
        window.localStorage.setItem("ml.reader.zoomMode", mode);
      } catch {}
    },
    [captureZoomAnchor],
  );

  const stepZoom = useCallback(
    (dir: -1 | 1) => {
      if (zoomMode !== "percent") {
        // From fit-width / fit-page step around 115% (matching Chapter Reader Studio)
        const baseIdx = ZOOM_PRESETS.indexOf(1.15);
        const target =
          ZOOM_PRESETS[
            Math.max(0, Math.min(ZOOM_PRESETS.length - 1, baseIdx + dir))
          ];
        applyZoomPercent(target);
        return;
      }
      const next = Number((scale + dir * SCALE_STEP).toFixed(2));
      applyZoomPercent(next);
    },
    [zoomMode, scale, applyZoomPercent],
  );

  // Reset metrics cleanly when switching PDFs
  useEffect(() => {
    initialScrolledRef.current = false;
    prevRenderSizeRef.current = { w: 0, h: 0 };
    zoomAnchorRef.current = null;
    setPageMetricsReady(false);
    setNaturalPagePt(null);
  }, [url]);

  const switchViewMode = useCallback(
    (next: ViewMode, targetPage?: number) => {
      const pg = targetPage ?? pageRef.current;
      if (next === "liquid") {
        setShowMarkupBar(false);
        setActiveTool("read");
        setLiquidJumpSignal({ page: pg, seq: Date.now() });
      } else if (next === "scroll") {
        initialScrolledRef.current = false;
        programmaticScrollUntilRef.current = Date.now() + 1200;
      }
      setViewMode(next);
      try {
        window.localStorage.setItem("ml.reader.viewMode", next);
      } catch {}
      if (targetPage && targetPage !== pageRef.current) {
        setPage(targetPage);
        persistProgressRef.current(targetPage, { immediate: true });
      }
    },
    [],
  );

  const persistProgress = useCallback(
    (newPage: number, opts?: { force?: boolean; immediate?: boolean }) => {
      if (!numPages) return;
      const pct = Math.min(
        95,
        Math.round(((newPage - 1) / Math.max(1, numPages - 1)) * 100),
      );
      onPercentChange?.(pct);
      onPageChange?.(newPage);
      // Only skip saving scroll-peeks while voice is ACTIVELY playing (never drop manual reading saves!)
      if (voicePlaying && !opts?.force) return;
      recordReadingPosition(userId, bookId, {
        page: newPage,
        percent: pct,
        ...(opts?.force ? { sentence: 0, word: null, voiceSeconds: 0 } : {}),
        source: opts?.force ? "jump" : "manual",
        immediate: Boolean(opts?.immediate),
      });
    },
    [
      numPages,
      onPercentChange,
      onPageChange,
      voicePlaying,
      userId,
      bookId,
    ],
  );
  const persistProgressRef = useRef(persistProgress);
  persistProgressRef.current = persistProgress;

  // Smooth jump to any page (with optional jump-history & explicit chapter/page start sync!)
  const jumpTo = useCallback(
    (
      target: number,
      opts?: { smooth?: boolean; recordHistory?: boolean; explicitJump?: boolean },
    ) => {
      if (!numPages) return;
      const smooth = opts?.smooth ?? true;
      const explicitJump = opts?.explicitJump ?? Boolean(opts?.recordHistory);
      const clamped = Math.max(1, Math.min(numPages, Math.round(target)));
      const prev = pageRef.current;

      if (opts?.recordHistory && Math.abs(clamped - prev) >= 2) {
        setHistoryBack((h) => [...h.slice(-24), prev]);
        setHistoryFwd([]);
      }

      setPage(clamped);
      persistProgressRef.current(clamped, {
        force: explicitJump,
        immediate: explicitJump,
      });

      // Intentional chapter / page jump: move voice starting cursor cleanly so pressing Play
      // starts right from where you chose — NEVER snapping you forward to a later chapter!
      if (explicitJump) {
        if (!voicePlaying) {
          onSyncVoiceToPage?.(clamped, { clearPaused: true });
          setExplicitJumpBanner(null);
        } else if (spokenPage && spokenPage !== clamped) {
          onUserDetachFollow?.(true);
          setExplicitJumpBanner({ page: clamped, fromVoicePage: spokenPage });
        }
      }

      if (viewMode === "liquid") {
        setLiquidJumpSignal({ page: clamped, seq: Date.now() });
      } else if (viewMode === "scroll") {
        programmaticScrollUntilRef.current = Date.now() + 900;
        const slot = pageSlotRefs.current.get(clamped);
        if (slot) {
          slot.scrollIntoView({
            behavior: smooth ? "smooth" : "auto",
            block: "start",
          });
        }
      }
    },
    [numPages, viewMode, voicePlaying, spokenPage, onSyncVoiceToPage, onUserDetachFollow],
  );

  const go = useCallback(
    (delta: number) => {
      jumpTo(pageRef.current + delta, { smooth: true, explicitJump: true });
    },
    [jumpTo],
  );

  const jumpBack = useCallback(() => {
    setHistoryBack((prev) => {
      if (prev.length === 0) return prev;
      const target = prev[prev.length - 1];
      setHistoryFwd((fwd) => [...fwd, pageRef.current]);
      jumpTo(target, { smooth: true, recordHistory: false });
      return prev.slice(0, -1);
    });
  }, [jumpTo]);

  const jumpForward = useCallback(() => {
    setHistoryFwd((prev) => {
      if (prev.length === 0) return prev;
      const target = prev[prev.length - 1];
      setHistoryBack((back) => [...back, pageRef.current]);
      jumpTo(target, { smooth: true, recordHistory: false });
      return prev.slice(0, -1);
    });
  }, [jumpTo]);

  // =========================================================================
  // EXACT CHAPTER READER STUDIO `scrollSpokenIntoView(pg, relY, forceCenter)`
  // Works reliably in BOTH Scroll mode AND Single-Page ('Page') mode,
  // and NEVER hijacks the viewport while the user is selecting text!
  // =========================================================================
  const scrollSlotToRelY = useCallback(
    (
      clamped: number,
      relY: number | undefined,
      forceCenter: boolean,
      immediateTopIfSingleTurn = false,
    ) => {
      const slot = pageSlotRefs.current.get(clamped);
      if (!slot) return false;
      const slotRect = slot.getBoundingClientRect();
      if (slotRect.height < 40) return false;

      const vpTop = isFullscreen || zenMode ? 20 : 96;
      const vpBottom = window.innerHeight - (dockMinimized ? 28 : 96);

      // On a single-page turn near the top of the new page, snap cleanly to the top of the page
      if (
        viewMode === "single" &&
        (immediateTopIfSingleTurn || (typeof relY === "number" && relY < 0.22))
      ) {
        const yFrac = typeof relY === "number" ? Math.max(0, relY - 0.04) : 0;
        const targetClientY = slotRect.top + slotRect.height * yFrac;
        const desiredY = vpTop + 14;
        const delta = targetClientY - desiredY;
        if (Math.abs(delta) > 6) {
          programmaticScrollUntilRef.current = Date.now() + 750;
          if (isFullscreen && containerRef.current) {
            containerRef.current.scrollBy({ top: delta, behavior: "smooth" });
          } else {
            window.scrollBy({ top: delta, behavior: "smooth" });
          }
        }
        return true;
      }

      const yFrac = typeof relY === "number" ? relY : 0.14;
      const targetClientY = slotRect.top + slotRect.height * yFrac;

      if (
        forceCenter ||
        targetClientY < vpTop + 36 ||
        targetClientY > vpBottom - 68
      ) {
        const desiredY = vpTop + (vpBottom - vpTop) * 0.36;
        const delta = targetClientY - desiredY;
        programmaticScrollUntilRef.current = Date.now() + 750;
        if (isFullscreen && containerRef.current) {
          containerRef.current.scrollBy({ top: delta, behavior: "smooth" });
        } else {
          window.scrollBy({ top: delta, behavior: "smooth" });
        }
      }
      return true;
    },
    [viewMode, isFullscreen, zenMode, dockMinimized],
  );

  const scrollSpokenIntoView = useCallback(
    (
      targetPage: number,
      relY?: number,
      forceCenter = false,
      sentenceIndex?: number | null,
    ) => {
      if (!numPages) return;
      // Never hijack viewport while user is dragging/holding a text selection!
      if (!forceCenter) {
        const sel = window.getSelection();
        if (
          isPointerSelectingRef.current ||
          (sel && !sel.isCollapsed && sel.toString().trim().length > 0)
        ) {
          return;
        }
      }

      const clamped = Math.max(1, Math.min(numPages, targetPage));
      const turningPage = clamped !== pageRef.current;

      if (turningPage) {
        setPage(clamped);
        persistProgressRef.current(clamped);
      }

      if (viewMode === "liquid") {
        setLiquidLocateSignal({
          page: clamped,
          sentenceIndex: sentenceIndex ?? null,
          seq: Date.now(),
        });
        return;
      }

      // Queue post-render scroll so Locate/Follow lands accurately even when jumping to a virtualized/unrendered page in Scroll OR Single mode!
      if (turningPage || !pageSlotRefs.current.get(clamped)?.querySelector("canvas")) {
        pendingSingleScrollRef.current = {
          page: clamped,
          relY,
          forceCenter: true,
        };
      }

      if (viewMode === "single" && turningPage) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            scrollSlotToRelY(clamped, relY, true, true);
          });
        });
        return;
      }

      const scrolled = scrollSlotToRelY(clamped, relY, forceCenter, false);
      if (!scrolled || turningPage) {
        window.setTimeout(() => scrollSlotToRelY(clamped, relY, forceCenter, false), 140);
      }
    },
    [numPages, viewMode, scrollSlotToRelY],
  );

  // Register Locate Speech handler with BookAudioProvider (used by Locate p.X & Follow toggle!)
  useEffect(() => {
    onRegisterLocate?.((pg: number, relY?: number, sentenceIndex?: number | null) => {
      scrollSpokenIntoView(pg, relY, true, sentenceIndex);
    });
    return () => onRegisterLocate?.(null);
  }, [onRegisterLocate, scrollSpokenIntoView]);

  const activeSpokenPage = spokenPage ?? currentReadingPage ?? null;

  // Detect deliberate user scroll (wheel/touchmove > 48px within 300ms) while listening -> detach Follow politely
  useEffect(() => {
    if (!voicePlaying || !followSpeech || userDetachedFollow) return;
    let wheelSum = 0;
    let wheelAt = 0;
    let touchStartY: number | null = null;
    const onWheel = (e: WheelEvent) => {
      if (Date.now() < programmaticScrollUntilRef.current) return;
      const now = Date.now();
      if (now - wheelAt > 300) wheelSum = 0;
      wheelAt = now;
      wheelSum += Math.abs(e.deltaY);
      if (wheelSum >= 48) {
        wheelSum = 0;
        onUserDetachFollow?.(true);
      }
    };
    const onTouchStart = (e: TouchEvent) => {
      touchStartY = e.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (Date.now() < programmaticScrollUntilRef.current) return;
      if (touchStartY === null) return;
      const curY = e.touches[0]?.clientY ?? touchStartY;
      if (Math.abs(curY - touchStartY) >= 48) {
        touchStartY = null;
        onUserDetachFollow?.(true);
      }
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
    };
  }, [voicePlaying, followSpeech, userDetachedFollow, onUserDetachFollow]);

  // Smart Auto-Reattach (matches Desktop Chapter Reader Studio!):
  // When you scrolled away and then scroll back onto the currently spoken highlight,
  // automatically re-attach Follow so it smoothly tracks again without clicking Locate!
  useEffect(() => {
    if (!voicePlaying || !followSpeech || !userDetachedFollow || !activeSpokenPage) return;

    let settleTimer: number | null = null;
    const checkReattach = () => {
      if (Date.now() < programmaticScrollUntilRef.current) return;
      if (viewMode === "single") {
        if (pageRef.current === activeSpokenPage) {
          onUserDetachFollow?.(false);
        }
        return;
      }
      const slot = pageSlotRefs.current.get(activeSpokenPage);
      if (!slot) return;
      const r = slot.getBoundingClientRect();
      if (r.height <= 0) return;
      const relY = studioWordRect?.[1] ?? studioVoiceBbox?.[1] ?? 0.45;
      const spokenScreenY = r.top + relY * r.height;
      if (spokenScreenY >= 64 && spokenScreenY <= window.innerHeight - 96) {
        onUserDetachFollow?.(false);
      }
    };

    const scheduleCheck = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(checkReattach, 320);
    };

    if (viewMode === "single" && page === activeSpokenPage) {
      scheduleCheck();
    }

    window.addEventListener("scroll", scheduleCheck, { passive: true });
    return () => {
      window.removeEventListener("scroll", scheduleCheck);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, [
    voicePlaying,
    followSpeech,
    userDetachedFollow,
    activeSpokenPage,
    viewMode,
    page,
    studioWordRect,
    studioVoiceBbox,
    onUserDetachFollow,
  ]);

  // PDF Load Success: share doc immediately with StudioNeuralPlayer
  const handleLoadSuccess = useCallback(
    async (
      info: PdfJsDocLike & {
        numPages: number;
        getOutline?: () => Promise<unknown[] | null>;
        getDestination?: (dest: string) => Promise<unknown>;
        getPageIndex?: (ref: unknown) => Promise<number>;
      },
    ) => {
      setLoadError(null);
      pdfDocRef.current = info;
      onPdfDocReady?.(info);

      // Sample body/current page point dimensions BEFORE committing numPages so paperbacks render at natural book width and initial scroll hits exact page!
      const startPage = Math.max(1, Math.min(info.numPages, pageRef.current));
      const samplePageNum =
        startPage > 1 ? startPage : info.numPages >= 5 ? 5 : 1;
      try {
        const pSample = await info.getPage(samplePageNum);
        const vp = pSample.getViewport({ scale: 1 });
        if (vp.width > 0 && vp.height > 0) {
          setNaturalPagePt({ w: vp.width, h: vp.height });
          setPageAspectRatio(vp.height / vp.width);
        }
      } catch {}

      setNumPages(info.numPages);
      setPageMetricsReady(true);

      const pct = Math.min(
        95,
        Math.round(((startPage - 1) / Math.max(1, info.numPages - 1)) * 100),
      );
      onPercentChange?.(pct);

      const m = new StudioPdfModel(info);
      setStudioModel(m);

      // Read lightweight embedded PDF bookmarks right away (<10ms)
      if (info.getOutline && info.getDestination && info.getPageIndex) {
        try {
          const raw = (await info.getOutline()) as RawOutlineItem[] | null;
          if (raw && raw.length > 0) {
            const resolved = normalizeAndMergeTocNodes(
              await resolveOutline(
                raw,
                info.getDestination.bind(info),
                info.getPageIndex.bind(info),
              ),
            );
            if (resolved.length > 0) {
              setOutline(resolved);
              setHasEmbeddedOutline(true);
              setIsSmartToc(false);
            }
          }
        } catch {}
      }
    },
    [onPercentChange, onPdfDocReady],
  );

  useEffect(() => {
    return () => {
      onPdfDocReady?.(null);
    };
  }, [onPdfDocReady]);

  // Scroll to resumed page once BOTH numPages and natural page dimensions are ready (shield IntersectionObserver during jump!)
  useEffect(() => {
    if (
      viewMode !== "scroll" ||
      !numPages ||
      !pageMetricsReady ||
      initialScrolledRef.current ||
      page <= 1
    ) {
      return;
    }
    initialScrolledRef.current = true;
    const scrollToResume = () => {
      programmaticScrollUntilRef.current = Date.now() + 1400;
      const slot = pageSlotRefs.current.get(page);
      if (slot) {
        const topOffset = compact ? 16 : isFullscreen ? 64 : 112;
        const targetY =
          slot.getBoundingClientRect().top + window.scrollY - topOffset;
        window.scrollTo({ top: Math.max(0, targetY), behavior: "auto" });
      }
    };
    scrollToResume();
    const t1 = window.setTimeout(scrollToResume, 120);
    const t2 = window.setTimeout(scrollToResume, 360);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [viewMode, numPages, pageMetricsReady, page, compact, isFullscreen]);

  // Lazy Smart Auto-TOC: ONLY scan document headings if user opens Contents & no embedded TOC exists
  useEffect(() => {
    if (
      !dockOpen ||
      dockTab !== "toc" ||
      !studioModel ||
      hasEmbeddedOutline ||
      outline !== null ||
      scanningSmartToc
    ) {
      return;
    }
    let cancelled = false;
    setScanningSmartToc(true);
    studioModel
      .extractSmartOutline()
      .then((smart) => {
        if (cancelled) return;
        if (smart.length > 0) {
          setOutline(smartEntriesToTocNodes(smart));
          setIsSmartToc(true);
        } else {
          setOutline([]);
          setIsSmartToc(false);
        }
      })
      .catch(() => {
        if (!cancelled) setOutline([]);
      })
      .finally(() => {
        if (!cancelled) setScanningSmartToc(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dockOpen, dockTab, studioModel, hasEmbeddedOutline, outline, scanningSmartToc]);

  // Exact reading-line scroll tracker for Continuous Scroll Mode (works cleanly at ANY mobile zoom level!)
  useEffect(() => {
    if (viewMode !== "scroll" || !numPages) return;
    let raf = 0;
    const detectVisiblePage = () => {
      raf = 0;
      if (Date.now() < programmaticScrollUntilRef.current) return;
      if (pageRef.current > 1 && !initialScrolledRef.current) return;
      const anchorY = window.innerHeight * 0.32;
      let chosenPg: number | null = null;
      let bestDist = Infinity;
      pageSlotRefs.current.forEach((el, pg) => {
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
      if (chosenPg !== null && chosenPg !== pageRef.current) {
        setPage(chosenPg);
        persistProgressRef.current(chosenPg);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(detectVisiblePage);
    };
    const cont = containerRef.current;
    window.addEventListener("scroll", onScroll, { passive: true });
    cont?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cont?.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [viewMode, numPages, isFullscreen]);

  // Legacy Pre-Recorded Voice fallback span highlighting (ONLY when Studio per-word rects aren't active)
  useEffect(() => {
    const scope = stageRef.current ?? document;
    scope
      .querySelectorAll(".voice-para-highlight")
      .forEach((el) => el.classList.remove("voice-para-highlight"));

    if (!currentReadingParagraph || (studioLineRects && studioLineRects.length > 0)) {
      return;
    }
    const slot =
      viewMode === "scroll"
        ? pageSlotRefs.current.get(currentReadingParagraph.page)
        : stageRef.current;
    const textLayer = slot?.querySelector(".react-pdf__Page__textContent");
    if (!textLayer) return;
    const spans = Array.from(textLayer.querySelectorAll("span")) as HTMLElement[];
    if (spans.length === 0) return;

    let concat = "";
    const ranges: Array<{ start: number; end: number; el: HTMLElement }> = [];
    for (const span of spans) {
      const start = concat.length;
      const txt = span.textContent ?? "";
      concat += txt;
      ranges.push({ start, end: concat.length, el: span });
      if (txt && !/\s$/.test(txt)) concat += " ";
    }
    const target = currentReadingParagraph.text.replace(/\s+/g, " ").trim();
    if (target.length < 8) return;
    const idx = concat.toLowerCase().indexOf(target.slice(0, 32).toLowerCase());
    if (idx === -1) return;
    const endIdx = idx + Math.min(Math.floor(target.length * 1.15), 1800);
    for (const r of ranges) {
      if (r.end > idx && r.start < endIdx) {
        r.el.classList.add("voice-para-highlight");
      }
    }
  }, [currentReadingParagraph, studioLineRects, viewMode, page]);

  // Bookmarks & Chapter Mastery (including Chapter Reader Studio's "✓ Prior" and "✓ Current"!)
  const isPageBookmarked = useMemo(
    () => bookmarks.some((b) => b.page === page),
    [bookmarks, page],
  );

  const toggleBookmark = useCallback(() => {
    setBookmarks((prev) => {
      const curPg = pageRef.current;
      const exists = prev.some((b) => b.page === curPg);
      const ch = chapterForPageIndex(chapterMap, curPg);
      const next = exists
        ? prev.filter((b) => b.page !== curPg)
        : [
            ...prev,
            {
              page: curPg,
              title: ch.title ? `${ch.title} (p. ${curPg})` : `Page ${curPg}`,
              created_at_ms: Date.now(),
            },
          ].sort((a, b) => a.page - b.page);
      if (!isGuest) saver.save({ bookmarks: next });
      setSavedToast(exists ? "Bookmark removed" : `Bookmarked page ${curPg}`);
      setTimeout(() => setSavedToast(null), 1600);
      return next;
    });
  }, [chapterMap, isGuest, saver]);

  const toggleStudiedChapter = useCallback(
    (chapterId: string) => {
      setStudiedChapters((prev) => {
        const next = prev.includes(chapterId)
          ? prev.filter((id) => id !== chapterId)
          : [...prev, chapterId];
        if (!isGuest) saver.save({ studied_chapters: next });
        return next;
      });
    },
    [isGuest, saver],
  );

  const markPriorChaptersCompleted = useCallback(() => {
    if (!outline || outline.length === 0) return;
    const flat = flattenTocNodes(outline);
    const curPg = pageRef.current;
    const priorIds = flat
      .filter((n) => typeof n.page === "number" && n.page < curPg)
      .map((n) => n.id);
    if (priorIds.length === 0) return;
    setStudiedChapters((prev) => {
      const next = Array.from(new Set([...prev, ...priorIds]));
      if (!isGuest) saver.save({ studied_chapters: next });
      return next;
    });
    setSavedToast(`Marked ${priorIds.length} prior sections completed`);
    setTimeout(() => setSavedToast(null), 1800);
  }, [outline, isGuest, saver]);

  const toggleCurrentChapterCompleted = useCallback(() => {
    if (!outline || outline.length === 0) return;
    const flat = flattenTocNodes(outline).filter(
      (n) => typeof n.page === "number",
    );
    const curPg = pageRef.current;
    let currentNode: TocNode | null = null;
    for (const n of flat) {
      if ((n.page ?? Infinity) <= curPg) currentNode = n;
    }
    if (currentNode) toggleStudiedChapter(currentNode.id);
  }, [outline, toggleStudiedChapter]);

  // Open specific Study Dock tab cleanly
  const openDockTab = useCallback((tab: DockTab) => {
    setDockOpen((prevOpen) => {
      if (prevOpen && dockTab === tab) return false;
      return true;
    });
    setDockTab(tab);
  }, [dockTab]);

  // Full Chapter Reader Studio Keyboard Shortcuts
  useEffect(() => {
    if (compact) return;
    function handleKey(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setDockOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setDockOpen(true);
        setDockTab("search");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        toggleBookmark();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void handleUndoActionRef.current?.();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        void handleRedoActionRef.current?.();
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        jumpBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        jumpForward();
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && showMarkupBar) {
        const k = e.key.toLowerCase();
        if (k === "v") { setActiveTool("read"); return; }
        if (k === "h") { setActiveTool("highlight"); return; }
        if (k === "u") { setActiveTool("underline"); return; }
        if (k === "b") { setActiveTool("box"); return; }
        if (k === "p") { setActiveTool("ink"); return; }
        if (k === "t") { setActiveTool("text"); return; }
        if (k === "e") { setActiveTool("eraser"); return; }
      }
      if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        go(1);
      } else if (e.key === "Home") {
        jumpTo(1);
      } else if (e.key === "End" && numPages) {
        jumpTo(numPages);
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        stepZoom(1);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        stepZoom(-1);
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [compact, go, jumpTo, jumpBack, jumpForward, numPages, toggleBookmark, showMarkupBar, stepZoom]);

  // Silky 60fps Hardware-Accelerated Two-Finger Pinch-to-Zoom on Mobile PDF!
  // Uses GPU `transform: scale()` during gesture (zero canvas stutter!) and commits crisp PDF zoom on release.
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || viewMode === "liquid") return;

    let pinch: {
      startDist: number;
      startScale: number;
      liveRatio: number;
    } | null = null;

    const getDist = (t0: Touch, t1: Touch) =>
      Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dist = Math.max(12, getDist(e.touches[0], e.touches[1]));
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const rect = stage.getBoundingClientRect();
        const originX = stage.scrollLeft + (midX - rect.left);
        const originY = Math.max(0, midY - rect.top);
        pinch = {
          startDist: dist,
          startScale: scaleRef.current,
          liveRatio: 1,
        };
        if (pdfStackRef.current) {
          pdfStackRef.current.style.willChange = "transform";
          pdfStackRef.current.style.transformOrigin = `${originX}px ${originY}px`;
        }
      }
    };

    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length < 2) return;
      e.preventDefault();
      const dist = getDist(e.touches[0], e.touches[1]);
      const rawTarget = pinch.startScale * (dist / pinch.startDist);
      const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, rawTarget));
      pinch.liveRatio = clamped / pinch.startScale;
      if (pdfStackRef.current) {
        pdfStackRef.current.style.transform = `scale(${pinch.liveRatio.toFixed(4)})`;
      }
    };

    const finishPinch = () => {
      if (!pinch) return;
      const targetScale = pinch.startScale * pinch.liveRatio;
      pinch = null;
      if (pdfStackRef.current) {
        pdfStackRef.current.style.transform = "";
        pdfStackRef.current.style.transformOrigin = "";
        pdfStackRef.current.style.willChange = "";
      }
      if (Math.abs(targetScale - scaleRef.current) >= 0.03) {
        applyZoomPercent(targetScale);
      }
    };

    stage.addEventListener("touchstart", onStart, { passive: true });
    stage.addEventListener("touchmove", onMove, { passive: false });
    stage.addEventListener("touchend", finishPinch, { passive: true });
    stage.addEventListener("touchcancel", finishPinch, { passive: true });
    return () => {
      stage.removeEventListener("touchstart", onStart);
      stage.removeEventListener("touchmove", onMove);
      stage.removeEventListener("touchend", finishPinch);
      stage.removeEventListener("touchcancel", finishPinch);
    };
  }, [viewMode, applyZoomPercent]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen?.();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen?.();
        setIsFullscreen(false);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Highlights & Ink Helpers
  const highlightsByPage = useMemo(() => {
    const map = new Map<number, Note[]>();
    for (const n of notes) {
      if (n.anchor.medium === "pdf" && n.anchor.page && n.anchor.rects?.length) {
        const list = map.get(n.anchor.page) ?? [];
        list.push(n);
        map.set(n.anchor.page, list);
      }
    }
    return map;
  }, [notes]);

  const pushUndo = useCallback((action: UndoAction) => {
    setUndoStack((prev) => [...prev.slice(-39), action]);
    setRedoStack([]);
  }, []);

  const persistInkPage = useCallback(
    (pg: number, items: StudioPageAnnotation[], recordHistory = true) => {
      setInkAnnotations((prev) => {
        const prevItems = prev[String(pg)] ?? [];
        if (recordHistory) {
          pushUndo({
            kind: "ink-page",
            page: pg,
            prev: prevItems,
            next: items,
          });
        }
        const next = { ...prev };
        if (items.length > 0) next[String(pg)] = items;
        else delete next[String(pg)];
        if (!isGuest) saver.save({ ink_annotations: next });
        return next;
      });
    },
    [isGuest, saver, pushUndo],
  );

  const clearSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, []);

  const saveHighlight = useCallback(
    async (
      color: string | null,
      body: string,
      snap: { text: string; rects: NoteRect[]; page: number },
      opts?: { underline?: boolean; box?: boolean; noteType?: NoteType },
    ) => {
      if (isGuest) return;
      const ch = chapterForPageIndex(chapterMap, snap.page);
      const input: Parameters<typeof createNote>[2] = {
        type: opts?.noteType ?? "highlight",
        quote: snap.text,
        color,
        body,
        underline: opts?.underline,
        box: opts?.box,
        anchor: {
          ...emptyAnchor("pdf"),
          chapter_index: ch.index,
          chapter_title: ch.title,
          page: snap.page,
          rects: snap.rects,
        },
      };
      try {
        const newId = await createNote(userId, bookId, input);
        pushUndo({ kind: "create-note", noteId: newId, input });
        setSavedToast(
          opts?.box
            ? "Box highlighted"
            : opts?.underline
              ? "Underlined"
              : opts?.noteType === "action"
                ? "Added to Action Board"
                : body
                  ? "Note saved"
                  : "Highlighted",
        );
        setTimeout(() => setSavedToast(null), 1800);
      } catch (err) {
        console.error("[pdf] saveHighlight failed", err);
        setSavedToast("Couldn’t save — try again");
        setTimeout(() => setSavedToast(null), 2200);
      }
    },
    [userId, bookId, chapterMap, isGuest, pushUndo],
  );

  async function saveInlineQuickNote(e: React.FormEvent) {
    e.preventDefault();
    if (isGuest || !quickNoteDraft.trim() || savingQuickNote) return;
    setSavingQuickNote(true);
    try {
      const curPg = pageRef.current;
      const ch = chapterForPageIndex(chapterMap, curPg);
      await createNote(userId, bookId, {
        type: quickNoteType,
        quote: "",
        body: quickNoteDraft.trim(),
        done: quickNoteType === "action" || quickNoteType === "exercise" ? false : null,
        anchor: {
          ...emptyAnchor("pdf"),
          chapter_index: ch.index,
          chapter_title: ch.title,
          page: curPg,
        },
      });
      setQuickNoteDraft("");
      setSavedToast(`Saved ${quickNoteType} for Page ${curPg}`);
      setTimeout(() => setSavedToast(null), 1800);
    } catch {
      setSavedToast("Couldn’t save note — try again");
      setTimeout(() => setSavedToast(null), 2000);
    } finally {
      setSavingQuickNote(false);
    }
  }

  // Selection watcher
  useEffect(() => {
    function handleSelection() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelection(null);
        return;
      }
      const text = sel.toString().trim();
      if (!text || text.length < 2) {
        setSelection(null);
        return;
      }
      const node = sel.anchorNode;
      if (!node || !stageRef.current?.contains(node)) {
        setSelection(null);
        return;
      }
      const elNode =
        node.nodeType === 1 ? (node as Element) : node.parentElement;
      const pageHost = elNode?.closest("[data-page-num]") as HTMLElement | null;
      const pageEl = pageHost?.querySelector(".react-pdf__Page") as HTMLElement | null;
      if (!pageHost || !pageEl) {
        setSelection(null);
        return;
      }
      const selPage = Number(pageHost.dataset.pageNum) || pageRef.current;
      const range = sel.getRangeAt(0);
      const rects = normalizeSelectionRects(range, pageEl.getBoundingClientRect());
      // Politely pause Follow while the user holds a text selection so it NEVER jumps away!
      onUserDetachFollow?.(true);
      setSelection({
        text,
        rect: range.getBoundingClientRect(),
        rects,
        page: selPage,
      });
    }
    document.addEventListener("selectionchange", handleSelection);
    return () => document.removeEventListener("selectionchange", handleSelection);
  }, [onUserDetachFollow]);

  const handleMouseUpAutoMarkup = () => {
    if (
      (activeTool === "highlight" || activeTool === "underline") &&
      selection &&
      selection.rects.length > 0
    ) {
      const sw =
        STUDIO_SWATCHES.find((s) => s.name === activeColor) ?? STUDIO_SWATCHES[0];
      void saveHighlight(
        sw.hex,
        "",
        { text: selection.text, rects: selection.rects, page: selection.page },
        { underline: activeTool === "underline" },
      );
      clearSelection();
    }
  };

  function highlightWith(color: string, underline = false) {
    if (!selection) return;
    void saveHighlight(
      color,
      "",
      { text: selection.text, rects: selection.rects, page: selection.page },
      { underline },
    );
    clearSelection();
  }

  function openComposer(defaultType: NoteType = "highlight") {
    if (!selection) return;
    setComposer({
      text: selection.text,
      rects: selection.rects,
      page: selection.page,
      defaultType,
    });
    clearSelection();
  }

  // Double-click any word/line in Read mode -> IMMEDIATELY start Studio Neural Voice from there!
  function handlePageDoubleClick(pg: number, e: React.MouseEvent<HTMLDivElement>) {
    if (activeTool !== "read" || !onPlayFromPage) return;
    let snippet: string | undefined;
    if (
      e.target instanceof HTMLElement &&
      e.target.closest(".react-pdf__Page__textContent")
    ) {
      const txt = e.target.textContent?.trim();
      if (txt && txt.length >= 2) snippet = txt;
    }
    clearSelection();
    onPlayFromPage(pg, snippet);
  }

  function handleHighlightClick(pg: number, note: Note, e: React.MouseEvent) {
    e.stopPropagation();
    setJoinPickerOpen(false);
    setHighlightPopover({ x: e.clientX, y: e.clientY, page: pg, note });
  }

  async function recolorOrRestyleHighlight(
    note: Note,
    patch: { color?: string; underline?: boolean; box?: boolean; body?: string },
  ) {
    const prevPatch: Partial<Pick<Note, "color" | "underline" | "box" | "body">> = {};
    if ("color" in patch) prevPatch.color = note.color;
    if ("underline" in patch) prevPatch.underline = note.underline;
    if ("box" in patch) prevPatch.box = note.box;
    if ("body" in patch) prevPatch.body = note.body;
    try {
      await updateNote(note.id, patch);
      pushUndo({ kind: "update-note", noteId: note.id, prev: prevPatch, next: patch });
      setHighlightPopover((prev) =>
        prev && prev.note.id === note.id
          ? { ...prev, note: { ...prev.note, ...patch } }
          : prev,
      );
      setSavedToast(patch.body !== undefined ? "Note saved ✓" : "Highlight updated");
      setTimeout(() => setSavedToast(null), 1400);
    } catch {
      setSavedToast("Couldn’t update highlight");
      setTimeout(() => setSavedToast(null), 1800);
    }
  }

  async function joinTwoHighlights(primary: Note, secondary: Note) {
    const ordered = [primary, secondary].sort((a, b) => {
      const pa = a.anchor.page ?? 0;
      const pb = b.anchor.page ?? 0;
      if (pa !== pb) return pa - pb;
      const ra = a.anchor.rects?.[0];
      const rb = b.anchor.rects?.[0];
      if (!ra || !rb) return 0;
      return Math.abs(ra.y - rb.y) > 0.012 ? ra.y - rb.y : ra.x - rb.x;
    });
    const first = ordered[0];
    const second = ordered[1];
    const q1 = (first.quote || "").replace(/\s+/g, " ").trim();
    const q2 = (second.quote || "").replace(/\s+/g, " ").trim();
    let mergedQuote = q1;
    if (q2 && !q1.toLowerCase().includes(q2.toLowerCase())) {
      const w1 = q1.split(" ");
      const w2 = q2.split(" ");
      let overlap = 0;
      for (let k = Math.min(8, w1.length, w2.length); k >= 1; k--) {
        const tail = w1.slice(-k).join(" ").toLowerCase().replace(/[^\w\s]/g, "");
        const head = w2.slice(0, k).join(" ").toLowerCase().replace(/[^\w\s]/g, "");
        if (tail && tail === head) {
          overlap = k;
          break;
        }
      }
      if (!q1) mergedQuote = q2;
      else if (overlap > 0) mergedQuote = [...w1, ...w2.slice(overlap)].join(" ");
      else mergedQuote = /[.!?;:—–-]$/.test(q1) || /^[a-z]/.test(q2) ? `${q1} ${q2}` : `${q1} … ${q2}`;
    }
    const bodies = [first.body?.trim(), second.body?.trim()].filter(Boolean) as string[];
    const mergedBody = Array.from(new Set(bodies)).join("\n\n");
    const samePage = first.anchor.page === second.anchor.page;
    const mergedRects = samePage
      ? [...(first.anchor.rects ?? []), ...(second.anchor.rects ?? [])].sort((a, b) =>
          Math.abs(a.y - b.y) > 0.012 ? a.y - b.y : a.x - b.x,
        )
      : (first.anchor.rects ?? []);

    setHighlightPopover(null);
    setJoinPickerOpen(false);
    const prevKept = {
      quote: first.quote,
      body: first.body,
      anchor: first.anchor,
    };
    const nextKept = {
      quote: mergedQuote,
      body: mergedBody,
      anchor: { ...first.anchor, rects: mergedRects },
    };
    try {
      await updateNote(first.id, nextKept);
      await deleteNote(second.id);
      pushUndo({
        kind: "join-notes",
        keptId: first.id,
        prevKept,
        nextKept,
        secondaryId: second.id,
        secondarySnapshot: second,
      });
      setSavedToast("Joined highlights into one ✓");
      setTimeout(() => setSavedToast(null), 1800);
    } catch {
      setSavedToast("Couldn’t join highlights — try again");
      setTimeout(() => setSavedToast(null), 2000);
    }
  }

  async function removeHighlight(noteId: string) {
    setHighlightPopover(null);
    const targetNote = notes.find((n) => n.id === noteId);
    try {
      await deleteNote(noteId);
      if (targetNote) {
        pushUndo({ kind: "delete-note", noteId, snapshot: targetNote });
      }
      setSavedToast("Deleted — tap Undo to restore");
    } catch {
      setSavedToast("Couldn’t remove — try again");
    }
    setTimeout(() => setSavedToast(null), 2000);
  }

  const undoBusyRef = useRef(false);

  const applyUndoRedo = useCallback(
    async (direction: "undo" | "redo") => {
      if (undoBusyRef.current) return;
      const source = direction === "undo" ? undoStack : redoStack;
      if (source.length === 0) return;
      undoBusyRef.current = true;
      const entry = source[source.length - 1];
      if (direction === "undo") {
        setUndoStack((s) => s.slice(0, -1));
      } else {
        setRedoStack((s) => s.slice(0, -1));
      }
      const remapNoteId = (actions: UndoAction[], oldId: string, newId: string): UndoAction[] =>
        actions.map((a) => {
          if (a.kind === "create-note" && a.noteId === oldId) return { ...a, noteId: newId };
          if (a.kind === "delete-note" && a.noteId === oldId) {
            return { ...a, noteId: newId, snapshot: { ...a.snapshot, id: newId } };
          }
          if (a.kind === "update-note" && a.noteId === oldId) return { ...a, noteId: newId };
          if (a.kind === "join-notes") {
            let changed = false;
            let next = a;
            if (a.keptId === oldId) {
              next = { ...next, keptId: newId };
              changed = true;
            }
            if (a.secondaryId === oldId) {
              next = {
                ...next,
                secondaryId: newId,
                secondarySnapshot: { ...next.secondarySnapshot, id: newId },
              };
              changed = true;
            }
            return changed ? next : a;
          }
          return a;
        });

      const applyIdRemap = (oldId: string, newId: string) => {
        if (!oldId || !newId || oldId === newId) return;
        setUndoStack((u) => remapNoteId(u, oldId, newId));
        setRedoStack((r) => remapNoteId(r, oldId, newId));
      };

      try {
        let inverse: UndoAction = entry;
        if (entry.kind === "create-note") {
          if (direction === "undo") {
            await deleteNote(entry.noteId);
          } else {
            const recreatedId = await createNote(userId, bookId, entry.input);
            applyIdRemap(entry.noteId, recreatedId);
            inverse = { ...entry, noteId: recreatedId };
          }
        } else if (entry.kind === "delete-note") {
          if (direction === "undo") {
            const s = entry.snapshot;
            const restoredId = await createNote(userId, bookId, {
              type: s.type,
              quote: s.quote,
              color: s.color,
              body: s.body,
              starred: s.starred,
              underline: s.underline,
              box: s.box,
              done: s.done,
              due_date: s.due_date,
              life_domain: s.life_domain,
              anchor: s.anchor,
            });
            applyIdRemap(entry.noteId, restoredId);
            inverse = {
              ...entry,
              noteId: restoredId,
              snapshot: { ...s, id: restoredId },
            };
          } else {
            await deleteNote(entry.noteId);
          }
        } else if (entry.kind === "update-note") {
          await updateNote(
            entry.noteId,
            direction === "undo" ? entry.prev : entry.next,
          );
        } else if (entry.kind === "join-notes") {
          if (direction === "undo") {
            await updateNote(entry.keptId, entry.prevKept);
            const s = entry.secondarySnapshot;
            const restoredSecId = await createNote(userId, bookId, {
              type: s.type,
              quote: s.quote,
              color: s.color,
              body: s.body,
              starred: s.starred,
              underline: s.underline,
              box: s.box,
              done: s.done,
              due_date: s.due_date,
              life_domain: s.life_domain,
              anchor: s.anchor,
            });
            applyIdRemap(entry.secondaryId, restoredSecId);
            inverse = {
              ...entry,
              secondaryId: restoredSecId,
              secondarySnapshot: { ...s, id: restoredSecId },
            };
          } else {
            await updateNote(entry.keptId, entry.nextKept);
            await deleteNote(entry.secondaryId);
          }
        } else if (entry.kind === "ink-page") {
          persistInkPage(
            entry.page,
            direction === "undo" ? entry.prev : entry.next,
            false,
          );
        }
        if (direction === "undo") {
          setRedoStack((r) => [...r.slice(-39), inverse]);
          setSavedToast("Undid last change");
        } else {
          setUndoStack((u) => [...u.slice(-39), inverse]);
          setSavedToast("Redid change");
        }
      } catch (err) {
        console.error(`[pdf] ${direction} failed`, err);
        // Restore entry onto its original stack so transient Firestore errors never erase undo history
        if (direction === "undo") {
          setUndoStack((u) => [...u.slice(-39), entry]);
        } else {
          setRedoStack((r) => [...r.slice(-39), entry]);
        }
        setSavedToast(`Couldn’t ${direction} — try again`);
      } finally {
        undoBusyRef.current = false;
      }
      setTimeout(() => setSavedToast(null), 1600);
    },
    [undoStack, redoStack, userId, bookId, persistInkPage],
  );

  const handleUndoActionRef = useRef<(() => Promise<void>) | null>(null);
  const handleRedoActionRef = useRef<(() => Promise<void>) | null>(null);
  handleUndoActionRef.current = () => applyUndoRedo("undo");
  handleRedoActionRef.current = () => applyUndoRedo("redo");

  // Exact Word-Geometry Helper for zero-jump PDF drag highlighting (matches Local Chapter Reader!)
  const getPageFlatWords = useCallback(
    async (pg: number): Promise<FlatPdfWord[]> => {
      const hit = flatWordsCacheRef.current.get(pg);
      if (hit) return hit;
      if (!studioModel) return [];
      const sents = await studioModel.getPageSentences(pg);
      const list: FlatPdfWord[] = [];
      for (const s of sents) {
        for (let i = 0; i < s.words.length; i++) {
          const wr = s.wordRects[i];
          if (!wr) continue;
          list.push({
            text: s.words[i],
            x0: wr[0],
            y0: wr[1],
            x1: wr[2],
            y1: wr[3],
            cx: (wr[0] + wr[2]) * 0.5,
            cy: (wr[1] + wr[3]) * 0.5,
          });
        }
      }
      flatWordsCacheRef.current.set(pg, list);
      return list;
    },
    [studioModel],
  );

  const findNearestWordIdx = (words: FlatPdfWord[], nx: number, ny: number): number => {
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (nx >= w.x0 - 0.01 && nx <= w.x1 + 0.01 && ny >= w.y0 - 0.008 && ny <= w.y1 + 0.008) {
        return i;
      }
      const score = Math.abs(ny - w.cy) * 4.5 + Math.abs(nx - w.cx);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return bestScore < 0.25 ? best : -1;
  };

  const buildWordRangeRectsAndQuote = (
    words: FlatPdfWord[],
    aIdx: number,
    bIdx: number,
  ): { rects: NoteRect[]; quote: string } => {
    const lo = Math.min(aIdx, bIdx);
    const hi = Math.max(aIdx, bIdx);
    if (lo < 0 || hi >= words.length || lo > hi) return { rects: [], quote: "" };
    const lines: Array<{ x0: number; y0: number; x1: number; y1: number; cy: number; h: number }> = [];
    const textParts: string[] = [];
    for (let i = lo; i <= hi; i++) {
      const wd = words[i];
      textParts.push(wd.text);
      const h = Math.max(0.008, wd.y1 - wd.y0);
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.cy - wd.cy) < Math.max(h, last.h) * 0.65 && wd.x0 <= last.x1 + 0.08) {
        last.x0 = Math.min(last.x0, wd.x0);
        last.y0 = Math.min(last.y0, wd.y0);
        last.x1 = Math.max(last.x1, wd.x1);
        last.y1 = Math.max(last.y1, wd.y1);
        last.cy = (last.y0 + last.y1) * 0.5;
        last.h = last.y1 - last.y0;
      } else {
        lines.push({ x0: wd.x0, y0: wd.y0, x1: wd.x1, y1: wd.y1, cy: wd.cy, h });
      }
    }
    const rects: NoteRect[] = lines.map((l) => ({
      x: Number(l.x0.toFixed(4)),
      y: Number(l.y0.toFixed(4)),
      w: Number(Math.max(0.003, l.x1 - l.x0).toFixed(4)),
      h: Number(Math.max(0.006, l.y1 - l.y0).toFixed(4)),
    }));
    return { rects, quote: textParts.join(" ").trim() };
  };

  // Pen Ink & Callouts
  function getNormCoords(
    svgEl: SVGSVGElement,
    clientX: number,
    clientY: number,
  ): [number, number] | null {
    const pr = svgEl.getBoundingClientRect();
    const nx = (clientX - pr.left) / pr.width;
    const ny = (clientY - pr.top) / pr.height;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
    return [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
  }

  function handleOverlayPointerDown(
    pg: number,
    e: React.PointerEvent<SVGSVGElement>,
  ) {
    const pt = getNormCoords(e.currentTarget, e.clientX, e.clientY);
    if (!pt) return;
    if (activeTool === "highlight" || activeTool === "underline") {
      e.preventDefault();
      clearSelection();
      isOverlayDraggingRef.current = true;
      const svgEl = e.currentTarget;
      const pointerId = e.pointerId;
      try {
        svgEl.setPointerCapture(pointerId);
      } catch {}
      const cached = flatWordsCacheRef.current.get(pg);
      const startDrag = (words: FlatPdfWord[]) => {
        // Bail cleanly if the pointer was already released while word geometry loaded!
        if (!isOverlayDraggingRef.current || !words.length) return;
        const idx = findNearestWordIdx(words, pt[0], pt[1]);
        if (idx < 0) return;
        const { rects } = buildWordRangeRectsAndQuote(words, idx, idx);
        setLiveWordDrag({
          page: pg,
          tool: activeTool,
          words,
          anchorIdx: idx,
          focusIdx: idx,
          rects,
        });
      };
      if (cached) {
        startDrag(cached);
      } else {
        void getPageFlatWords(pg).then(startDrag);
      }
      return;
    }
    if (activeTool === "box") {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      setLiveBox({ page: pg, x0: pt[0], y0: pt[1], x1: pt[0], y1: pt[1] });
    } else if (activeTool === "ink") {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      setLiveStroke({ page: pg, points: [pt] });
    } else if (activeTool === "text") {
      e.preventDefault();
      setTextCalloutPrompt({ page: pg, x: pt[0], y: pt[1] });
      setCalloutDraft("");
    } else if (activeTool === "eraser") {
      e.preventDefault();
      // First check if user clicked a highlight/underline/box on this page -> erase it with Undo support!
      const pgNotes = highlightsByPage.get(pg) ?? [];
      const pad = 0.012;
      const hitNote = pgNotes.find((n) =>
        (n.anchor.rects ?? []).some(
          (r) =>
            pt[0] >= r.x - pad &&
            pt[0] <= r.x + r.w + pad &&
            pt[1] >= r.y - pad &&
            pt[1] <= r.y + r.h + pad,
        ),
      );
      if (hitNote) {
        void removeHighlight(hitNote.id);
        return;
      }
      const items = inkAnnotations[String(pg)] ?? [];
      const remaining = items.filter((it) => {
        if (it.type === "text" && it.x !== undefined && it.y !== undefined) {
          return Math.hypot(it.x - pt[0], it.y - pt[1]) > 0.08;
        }
        if (it.type === "ink" && it.points) {
          return !it.points.some(
            ([px, py]) => Math.hypot(px - pt[0], py - pt[1]) < 0.035,
          );
        }
        return true;
      });
      if (remaining.length !== items.length) persistInkPage(pg, remaining);
    }
  }

  function handleOverlayPointerMove(
    pg: number,
    e: React.PointerEvent<SVGSVGElement>,
  ) {
    if (
      (activeTool === "highlight" || activeTool === "underline") &&
      liveWordDrag &&
      liveWordDrag.page === pg
    ) {
      const pt = getNormCoords(e.currentTarget, e.clientX, e.clientY);
      if (!pt) return;
      const fi = findNearestWordIdx(liveWordDrag.words, pt[0], pt[1]);
      if (fi < 0 || fi === liveWordDrag.focusIdx) return;
      const { rects } = buildWordRangeRectsAndQuote(
        liveWordDrag.words,
        liveWordDrag.anchorIdx,
        fi,
      );
      setLiveWordDrag((prev) =>
        prev && prev.page === pg ? { ...prev, focusIdx: fi, rects } : prev,
      );
      return;
    }
    if (activeTool === "box" && liveBox && liveBox.page === pg) {
      const pt = getNormCoords(e.currentTarget, e.clientX, e.clientY);
      if (!pt) return;
      setLiveBox((prev) =>
        prev && prev.page === pg ? { ...prev, x1: pt[0], y1: pt[1] } : prev,
      );
      return;
    }
    if (activeTool !== "ink" || !liveStroke || liveStroke.page !== pg) return;
    const pt = getNormCoords(e.currentTarget, e.clientX, e.clientY);
    if (!pt) return;
    setLiveStroke((prev) =>
      prev && prev.page === pg ? { ...prev, points: [...prev.points, pt] } : prev,
    );
  }

  function handleOverlayPointerUp(pg: number) {
    isOverlayDraggingRef.current = false;
    if (liveWordDrag && liveWordDrag.page === pg) {
      const snap = liveWordDrag;
      setLiveWordDrag(null);
      const { rects, quote } = buildWordRangeRectsAndQuote(
        snap.words,
        snap.anchorIdx,
        snap.focusIdx,
      );
      if (rects.length > 0 && quote.length >= 1) {
        const sw =
          STUDIO_SWATCHES.find((s) => s.name === activeColor) ?? STUDIO_SWATCHES[0];
        void saveHighlight(
          sw.hex,
          "",
          { text: quote, rects, page: pg },
          { underline: snap.tool === "underline" },
        );
      }
      return;
    }
    if (activeTool === "box" && liveBox && liveBox.page === pg) {
      const lx = Math.min(liveBox.x0, liveBox.x1);
      const rx = Math.max(liveBox.x0, liveBox.x1);
      const top = Math.min(liveBox.y0, liveBox.y1);
      const bot = Math.max(liveBox.y0, liveBox.y1);
      setLiveBox(null);
      if (rx - lx >= 0.012 && bot - top >= 0.008) {
        const sw =
          STUDIO_SWATCHES.find((s) => s.name === activeColor) ??
          STUDIO_SWATCHES[0];
        const rect: NoteRect = {
          x: Number(lx.toFixed(4)),
          y: Number(top.toFixed(4)),
          w: Number((rx - lx).toFixed(4)),
          h: Number((bot - top).toFixed(4)),
        };
        void (async () => {
          let quote = "";
          const boxH = Math.max(0.001, bot - top);
          if (studioModel) {
            try {
              const sents = await studioModel.getPageSentences(pg);
              const words: string[] = [];
              for (const s of sents) {
                for (let i = 0; i < s.words.length; i++) {
                  const wr = s.wordRects[i];
                  if (!wr) continue;
                  const cx = (wr[0] + wr[2]) * 0.5;
                  const cy = (wr[1] + wr[3]) * 0.5;
                  const centerIn =
                    cx >= lx - 0.004 &&
                    cx <= rx + 0.004 &&
                    cy >= top - 0.004 &&
                    cy <= bot + 0.004;
                  const overlapX = Math.min(wr[2], rx) - Math.max(wr[0], lx);
                  const overlapY = Math.min(wr[3], bot) - Math.max(wr[1], top);
                  const wh = Math.max(0.001, wr[3] - wr[1]);
                  const overlapIn =
                    overlapX > 0 && overlapY > Math.min(wh, boxH) * 0.35;
                  if (centerIn || overlapIn) {
                    words.push(s.words[i]);
                  }
                }
              }
              quote = words.join(" ").replace(/\s+/g, " ").trim();
            } catch {}
          }
          if (!quote && pdfDocRef.current) {
            try {
              const p = await pdfDocRef.current.getPage(pg);
              const vp = p.getViewport({ scale: 1 });
              const pw = Math.max(1, vp.width);
              const ph = Math.max(1, vp.height);
              const tc = await p.getTextContent();
              const hits: Array<{ x: number; y: number; str: string }> = [];
              for (const raw of tc.items as Array<{
                str?: string;
                transform?: number[];
                width?: number;
                height?: number;
              }>) {
                const str = (raw.str ?? "").trim();
                if (!str || !raw.transform) continue;
                const x0 = raw.transform[4] / pw;
                const w = (raw.width ?? 0) / pw;
                const h = Math.max(0.008, (Math.abs(raw.height ?? 0) || Math.abs(raw.transform[3] ?? 10)) / ph);
                const yBot = 1 - raw.transform[5] / ph;
                const yTop = yBot - h;
                const x1 = x0 + Math.max(w, 0.002);
                const overlapX = Math.min(x1, rx) - Math.max(x0, lx);
                const overlapY = Math.min(yBot, bot) - Math.max(yTop, top);
                if (overlapX > 0 && overlapY > Math.min(h, boxH) * 0.35) {
                  hits.push({ x: x0, y: yTop, str });
                }
              }
              hits.sort((a, b) => (Math.abs(a.y - b.y) > 0.01 ? a.y - b.y : a.x - b.x));
              quote = hits.map((h) => h.str).join(" ").replace(/\s+/g, " ").trim();
            } catch {}
          }
          await saveHighlight(
            sw.hex,
            "",
            { text: quote, rects: [rect], page: pg },
            { box: true },
          );
        })();
      }
      return;
    }
    if (
      activeTool === "ink" &&
      liveStroke &&
      liveStroke.page === pg &&
      liveStroke.points.length >= 2
    ) {
      const existing = inkAnnotations[String(pg)] ?? [];
      persistInkPage(pg, [
        ...existing,
        {
          id: `ink_${Date.now().toString(36)}`,
          type: "ink",
          color: activeColor,
          points: liveStroke.points,
          width: 2.6,
          created_at_ms: Date.now(),
        },
      ]);
    }
    setLiveStroke(null);
  }

  async function handleExportAnnotatedPdf() {
    if (exportingPdf) return;
    setExportingPdf(true);
    setSavedToast("Burning annotations into PDF…");
    try {
      await exportAnnotatedPdf({
        pdfUrl: url,
        bookTitle,
        notes,
        inkAnnotations,
      });
      setSavedToast("Downloaded Annotated PDF ✓");
    } catch (err) {
      console.error("[pdf] export annotated failed", err);
      setSavedToast("Export failed — try again");
    } finally {
      setExportingPdf(false);
      setTimeout(() => setSavedToast(null), 2200);
    }
  }

  async function runBookSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!studioModel || !searchQuery.trim()) return;
    setSearching(true);
    try {
      const flatChaps = (outline ?? [])
        .filter((o) => typeof o.page === "number")
        .map((o) => ({ title: o.title, page: o.page! }));
      const hits = await studioModel.searchDocument(searchQuery, flatChaps);
      setSearchResults(hits);
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  function commitPageInput() {
    const n = Number(pageInput);
    if (Number.isFinite(n) && n >= 1) jumpTo(n, { recordHistory: true });
    else setPageInput(String(page));
  }

  // Natural PDF dimensions:
  // - On phones/narrow screens (<680px), 100% = exact Fit Width so EVERY +/- tap & pinch zooms smoothly with zero dead zone!
  // - On desktop (>=680px), matches Chapter Reader Studio's natural paperback & textbook point scaling (wPt * 1.18 * scale).
  const isNarrowStage = compact || containerWidth < 680;
  const renderWidth = useMemo(() => {
    if (zoomMode === "fit-width") {
      return Math.max(260, Math.min(1040, containerWidth));
    }
    if (zoomMode === "fit-page") {
      const availH = Math.max(320, viewportHeight - (compact ? 110 : 175));
      return Math.max(
        260,
        Math.min(containerWidth, Math.round(availH / Math.max(0.4, pageAspectRatio))),
      );
    }
    if (isNarrowStage) {
      return Math.max(240, Math.min(1800, Math.round(containerWidth * scale)));
    }
    const basePtW = naturalPagePt?.w ?? 520;
    const naturalPx = Math.round(basePtW * 1.18 * scale);
    return Math.max(260, Math.min(1800, naturalPx));
  }, [
    zoomMode,
    containerWidth,
    viewportHeight,
    compact,
    isNarrowStage,
    pageAspectRatio,
    naturalPagePt,
    scale,
  ]);

  const placeholderHeight = Math.round(renderWidth * pageAspectRatio);

  // Restore exact anchored page & vertical fraction synchronously whenever zoom or viewport width resizes!
  useLayoutEffect(() => {
    if (viewMode !== "scroll" || !numPages) return;
    const prev = prevRenderSizeRef.current;
    const sizeChanged =
      prev.w > 0 && (prev.w !== renderWidth || prev.h !== placeholderHeight);
    prevRenderSizeRef.current = { w: renderWidth, h: placeholderHeight };

    const anchor =
      zoomAnchorRef.current ??
      (sizeChanged && (initialScrolledRef.current || pageRef.current === 1)
        ? { page: pageRef.current, relY: 0 }
        : null);
    if (!anchor) return;
    zoomAnchorRef.current = null;

    programmaticScrollUntilRef.current = Date.now() + 1200;
    const restore = () => {
      const slot = pageSlotRefs.current.get(anchor.page);
      if (!slot) return;
      const topOffset = compact ? 16 : isFullscreen ? 64 : 112;
      const targetY =
        slot.getBoundingClientRect().top +
        window.scrollY +
        anchor.relY * slot.offsetHeight -
        topOffset;
      window.scrollTo({ top: Math.max(0, targetY), behavior: "auto" });
    };
    restore();
    const raf = window.requestAnimationFrame(restore);
    return () => window.cancelAnimationFrame(raf);
  }, [renderWidth, placeholderHeight, viewMode, numPages, compact, isFullscreen]);

  const swatchHexFor = (name: SwatchName) =>
    STUDIO_SWATCHES.find((s) => s.name === name)?.hex ?? "#E8C766";

  // Virtualized page window in scroll mode
  const renderedPagesSet = useMemo(() => {
    const s = new Set<number>();
    if (!numPages) return s;
    if (viewMode === "single") {
      s.add(page);
      return s;
    }
    const low = Math.max(1, page - 2);
    const high = Math.min(numPages, page + 3);
    for (let p = low; p <= high; p++) s.add(p);
    if (activeSpokenPage && activeSpokenPage >= 1 && activeSpokenPage <= numPages) {
      s.add(activeSpokenPage);
    }
    return s;
  }, [numPages, page, viewMode, activeSpokenPage]);

  const pageNumbers = useMemo(() => {
    if (!numPages) return [page];
    if (viewMode === "single") return [page];
    return Array.from({ length: numPages }, (_, i) => i + 1);
  }, [numPages, page, viewMode]);

  return (
    <div
      ref={containerRef}
      onMouseUp={handleMouseUpAutoMarkup}
      className="relative flex w-full flex-col"
      style={
        isFullscreen
          ? {
              background: "rgb(var(--c-parchment-100))",
              height: "100vh",
              overflowY: "auto",
            }
          : undefined
      }
    >
      {/* Isolated high-frequency Follow controller (prevents full PDFReader re-renders on every word tick!) */}
      {!compact && (
        <StudioFollowWatcher
          userDetachedFollow={userDetachedFollow}
          onScrollTo={scrollSpokenIntoView}
        />
      )}

      {/* Persistent Document Toolbar (hidden cleanly in Zen Focus Mode for maximum book space!) */}
      {!zenMode && (
      <div
        className={
          "z-20 border-b ml-hairline bg-surface/95 px-3 py-1.5 backdrop-blur-md " +
          (compact
            ? "relative"
            : isFullscreen
              ? "sticky top-0"
              : "sticky top-12")
        }
      >
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-2">
          {/* Left: Docked Study Sidebar Toggle, Jump History, Page Input, Bookmark, Notes, Find */}
          <div className="flex flex-wrap items-center gap-1">
            {!compact && (
              <button
                type="button"
                onClick={() => openDockTab("toc")}
                className={
                  "inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors " +
                  (dockOpen && dockTab === "toc"
                    ? "border-transparent bg-oxblood-600 text-white"
                    : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100 hover:text-ink-900")
                }
                title="Toggle Side-by-Side Study Contents (Ctrl+B)"
              >
                <PanelLeft size={14} />
                <span className="hidden sm:inline">Contents</span>
              </button>
            )}

            {/* Jump History Back / Forward (Chapter Reader Studio Alt+← / Alt+→) */}
            {!compact && (
              <div className="hidden items-center rounded-xl border ml-hairline bg-parchment-50 p-0.5 md:flex">
                <button
                  type="button"
                  onClick={jumpBack}
                  disabled={historyBack.length === 0}
                  className="rounded-lg p-1 text-ink-700 hover:bg-surface disabled:opacity-30"
                  title="Jump Back (Alt+←)"
                  aria-label="Jump Back"
                >
                  <HistoryBackIcon size={13} />
                </button>
                <button
                  type="button"
                  onClick={jumpForward}
                  disabled={historyFwd.length === 0}
                  className="rounded-lg p-1 text-ink-700 hover:bg-surface disabled:opacity-30"
                  title="Jump Forward (Alt+→)"
                  aria-label="Jump Forward"
                >
                  <HistoryFwdIcon size={13} />
                </button>
              </div>
            )}

            {/* Page Navigation */}
            <div className="flex items-center rounded-xl border ml-hairline bg-parchment-50 p-0.5">
              <button
                type="button"
                onClick={() => go(-1)}
                disabled={page <= 1}
                className="rounded-lg p-1 text-ink-700 hover:bg-surface disabled:opacity-35"
                aria-label="Previous page"
              >
                <ChevronLeft size={15} />
              </button>
              <div className="flex items-center gap-1 px-1 font-mono text-xs text-ink-700">
                <input
                  type="text"
                  value={pageInput}
                  onChange={(e) =>
                    setPageInput(e.target.value.replace(/[^\d]/g, ""))
                  }
                  onBlur={commitPageInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  }}
                  className="w-10 rounded-md border ml-hairline bg-surface px-1 py-0.5 text-center font-mono text-xs font-semibold text-ink-900 focus:border-oxblood-600 focus:outline-none"
                  aria-label="Go to page"
                />
                <span className="text-ink-400">/</span>
                <span className="text-ink-600">{numPages ?? "…"}</span>
              </div>
              <button
                type="button"
                onClick={() => go(1)}
                disabled={!numPages || page >= numPages}
                className="rounded-lg p-1 text-ink-700 hover:bg-surface disabled:opacity-35"
                aria-label="Next page"
              >
                <ChevronRight size={15} />
              </button>
            </div>

            {!isGuest && (
              <button
                type="button"
                onClick={toggleBookmark}
                className={
                  "inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors " +
                  (isPageBookmarked
                    ? "border-oxblood-600/40 bg-oxblood-50 text-oxblood-700"
                    : "ml-hairline bg-parchment-50 text-ink-600 hover:bg-parchment-100")
                }
                title="Bookmark this page (Ctrl+D)"
                aria-label="Bookmark page"
              >
                <Bookmark
                  size={14}
                  fill={isPageBookmarked ? "currentColor" : "none"}
                />
              </button>
            )}

            {!compact && !isGuest && (
              <button
                type="button"
                onClick={() => openDockTab("notes")}
                className={
                  "inline-flex h-8 items-center gap-1 rounded-xl border px-2 text-xs font-medium transition-colors " +
                  (dockOpen && dockTab === "notes"
                    ? "border-transparent bg-oxblood-600 text-white"
                    : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                }
                title="Inline Page Notes, Highlights & Bookmarks"
              >
                <NotebookPen size={13} />
                {notes.length > 0 && (
                  <span className="font-mono text-[0.65rem]">{notes.length}</span>
                )}
              </button>
            )}

            {!compact && (
              <button
                type="button"
                onClick={() => openDockTab("search")}
                className={
                  "inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors " +
                  (dockOpen && dockTab === "search"
                    ? "border-transparent bg-oxblood-600 text-white"
                    : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                }
                title="Find inside book (Ctrl+F)"
                aria-label="Find inside book"
              >
                <Search size={14} />
              </button>
            )}

            {onVoiceTogglePlay && (
              <div className="ml-1 inline-flex items-center gap-0.5 rounded-full border border-oxblood-600/30 bg-parchment-50 px-1 py-0.5">
                {onVoiceNudgeBackward && (
                  <button
                    type="button"
                    onClick={onVoiceNudgeBackward}
                    className="rounded-full p-1 text-ink-700 hover:bg-oxblood-50 hover:text-oxblood-700"
                    aria-label="Rewind"
                  >
                    <Rewind size={12} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onVoiceTogglePlay}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-oxblood-600 text-white hover:bg-oxblood-700"
                  aria-label={voicePlaying ? "Pause narration" : "Play narration"}
                >
                  {voicePlaying ? (
                    <Pause size={11} fill="currentColor" />
                  ) : (
                    <Play size={11} fill="currentColor" />
                  )}
                </button>
                {onVoiceNudgeForward && (
                  <button
                    type="button"
                    onClick={onVoiceNudgeForward}
                    className="rounded-full p-1 text-ink-700 hover:bg-oxblood-50 hover:text-oxblood-700"
                    aria-label="Forward"
                  >
                    <FastForward size={12} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right: Liquid / Scroll / Page Mode, Markup, Zoom Dropdown, Shortcuts, Fullscreen */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="inline-flex items-center rounded-xl border ml-hairline bg-parchment-50 p-0.5 text-xs"
              role="group"
              aria-label="Reading layout"
            >
              {!compact && (
                <button
                  type="button"
                  onClick={() => switchViewMode("liquid")}
                  className={
                    "inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors " +
                    (viewMode === "liquid"
                      ? "bg-oxblood-600 text-white shadow-sm"
                      : "text-ink-600 hover:text-ink-900")
                  }
                  title="Liquid Mode — Reflowable crisp text with 1-tap highlighting (ideal for phone)"
                >
                  <Wand2 size={12} />
                  <span>Liquid</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => switchViewMode("scroll")}
                className={
                  "inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition-colors " +
                  (viewMode === "scroll"
                    ? "bg-surface text-ink-900 shadow-sm"
                    : "text-ink-500 hover:text-ink-800")
                }
                title="Original PDF continuous vertical scroll"
              >
                <ScrollText size={13} />
                {!compact && (
                  <span className="sm:hidden">PDF</span>
                )}
                {!compact && <span className="hidden sm:inline">Scroll</span>}
              </button>
              <button
                type="button"
                onClick={() => switchViewMode("single")}
                className={
                  "hidden items-center gap-1 rounded-lg px-2 py-1 font-medium transition-colors sm:inline-flex " +
                  (viewMode === "single"
                    ? "bg-surface text-ink-900 shadow-sm"
                    : "text-ink-500 hover:text-ink-800")
                }
                title="Original PDF single page focus view"
              >
                <FileText size={13} />
                {!compact && <span className="hidden md:inline">Page</span>}
              </button>
            </div>

            {!isGuest && viewMode !== "liquid" && (
              <button
                type="button"
                onClick={() => {
                  setShowMarkupBar((v) => {
                    if (v) setActiveTool("read");
                    return !v;
                  });
                }}
                className={
                  "inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors " +
                  (showMarkupBar || activeTool !== "read"
                    ? "border-oxblood-600/40 bg-oxblood-50 text-oxblood-700"
                    : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                }
                title="Highlight, Underline, Pen Ink & Annotated PDF Export"
              >
                <Highlighter size={13} />
                {!compact && <span className="hidden sm:inline">Markup</span>}
              </button>
            )}

            {/* Zoom Cluster (shown in Original PDF modes; Liquid Mode uses A-/A+ text sizing!) */}
            {viewMode !== "liquid" && (
            <div className="flex items-center rounded-xl border ml-hairline bg-parchment-50 p-0.5">
              <button
                type="button"
                onClick={() => stepZoom(-1)}
                className="rounded-lg p-1 text-ink-700 hover:bg-surface"
                aria-label="Zoom out"
                title="Zoom out (Ctrl+-)"
              >
                <ZoomOut size={14} />
              </button>
              <select
                aria-label="Zoom level"
                value={
                  zoomMode === "fit-width"
                    ? "fit-width"
                    : zoomMode === "fit-page"
                      ? "fit-page"
                      : ZOOM_PRESETS.some((z) => Math.abs(z - scale) < 0.02)
                        ? String(
                            ZOOM_PRESETS.find((z) => Math.abs(z - scale) < 0.02),
                          )
                        : "custom"
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "fit-width" || val === "fit-page") {
                    applyZoomMode(val);
                  } else {
                    const v = Number(val);
                    if (Number.isFinite(v)) applyZoomPercent(v);
                  }
                }}
                className="bg-transparent px-1 font-mono text-[0.7rem] font-semibold text-ink-800 focus:outline-none"
              >
                {zoomMode === "percent" &&
                  !ZOOM_PRESETS.some((z) => Math.abs(z - scale) < 0.02) && (
                    <option value="custom">{Math.round(scale * 100)}%</option>
                  )}
                {ZOOM_PRESETS.map((z) => (
                  <option key={z} value={String(z)}>
                    {Math.round(z * 100)}%
                  </option>
                ))}
                <option value="fit-width">Fit width</option>
                <option value="fit-page">Fit page</option>
              </select>
              <button
                type="button"
                onClick={() => stepZoom(1)}
                className="rounded-lg p-1 text-ink-700 hover:bg-surface"
                aria-label="Zoom in"
                title="Zoom in (Ctrl++)"
              >
                <ZoomIn size={14} />
              </button>
            </div>
            )}

            {!compact && (
              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                className="hidden h-8 w-8 items-center justify-center rounded-xl border ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100 md:inline-flex"
                aria-label="Keyboard shortcuts"
                title="Keyboard Shortcuts (?)"
              >
                <Keyboard size={14} />
              </button>
            )}

            {!compact && (
              <button
                type="button"
                onClick={toggleFullscreen}
                className="hidden h-8 w-8 items-center justify-center rounded-xl border ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100 sm:inline-flex"
                aria-label="Toggle fullscreen"
                title="Fullscreen"
              >
                {isFullscreen ? <Minimize size={14} /> : <Maximize size={14} />}
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Markup Strip */}
        {showMarkupBar && !isGuest && (
          <div className="mx-auto mt-2 flex max-w-[1520px] flex-wrap items-center justify-between gap-2 rounded-xl border ml-hairline bg-parchment-50 px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "read", label: "Read (V)", icon: MousePointer },
                  { id: "highlight", label: "Highlight (H)", icon: Highlighter },
                  { id: "underline", label: "Underline (U)", icon: UnderlineIcon },
                  { id: "box", label: "Box (B)", icon: Square },
                  { id: "ink", label: "Pen (P)", icon: Pencil },
                  { id: "text", label: "Callout (T)", icon: Type },
                  { id: "eraser", label: "Erase (E)", icon: Eraser },
                ] as const
              ).map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setActiveTool(tool.id)}
                    className={
                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors " +
                      (activeTool === tool.id
                        ? "bg-oxblood-600 text-white"
                        : "text-ink-700 hover:bg-parchment-200/70")
                    }
                  >
                    <Icon size={12} />
                    {tool.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                {STUDIO_SWATCHES.map((sw) => (
                  <button
                    key={sw.name}
                    type="button"
                    onClick={() => setActiveColor(sw.name)}
                    aria-label={sw.label}
                    title={sw.label}
                    className={
                      "h-5 w-5 rounded-full border border-ink-900/20 transition-transform " +
                      (activeColor === sw.name
                        ? "scale-110 ring-2 ring-oxblood-600 ring-offset-1"
                        : "")
                    }
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void applyUndoRedo("undo")}
                  disabled={undoStack.length === 0}
                  title="Undo last highlight, edit, delete, join, or ink (Ctrl+Z)"
                  className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink-700 hover:bg-parchment-100 disabled:opacity-40"
                >
                  <Undo2 size={12} />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => void applyUndoRedo("redo")}
                  disabled={redoStack.length === 0}
                  title="Redo last undone change (Ctrl+Y)"
                  className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink-700 hover:bg-parchment-100 disabled:opacity-40"
                >
                  <Redo2 size={12} />
                  Redo
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleExportAnnotatedPdf()}
                disabled={exportingPdf}
                className="inline-flex items-center gap-1 rounded-lg border border-forest-600/30 bg-forest-50 px-2.5 py-1 text-xs font-semibold text-forest-700 hover:bg-forest-100/70"
              >
                {exportingPdf ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Download size={12} />
                )}
                Save Annotated PDF
              </button>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Slim reading progress bar */}
      {numPages && (
        <div className="h-[2px] w-full bg-parchment-200">
          <div
            className="h-full bg-oxblood-600 transition-all duration-300"
            style={{
              width: `${((page - 1) / Math.max(1, numPages - 1)) * 100}%`,
            }}
          />
        </div>
      )}

      {/* =====================================================================
          TRUE CHAPTER READER STUDIO SIDE-BY-SIDE FLEX WORKSPACE
          ZERO BLUR! ZERO DIMMING BACKDROP! SIDEBAR SITS BESIDE THE SHARP BOOK!
          ===================================================================== */}
      <div className="relative flex w-full items-start">
        {/* Docked Left Study Sidebar (Contents · Notes & Bookmarks · Find) */}
        {!compact && dockOpen && (
          <aside
            aria-label="Study Sidebar"
            className={
              "fixed left-0 z-30 flex w-[336px] max-w-[90vw] shrink-0 flex-col border-r ml-hairline bg-surface shadow-paper-lg lg:sticky lg:z-10 lg:shadow-none " +
              (zenMode || isFullscreen
                ? dockMinimized
                  ? "bottom-0 top-0 lg:top-0 lg:h-screen"
                  : "bottom-[80px] top-0 lg:top-0 lg:h-[calc(100vh-80px)]"
                : dockMinimized
                  ? "bottom-0 top-[90px] lg:top-[90px] lg:h-[calc(100vh-90px)]"
                  : "bottom-[82px] top-[90px] lg:top-[90px] lg:h-[calc(100vh-172px)]")
            }
          >
            {/* Compact Sidebar Header + 3 Crisp Tabs */}
            <div className="border-b ml-hairline px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="grid flex-1 grid-cols-3 gap-1 rounded-xl bg-parchment-100 p-0.5 text-[0.72rem]">
                  <button
                    type="button"
                    onClick={() => setDockTab("toc")}
                    className={
                      "rounded-lg py-1 font-semibold transition-colors " +
                      (dockTab === "toc"
                        ? "bg-surface text-ink-900 shadow-sm"
                        : "text-ink-600 hover:text-ink-900")
                    }
                  >
                    Contents
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockTab("notes")}
                    className={
                      "rounded-lg py-1 font-semibold transition-colors " +
                      (dockTab === "notes"
                        ? "bg-surface text-ink-900 shadow-sm"
                        : "text-ink-600 hover:text-ink-900")
                    }
                  >
                    Notes ({notes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockTab("search")}
                    className={
                      "rounded-lg py-1 font-semibold transition-colors " +
                      (dockTab === "search"
                        ? "bg-surface text-ink-900 shadow-sm"
                        : "text-ink-600 hover:text-ink-900")
                    }
                  >
                    Find
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setDockOpen(false)}
                  className="shrink-0 rounded-lg p-1 text-ink-500 hover:bg-parchment-100 hover:text-ink-900"
                  title="Collapse Study Dock (Ctrl+B)"
                  aria-label="Close Study Dock"
                >
                  <XIcon size={15} />
                </button>
              </div>
              {isSmartToc && dockTab === "toc" && (
                <p className="mt-1 text-[0.62rem] font-medium text-oxblood-700">
                  Smart Auto-Detected Chapters
                </p>
              )}
            </div>

            {/* TAB 1: Contents & Chapter Mastery */}
            {dockTab === "toc" && (
              <TocDockPanel
                outline={outline}
                scanning={scanningSmartToc}
                studiedChapters={studiedChapters}
                onToggleStudied={toggleStudiedChapter}
                onMarkPrior={markPriorChaptersCompleted}
                onToggleCurrent={toggleCurrentChapterCompleted}
                currentPage={page}
                onJump={(p) => {
                  jumpTo(p, { recordHistory: true, explicitJump: true });
                  if (typeof window !== "undefined" && window.innerWidth < 1024) {
                    setDockOpen(false);
                  }
                }}
              />
            )}

            {/* TAB 2: Inline Page Notes, Bookmarks & Saved Highlights */}
            {dockTab === "notes" && (
              <div className="flex flex-1 flex-col overflow-hidden">
                {!isGuest && (
                  <form
                    onSubmit={saveInlineQuickNote}
                    className="border-b ml-hairline bg-parchment-50/70 p-3"
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[0.7rem] font-semibold text-oxblood-700">
                        Quick Note · Page {page}
                      </span>
                      <select
                        aria-label="Note category"
                        value={quickNoteType}
                        onChange={(e) =>
                          setQuickNoteType(e.target.value as NoteType)
                        }
                        className="rounded-lg border ml-hairline bg-surface px-1.5 py-0.5 text-[0.68rem] font-medium text-ink-700"
                      >
                        <option value="reflection">Reflection</option>
                        <option value="insight">Insight</option>
                        <option value="action">Action Item</option>
                        <option value="question">Question</option>
                      </select>
                    </div>
                    <textarea
                      rows={3}
                      value={quickNoteDraft}
                      onChange={(e) => setQuickNoteDraft(e.target.value)}
                      placeholder="Jot key takeaways or actions for this page…"
                      className="w-full rounded-xl border ml-hairline bg-surface px-2.5 py-2 text-xs text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
                    />
                    <div className="mt-2 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={toggleBookmark}
                        className="text-[0.7rem] font-medium text-ink-600 hover:text-oxblood-700"
                      >
                        {isPageBookmarked ? "★ Bookmarked" : "☆ Bookmark p." + page}
                      </button>
                      <button
                        type="submit"
                        disabled={savingQuickNote || !quickNoteDraft.trim()}
                        className="rounded-lg bg-oxblood-600 px-3 py-1 text-xs font-semibold text-white hover:bg-oxblood-700 disabled:opacity-40"
                      >
                        {savingQuickNote ? "Saving…" : "Save Note"}
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex-1 space-y-3 overflow-y-auto p-3">
                  {bookmarks.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-ink-500">
                        Bookmarks ({bookmarks.length})
                      </p>
                      <div className="space-y-1">
                        {bookmarks.map((bm) => (
                          <button
                            key={bm.page}
                            type="button"
                            onClick={() => {
                              jumpTo(bm.page, { recordHistory: true, explicitJump: true });
                              if (typeof window !== "undefined" && window.innerWidth < 1024) {
                                setDockOpen(false);
                              }
                            }}
                            className="flex w-full items-center justify-between rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-left text-xs text-ink-800 hover:bg-parchment-100"
                          >
                            <span className="truncate font-medium">
                              ★ {bm.title}
                            </span>
                            <span className="ml-2 shrink-0 font-mono text-[0.68rem] font-semibold text-oxblood-700">
                              p.{bm.page}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <p className="mb-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-ink-500">
                      Highlights & Notes ({notes.length})
                    </p>
                    {notes.length === 0 ? (
                      <p className="py-4 text-center text-xs text-ink-500">
                        Select any passage on a page to highlight or save a note.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {notes.slice(0, 60).map((n) => (
                          <div
                            key={n.id}
                            className="rounded-xl border ml-hairline bg-parchment-50 p-2.5 transition-colors hover:border-oxblood-600/40"
                          >
                            <div className="flex items-center justify-between gap-2 text-[0.65rem] font-semibold uppercase text-oxblood-700">
                              <button
                                type="button"
                                onClick={() => {
                                  if (n.anchor.page) {
                                    jumpTo(n.anchor.page, { recordHistory: true, explicitJump: true });
                                    if (typeof window !== "undefined" && window.innerWidth < 1024) {
                                      setDockOpen(false);
                                    }
                                  }
                                }}
                                className="flex items-center gap-1.5 text-left hover:underline"
                              >
                                <span>{n.box ? "Box" : n.underline ? "Underline" : n.type}</span>
                                {n.anchor.page && <span className="font-mono">· p.{n.anchor.page}</span>}
                              </button>
                              {!isGuest && (
                                <button
                                  type="button"
                                  onClick={() => void removeHighlight(n.id)}
                                  title="Delete this highlight or note"
                                  aria-label="Delete note"
                                  className="rounded-md p-1 text-ink-400 hover:bg-red-500/15 hover:text-red-600"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (n.anchor.page) {
                                  jumpTo(n.anchor.page, { recordHistory: true, explicitJump: true });
                                  if (typeof window !== "undefined" && window.innerWidth < 1024) {
                                    setDockOpen(false);
                                  }
                                }
                              }}
                              className="block w-full text-left"
                            >
                              {n.quote && (
                                <p className="mt-1 line-clamp-4 border-l-2 border-gold-400 pl-2 font-serif text-xs italic text-ink-700">
                                  “{n.quote}”
                                </p>
                              )}
                              {n.body && (
                                <p className="mt-1 line-clamp-3 text-xs text-ink-800">
                                  {n.body}
                                </p>
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: Full-Book Search */}
            {dockTab === "search" && (
              <div className="flex flex-1 flex-col overflow-hidden">
                <form
                  onSubmit={runBookSearch}
                  className="border-b ml-hairline p-3"
                >
                  <div className="flex gap-1.5">
                    <input
                      autoFocus
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search words, quotes, concepts…"
                      className="min-w-0 flex-1 rounded-xl border ml-hairline bg-parchment-50 px-3 py-1.5 text-xs text-ink-900 focus:border-oxblood-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={searching}
                      className="rounded-xl bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                    >
                      {searching ? "…" : "Find"}
                    </button>
                  </div>
                </form>
                <div className="flex-1 space-y-2 overflow-y-auto p-3">
                  {searchResults.length === 0 ? (
                    <p className="py-8 text-center text-xs text-ink-500">
                      {searching
                        ? "Scanning every page…"
                        : "Enter any phrase to search across the entire book."}
                    </p>
                  ) : (
                    searchResults.map((hit, idx) => (
                      <button
                        key={`${hit.page}-${idx}`}
                        type="button"
                        onClick={() => {
                          jumpTo(hit.page, { recordHistory: true, explicitJump: true });
                          if (typeof window !== "undefined" && window.innerWidth < 1024) {
                            setDockOpen(false);
                          }
                        }}
                        className="block w-full rounded-xl border ml-hairline bg-parchment-50 p-2.5 text-left transition-colors hover:border-oxblood-600/40 hover:bg-parchment-100"
                      >
                        <div className="flex items-center justify-between text-[0.68rem] font-semibold text-oxblood-700">
                          <span className="truncate">{hit.chapter}</span>
                          <span>
                            p.{hit.page} ({hit.count})
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-snug text-ink-700">
                          {hit.snippet}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Calm Recessed Reading Stage — Liquid Mode OR Original PDF! */}
        <div
          ref={stageRef}
          onPointerDown={() => {
            isPointerSelectingRef.current = true;
          }}
          className={
            "relative min-h-[calc(100vh-140px)] min-w-0 flex-1 " +
            (viewMode === "liquid"
              ? "overflow-x-hidden"
              : "overflow-x-auto bg-parchment-100/75 px-2.5 py-4 sm:px-5")
          }
          style={{ touchAction: activeTool === "ink" ? "none" : "auto" }}
        >
          {/* Smart Voice/Chapter Alignment Pill (when user jumps/scrolls away while voice is active or paused) */}
          {!compact &&
            ((explicitJumpBanner && voicePlaying) ||
              (voicePaused && activeSpokenPage && activeSpokenPage !== page)) && (
              <div className="sticky top-2 z-30 mx-auto mb-2 flex w-fit max-w-[94vw] flex-wrap items-center justify-center gap-2 rounded-full border border-oxblood-600/30 bg-surface/95 px-3 py-1.5 text-xs shadow-paper-lg backdrop-blur-md">
                <span className="font-medium text-ink-700">
                  {voicePlaying
                    ? `Listening on p.${activeSpokenPage ?? explicitJumpBanner?.fromVoicePage}`
                    : `Voice paused on p.${activeSpokenPage}`}
                </span>
                {onPlayFromPage && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetPg = pageRef.current;
                      setExplicitJumpBanner(null);
                      onSyncVoiceToPage?.(targetPg, { clearPaused: true });
                      onPlayFromPage(targetPg);
                    }}
                    className="rounded-full bg-oxblood-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                  >
                    Start here (p.{page})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const vPg = activeSpokenPage ?? explicitJumpBanner?.fromVoicePage;
                    setExplicitJumpBanner(null);
                    if (vPg) {
                      onUserDetachFollow?.(false);
                      jumpTo(vPg, { smooth: true, explicitJump: false });
                    }
                  }}
                  className="rounded-full border ml-hairline bg-parchment-50 px-2.5 py-0.5 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                >
                  Back to p.{activeSpokenPage ?? explicitJumpBanner?.fromVoicePage}
                </button>
              </div>
            )}

          {/* Liquid Mode Editorial Reflow Reader */}
          {viewMode === "liquid" && numPages && (
            <LiquidReader
              studioModel={studioModel}
              numPages={numPages}
              currentPage={page}
              jumpSignal={liquidJumpSignal}
              locateSignal={liquidLocateSignal}
              onVisiblePageChange={(pg) => {
                setPage(pg);
                persistProgressRef.current(pg);
              }}
              onSwitchToPdf={(pg) => switchViewMode("scroll", pg)}
              notes={notes}
              isGuest={isGuest}
              brushColorHex={swatchHexFor(activeColor)}
              onSaveHighlight={saveHighlight}
              onOpenNoteComposer={(snap) => setComposer(snap)}
              onUpdateHighlight={recolorOrRestyleHighlight}
              onJoinHighlights={joinTwoHighlights}
              onRemoveHighlight={removeHighlight}
              onUndo={() => void applyUndoRedo("undo")}
              onRedo={() => void applyUndoRedo("redo")}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onPlayFromPage={onPlayFromPage}
              onSeekToSentence={onSeekToSentence}
              onAskBookPassage={onAskBookPassage}
              userDetachedFollow={userDetachedFollow}
              onUserDetachFollow={onUserDetachFollow}
              dockMinimized={dockMinimized}
              zenMode={zenMode}
              paperTint={paperTint}
              onPaperTintChange={onPaperTintChange}
              onToast={(msg) => {
                setSavedToast(msg);
                setTimeout(() => setSavedToast(null), 1600);
              }}
            />
          )}

          {/* Single-Page Mode Subtle Margin Arrows */}
          {viewMode === "single" && numPages && !compact && (
            <>
              <button
                type="button"
                onClick={() => go(-1)}
                disabled={page <= 1}
                aria-label="Previous page"
                className="fixed left-4 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border ml-hairline bg-surface/90 text-ink-700 shadow-paper transition-all hover:scale-105 hover:bg-surface hover:text-ink-900 disabled:pointer-events-none disabled:opacity-0 xl:flex"
                style={{ left: dockOpen ? "352px" : "16px" }}
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                disabled={page >= numPages}
                aria-label="Next page"
                className="fixed right-4 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border ml-hairline bg-surface/90 text-ink-700 shadow-paper transition-all hover:scale-105 hover:bg-surface hover:text-ink-900 disabled:pointer-events-none disabled:opacity-0 xl:flex"
              >
                <ChevronRight size={20} />
              </button>
            </>
          )}

          {/* Keep Document mounted in Liquid Mode (with zero Pages rendered!) so StudioPdfModel stays loaded & shared! */}
          <div
            ref={pdfStackRef}
            className={
              viewMode === "liquid"
                ? "sr-only"
                : "mx-auto flex w-max min-w-full flex-col items-center"
            }
          >
            <Document
              key={url}
              file={url}
              onLoadSuccess={(info) => {
                void handleLoadSuccess(
                  info as unknown as Parameters<typeof handleLoadSuccess>[0],
                );
              }}
              onLoadError={(err) => {
                const msg = err instanceof Error ? err.message : String(err);
                console.error("[pdf] load error", err);
                setLoadError(msg);
              }}
              loading={
                <div className="flex flex-col items-center gap-3 py-24 text-ink-500">
                  <Loader2 size={24} className="animate-spin text-oxblood-600" />
                  <p className="text-xs font-medium">Opening document…</p>
                </div>
              }
              error={
                <div className="ml-card mx-auto my-12 max-w-md space-y-3 p-6 text-center">
                  <p className="text-base font-semibold text-oxblood-700">
                    Could not load this PDF
                  </p>
                  <p className="text-xs text-ink-600">
                    {loadError ?? "Network hiccup or expired session while fetching the document."}
                  </p>
                  {onRetryLoad && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setLoadError(null);
                          onRetryLoad();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-oxblood-600 px-4 py-2 text-xs font-semibold text-white hover:bg-oxblood-700"
                      >
                        <RefreshCw size={13} />
                        Retry Loading PDF
                      </button>
                    </div>
                  )}
                </div>
              }
              className="flex flex-col items-center gap-5"
            >
              {viewMode !== "liquid" && pageNumbers.map((pg) => {
                const shouldRender = renderedPagesSet.has(pg);
                const pgHighlights = highlightsByPage.get(pg) ?? [];
                const pgInk = inkAnnotations[String(pg)] ?? [];

                return (
                  <div
                    key={pg}
                    data-page-num={pg}
                    ref={(el) => {
                      if (el) pageSlotRefs.current.set(pg, el);
                      else pageSlotRefs.current.delete(pg);
                    }}
                    onDoubleClick={(e) => handlePageDoubleClick(pg, e)}
                    className="relative scroll-mt-28 overflow-hidden rounded-lg bg-white shadow-[0_2px_12px_rgba(15,23,42,0.08),0_1px_3px_rgba(15,23,42,0.05)] ring-1 ring-ink-900/5"
                    style={{
                      width: renderWidth,
                      minHeight: shouldRender
                        ? Math.round(placeholderHeight * 0.96)
                        : placeholderHeight,
                    }}
                  >
                    {shouldRender ? (
                      <>
                        <Page
                          pageNumber={pg}
                          width={renderWidth}
                          renderTextLayer
                          renderAnnotationLayer
                          onRenderSuccess={() => {
                            const pending = pendingSingleScrollRef.current;
                            if (pending && pending.page === pg) {
                              pendingSingleScrollRef.current = null;
                              requestAnimationFrame(() => {
                                scrollSlotToRelY(
                                  pg,
                                  pending.relY,
                                  pending.forceCenter,
                                  true,
                                );
                              });
                            }
                          }}
                        />

                        {/* Isolated Per-Page Word-by-Word Karaoke Overlay (only THIS page re-renders on word tick!) */}
                        {!compact && <PageKaraokeOverlay page={pg} />}

                        {/* Saved Highlights & Underlines */}
                        {pgHighlights.length > 0 && (
                          <div className="pointer-events-none absolute inset-0 z-[5]">
                            {pgHighlights.map((n) =>
                              (n.anchor.rects ?? []).map((r, i) => {
                                const noteHex = normalizeHighlightHex(n.color);
                                return (
                                <span
                                  key={`${n.id}-${i}`}
                                  onClick={(e) => handleHighlightClick(pg, n, e)}
                                  className="pointer-events-auto absolute cursor-pointer studio-hl-mark"
                                  style={
                                    n.box
                                      ? {
                                          left: `${r.x * 100}%`,
                                          top: `${r.y * 100}%`,
                                          width: `${r.w * 100}%`,
                                          height: `${r.h * 100}%`,
                                          backgroundColor: `${noteHex}38`,
                                          border: `2px solid ${noteHex}`,
                                          borderRadius: "6px",
                                        }
                                      : n.underline
                                        ? {
                                            left: `${r.x * 100}%`,
                                            top: `${(r.y + r.h) * 100 - 0.3}%`,
                                            width: `${r.w * 100}%`,
                                            height: "3px",
                                            backgroundColor: noteHex,
                                            opacity: 0.92,
                                          }
                                        : {
                                            left: `${r.x * 100}%`,
                                            top: `${r.y * 100}%`,
                                            width: `${r.w * 100}%`,
                                            height: `${r.h * 100}%`,
                                            backgroundColor: noteHex,
                                            opacity: 0.36,
                                          }
                                  }
                                />
                                );
                              }),
                            )}
                          </div>
                        )}

                        {/* Exact Word-Drag Highlight, Pen Ink, Box Highlight & Eraser SVG Layer */}
                        {(pgInk.length > 0 ||
                          liveStroke?.page === pg ||
                          liveBox?.page === pg ||
                          liveWordDrag?.page === pg ||
                          activeTool === "highlight" ||
                          activeTool === "underline" ||
                          activeTool === "box" ||
                          activeTool === "ink" ||
                          activeTool === "text" ||
                          activeTool === "eraser") && (
                          <svg
                            viewBox="0 0 1000 1000"
                            preserveAspectRatio="none"
                            onPointerDown={(e) => handleOverlayPointerDown(pg, e)}
                            onPointerMove={(e) => handleOverlayPointerMove(pg, e)}
                            onPointerUp={() => handleOverlayPointerUp(pg)}
                            onPointerCancel={() => {
                              isOverlayDraggingRef.current = false;
                              setLiveWordDrag(null);
                              setLiveBox(null);
                              setLiveStroke(null);
                            }}
                            style={{
                              touchAction:
                                activeTool === "highlight" ||
                                activeTool === "underline" ||
                                activeTool === "box" ||
                                activeTool === "ink"
                                  ? "none"
                                  : undefined,
                            }}
                            className={
                              "absolute inset-0 z-[6] h-full w-full " +
                              (activeTool === "highlight" || activeTool === "underline"
                                ? "pointer-events-auto cursor-text"
                                : activeTool === "box" ||
                                    activeTool === "ink" ||
                                    activeTool === "text" ||
                                    activeTool === "eraser"
                                  ? "pointer-events-auto cursor-crosshair"
                                  : "pointer-events-none")
                            }
                          >
                            {liveWordDrag &&
                              liveWordDrag.page === pg &&
                              liveWordDrag.rects.map((r, ri) =>
                                liveWordDrag.tool === "underline" ? (
                                  <rect
                                    key={`lwd-${ri}`}
                                    x={r.x * 1000}
                                    y={(r.y + r.h) * 1000 - 3}
                                    width={r.w * 1000}
                                    height={4}
                                    fill={swatchHexFor(activeColor)}
                                    opacity={0.95}
                                  />
                                ) : (
                                  <rect
                                    key={`lwd-${ri}`}
                                    x={r.x * 1000}
                                    y={r.y * 1000}
                                    width={r.w * 1000}
                                    height={r.h * 1000}
                                    rx={3}
                                    fill={swatchHexFor(activeColor)}
                                    opacity={0.42}
                                  />
                                ),
                              )}
                            {liveBox && liveBox.page === pg && (
                              <rect
                                x={Math.min(liveBox.x0, liveBox.x1) * 1000}
                                y={Math.min(liveBox.y0, liveBox.y1) * 1000}
                                width={Math.abs(liveBox.x1 - liveBox.x0) * 1000}
                                height={Math.abs(liveBox.y1 - liveBox.y0) * 1000}
                                rx={8}
                                fill={`${(STUDIO_SWATCHES.find((s) => s.name === activeColor) ?? STUDIO_SWATCHES[0]).hex}35`}
                                stroke={(STUDIO_SWATCHES.find((s) => s.name === activeColor) ?? STUDIO_SWATCHES[0]).hex}
                                strokeWidth={3}
                                strokeDasharray="8 5"
                              />
                            )}
                            {pgInk.map((it) => {
                              if (
                                it.type === "ink" &&
                                it.points &&
                                it.points.length >= 2
                              ) {
                                return (
                                  <polyline
                                    key={it.id}
                                    points={it.points
                                      .map(([px, py]) => `${px * 1000},${py * 1000}`)
                                      .join(" ")}
                                    fill="none"
                                    stroke={swatchHexFor(it.color)}
                                    strokeWidth={(it.width ?? 2.5) * 1.4}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    opacity={0.85}
                                  />
                                );
                              }
                              return null;
                            })}
                            {liveStroke?.page === pg &&
                              liveStroke.points.length >= 2 && (
                                <polyline
                                  points={liveStroke.points
                                    .map(([px, py]) => `${px * 1000},${py * 1000}`)
                                    .join(" ")}
                                  fill="none"
                                  stroke={swatchHexFor(activeColor)}
                                  strokeWidth={3.5}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  opacity={0.9}
                                />
                              )}
                          </svg>
                        )}

                        {/* Direct On-Page Callout Notes */}
                        {pgInk
                          .filter((it) => it.type === "text" && it.text)
                          .map((it) => (
                            <div
                              key={it.id}
                              style={{
                                left: `${(it.x ?? 0.1) * 100}%`,
                                top: `${(it.y ?? 0.1) * 100}%`,
                                borderColor: swatchHexFor(it.color),
                              }}
                              className="absolute z-10 max-w-[200px] rounded-md border-l-4 bg-[#FFFBEB] px-2.5 py-1.5 text-[11px] leading-snug text-[#1A1410] shadow-md"
                            >
                              {it.text}
                            </div>
                          ))}
                      </>
                    ) : (
                      <div
                        className="flex items-center justify-center text-xs text-ink-400"
                        style={{ height: placeholderHeight }}
                      >
                        Page {pg}
                      </div>
                    )}

                    {viewMode === "scroll" && (
                      <span className="pointer-events-none absolute bottom-2 right-2.5 rounded-full bg-ink-900/55 px-2 py-0.5 font-mono text-[0.62rem] text-white">
                        {pg}
                      </span>
                    )}
                  </div>
                );
              })}
            </Document>
          </div>
        </div>
      </div>

      {/* Floating Quick-Zoom Reset Pill on Narrow Screens when PDF is zoomed != 100% */}
      {viewMode !== "liquid" && isNarrowStage && Math.abs(scale - 1.0) > 0.04 && (
        <div
          className={
            "fixed left-3 z-30 inline-flex items-center overflow-hidden rounded-full border ml-hairline bg-surface/95 shadow-paper-lg backdrop-blur-md " +
            (dockMinimized ? "bottom-16" : "bottom-[104px]")
          }
        >
          <button
            type="button"
            onClick={() => stepZoom(-1)}
            aria-label="Zoom out"
            className="flex h-9 w-9 items-center justify-center text-sm font-bold text-ink-800 active:bg-parchment-100"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => {
              applyZoomPercent(1.0);
              if (stageRef.current) stageRef.current.scrollLeft = 0;
            }}
            className="border-x ml-hairline px-2.5 font-mono text-xs font-bold text-oxblood-700"
            title="Reset to Fit Width"
          >
            {Math.round(scale * 100)}% · Fit
          </button>
          <button
            type="button"
            onClick={() => stepZoom(1)}
            aria-label="Zoom in"
            className="flex h-9 w-9 items-center justify-center text-sm font-bold text-ink-800 active:bg-parchment-100"
          >
            +
          </button>
        </div>
      )}

      {/* Floating Text Selection Action Pill (Docked cleanly at bottom on mobile so it NEVER collides with OS Copy popup!) */}
      {selection && !isGuest && viewMode !== "liquid" && (
        <div
          className={
            isNarrowStage
              ? "fixed inset-x-0 z-50 mx-auto flex max-w-xl justify-center px-3 " +
                (dockMinimized ? "bottom-16" : "bottom-[104px]")
              : "fixed z-40"
          }
          style={
            isNarrowStage
              ? undefined
              : {
                  top: Math.max(66, selection.rect.top - 52),
                  left: Math.min(
                    (typeof window !== "undefined" ? window.innerWidth : 380) - 380,
                    Math.max(8, selection.rect.left + selection.rect.width / 2 - 185),
                  ),
                }
          }
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-oxblood-600/25 bg-surface/98 px-3 py-2 shadow-paper-lg backdrop-blur-xl sm:rounded-full sm:px-2.5 sm:py-1.5">
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                aria-label={`Highlight ${c.label}`}
                onClick={() => highlightWith(c.hex, false)}
                className="h-5 w-5 rounded-full border border-ink-900/15 transition-transform hover:scale-110"
                style={{ backgroundColor: c.hex }}
              />
            ))}
            <span className="mx-0.5 h-4 w-px bg-ink-500/20" />
            <button
              type="button"
              onClick={() => highlightWith(swatchHexFor(activeColor), true)}
              className="rounded-full px-2 py-0.5 text-xs font-semibold underline text-ink-800 hover:bg-parchment-100"
              title="Underline passage"
            >
              U
            </button>
            <button
              type="button"
              onClick={() => openComposer("highlight")}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-ink-800 hover:bg-parchment-100"
            >
              <PenLine size={12} className="text-oxblood-600" />
              Note
            </button>
            <button
              type="button"
              onClick={() => openComposer("action")}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-forest-700 hover:bg-forest-50"
            >
              Action
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(selection.text);
                clearSelection();
                setSavedToast("Copied text");
                setTimeout(() => setSavedToast(null), 1400);
              }}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-ink-700 hover:bg-parchment-100"
              title="Copy selected text"
            >
              <Copy size={11} />
              Copy
            </button>
            {onPlayFromPage && (
              <button
                type="button"
                onClick={() => {
                  const txt = selection.text;
                  const pg = selection.page;
                  clearSelection();
                  onPlayFromPage(pg, txt);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-oxblood-600 px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                title="Read aloud from this passage"
              >
                <Volume2 size={12} />
                Read
              </button>
            )}
            {onAskBookPassage && (
              <button
                type="button"
                onClick={() => {
                  const txt = selection.text;
                  const pg = selection.page;
                  clearSelection();
                  onAskBookPassage(txt, pg);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-oxblood-50 px-2.5 py-0.5 text-xs font-semibold text-oxblood-700 hover:bg-oxblood-100"
              >
                <Sparkles size={11} />
                Ask
              </button>
            )}
          </div>
        </div>
      )}

      {/* Existing Highlight Click Popover (Recolor, Style Switch, Join, Copy, Read, Remove) */}
      {highlightPopover && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => {
            setHighlightPopover(null);
            setJoinPickerOpen(false);
          }}
        >
          <div
            className="absolute w-72 max-w-[92vw] -translate-x-1/2 -translate-y-full rounded-2xl border ml-hairline bg-surface p-2 shadow-paper-lg"
            style={{
              left: Math.max(150, Math.min(window.innerWidth - 150, highlightPopover.x)),
              top: Math.max(120, highlightPopover.y - 10),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Color Swatches + Style Switcher */}
            <div className="flex items-center justify-between gap-2 border-b ml-hairline pb-1.5">
              <div className="flex items-center gap-1">
                {STUDIO_SWATCHES.map((sw) => (
                  <button
                    key={sw.name}
                    type="button"
                    title={sw.label}
                    onClick={() =>
                      void recolorOrRestyleHighlight(highlightPopover.note, {
                        color: sw.hex,
                      })
                    }
                    className={
                      "h-4 w-4 rounded-full border border-ink-900/20 transition-transform hover:scale-110 " +
                      (highlightPopover.note.color?.toLowerCase() === sw.hex.toLowerCase()
                        ? "ring-2 ring-oxblood-600 ring-offset-1"
                        : "")
                    }
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
              <div className="inline-flex items-center rounded-lg border ml-hairline bg-parchment-50 p-0.5 text-[11px]">
                <button
                  type="button"
                  title="Text highlight"
                  onClick={() =>
                    void recolorOrRestyleHighlight(highlightPopover.note, {
                      underline: false,
                      box: false,
                    })
                  }
                  className={
                    "rounded px-1.5 py-0.5 font-medium " +
                    (!highlightPopover.note.underline && !highlightPopover.note.box
                      ? "bg-oxblood-600 text-white"
                      : "text-ink-700 hover:bg-parchment-100")
                  }
                >
                  Hl
                </button>
                <button
                  type="button"
                  title="Underline"
                  onClick={() =>
                    void recolorOrRestyleHighlight(highlightPopover.note, {
                      underline: true,
                      box: false,
                    })
                  }
                  className={
                    "rounded px-1.5 py-0.5 font-medium underline " +
                    (highlightPopover.note.underline
                      ? "bg-oxblood-600 text-white"
                      : "text-ink-700 hover:bg-parchment-100")
                  }
                >
                  U
                </button>
                <button
                  type="button"
                  title="Box highlight"
                  onClick={() =>
                    void recolorOrRestyleHighlight(highlightPopover.note, {
                      underline: false,
                      box: true,
                    })
                  }
                  className={
                    "rounded px-1.5 py-0.5 font-medium " +
                    (highlightPopover.note.box
                      ? "bg-oxblood-600 text-white"
                      : "text-ink-700 hover:bg-parchment-100")
                  }
                >
                  ▭
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {onPlayFromPage && (
                <button
                  type="button"
                  onClick={() => {
                    onPlayFromPage(
                      highlightPopover.page,
                      highlightPopover.note.quote,
                    );
                    setHighlightPopover(null);
                  }}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink-800 hover:bg-parchment-100"
                >
                  <Play size={11} className="text-oxblood-600" /> Read
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    highlightPopover.note.quote || highlightPopover.note.body || "",
                  );
                  setSavedToast("Copied quote");
                  setTimeout(() => setSavedToast(null), 1400);
                  setHighlightPopover(null);
                }}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink-800 hover:bg-parchment-100"
              >
                <Copy size={11} /> Copy
              </button>
              <button
                type="button"
                onClick={() => setJoinPickerOpen((v) => !v)}
                className={
                  "flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium " +
                  (joinPickerOpen
                    ? "bg-oxblood-600 text-white"
                    : "text-ink-800 hover:bg-parchment-100")
                }
                title="Join with another highlight"
              >
                <Link2 size={11} /> Join
              </button>
              <button
                type="button"
                onClick={() => void removeHighlight(highlightPopover.note.id)}
                className="ml-auto flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-oxblood-700 hover:bg-oxblood-50"
              >
                <Trash2 size={11} /> Remove
              </button>
            </div>

            {/* Inline Join Picker */}
            {joinPickerOpen && (
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-xl border ml-hairline bg-parchment-50 p-1.5">
                {(() => {
                  const others = notes
                    .filter(
                      (n) =>
                        n.id !== highlightPopover.note.id &&
                        n.anchor.medium === "pdf" &&
                        (n.anchor.rects?.length ?? 0) > 0,
                    )
                    .sort(
                      (a, b) =>
                        Math.abs((a.anchor.page ?? 0) - highlightPopover.page) -
                        Math.abs((b.anchor.page ?? 0) - highlightPopover.page),
                    )
                    .slice(0, 10);
                  if (others.length === 0) {
                    return (
                      <p className="px-1.5 py-1 text-[11px] text-ink-500">
                        No other highlights to join yet.
                      </p>
                    );
                  }
                  return others.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() =>
                        void joinTwoHighlights(highlightPopover.note, cand)
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-lg border ml-hairline bg-surface px-2 py-1 text-left text-[11px] text-ink-800 hover:border-oxblood-600 hover:bg-oxblood-50/40"
                    >
                      <span className="truncate">
                        “{(cand.quote || cand.body || "(Boxed highlight)").slice(0, 64)}”
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-500">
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

      {savedToast && (
        <div className="fixed bottom-28 left-1/2 z-[80] flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-paper-lg">
          <Check size={13} />
          {savedToast}
        </div>
      )}

      {composer && (
        <QuickNoteSheet
          snapshot={composer}
          onCancel={() => setComposer(null)}
          onSave={(color, body, noteType) => {
            void saveHighlight(color, body.trim(), composer, { noteType });
            setComposer(null);
          }}
        />
      )}

      {/* Direct On-Page Callout Modal */}
      {textCalloutPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/35 p-4"
          onClick={() => setTextCalloutPrompt(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (calloutDraft.trim()) {
                const pg = textCalloutPrompt.page;
                const existing = inkAnnotations[String(pg)] ?? [];
                persistInkPage(pg, [
                  ...existing,
                  {
                    id: `txt_${Date.now().toString(36)}`,
                    type: "text",
                    color: activeColor,
                    x: textCalloutPrompt.x,
                    y: textCalloutPrompt.y,
                    text: calloutDraft.trim(),
                    created_at_ms: Date.now(),
                  },
                ]);
              }
              setTextCalloutPrompt(null);
            }}
            className="ml-card w-full max-w-sm p-5"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-oxblood-700">
              On-Page Callout · Page {textCalloutPrompt.page}
            </p>
            <textarea
              autoFocus
              rows={3}
              value={calloutDraft}
              onChange={(e) => setCalloutDraft(e.target.value)}
              placeholder="Write annotation directly onto this spot…"
              className="mt-2.5 w-full rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 text-sm text-ink-900 focus:border-oxblood-600 focus:outline-none"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTextCalloutPrompt(null)}
                className="rounded-xl border ml-hairline px-3.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-parchment-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-oxblood-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
              >
                Place Note
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Keyboard Shortcuts Reference Modal (?) */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/35 p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ml-card w-full max-w-lg p-5"
          >
            <div className="flex items-center justify-between border-b ml-hairline pb-3">
              <h2 className="text-base font-bold text-ink-900">
                Reader Keyboard Shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="rounded-lg p-1 text-ink-500 hover:bg-parchment-100"
              >
                <XIcon size={15} />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              {[
                ["Play / Pause Voice", "Space"],
                ["Prev / Next Sentence", "[ / ]"],
                ["Toggle Follow Speech", "F"],
                ["Toggle Study Dock", "Ctrl + B"],
                ["Find in Book", "Ctrl + F"],
                ["Bookmark Current Page", "Ctrl + D"],
                ["Jump History Back/Fwd", "Alt + ← / →"],
                ["Toggle Split View", "Ctrl + \\"],
                ["Zoom In / Out", "Ctrl + + / -"],
                ["Markup Tools (when open)", "V · H · U · P · T · E"],
              ].map(([label, keys]) => (
                <div
                  key={label}
                  className="flex items-center justify-between rounded-xl border ml-hairline bg-parchment-50 px-3 py-2"
                >
                  <span className="text-ink-700">{label}</span>
                  <kbd className="rounded-md border ml-hairline bg-surface px-1.5 py-0.5 font-mono text-[0.68rem] font-semibold text-ink-900">
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// QuickNoteSheet
// ----------------------------------------------------------------------------

function QuickNoteSheet({
  snapshot,
  onSave,
  onCancel,
}: {
  snapshot: {
    text: string;
    rects: NoteRect[];
    page: number;
    defaultType?: NoteType;
  };
  onSave: (color: string | null, body: string, noteType: NoteType) => void;
  onCancel: () => void;
}) {
  const [body, setBody] = useState("");
  const [color, setColor] = useState<string>(HIGHLIGHT_COLORS[0].hex);
  const [noteType, setNoteType] = useState<NoteType>(
    snapshot.defaultType ?? "highlight",
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/35 sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        className="ml-card w-full max-w-xl rounded-b-none px-5 pb-6 pt-4 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-oxblood-700">
            Capture to Notebook · Page {snapshot.page}
          </p>
          <div className="flex flex-wrap gap-1">
            {(
              [
                "highlight",
                "insight",
                "reflection",
                "action",
                "exercise",
                "question",
                "meditation",
              ] as NoteType[]
            ).map((nt) => (
              <button
                key={nt}
                type="button"
                onClick={() => setNoteType(nt)}
                className={
                  "rounded-full border px-2.5 py-0.5 text-[0.7rem] font-medium capitalize " +
                  (noteType === nt
                    ? "border-transparent bg-oxblood-600 text-white"
                    : "ml-hairline bg-parchment-50 text-ink-700")
                }
              >
                {nt}
              </button>
            ))}
          </div>
        </div>

        <blockquote
          className="mt-3 max-h-24 overflow-auto border-l-2 pl-3 font-serif text-sm italic leading-relaxed text-ink-700"
          style={{ borderColor: color }}
        >
          “{snapshot.text}”
        </blockquote>

        <div className="mt-3 flex items-center gap-2">
          {HIGHLIGHT_COLORS.map((c) => (
            <button
              key={c.hex}
              type="button"
              aria-label={c.label}
              onClick={() => setColor(c.hex)}
              className={
                "h-6 w-6 rounded-full border transition-transform hover:scale-110 " +
                (color === c.hex ? "ring-2 ring-oxblood-600 ring-offset-1" : "")
              }
              style={{ backgroundColor: c.hex, borderColor: `${c.hex}AA` }}
            />
          ))}
        </div>

        <textarea
          autoFocus
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={3}
          placeholder={
            noteType === "action" || noteType === "exercise"
              ? "Write the concrete action or exercise step you will execute…"
              : "Your insight, reflection, or commentary on this passage…"
          }
          className="mt-3 w-full rounded-xl border ml-hairline bg-parchment-50 px-3 py-2.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
        />

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border ml-hairline px-4 py-2 text-xs font-medium text-ink-700 hover:bg-parchment-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(color, body, noteType)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-oxblood-600 px-4 py-2 text-xs font-semibold text-white hover:bg-oxblood-700"
          >
            <PenLine size={13} />
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Outline Resolution & Docked Contents Panel (with ✓ Prior / ✓ Current Mastery)
// ----------------------------------------------------------------------------

async function resolveOutline(
  items: RawOutlineItem[],
  getDestination: (dest: string) => Promise<unknown>,
  getPageIndex: (ref: unknown) => Promise<number>,
  prefix = "toc",
): Promise<TocNode[]> {
  const out: TocNode[] = [];
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    let page: number | undefined;
    try {
      let destArr: unknown[] | null = null;
      if (Array.isArray(item.dest)) {
        destArr = item.dest;
      } else if (typeof item.dest === "string") {
        destArr = (await getDestination(item.dest)) as unknown[] | null;
      }
      if (destArr && destArr.length > 0 && destArr[0]) {
        const pIdx = await getPageIndex(destArr[0]);
        if (typeof pIdx === "number" && Number.isFinite(pIdx)) page = pIdx + 1;
      }
    } catch {}
    const id = `${prefix}-${idx}-${page ?? "x"}`;
    const children = item.items?.length
      ? await resolveOutline(item.items, getDestination, getPageIndex, id)
      : [];
    out.push({ id, title: item.title || "(untitled)", page, children });
  }
  return out;
}

function TocDockPanel({
  outline,
  scanning,
  studiedChapters,
  onToggleStudied,
  onMarkPrior,
  onToggleCurrent,
  currentPage,
  onJump,
}: {
  outline: TocNode[] | null;
  scanning: boolean;
  studiedChapters: string[];
  onToggleStudied: (id: string) => void;
  onMarkPrior: () => void;
  onToggleCurrent: () => void;
  currentPage: number;
  onJump: (page: number) => void;
}) {
  const [filter, setFilter] = useState("");
  const scrollListRef = useRef<HTMLDivElement | null>(null);
  const userScrollUntilRef = useRef(0);
  const lastScrolledIdRef = useRef<string | null>(null);

  const flatAll = useMemo(
    () => (outline ? flattenTocNodes(outline) : []),
    [outline],
  );
  const totalSections = flatAll.length;
  const completedSections = flatAll.filter((n) =>
    studiedChapters.includes(n.id),
  ).length;
  const masteryPct =
    totalSections > 0
      ? Math.round((completedSections / totalSections) * 100)
      : 0;

  // Compute the SINGLE exact active section + its ancestor chain so only one item highlights & auto-expands
  const { activeNodeId, ancestorIds } = useMemo(() => {
    const ancestors = new Set<string>();
    if (!outline || outline.length === 0) {
      return { activeNodeId: null as string | null, ancestorIds: ancestors };
    }
    let bestId: string | null = null;
    let bestPath: string[] = [];
    const walk = (nodes: TocNode[], path: string[]) => {
      for (const n of nodes) {
        if (n.page !== undefined && n.page <= currentPage) {
          bestId = n.id;
          bestPath = path;
        }
        if (n.children.length > 0) {
          walk(n.children, [...path, n.id]);
        }
      }
    };
    walk(outline, []);
    for (const aid of bestPath) ancestors.add(aid);
    return { activeNodeId: bestId, ancestorIds: ancestors };
  }, [outline, currentPage]);

  // Smoothly autoscroll the Contents list to keep the active section being read centered
  useEffect(() => {
    if (!activeNodeId || filter.trim()) return;
    const listEl = scrollListRef.current;
    if (!listEl) return;
    const isInitial = lastScrolledIdRef.current === null;
    if (!isInitial && lastScrolledIdRef.current === activeNodeId) return;
    if (!isInitial && Date.now() < userScrollUntilRef.current) return;
    lastScrolledIdRef.current = activeNodeId;

    const raf = window.requestAnimationFrame(() => {
      const target = listEl.querySelector(
        `[data-toc-node-id="${CSS.escape(activeNodeId)}"]`,
      ) as HTMLElement | null;
      if (!target) return;
      const listRect = listEl.getBoundingClientRect();
      const rowRect = target.getBoundingClientRect();
      const targetTop =
        listEl.scrollTop +
        (rowRect.top - listRect.top) -
        Math.max(0, (listEl.clientHeight - rowRect.height) * 0.42);
      listEl.scrollTo({
        top: Math.max(0, targetTop),
        behavior: isInitial ? "auto" : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeNodeId, filter]);

  const filteredOutline = useMemo(() => {
    if (!outline) return null;
    const q = filter.trim().toLowerCase();
    if (!q) return outline;
    const matchesNode = (n: TocNode): boolean =>
      n.title.toLowerCase().includes(q) || n.children.some(matchesNode);
    return outline.filter(matchesNode);
  }, [outline, filter]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {totalSections > 0 && (
        <div className="border-b ml-hairline px-3 py-1.5">
          <div className="flex items-center justify-between gap-2 text-[0.68rem]">
            <span className="font-medium text-ink-500">
              {completedSections}/{totalSections} mastered ({masteryPct}%)
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onMarkPrior}
                className="inline-flex items-center gap-0.5 rounded-md border ml-hairline bg-parchment-50 px-1.5 py-0.5 text-[0.64rem] font-medium text-ink-700 hover:bg-parchment-100"
                title="Mark all sections before your current page as completed"
              >
                <CheckCheck size={10} /> Prior
              </button>
              <button
                type="button"
                onClick={onToggleCurrent}
                className="inline-flex items-center gap-0.5 rounded-md border ml-hairline bg-parchment-50 px-1.5 py-0.5 text-[0.64rem] font-medium text-ink-700 hover:bg-parchment-100"
                title="Toggle completed status for current section"
              >
                <Check size={10} /> Current
              </button>
            </div>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-parchment-200">
            <div
              className="h-full bg-forest-600 transition-all"
              style={{ width: `${masteryPct}%` }}
            />
          </div>
        </div>
      )}

      {totalSections > 4 && (
        <div className="border-b ml-hairline px-2.5 py-1.5">
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter chapters…"
            className="w-full rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-xs text-ink-900 focus:border-oxblood-600 focus:outline-none"
          />
        </div>
      )}

      <div
        ref={scrollListRef}
        onWheel={() => {
          userScrollUntilRef.current = Date.now() + 4500;
        }}
        onTouchStart={() => {
          userScrollUntilRef.current = Date.now() + 4500;
        }}
        className="flex-1 overflow-y-auto px-2 py-2"
      >
        {scanning ? (
          <div className="flex flex-col items-center gap-2 py-10 text-xs text-ink-500">
            <Loader2 size={18} className="animate-spin text-oxblood-600" />
            Scanning chapter headings…
          </div>
        ) : !filteredOutline || filteredOutline.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-ink-500">
            No chapters detected in this PDF. Use Bookmarks or Page Jump.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {filteredOutline.map((node) => (
              <TocEntry
                key={node.id}
                node={node}
                depth={0}
                activeNodeId={activeNodeId}
                ancestorIds={ancestorIds}
                studiedChapters={studiedChapters}
                onToggleStudied={onToggleStudied}
                onJump={onJump}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function TocEntry({
  node,
  depth,
  activeNodeId,
  ancestorIds,
  studiedChapters,
  onToggleStudied,
  onJump,
}: {
  node: TocNode;
  depth: number;
  activeNodeId: string | null;
  ancestorIds: Set<string>;
  studiedChapters: string[];
  onToggleStudied: (id: string) => void;
  onJump: (page: number) => void;
}) {
  const [open, setOpen] = useState(depth < 1 || ancestorIds.has(node.id));
  const hasChildren = node.children.length > 0;
  const isStudied = studiedChapters.includes(node.id);
  const isCurrent = node.id === activeNodeId;

  useEffect(() => {
    if (ancestorIds.has(node.id)) {
      setOpen(true);
    }
  }, [ancestorIds, node.id]);

  return (
    <li>
      <div
        data-toc-node-id={node.id}
        className={
          "group flex items-center gap-1.5 rounded-xl px-2 py-1.5 transition-colors " +
          (isCurrent ? "bg-oxblood-50" : "hover:bg-parchment-100")
        }
        style={{ paddingLeft: `${0.4 + depth * 0.7}rem` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="shrink-0 rounded p-0.5 text-ink-500 hover:text-ink-900"
            aria-label={open ? "Collapse" : "Expand"}
          >
            {open ? <ChevronDown size={12} /> : <ChevronRightSmall size={12} />}
          </button>
        ) : (
          <span className="w-3 shrink-0" />
        )}

        <input
          type="checkbox"
          checked={isStudied}
          onChange={() => onToggleStudied(node.id)}
          title="Mark section completed"
          className="h-3.5 w-3.5 shrink-0 cursor-pointer"
        />

        <button
          type="button"
          onClick={() => node.page !== undefined && onJump(node.page)}
          disabled={node.page === undefined}
          className={
            "min-w-0 flex-1 text-left text-xs leading-snug transition-colors " +
            (node.page !== undefined
              ? "text-ink-800 hover:text-oxblood-700"
              : "cursor-default text-ink-400") +
            (isCurrent ? " font-semibold text-oxblood-700" : "") +
            (isStudied ? " opacity-70" : "")
          }
        >
          {node.title}
        </button>

        {node.page !== undefined && (
          <span className="shrink-0 font-mono text-[0.65rem] text-ink-500">
            {node.page}
          </span>
        )}
      </div>
      {open && hasChildren && (
        <ul className="space-y-0.5">
          {node.children.map((c) => (
            <TocEntry
              key={c.id}
              node={c}
              depth={depth + 1}
              activeNodeId={activeNodeId}
              ancestorIds={ancestorIds}
              studiedChapters={studiedChapters}
              onToggleStudied={onToggleStudied}
              onJump={onJump}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * Isolated Karaoke Overlay — subscribes to high-frequency `BookKaraokeCtx`
 * so ONLY the spoken page paints word-by-word highlights (zero lag across the rest of the UI!).
 */
function PageKaraokeOverlay({ page }: { page: number }) {
  const k = useBookKaraoke();
  if (k.spokenPage !== page) return null;
  if (k.lineRects.length === 0 && !k.wordRect) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-[4]">
      {k.lineRects.map((ln, idx) => (
        <div
          key={`sent-${idx}`}
          className="studio-sent-band"
          style={{
            left: `${Math.max(0, ln[0] * 100 - 0.18)}%`,
            top: `${Math.max(0, ln[1] * 100 - 0.1)}%`,
            width: `${Math.min(100, (ln[2] - ln[0]) * 100 + 0.36)}%`,
            height: `${Math.max(1.0, (ln[3] - ln[1]) * 100 + 0.2)}%`,
          }}
        />
      ))}
      {k.wordRect && (
        <div
          className="studio-word-pill"
          style={{
            left: `${Math.max(0, k.wordRect[0] * 100 - 0.06)}%`,
            top: `${Math.max(0, k.wordRect[1] * 100 - 0.08)}%`,
            width: `${Math.max(0.6, (k.wordRect[2] - k.wordRect[0]) * 100 + 0.12)}%`,
            height: `${Math.max(1.0, (k.wordRect[3] - k.wordRect[1]) * 100 + 0.16)}%`,
          }}
        />
      )}
    </div>
  );
}

/**
 * Isolated Follow Watcher — subscribes to high-frequency `BookKaraokeCtx` and calls
 * `onScrollTo` only when the spoken page, sentence, or visual line bucket actually changes.
 */
function StudioFollowWatcher({
  userDetachedFollow,
  onScrollTo,
}: {
  userDetachedFollow: boolean;
  onScrollTo: (page: number, relY?: number, forceCenter?: boolean) => void;
}) {
  const k = useBookKaraoke();
  const lastKeyRef = useRef<string | null>(null);
  const wasPlayingRef = useRef(false);
  const relY = k.wordRect?.[1] ?? k.lineRects[0]?.[1] ?? k.bbox?.[1];

  useEffect(() => {
    if (!k.playing) {
      lastKeyRef.current = null;
      wasPlayingRef.current = false;
    }
  }, [k.playing]);

  useEffect(() => {
    if (!k.playing || !k.followSpeech || userDetachedFollow || !k.spokenPage) {
      return;
    }
    const justResumed = !wasPlayingRef.current;
    wasPlayingRef.current = true;
    const lineBucket = typeof relY === "number" ? Math.round(relY * 28) : 0;
    const key = `${k.spokenPage}:${k.sentenceIndex ?? 0}:${lineBucket}`;
    if (!justResumed && lastKeyRef.current === key) return;
    lastKeyRef.current = key;
    onScrollTo(k.spokenPage, relY, justResumed);
  }, [
    k.playing,
    k.followSpeech,
    userDetachedFollow,
    k.spokenPage,
    k.sentenceIndex,
    relY,
    onScrollTo,
  ]);

  return null;
}
