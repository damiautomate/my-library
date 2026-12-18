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
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronRight as ChevronRightSmall,
  Check,
  Download,
  Eraser,
  FastForward,
  Headphones,
  Highlighter,
  List,
  Loader2,
  Maximize,
  Minimize,
  MousePointer,
  Pause,
  Pencil,
  PenLine,
  Play,
  Rewind,
  Search,
  Sparkles,
  Trash2,
  Type,
  Underline as UnderlineIcon,
  Undo2,
  Volume2,
  X as XIcon,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { exportAnnotatedPdf } from "@/lib/annotated-pdf-export";
import {
  GUEST_USER_ID,
  getProgress,
  makeDebouncedSaver,
} from "@/lib/progress";
import {
  chapterForPageIndex,
  createNote,
  deleteNote,
  emptyAnchor,
  HIGHLIGHT_COLORS,
  watchBookNotes,
} from "@/lib/notes";
import {
  StudioPdfModel,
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

pdfjs.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

type MarkupTool = "read" | "highlight" | "underline" | "ink" | "text" | "eraser";
type SwatchName = "yellow" | "green" | "blue" | "pink" | "violet";

const STUDIO_SWATCHES: Array<{ name: SwatchName; hex: string; label: string }> = [
  { name: "yellow", hex: "#E8C766", label: "Gold" },
  { name: "green", hex: "#10B981", label: "Mint" },
  { name: "blue", hex: "#3B82F6", label: "Blue" },
  { name: "pink", hex: "#F43F5E", label: "Coral" },
  { name: "violet", hex: "#8B5CF6", label: "Violet" },
];

export interface PDFReaderProps {
  url: string;
  userId: string;
  bookId: string;
  bookTitle?: string;
  initialPage?: number;
  onPercentChange?: (pct: number) => void;
  onPageChange?: (page: number) => void;
  currentReadingPage?: number | null;
  currentReadingParagraph?: {
    page: number;
    paragraphIndex: number;
    text: string;
    nextText?: string | null;
    nextIsSamePage?: boolean;
  } | null;
  studioVoiceBbox?: [number, number, number, number] | null;
  voicePlaying?: boolean;
  onVoiceTogglePlay?: () => void;
  onVoiceNudgeBackward?: () => void;
  onVoiceNudgeForward?: () => void;
  onPlayFromPage?: (page: number, snippet?: string) => void;
  onAskBookPassage?: (passage: string, page: number) => void;
  chapterMap?: EpubChapterMapping[];
  compact?: boolean;
}

interface TocNode {
  id: string;
  title: string;
  page?: number;
  children: TocNode[];
}

interface RawOutlineItem {
  title: string;
  bold?: boolean;
  italic?: boolean;
  dest?: string | unknown[];
  items?: RawOutlineItem[];
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 3.0;
const SCALE_STEP = 0.12;

function normalizeSelectionRects(range: Range, pageRect: DOMRect): NoteRect[] {
  const out: NoteRect[] = [];
  for (const r of Array.from(range.getClientRects())) {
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
    if (h < 0.004 || h > 0.1 || w < 0.004) continue;
    if (
      out.some(
        (o) =>
          Math.abs(o.x - x) < 0.004 &&
          Math.abs(o.y - y) < 0.006 &&
          Math.abs(o.w - w) < 0.01 &&
          Math.abs(o.h - h) < 0.01,
      )
    )
      continue;
    out.push({ x, y, w, h });
    if (out.length >= 80) break;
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
  return roots;
}

export function PDFReader({
  url,
  userId,
  bookId,
  bookTitle = "Book",
  initialPage,
  onPercentChange,
  onPageChange,
  currentReadingPage,
  currentReadingParagraph,
  studioVoiceBbox,
  voicePlaying,
  onVoiceTogglePlay,
  onVoiceNudgeBackward,
  onVoiceNudgeForward,
  onPlayFromPage,
  onAskBookPassage,
  chapterMap,
  compact = false,
}: PDFReaderProps) {
  const isGuest = userId === GUEST_USER_ID;
  const [numPages, setNumPages] = useState<number | null>(null);
  const [page, setPage] = useState<number>(initialPage ?? 1);
  const [containerWidth, setContainerWidth] = useState<number>(800);
  const [scale, setScale] = useState(1);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showToolbar, setShowToolbar] = useState(true);
  const [showHint, setShowHint] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pageInput, setPageInput] = useState<string>("");

  // Contents, Smart Outline, Chapter Mastery & Bookmarks
  const [showToc, setShowToc] = useState(false);
  const [outline, setOutline] = useState<TocNode[] | null>(null);
  const [isSmartToc, setIsSmartToc] = useState(false);
  const [studiedChapters, setStudiedChapters] = useState<string[]>([]);
  const [bookmarks, setBookmarks] = useState<StudioBookmark[]>([]);

  // Studio Model + Full-Book Search
  const [studioModel, setStudioModel] = useState<StudioPdfModel | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<
    Array<{ page: number; chapter: string; count: number; snippet: string }>
  >([]);

  // Studio Markup Tools (Highlight, Underline, Pen Ink, Direct Text Note, Eraser, Export PDF)
  const [showMarkupBar, setShowMarkupBar] = useState(false);
  const [activeTool, setActiveTool] = useState<MarkupTool>("read");
  const [activeColor, setActiveColor] = useState<SwatchName>("yellow");
  const [inkAnnotations, setInkAnnotations] = useState<
    Record<string, StudioPageAnnotation[]>
  >({});
  const [liveStroke, setLiveStroke] = useState<Array<[number, number]> | null>(
    null,
  );
  const [exportingPdf, setExportingPdf] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const pageWrapperRef = useRef<HTMLDivElement>(null);
  const toolbarHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; baseScale: number } | null>(null);

  const saver = useMemo(
    () => makeDebouncedSaver(userId, bookId, 1200),
    [userId, bookId],
  );

  // Hydrate bookmarks, studied chapters, and ink annotations from reading_progress
  useEffect(() => {
    if (isGuest) return;
    let cancelled = false;
    getProgress(userId, bookId)
      .then((p) => {
        if (cancelled || !p) return;
        if (Array.isArray(p.studied_chapters)) {
          setStudiedChapters(p.studied_chapters);
        }
        if (Array.isArray(p.bookmarks)) {
          setBookmarks(p.bookmarks);
        }
        if (p.ink_annotations && typeof p.ink_annotations === "object") {
          setInkAnnotations(p.ink_annotations);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, bookId, isGuest]);

  useLayoutEffect(() => {
    function measure() {
      if (containerRef.current) {
        const w = containerRef.current.clientWidth;
        setContainerWidth(Math.max(260, w - (compact ? 12 : 24)));
      }
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [compact]);

  const handleLoadSuccess = useCallback(
    async (
      info: PdfJsDocLike & {
        numPages: number;
        getOutline?: () => Promise<unknown[] | null>;
        getDestination?: (dest: string) => Promise<unknown>;
        getPageIndex?: (ref: unknown) => Promise<number>;
      },
    ) => {
      setNumPages(info.numPages);
      const pct = Math.round(
        ((page - 1) / Math.max(1, info.numPages - 1)) * 100,
      );
      onPercentChange?.(pct);

      const m = new StudioPdfModel(info);
      setStudioModel(m);

      let foundEmbedded = false;
      if (info.getOutline && info.getDestination && info.getPageIndex) {
        const boundGetOutline = info.getOutline.bind(info);
        const boundGetDestination = info.getDestination.bind(info);
        const boundGetPageIndex = info.getPageIndex.bind(info);
        try {
          const raw = (await boundGetOutline()) as RawOutlineItem[] | null;
          if (raw && raw.length > 0) {
            const resolved = await resolveOutline(
              raw,
              boundGetDestination,
              boundGetPageIndex,
            );
            if (resolved.length > 0) {
              setOutline(resolved);
              setIsSmartToc(false);
              foundEmbedded = true;
            }
          }
        } catch (err) {
          console.warn("[pdf] outline parse failed", err);
        }
      }

      // Smart Auto-TOC synthesis when PDF has no embedded outline bookmarks!
      if (!foundEmbedded) {
        m.extractSmartOutline()
          .then((smart) => {
            if (smart.length > 0) {
              setOutline(smartEntriesToTocNodes(smart));
              setIsSmartToc(true);
            } else {
              setOutline([]);
              setIsSmartToc(false);
            }
          })
          .catch(() => setOutline([]));
      }
    },
    [page, onPercentChange],
  );

  const persistProgress = useCallback(
    (newPage: number) => {
      if (!numPages) return;
      const pct = Math.round(((newPage - 1) / Math.max(1, numPages - 1)) * 100);
      onPercentChange?.(pct);
      onPageChange?.(newPage);
      saver.save({
        current_page: newPage,
        current_percent: pct,
      });
    },
    [numPages, onPercentChange, onPageChange, saver],
  );

  const go = useCallback(
    (delta: number) => {
      setPage((p) => {
        const next = Math.max(1, Math.min(numPages ?? Infinity, p + delta));
        if (next !== p) persistProgress(next);
        return next;
      });
    },
    [numPages, persistProgress],
  );

  const jumpTo = useCallback(
    (n: number) => {
      if (!numPages) return;
      const clamped = Math.max(1, Math.min(numPages, n));
      setPage(clamped);
      persistProgress(clamped);
    },
    [numPages, persistProgress],
  );

  // Follow voice page turns
  const lastFollowedPageRef = useRef<number | null>(null);
  useEffect(() => {
    if (currentReadingPage == null) {
      lastFollowedPageRef.current = null;
      return;
    }
    if (currentReadingPage === lastFollowedPageRef.current) return;
    if (currentReadingPage === page) {
      lastFollowedPageRef.current = currentReadingPage;
      return;
    }
    if (!numPages) return;
    lastFollowedPageRef.current = currentReadingPage;
    const clamped = Math.max(1, Math.min(numPages, currentReadingPage));
    setPage(clamped);
    persistProgress(clamped);
  }, [currentReadingPage, page, numPages, persistProgress]);

  const [renderedPage, setRenderedPage] = useState<number | null>(null);
  const handlePageRenderSuccess = useCallback(() => {
    setRenderedPage(page);
  }, [page]);

  // Voice paragraph/sentence highlight in PDF text layer
  const lastHighlightedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const scope = containerRef.current ?? document;
    if (!currentReadingParagraph) {
      scope
        .querySelectorAll(".voice-para-highlight")
        .forEach((el) => el.classList.remove("voice-para-highlight"));
      lastHighlightedKeyRef.current = null;
      return;
    }
    if (renderedPage !== currentReadingParagraph.page) {
      scope
        .querySelectorAll(".voice-para-highlight")
        .forEach((el) => el.classList.remove("voice-para-highlight"));
      lastHighlightedKeyRef.current = null;
      return;
    }
    const key = `${currentReadingParagraph.page}-${currentReadingParagraph.paragraphIndex}-${currentReadingParagraph.text.slice(0, 24)}`;
    if (lastHighlightedKeyRef.current === key) return;

    const apply = () => {
      const textLayer = containerRef.current?.querySelector(
        ".react-pdf__Page__textContent",
      );
      if (!textLayer) return false;
      textLayer
        .querySelectorAll(".voice-para-highlight")
        .forEach((el) => el.classList.remove("voice-para-highlight"));

      const spans = Array.from(
        textLayer.querySelectorAll("span"),
      ) as HTMLElement[];
      if (spans.length === 0) return false;

      let concat = "";
      const ranges: Array<{ start: number; end: number; el: HTMLElement }> = [];
      for (const span of spans) {
        const start = concat.length;
        const txt = span.textContent ?? "";
        concat += txt;
        ranges.push({ start, end: concat.length, el: span });
        if (txt && !/\s$/.test(txt)) concat += " ";
      }

      const fullTarget = currentReadingParagraph.text
        .replace(/\s+/g, " ")
        .trim();
      if (fullTarget.length < 8) return false;

      const startCandidates: string[] = [
        fullTarget.slice(0, Math.min(72, fullTarget.length)),
      ];
      if (fullTarget.length > 24) startCandidates.push(fullTarget.slice(0, 24));
      if (fullTarget.length > 14) startCandidates.push(fullTarget.slice(0, 14));

      const concatLower = concat.toLowerCase();
      let startIdx = -1;
      let startLen = 0;
      for (const cand of startCandidates) {
        const idx = concatLower.indexOf(cand.toLowerCase());
        if (idx !== -1) {
          startIdx = idx;
          startLen = cand.length;
          break;
        }
      }
      if (startIdx === -1) return false;

      let highlightEnd = -1;
      const para = currentReadingParagraph;
      const endSearchFrom = startIdx + startLen;

      if (para.nextText && para.nextIsSamePage && para.nextText.length >= 16) {
        const nextLower = para.nextText.slice(0, 42).toLowerCase();
        const nextMatchIdx = concatLower.indexOf(nextLower, endSearchFrom);
        if (nextMatchIdx !== -1) highlightEnd = nextMatchIdx;
      }

      if (highlightEnd === -1) {
        highlightEnd = startIdx + Math.floor(fullTarget.length * 1.32);
      }

      const maxSpan = Math.min(Math.floor(fullTarget.length * 2.5), 4000);
      highlightEnd = Math.min(highlightEnd, startIdx + maxSpan);

      for (const r of ranges) {
        if (r.end > startIdx && r.start < highlightEnd) {
          r.el.classList.add("voice-para-highlight");
        }
      }
      return true;
    };

    if (apply()) {
      lastHighlightedKeyRef.current = key;
      return;
    }
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      if (apply()) {
        lastHighlightedKeyRef.current = key;
        clearInterval(interval);
      } else if (attempts >= 12) {
        clearInterval(interval);
      }
    }, 140);
    return () => clearInterval(interval);
  }, [currentReadingParagraph, renderedPage]);

  // Bookmark toggle
  const isPageBookmarked = useMemo(
    () => bookmarks.some((b) => b.page === page),
    [bookmarks, page],
  );

  const toggleBookmark = useCallback(() => {
    setBookmarks((prev) => {
      const exists = prev.some((b) => b.page === page);
      const ch = chapterForPageIndex(chapterMap, page);
      const next = exists
        ? prev.filter((b) => b.page !== page)
        : [
            ...prev,
            {
              page,
              title: ch.title ? `${ch.title} (p. ${page})` : `Page ${page}`,
              created_at_ms: Date.now(),
            },
          ].sort((a, b) => a.page - b.page);
      if (!isGuest) {
        saver.save({ bookmarks: next });
      }
      setSavedToast(exists ? "Bookmark removed" : `Bookmarked page ${page}`);
      setTimeout(() => setSavedToast(null), 1600);
      return next;
    });
  }, [page, chapterMap, isGuest, saver]);

  // Chapter Mastery toggle
  const toggleStudiedChapter = useCallback(
    (chapterId: string) => {
      setStudiedChapters((prev) => {
        const next = prev.includes(chapterId)
          ? prev.filter((id) => id !== chapterId)
          : [...prev, chapterId];
        if (!isGuest) {
          saver.save({ studied_chapters: next });
        }
        return next;
      });
    },
    [isGuest, saver],
  );

  // Keyboard shortcuts (nav + Chapter Reader Studio shortcuts)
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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowSearch(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        toggleBookmark();
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
      else if (e.key === "ArrowRight" || e.key === "PageDown") go(1);
      else if (e.key === "Home") jumpTo(1);
      else if (e.key === "End" && numPages) jumpTo(numPages);
      else if (e.key === "+" || (e.key === "=" && e.shiftKey))
        setScale((s) => Math.min(MAX_SCALE, s + SCALE_STEP));
      else if (e.key === "-")
        setScale((s) => Math.max(MIN_SCALE, s - SCALE_STEP));
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [compact, go, jumpTo, numPages, toggleBookmark]);

  // Touch swipe & two-finger pinch-to-zoom (Chapter Reader Studio mobile parity)
  function onTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = {
        dist: Math.hypot(dx, dy),
        baseScale: scale,
      };
      touchStartRef.current = null;
      return;
    }
    if (activeTool === "ink") return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
    revealToolbar();
  }

  function onTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (pinchStartRef.current.dist > 10) {
        const ratio = dist / pinchStartRef.current.dist;
        const nextScale = Math.max(
          MIN_SCALE,
          Math.min(MAX_SCALE, pinchStartRef.current.baseScale * ratio),
        );
        setScale(Number(nextScale.toFixed(2)));
      }
    }
  }

  function onTouchEnd(e: React.TouchEvent) {
    if (pinchStartRef.current) {
      if (e.touches.length < 2) pinchStartRef.current = null;
      return;
    }
    const start = touchStartRef.current;
    if (!start || activeTool === "ink") return;
    touchStartRef.current = null;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Date.now() - start.t;
    if (
      scale <= 1.05 &&
      Math.abs(dx) > 50 &&
      Math.abs(dx) > Math.abs(dy) * 2 &&
      dt < 500
    ) {
      if (dx < 0) go(1);
      else go(-1);
    }
  }

  function onPageClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget || activeTool !== "read") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (x < rect.width / 3) go(-1);
    else if (x > (rect.width * 2) / 3) go(1);
  }

  const revealToolbar = useCallback(() => {
    setShowToolbar(true);
    if (toolbarHideTimerRef.current) clearTimeout(toolbarHideTimerRef.current);
    toolbarHideTimerRef.current = setTimeout(() => {
      if (!showMarkupBar) setShowToolbar(false);
    }, 3500);
  }, [showMarkupBar]);

  useEffect(() => {
    revealToolbar();
    return () => {
      if (toolbarHideTimerRef.current) clearTimeout(toolbarHideTimerRef.current);
    };
  }, [revealToolbar]);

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
    function onChange() {
      setIsFullscreen(!!document.fullscreenElement);
    }
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // ----- Highlights, Underlines, Notes & Studio Ink/Text Callouts ----------
  const [selection, setSelection] = useState<{
    text: string;
    rect: DOMRect;
    rects: NoteRect[];
  } | null>(null);
  const [composer, setComposer] = useState<{
    text: string;
    rects: NoteRect[];
    page: number;
    defaultType?: NoteType;
  } | null>(null);
  const [textCalloutPrompt, setTextCalloutPrompt] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [calloutDraft, setCalloutDraft] = useState("");
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [tapMenu, setTapMenu] = useState<{
    x: number;
    y: number;
    note: Note | null;
  } | null>(null);

  const [notes, setNotes] = useState<Note[]>([]);
  useEffect(() => {
    if (isGuest) return;
    return watchBookNotes(userId, bookId, setNotes);
  }, [userId, bookId, isGuest]);

  const pageHighlights = useMemo(
    () =>
      notes.filter(
        (n) =>
          n.anchor.medium === "pdf" &&
          n.anchor.page === page &&
          !!n.anchor.rects &&
          n.anchor.rects.length > 0,
      ),
    [notes, page],
  );

  const pageInkItems = useMemo(
    () => inkAnnotations[String(page)] ?? [],
    [inkAnnotations, page],
  );

  const persistInkPage = useCallback(
    (pg: number, items: StudioPageAnnotation[]) => {
      setInkAnnotations((prev) => {
        const next = { ...prev };
        if (items.length > 0) next[String(pg)] = items;
        else delete next[String(pg)];
        if (!isGuest) {
          saver.save({ ink_annotations: next });
        }
        return next;
      });
    },
    [isGuest, saver],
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
      opts?: { underline?: boolean; noteType?: NoteType },
    ) => {
      if (isGuest) return;
      const ch = chapterForPageIndex(chapterMap, snap.page);
      try {
        await createNote(userId, bookId, {
          type: opts?.noteType ?? "highlight",
          quote: snap.text,
          color,
          body,
          underline: opts?.underline,
          anchor: {
            ...emptyAnchor("pdf"),
            chapter_index: ch.index,
            chapter_title: ch.title,
            page: snap.page,
            rects: snap.rects,
          },
        });
        setSavedToast(
          opts?.underline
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
    [userId, bookId, chapterMap, isGuest],
  );

  // Selection watcher (auto-applies if user switched markup bar to Highlight or Underline mode!)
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
      if (!node || !pageWrapperRef.current?.contains(node)) {
        setSelection(null);
        return;
      }
      const pageEl = pageWrapperRef.current.querySelector(
        ".react-pdf__Page",
      ) as HTMLElement | null;
      if (!pageEl) {
        setSelection(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const pageRect = pageEl.getBoundingClientRect();
      const rects = normalizeSelectionRects(range, pageRect);
      setSelection({ text, rect: range.getBoundingClientRect(), rects });
    }
    document.addEventListener("selectionchange", handleSelection);
    return () =>
      document.removeEventListener("selectionchange", handleSelection);
  }, []);

  // When in explicit Highlight or Underline tool mode, auto-apply on mouseup/touchend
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
        { text: selection.text, rects: selection.rects, page },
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
      {
        text: selection.text,
        rects: selection.rects,
        page,
      },
      { underline },
    );
    clearSelection();
  }

  function openComposer(defaultType: NoteType = "highlight") {
    if (!selection) return;
    setComposer({
      text: selection.text,
      rects: selection.rects,
      page,
      defaultType,
    });
    clearSelection();
  }

  // Freehand Pen Ink & On-Page Callout pointer handlers
  function getNormCoords(clientX: number, clientY: number): [number, number] | null {
    const pageEl = pageWrapperRef.current?.querySelector(
      ".react-pdf__Page",
    ) as HTMLElement | null;
    if (!pageEl) return null;
    const pr = pageEl.getBoundingClientRect();
    const nx = (clientX - pr.left) / pr.width;
    const ny = (clientY - pr.top) / pr.height;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
    return [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
  }

  function handleOverlayPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    const pt = getNormCoords(e.clientX, e.clientY);
    if (!pt) return;
    if (activeTool === "ink") {
      e.preventDefault();
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setLiveStroke([pt]);
    } else if (activeTool === "text") {
      e.preventDefault();
      setTextCalloutPrompt({ x: pt[0], y: pt[1] });
      setCalloutDraft("");
    } else if (activeTool === "eraser") {
      e.preventDefault();
      // Erase closest ink stroke or text callout on this page
      const remaining = pageInkItems.filter((it) => {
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
      if (remaining.length !== pageInkItems.length) {
        persistInkPage(page, remaining);
      }
    }
  }

  function handleOverlayPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (activeTool !== "ink" || !liveStroke) return;
    const pt = getNormCoords(e.clientX, e.clientY);
    if (!pt) return;
    setLiveStroke((prev) => (prev ? [...prev, pt] : [pt]));
  }

  function handleOverlayPointerUp() {
    if (activeTool === "ink" && liveStroke && liveStroke.length >= 2) {
      const newItem: StudioPageAnnotation = {
        id: `ink_${Date.now().toString(36)}`,
        type: "ink",
        color: activeColor,
        points: liveStroke,
        width: 2.6,
        created_at_ms: Date.now(),
      };
      persistInkPage(page, [...pageInkItems, newItem]);
    }
    setLiveStroke(null);
  }

  function handleUndoInk() {
    if (pageInkItems.length === 0) return;
    persistInkPage(page, pageInkItems.slice(0, -1));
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

  function handleContentTap(e: React.MouseEvent<HTMLDivElement>) {
    if (activeTool !== "read") return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;
    const pageEl = pageWrapperRef.current?.querySelector(
      ".react-pdf__Page",
    ) as HTMLElement | null;
    if (!pageEl) return;
    const pr = pageEl.getBoundingClientRect();
    const nx = (e.clientX - pr.left) / pr.width;
    const ny = (e.clientY - pr.top) / pr.height;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;
    const hit = pageHighlights.find((n) =>
      (n.anchor.rects ?? []).some(
        (r) => nx >= r.x && nx <= r.x + r.w && ny >= r.y && ny <= r.y + r.h,
      ),
    );

    // Extract nearby clicked span text so "Play from here" starts at the tapped sentence!
    let tappedSnippet: string | undefined;
    if (e.target instanceof HTMLElement && e.target.closest(".react-pdf__Page__textContent")) {
      const txt = e.target.textContent?.trim();
      if (txt && txt.length >= 4) tappedSnippet = txt;
    }

    if (!hit && !onPlayFromPage) return;
    setTapMenu({
      x: e.clientX,
      y: e.clientY,
      note: hit ?? (tappedSnippet ? ({ quote: tappedSnippet, id: "__tap__" } as Note) : null),
    });
  }

  async function removeHighlight(noteId: string) {
    setTapMenu(null);
    try {
      await deleteNote(noteId);
      setSavedToast("Highlight removed");
    } catch {
      setSavedToast("Couldn’t remove — try again");
    }
    setTimeout(() => setSavedToast(null), 1800);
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
    if (Number.isFinite(n) && n >= 1) jumpTo(n);
    else setPageInput(String(page));
  }

  const renderWidth = containerWidth * scale;
  const swatchHexFor = (name: SwatchName) =>
    STUDIO_SWATCHES.find((s) => s.name === name)?.hex ?? "#E8C766";

  return (
    <div
      ref={containerRef}
      onMouseMove={revealToolbar}
      onMouseUp={handleMouseUpAutoMarkup}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      className="relative flex w-full flex-col items-center"
      style={
        isFullscreen
          ? { background: "rgb(var(--c-parchment-50))", height: "100vh", overflowY: "auto" }
          : undefined
      }
    >
      {/* Main Studio Toolbar */}
      <div
        className={
          "sticky top-0 z-20 mb-2 flex w-full flex-col gap-2 border-b ml-hairline bg-parchment-50/95 px-2.5 py-2 backdrop-blur-sm transition-opacity sm:flex-row sm:items-center sm:justify-between " +
          (showToolbar ? "opacity-100" : "pointer-events-none opacity-0")
        }
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setShowToc(true)}
            className="inline-flex items-center gap-1 rounded-sm p-1.5 text-ink-700 hover:bg-parchment-100"
            aria-label="Contents & Bookmarks"
            title="Table of Contents, Chapter Mastery & Bookmarks"
          >
            <List size={16} />
            {!compact && (
              <span className="hidden font-mono text-[0.6rem] uppercase tracking-[0.12em] md:inline">
                Contents
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => go(-1)}
            disabled={page <= 1}
            className="rounded-sm p-1.5 text-ink-700 hover:bg-parchment-100 disabled:opacity-40"
            aria-label="Previous page"
          >
            <ChevronLeft size={16} />
          </button>

          <div className="flex items-baseline gap-1 font-mono text-xs text-ink-700">
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ""))}
              onBlur={commitPageInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              className="w-11 rounded-sm border border-ink-500/25 bg-parchment-50 px-1 py-0.5 text-center font-mono text-xs text-ink-900"
              aria-label="Go to page"
            />
            <span className="text-ink-500">/</span>
            <span>{numPages ?? "…"}</span>
          </div>

          <button
            type="button"
            onClick={() => go(1)}
            disabled={!numPages || page >= numPages}
            className="rounded-sm p-1.5 text-ink-700 hover:bg-parchment-100 disabled:opacity-40"
            aria-label="Next page"
          >
            <ChevronRight size={16} />
          </button>

          {!isGuest && (
            <button
              type="button"
              onClick={toggleBookmark}
              className={
                "rounded-sm p-1.5 transition-colors " +
                (isPageBookmarked
                  ? "text-oxblood-700"
                  : "text-ink-600 hover:bg-parchment-100")
              }
              title="Bookmark this page (Ctrl+D)"
              aria-label="Bookmark this page"
            >
              <Bookmark
                size={15}
                fill={isPageBookmarked ? "currentColor" : "none"}
              />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSearch(true)}
            className="rounded-sm p-1.5 text-ink-700 hover:bg-parchment-100"
            title="Find inside book (Ctrl+F)"
            aria-label="Find inside book"
          >
            <Search size={15} />
          </button>

          {!isGuest && (
            <button
              type="button"
              onClick={() => setShowMarkupBar((v) => !v)}
              className={
                "inline-flex items-center gap-1 rounded-sm border px-2 py-1 font-mono text-[0.58rem] uppercase tracking-[0.12em] " +
                (showMarkupBar || activeTool !== "read"
                  ? "border-oxblood-600/50 bg-oxblood-50 text-oxblood-700"
                  : "border-ink-500/20 text-ink-700 hover:bg-parchment-100")
              }
              title="Highlight, Underline, Pen Ink & Annotated PDF Export"
            >
              <Highlighter size={13} />
              <span className="hidden sm:inline">Markup</span>
            </button>
          )}

          {currentReadingPage != null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-forest-50 px-2 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.14em] text-forest-700">
              <Headphones size={11} />
              <span className="hidden sm:inline">Following · </span>p.{currentReadingPage}
            </span>
          )}

          {onVoiceTogglePlay && (
            <div
              className="ml-1 flex items-center gap-0.5 rounded-full border border-oxblood-600/30 bg-parchment-50 px-1 py-0.5"
              role="group"
              aria-label="Audio controls"
            >
              {onVoiceNudgeBackward && (
                <button
                  type="button"
                  onClick={onVoiceNudgeBackward}
                  className="rounded-full p-1 text-ink-700 hover:bg-oxblood-50 hover:text-oxblood-700"
                  title="Previous sentence / Rewind"
                  aria-label="Rewind"
                >
                  <Rewind size={12} />
                </button>
              )}
              <button
                type="button"
                onClick={onVoiceTogglePlay}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-oxblood-600 text-parchment-50 hover:bg-oxblood-700"
                title={voicePlaying ? "Pause narration" : "Read aloud (Studio Neural)"}
                aria-label={voicePlaying ? "Pause narration" : "Read aloud"}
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
                  title="Next sentence / Forward"
                  aria-label="Forward"
                >
                  <FastForward size={12} />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 self-end sm:self-auto">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(MIN_SCALE, Number((s - SCALE_STEP).toFixed(2))))}
            className="rounded-sm p-1.5 text-ink-700 hover:bg-parchment-100"
            aria-label="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            onClick={() => setScale(1)}
            title="Reset zoom to Fit Width"
            className="rounded-sm px-1.5 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.08em] text-ink-600 hover:bg-parchment-100"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(MAX_SCALE, Number((s + SCALE_STEP).toFixed(2))))}
            className="rounded-sm p-1.5 text-ink-700 hover:bg-parchment-100"
            aria-label="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
          {!compact && (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="ml-0.5 rounded-sm p-1.5 text-ink-700 hover:bg-parchment-100"
              aria-label="Toggle fullscreen"
            >
              {isFullscreen ? <Minimize size={14} /> : <Maximize size={14} />}
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Chapter Reader Studio Markup Bar */}
      {showMarkupBar && !isGuest && (
        <div className="mb-3 flex w-full flex-wrap items-center justify-between gap-2 rounded-sm border ml-hairline bg-parchment-100/80 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "read", label: "Read", icon: MousePointer },
                { id: "highlight", label: "Highlight", icon: Highlighter },
                { id: "underline", label: "Underline", icon: UnderlineIcon },
                { id: "ink", label: "Pen", icon: Pencil },
                { id: "text", label: "Callout", icon: Type },
                { id: "eraser", label: "Erase", icon: Eraser },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTool(tool.id)}
                  className={
                    "inline-flex items-center gap-1 rounded-sm border px-2 py-1 font-mono text-[0.6rem] uppercase tracking-[0.1em] " +
                    (activeTool === tool.id
                      ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                      : "border-ink-500/20 bg-parchment-50 text-ink-700 hover:bg-parchment-100")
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
                    (activeColor === sw.name ? "scale-110 ring-2 ring-ink-800" : "")
                  }
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={handleUndoInk}
              disabled={pageInkItems.length === 0}
              className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-1 font-mono text-[0.6rem] text-ink-700 hover:bg-parchment-100 disabled:opacity-40"
              title="Undo last pen stroke or callout on this page"
            >
              <Undo2 size={12} />
              Undo
            </button>

            <button
              type="button"
              onClick={() => void handleExportAnnotatedPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1 rounded-sm border border-forest-600/40 bg-forest-50 px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.1em] text-forest-700 hover:bg-forest-400/15"
              title="Download a real PDF file with all highlights, underlines, pen ink & callouts baked in"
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

      {/* Always-visible top hairline progress bar */}
      {numPages && (
        <div className="absolute left-0 right-0 top-0 z-30 h-0.5 bg-parchment-200">
          <div
            className="h-full bg-oxblood-600 transition-all"
            style={{ width: `${((page - 1) / Math.max(1, numPages - 1)) * 100}%` }}
          />
        </div>
      )}

      {/* Floating text selection toolbar — Highlight, Underline, Note, Action, Speak, Ask Book */}
      {selection && !isGuest && (
        <div
          className="fixed z-40"
          style={{
            top: Math.max(66, selection.rect.top - 52),
            left: Math.min(
              (typeof window !== "undefined" ? window.innerWidth : 380) - 330,
              Math.max(8, selection.rect.left + selection.rect.width / 2 - 160),
            ),
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="flex flex-wrap items-center gap-1 rounded-full border border-ink-500/30 bg-parchment-50 px-2.5 py-1.5 shadow-paper-lg">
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
              className="rounded-full px-1.5 py-0.5 text-xs font-semibold underline text-ink-800 hover:bg-parchment-100"
              title="Underline passage"
            >
              U
            </button>
            <button
              type="button"
              onClick={() => openComposer("highlight")}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-ink-800 hover:bg-parchment-100"
            >
              <PenLine size={12} className="text-oxblood-700" />
              Note
            </button>
            <button
              type="button"
              onClick={() => openComposer("action")}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-forest-700 hover:bg-forest-50"
              title="Save as an executable Action on your Implementation Board"
            >
              Action
            </button>
            {onPlayFromPage && (
              <button
                type="button"
                onClick={() => {
                  const txt = selection.text;
                  clearSelection();
                  onPlayFromPage(page, txt);
                }}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-ink-800 hover:bg-parchment-100"
                title="Read aloud from this exact sentence"
              >
                <Volume2 size={12} className="text-oxblood-700" />
                Speak
              </button>
            )}
            {onAskBookPassage && (
              <button
                type="button"
                onClick={() => {
                  const txt = selection.text;
                  clearSelection();
                  onAskBookPassage(txt, page);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-oxblood-50 px-2 py-0.5 text-xs font-medium text-oxblood-700 hover:bg-oxblood-400/20"
                title="Ask AI Study Companion about this passage"
              >
                <Sparkles size={11} />
                Ask
              </button>
            )}
          </div>
        </div>
      )}

      {savedToast && (
        <div className="fixed bottom-16 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-sm border border-forest-600/40 bg-forest-50 px-4 py-2 text-xs font-medium text-forest-700 shadow-paper-lg">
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

      {/* Direct On-Page Text Callout modal */}
      {textCalloutPrompt && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-ink-900/35 p-4"
          onClick={() => setTextCalloutPrompt(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (calloutDraft.trim()) {
                const newCallout: StudioPageAnnotation = {
                  id: `txt_${Date.now().toString(36)}`,
                  type: "text",
                  color: activeColor,
                  x: textCalloutPrompt.x,
                  y: textCalloutPrompt.y,
                  text: calloutDraft.trim(),
                  created_at_ms: Date.now(),
                };
                persistInkPage(page, [...pageInkItems, newCallout]);
              }
              setTextCalloutPrompt(null);
            }}
            className="ml-card w-full max-w-sm p-4"
          >
            <p className="font-mono text-[0.62rem] uppercase tracking-[0.16em] text-oxblood-700">
              On-Page Callout · Page {page}
            </p>
            <textarea
              autoFocus
              rows={3}
              value={calloutDraft}
              onChange={(e) => setCalloutDraft(e.target.value)}
              placeholder="Write annotation directly onto this spot…"
              className="mt-2 w-full rounded-sm border border-ink-500/30 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTextCalloutPrompt(null)}
                className="rounded-sm border border-ink-500/30 px-3 py-1 text-xs text-ink-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-sm border border-oxblood-700 bg-oxblood-600 px-3 py-1 text-xs text-parchment-50"
              >
                Place Note
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PDF Stage */}
      <div
        ref={pageWrapperRef}
        onClick={onPageClick}
        className="relative w-full max-w-full overflow-x-auto"
        style={{ touchAction: activeTool === "ink" ? "none" : "pan-y" }}
      >
        <div className="mx-auto flex justify-center">
          <div className="relative" onClick={handleContentTap}>
            <Document
              file={url}
              onLoadSuccess={(info) => {
                void handleLoadSuccess(
                  info as unknown as Parameters<typeof handleLoadSuccess>[0],
                );
                if (typeof window !== "undefined" && window.innerWidth < 768) {
                  setShowHint(true);
                  setTimeout(() => setShowHint(false), 3800);
                }
              }}
              onLoadError={(err) => {
                const msg = err instanceof Error ? err.message : String(err);
                console.error("[pdf] load error", err);
                setLoadError(msg);
              }}
              loading={
                <div className="flex flex-col items-center gap-2 py-16 text-ink-500">
                  <Loader2 className="animate-spin" />
                  <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em]">
                    Loading document…
                  </p>
                </div>
              }
              error={
                <div className="mx-auto max-w-md py-12 text-center">
                  <p className="font-display text-xl text-oxblood-700">
                    Could not load this PDF.
                  </p>
                  <pre className="mt-3 max-h-32 overflow-auto rounded-sm border border-oxblood-600/30 bg-oxblood-50 px-3 py-2 text-left font-mono text-[0.7rem] text-oxblood-700">
                    {loadError ?? "Unknown error"}
                  </pre>
                </div>
              }
              className="shadow-paper-lg"
            >
              <Page
                pageNumber={page}
                width={renderWidth}
                renderTextLayer
                renderAnnotationLayer
                onRenderSuccess={handlePageRenderSuccess}
              />
            </Document>

            {/* Studio Voice BBox subtle reading guide */}
            {renderedPage === page && voicePlaying && studioVoiceBbox && (
              <div
                className="pointer-events-none absolute rounded-sm border-l-2 border-oxblood-600 bg-gold-400/15 transition-all duration-200"
                style={{
                  left: `${Math.max(0, studioVoiceBbox[0] * 100 - 1)}%`,
                  top: `${Math.max(0, studioVoiceBbox[1] * 100 - 0.3)}%`,
                  width: `${Math.min(100, (studioVoiceBbox[2] - studioVoiceBbox[0]) * 100 + 2)}%`,
                  height: `${Math.max(1.6, (studioVoiceBbox[3] - studioVoiceBbox[1]) * 100 + 0.6)}%`,
                }}
              />
            )}

            {/* Saved Highlights & Underlines Overlay */}
            {renderedPage === page && pageHighlights.length > 0 && (
              <div className="pointer-events-none absolute inset-0">
                {pageHighlights.map((n) =>
                  (n.anchor.rects ?? []).map((r, i) => (
                    <span
                      key={`${n.id}-${i}`}
                      className="absolute"
                      style={
                        n.underline
                          ? {
                              left: `${r.x * 100}%`,
                              top: `${(r.y + r.h) * 100 - 0.3}%`,
                              width: `${r.w * 100}%`,
                              height: "2.5px",
                              backgroundColor: n.color ?? "#E8C766",
                              opacity: 0.9,
                            }
                          : {
                              left: `${r.x * 100}%`,
                              top: `${r.y * 100}%`,
                              width: `${r.w * 100}%`,
                              height: `${r.h * 100}%`,
                              backgroundColor: n.color ?? "#E8C766",
                              opacity: 0.38,
                              mixBlendMode: "multiply",
                            }
                      }
                    />
                  )),
                )}
              </div>
            )}

            {/* Freehand Pen Ink & On-Page Callouts SVG Layer */}
            {renderedPage === page &&
              (pageInkItems.length > 0 ||
                liveStroke !== null ||
                activeTool === "ink" ||
                activeTool === "text" ||
                activeTool === "eraser") && (
                <svg
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                  onPointerDown={handleOverlayPointerDown}
                  onPointerMove={handleOverlayPointerMove}
                  onPointerUp={handleOverlayPointerUp}
                  className={
                    "absolute inset-0 h-full w-full " +
                    (activeTool === "ink" ||
                    activeTool === "text" ||
                    activeTool === "eraser"
                      ? "cursor-crosshair pointer-events-auto"
                      : "pointer-events-none")
                  }
                >
                  {pageInkItems.map((it) => {
                    if (it.type === "ink" && it.points && it.points.length >= 2) {
                      const pts = it.points
                        .map(([px, py]) => `${px * 1000},${py * 1000}`)
                        .join(" ");
                      return (
                        <polyline
                          key={it.id}
                          points={pts}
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
                  {liveStroke && liveStroke.length >= 2 && (
                    <polyline
                      points={liveStroke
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

            {/* Rendered Direct On-Page Sticky Callouts */}
            {renderedPage === page &&
              pageInkItems
                .filter((it) => it.type === "text" && it.text)
                .map((it) => (
                  <div
                    key={it.id}
                    style={{
                      left: `${(it.x ?? 0.1) * 100}%`,
                      top: `${(it.y ?? 0.1) * 100}%`,
                      borderColor: swatchHexFor(it.color),
                    }}
                    className="absolute z-10 max-w-[190px] rounded-sm border-l-4 bg-[#FFFBEB] px-2 py-1 text-[11px] leading-snug text-[#1A1410] shadow-md"
                  >
                    {it.text}
                  </div>
                ))}
          </div>
        </div>
      </div>

      {/* Contextual tap menu */}
      {tapMenu && (
        <div className="fixed inset-0 z-40" onClick={() => setTapMenu(null)}>
          <div
            className="absolute -translate-x-1/2 -translate-y-full rounded-md border ml-hairline bg-parchment-50 p-1 shadow-paper-lg"
            style={{ left: tapMenu.x, top: tapMenu.y - 8 }}
            onClick={(e) => e.stopPropagation()}
          >
            {tapMenu.note && tapMenu.note.id !== "__tap__" ? (
              <div className="flex items-center gap-1">
                {onPlayFromPage && (
                  <button
                    type="button"
                    onClick={() => {
                      onPlayFromPage(page, tapMenu.note?.quote);
                      setTapMenu(null);
                    }}
                    className="flex items-center gap-1 rounded-sm px-2.5 py-1.5 text-xs text-ink-800 hover:bg-parchment-100"
                  >
                    <Play size={13} /> Speak
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void removeHighlight(tapMenu.note!.id)}
                  className="flex items-center gap-1 rounded-sm px-2.5 py-1.5 text-xs text-oxblood-700 hover:bg-oxblood-50"
                >
                  <Trash2 size={13} /> Remove
                </button>
              </div>
            ) : (
              onPlayFromPage && (
                <button
                  type="button"
                  onClick={() => {
                    onPlayFromPage(page, tapMenu.note?.quote);
                    setTapMenu(null);
                  }}
                  className="flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium text-ink-800 hover:bg-parchment-100"
                >
                  <Play size={13} className="text-oxblood-700" />
                  Read aloud from here
                </button>
              )
            )}
          </div>
        </div>
      )}

      {numPages && showHint && (
        <div className="pointer-events-none fixed inset-x-0 bottom-16 z-20 mx-auto max-w-sm rounded-sm bg-ink-900/85 px-4 py-2 text-center font-mono text-[0.62rem] uppercase tracking-[0.14em] text-parchment-50 shadow-paper-lg md:hidden">
          Tap words to speak · Pinch to zoom · Swipe pages
        </div>
      )}

      {/* Contents, Smart Auto-TOC, Chapter Mastery & Bookmarks Sidebar */}
      {showToc && (
        <>
          <div
            className="fixed inset-0 z-40 bg-ink-900/35 backdrop-blur-[1px]"
            onClick={() => setShowToc(false)}
          />
          <TocSidebar
            outline={outline}
            isSmartToc={isSmartToc}
            studiedChapters={studiedChapters}
            onToggleStudied={toggleStudiedChapter}
            bookmarks={bookmarks}
            currentPage={page}
            onJump={(p) => {
              jumpTo(p);
              setShowToc(false);
            }}
            onClose={() => setShowToc(false)}
          />
        </>
      )}

      {/* Full-Book Search Drawer */}
      {showSearch && (
        <>
          <div
            className="fixed inset-0 z-40 bg-ink-900/35 backdrop-blur-[1px]"
            onClick={() => setShowSearch(false)}
          />
          <aside className="fixed inset-y-0 right-0 z-50 flex w-80 max-w-[88vw] flex-col border-l ml-hairline bg-parchment-50 shadow-paper-lg">
            <header className="flex items-center justify-between border-b ml-hairline px-4 py-3">
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-700">
                Find in Book
              </p>
              <button
                type="button"
                onClick={() => setShowSearch(false)}
                className="rounded-sm p-1 text-ink-600 hover:bg-parchment-100"
                aria-label="Close search"
              >
                <XIcon size={15} />
              </button>
            </header>
            <form onSubmit={runBookSearch} className="border-b ml-hairline p-3">
              <div className="flex gap-1.5">
                <input
                  autoFocus
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search words, quotes, concepts…"
                  className="min-w-0 flex-1 rounded-sm border border-ink-500/30 bg-parchment-50 px-2.5 py-1.5 text-xs text-ink-900"
                />
                <button
                  type="submit"
                  disabled={searching}
                  className="rounded-sm border border-oxblood-700 bg-oxblood-600 px-3 py-1.5 font-mono text-[0.6rem] uppercase text-parchment-50"
                >
                  {searching ? "…" : "Find"}
                </button>
              </div>
            </form>
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {searchResults.length === 0 ? (
                <p className="py-6 text-center text-xs text-ink-500">
                  {searching
                    ? "Scanning every page…"
                    : "Enter any phrase to search across all pages."}
                </p>
              ) : (
                searchResults.map((hit, idx) => (
                  <button
                    key={`${hit.page}-${idx}`}
                    type="button"
                    onClick={() => {
                      jumpTo(hit.page);
                      setShowSearch(false);
                    }}
                    className="block w-full rounded-sm border ml-hairline bg-parchment-100/50 p-2.5 text-left transition-colors hover:border-oxblood-600/40 hover:bg-parchment-100"
                  >
                    <div className="flex items-center justify-between font-mono text-[0.58rem] uppercase tracking-[0.12em] text-oxblood-700">
                      <span className="truncate">{hit.chapter}</span>
                      <span>
                        p.{hit.page} ({hit.count})
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-snug text-ink-800">
                      {hit.snippet}
                    </p>
                  </button>
                ))
              )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// QuickNoteSheet — attach note or action item to selected highlight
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/35 backdrop-blur-[1px]"
      onClick={onCancel}
    >
      <div
        className="ml-card w-full max-w-xl rounded-b-none px-5 pb-6 pt-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink-500/25" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[0.62rem] uppercase tracking-[0.18em] text-oxblood-700">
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
                  "rounded-full border px-2 py-0.5 font-mono text-[0.58rem] uppercase " +
                  (noteType === nt
                    ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                    : "border-ink-500/25 text-ink-700")
                }
              >
                {nt}
              </button>
            ))}
          </div>
        </div>

        <blockquote
          className="mt-2 max-h-24 overflow-auto border-l-2 pl-3 font-display text-sm italic leading-relaxed text-ink-800"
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
                (color === c.hex ? "ring-2 ring-ink-700/40 ring-offset-1" : "")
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
          className="mt-3 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900 placeholder:text-ink-500/70 focus:border-ink-700 focus:outline-none"
        />

        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-sm border border-ink-500/30 px-4 py-2 text-sm text-ink-800 hover:bg-parchment-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(color, body, noteType)}
            className="inline-flex items-center gap-1.5 rounded-sm border border-oxblood-700 bg-oxblood-600 px-4 py-2 text-sm font-medium text-parchment-50 hover:bg-oxblood-700"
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
// Outline resolution + Contents / Mastery / Bookmarks Sidebar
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
        const resolved = (await getDestination(item.dest)) as unknown[] | null;
        destArr = resolved;
      }
      if (destArr && destArr.length > 0) {
        const ref = destArr[0];
        if (ref) {
          const pIdx = await getPageIndex(ref);
          if (typeof pIdx === "number" && Number.isFinite(pIdx)) page = pIdx + 1;
        }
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

function TocSidebar({
  outline,
  isSmartToc,
  studiedChapters,
  onToggleStudied,
  bookmarks,
  currentPage,
  onJump,
  onClose,
}: {
  outline: TocNode[] | null;
  isSmartToc: boolean;
  studiedChapters: string[];
  onToggleStudied: (id: string) => void;
  bookmarks: StudioBookmark[];
  currentPage: number;
  onJump: (page: number) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"toc" | "bookmarks">("toc");
  const [filter, setFilter] = useState("");

  const totalTop = outline?.length ?? 0;
  const completedTop = (outline ?? []).filter((n) =>
    studiedChapters.includes(n.id),
  ).length;
  const masteryPct =
    totalTop > 0 ? Math.round((completedTop / totalTop) * 100) : 0;

  const filteredOutline = useMemo(() => {
    if (!outline) return null;
    const q = filter.trim().toLowerCase();
    if (!q) return outline;
    return outline.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.children.some((c) => c.title.toLowerCase().includes(q)),
    );
  }, [outline, filter]);

  return (
    <aside className="fixed inset-y-0 left-0 z-50 flex w-80 max-w-[88vw] flex-col border-r ml-hairline bg-parchment-50 shadow-paper-lg">
      <header className="border-b ml-hairline px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-700">
              Study Contents
            </p>
            {isSmartToc && (
              <span className="rounded-full bg-gold-400/20 px-2 py-0.5 font-mono text-[0.55rem] uppercase text-gold-600">
                Smart Outline
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm p-1 text-ink-600 hover:bg-parchment-100"
            aria-label="Close contents"
          >
            <XIcon size={14} />
          </button>
        </div>

        {totalTop > 0 && (
          <div className="mt-2">
            <div className="flex items-center justify-between font-mono text-[0.58rem] text-ink-600">
              <span>
                {completedTop} of {totalTop} sections mastered
              </span>
              <span>{masteryPct}%</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-parchment-200">
              <div
                className="h-full bg-forest-600 transition-all"
                style={{ width: `${masteryPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="mt-2.5 flex gap-1 font-mono text-[0.6rem] uppercase tracking-[0.12em]">
          <button
            type="button"
            onClick={() => setTab("toc")}
            className={
              "flex-1 rounded-sm border py-1 " +
              (tab === "toc"
                ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                : "border-ink-500/25 text-ink-700")
            }
          >
            Chapters ({totalTop})
          </button>
          <button
            type="button"
            onClick={() => setTab("bookmarks")}
            className={
              "flex-1 rounded-sm border py-1 " +
              (tab === "bookmarks"
                ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                : "border-ink-500/25 text-ink-700")
            }
          >
            Bookmarks ({bookmarks.length})
          </button>
        </div>
      </header>

      {tab === "toc" ? (
        <>
          {totalTop > 4 && (
            <div className="border-b ml-hairline px-3 py-2">
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter chapters or topics…"
                className="w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-1 text-xs text-ink-900"
              />
            </div>
          )}
          <div className="flex-1 overflow-y-auto px-2 py-2.5">
            {!filteredOutline || filteredOutline.length === 0 ? (
              <p className="px-3 py-6 text-center font-mono text-[0.62rem] uppercase tracking-[0.14em] text-ink-500">
                {outline === null
                  ? "Scanning document headings…"
                  : "No chapters detected."}
              </p>
            ) : (
              <ul className="space-y-0.5">
                {filteredOutline.map((node) => (
                  <TocEntry
                    key={node.id}
                    node={node}
                    depth={0}
                    currentPage={currentPage}
                    studiedChapters={studiedChapters}
                    onToggleStudied={onToggleStudied}
                    onJump={onJump}
                  />
                ))}
              </ul>
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {bookmarks.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-500">
              No bookmarked pages yet. Tap the bookmark icon in the toolbar (or press Ctrl+D) on any page.
            </p>
          ) : (
            bookmarks.map((bm) => (
              <button
                key={bm.page}
                type="button"
                onClick={() => onJump(bm.page)}
                className="flex w-full items-center justify-between rounded-sm border ml-hairline bg-parchment-100/50 px-3 py-2 text-left text-xs text-ink-800 hover:bg-parchment-100"
              >
                <span className="truncate font-medium">{bm.title}</span>
                <span className="ml-2 shrink-0 font-mono text-[0.6rem] text-oxblood-700">
                  p.{bm.page}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </aside>
  );
}

function TocEntry({
  node,
  depth,
  currentPage,
  studiedChapters,
  onToggleStudied,
  onJump,
}: {
  node: TocNode;
  depth: number;
  currentPage: number;
  studiedChapters: string[];
  onToggleStudied: (id: string) => void;
  onJump: (page: number) => void;
}) {
  const [open, setOpen] = useState(depth < 1);
  const hasChildren = node.children.length > 0;
  const isStudied = studiedChapters.includes(node.id);
  const isCurrent =
    node.page !== undefined &&
    node.page <= currentPage &&
    (node.children.length === 0 ||
      currentPage <
        Math.min(
          ...node.children
            .map((c) => c.page)
            .filter((p): p is number => p !== undefined),
          Infinity,
        ));

  return (
    <li>
      <div
        className={
          "group flex items-center gap-1 rounded-sm px-1.5 py-1 transition-colors " +
          (isCurrent ? "bg-oxblood-50" : "hover:bg-parchment-100")
        }
        style={{ paddingLeft: `${0.35 + depth * 0.7}rem` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="shrink-0 rounded-sm p-0.5 text-ink-500 hover:text-ink-900"
            aria-label={open ? "Collapse" : "Expand"}
          >
            {open ? <ChevronDown size={12} /> : <ChevronRightSmall size={12} />}
          </button>
        ) : (
          <span className="w-3.5 shrink-0" />
        )}

        <input
          type="checkbox"
          checked={isStudied}
          onChange={() => onToggleStudied(node.id)}
          title="Mark section completed"
          aria-label={`Mark ${node.title} completed`}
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
              : "cursor-default text-ink-500") +
            (isCurrent ? " font-medium text-oxblood-700" : "") +
            (isStudied ? " opacity-75" : "")
          }
        >
          {node.title}
        </button>

        {node.page !== undefined && (
          <span className="shrink-0 font-mono text-[0.58rem] text-ink-500">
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
              currentPage={currentPage}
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
