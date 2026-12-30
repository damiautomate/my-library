"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  Crosshair,
  Headphones,
  Highlighter,
  Loader2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  X as XIcon,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getBook } from "@/lib/books";
import { getProgress } from "@/lib/progress";
import { chapterForPage } from "@/lib/chapters";
import {
  chapterForPageIndex,
  createNote,
  emptyAnchor,
  type NoteSeed,
} from "@/lib/notes";
import type { NormRect, PdfJsDocLike } from "@/lib/studio-pdf-model";
import {
  AMBIENCE_PLAYSTATE_EVENT,
  getStudioAmbienceEngine,
  loadAmbienceSettings,
  saveAmbienceSettings,
} from "@/lib/studio-ambience";
import { STUDIO_SPEEDS, STUDIO_VOICES } from "@/lib/studio-voices";
import type { Book, NoteRect } from "@/lib/types";
import type {
  NarratingParagraph,
  VoiceReaderHandle,
} from "@/components/readers/VoiceReader";
import type {
  StudioNarrationState,
  StudioNeuralHandle,
} from "./StudioNeuralPlayer";
import { AmbienceControl, AmbienceEngineHost } from "./AmbienceControl";
import { DuoControl } from "./DuoControl";
import { ImmersiveListeningModal } from "./ImmersiveListeningModal";
import type { PodcastStyle } from "@/app/api/ai/chapter-podcast/route";

const VoiceReader = dynamic(
  () => import("@/components/readers/VoiceReader").then((m) => m.VoiceReader),
  { ssr: false },
);

const StudioNeuralPlayer = dynamic(
  () => import("./StudioNeuralPlayer").then((m) => m.StudioNeuralPlayer),
  { ssr: false },
);

/**
 * High-frequency word/line karaoke state isolated into its own context so
 * ReadPage and PDFReader's full page list NEVER re-render on every spoken word!
 */
export interface BookKaraokeValue {
  playing: boolean;
  paused: boolean;
  spokenPage: number | null;
  sentenceIndex: number | null;
  wordIndex: number | null;
  sentenceText: string;
  words: string[];
  lineRects: NormRect[];
  wordRect: NormRect | null;
  bbox: NormRect | null;
  followSpeech: boolean;
}

const inertKaraoke: BookKaraokeValue = {
  playing: false,
  paused: false,
  spokenPage: null,
  sentenceIndex: null,
  wordIndex: null,
  sentenceText: "",
  words: [],
  lineRects: [],
  wordRect: null,
  bbox: null,
  followSpeech: true,
};

const KaraokeCtx = createContext<BookKaraokeValue>(inertKaraoke);

export function useBookKaraoke(): BookKaraokeValue {
  return useContext(KaraokeCtx);
}

/**
 * Low-frequency stable controls & session context — only changes on play/pause,
 * page changes, or UI toggles (never on per-word ticks!).
 */
interface BookAudioValue {
  hasVoice: boolean;
  ready: boolean;
  playing: boolean;
  paused: boolean;
  narratingPage: number | null;
  narratingParagraph: NarratingParagraph | null;
  followSpeech: boolean;
  page: number | null;
  toggle: () => void;
  nudge: (seconds: number) => void;
  stepParagraph: (dir: 1 | -1) => void;
  playFromPage: (page: number, snippet?: string) => void;
  seekToSentence: (page: number, sentenceIndex: number) => void;
  syncVoiceToPage: (page: number, opts?: { clearPaused?: boolean }) => void;
  setExternalPage: (page: number | null) => void;
  registerPdfDoc: (doc: PdfJsDocLike | null) => void;
  registerLocateHandler: (
    fn: ((page: number, relY?: number, sentenceIndex?: number | null) => void) | null,
  ) => void;
  userDetachedFollow: boolean;
  setUserDetachedFollow: (v: boolean) => void;
  dockMinimized: boolean;
  setDockMinimized: (v: boolean) => void;
  immersiveOpen: boolean;
  setImmersiveOpen: (v: boolean) => void;
  expanded: boolean;
  setExpanded: (v: boolean) => void;
  currentSeed: () => NoteSeed;
}

const inert: BookAudioValue = {
  hasVoice: false,
  ready: false,
  playing: false,
  paused: false,
  narratingPage: null,
  narratingParagraph: null,
  followSpeech: true,
  page: null,
  toggle: () => {},
  nudge: () => {},
  stepParagraph: () => {},
  playFromPage: () => {},
  seekToSentence: () => {},
  syncVoiceToPage: () => {},
  setExternalPage: () => {},
  registerPdfDoc: () => {},
  registerLocateHandler: () => {},
  userDetachedFollow: false,
  setUserDetachedFollow: () => {},
  dockMinimized: false,
  setDockMinimized: () => {},
  immersiveOpen: false,
  setImmersiveOpen: () => {},
  expanded: false,
  setExpanded: () => {},
  currentSeed: () => ({ type: "reflection" }),
};

const Ctx = createContext<BookAudioValue | null>(null);

export function useBookAudio(): BookAudioValue {
  return useContext(Ctx) ?? inert;
}

export function BookAudioProvider({
  bookId,
  children,
}: {
  bookId: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isReadRoute = Boolean(pathname?.includes(`/book/${bookId}/read`));
  const { firebaseUser } = useAuth();

  const [book, setBook] = useState<Book | null>(null);
  const [resume, setResume] = useState<{
    initialPage?: number;
    initialSentence?: number;
    initialWord?: number | null;
    initialVoice?: string;
    initialSegmentIndex?: number;
    initialSeconds?: number;
  } | null>(null);

  const [sharedPdfDoc, setSharedPdfDoc] = useState<PdfJsDocLike | null>(null);
  const [engineMode, setEngineMode] = useState<"studio" | "recorded">("studio");
  const [playing, setPlaying] = useState(false);
  const [narratingPage, setNarratingPage] = useState<number | null>(null);
  const [narratingParagraph, setNarratingParagraph] =
    useState<NarratingParagraph | null>(null);
  const [followSpeech, setFollowSpeech] = useState<boolean>(true);
  const [studioState, setStudioState] = useState<StudioNarrationState | null>(
    null,
  );
  const [page, setPage] = useState<number | null>(null);
  const [externalPage, setExternalPageState] = useState<number | null>(null);
  const [userDetachedFollow, setUserDetachedFollow] = useState(false);
  const [dockMinimized, setDockMinimized] = useState(false);
  const [immersiveOpen, setImmersiveOpen] = useState(false);
  const [podcastLaunchStyle, setPodcastLaunchStyle] = useState<PodcastStyle | null>(null);
  const [podcastPlaying, setPodcastPlaying] = useState(false);
  const [showTeleprompter, setShowTeleprompter] = useState(true);
  const [sleepPopoverOpen, setSleepPopoverOpen] = useState(false);
  const [customSleepMin, setCustomSleepMin] = useState("");
  const [studioReady, setStudioReady] = useState(false);
  const [legacyReady, setLegacyReady] = useState(false);
  const [spokenHlSaved, setSpokenHlSaved] = useState(false);
  const [savingSpokenHl, setSavingSpokenHl] = useState(false);

  const legacyRef = useRef<VoiceReaderHandle | null>(null);
  const studioRef = useRef<StudioNeuralHandle | null>(null);
  const studioStateRef = useRef<StudioNarrationState | null>(null);
  studioStateRef.current = studioState;

  const handleStudioControlsReady = useCallback(
    (h: StudioNeuralHandle | null) => {
      studioRef.current = h;
      setStudioReady(Boolean(h));
    },
    [],
  );
  const locateHandlerRef = useRef<
    ((page: number, relY?: number, sentenceIndex?: number | null) => void) | null
  >(null);

  useEffect(() => {
    if (!bookId) return;
    let cancelled = false;
    setSharedPdfDoc(null);
    getBook(bookId)
      .then((b) => {
        if (!cancelled) {
          setBook(b);
          if (
            b &&
            !b.pdf_url &&
            b.voice_segments &&
            b.voice_segments.length > 0
          ) {
            setEngineMode("recorded");
          } else {
            setEngineMode("studio");
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  useEffect(() => {
    if (!firebaseUser || !bookId) return;
    let cancelled = false;
    // Compare BOTH local manual resume (`ml.resume.*`) and voice cursor (`ml.voiceCursor.*`) against Firestore!
    let localResume: { page?: number; updatedAt?: number } | null = null;
    let localCursor: {
      page?: number;
      sentence?: number;
      word?: number | null;
      seconds?: number;
      updatedAt?: number;
    } | null = null;
    try {
      const rraw = window.localStorage.getItem(
        `ml.resume.${firebaseUser.uid}.${bookId}`,
      );
      if (rraw) localResume = JSON.parse(rraw);
      const raw = window.localStorage.getItem(
        `ml.voiceCursor.${firebaseUser.uid}.${bookId}`,
      );
      if (raw) localCursor = JSON.parse(raw);
    } catch {}

    getProgress(firebaseUser.uid, bookId)
      .then((p) => {
        if (cancelled) return;
        const cloudMs =
          (
            p?.last_read_at as { toMillis?: () => number } | undefined
          )?.toMillis?.() ?? 0;
        const resumeTs =
          localResume && typeof localResume.page === "number" && localResume.page >= 1
            ? (localResume.updatedAt ?? 0)
            : 0;
        const voiceTs =
          localCursor && typeof localCursor.page === "number" && localCursor.page >= 1
            ? (localCursor.updatedAt ?? 0)
            : 0;

        let chosenPage = p?.current_page;
        let chosenSent = p?.current_sentence;
        let chosenWord = p?.current_word ?? null;
        let chosenSec = p?.current_voice_seconds;

        if (resumeTs > voiceTs && resumeTs > cloudMs + 1500) {
          // User manually scrolled/jumped more recently than voice or cloud
          chosenPage = localResume!.page;
          if (chosenPage !== p?.current_page) {
            chosenSent = 0;
            chosenWord = null;
            chosenSec = 0;
          }
        } else if (voiceTs >= resumeTs && voiceTs > cloudMs + 1500) {
          chosenPage = localCursor!.page;
          chosenSent = localCursor!.sentence;
          chosenWord = localCursor!.word ?? null;
          chosenSec = localCursor!.seconds;
        } else if (chosenPage == null) {
          chosenPage = localResume?.page ?? localCursor?.page;
        }

        setResume({
          initialPage: chosenPage,
          initialSentence: chosenSent,
          initialWord: chosenWord,
          initialVoice: p?.preferred_voice,
          initialSegmentIndex: p?.current_voice_segment_index,
          initialSeconds: chosenSec,
        });
        setPage(chosenPage ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          const fallbackPage =
            (localResume?.updatedAt ?? 0) >= (localCursor?.updatedAt ?? 0)
              ? (localResume?.page ?? localCursor?.page)
              : (localCursor?.page ?? localResume?.page);
          setResume(
            fallbackPage
              ? {
                  initialPage: fallbackPage,
                  initialSentence:
                    fallbackPage === localCursor?.page ? localCursor?.sentence : 0,
                  initialWord:
                    fallbackPage === localCursor?.page ? localCursor?.word : null,
                  initialSeconds:
                    fallbackPage === localCursor?.page ? localCursor?.seconds : 0,
                }
              : {},
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, bookId]);

  const hasStudio = Boolean(book?.pdf_url);
  const hasRecorded = Boolean(
    book?.voice_segments && book.voice_segments.length > 0,
  );
  const hasVoice = hasStudio || hasRecorded;
  const activeEngine =
    engineMode === "studio" && hasStudio
      ? "studio"
      : hasRecorded
        ? "recorded"
        : "studio";

  const idTokenGetter = useCallback(
    async (forceRefresh = false) => {
      if (!firebaseUser) return null;
      try {
        return await firebaseUser.getIdToken(forceRefresh);
      } catch {
        return null;
      }
    },
    [firebaseUser],
  );

  const handleStudioStateChange = useCallback((s: StudioNarrationState) => {
    setStudioState(s);
    setPlaying((prev) => (prev === s.playing ? prev : s.playing));
    setPage((prev) => (prev === s.page ? prev : s.page));
    setFollowSpeech((prev) =>
      prev === s.followSpeech ? prev : s.followSpeech,
    );
    const nextNarr = s.playing && s.followSpeech ? s.page : null;
    setNarratingPage((prev) => (prev === nextNarr ? prev : nextNarr));
  }, []);

  const toggle = useCallback(() => {
    setUserDetachedFollow(false);
    if (activeEngine === "studio") {
      void studioRef.current?.togglePlay();
    } else {
      void legacyRef.current?.togglePlay();
    }
  }, [activeEngine]);

  const nudge = useCallback(
    (s: number) => {
      if (activeEngine === "studio") {
        studioRef.current?.nudgeSeconds(s);
      } else {
        if (s < 0) legacyRef.current?.nudgeBackward(-s);
        else legacyRef.current?.nudgeForward(s);
      }
    },
    [activeEngine],
  );

  const stepParagraph = useCallback(
    (d: 1 | -1) => {
      setUserDetachedFollow(false);
      if (activeEngine === "studio") {
        studioRef.current?.stepSentence(d);
      } else {
        legacyRef.current?.stepParagraph(d);
      }
    },
    [activeEngine],
  );

  const playFromPage = useCallback(
    (p: number, snippet?: string) => {
      setUserDetachedFollow(false);
      if (activeEngine === "studio") {
        void studioRef.current?.playFromPage(p, snippet);
      } else {
        void legacyRef.current?.playFromPage(p);
      }
    },
    [activeEngine],
  );

  const seekToSentence = useCallback(
    (p: number, sentenceIndex: number) => {
      setUserDetachedFollow(false);
      if (activeEngine === "studio") {
        void studioRef.current?.seekToSentence(p, sentenceIndex);
      } else {
        void legacyRef.current?.playFromPage(p);
      }
    },
    [activeEngine],
  );

  const syncVoiceToPage = useCallback(
    (p: number, opts?: { clearPaused?: boolean }) => {
      if (activeEngine === "studio") {
        studioRef.current?.syncCursorToPage(p, opts);
      }
    },
    [activeEngine],
  );

  const setExternalPage = useCallback(
    (p: number | null) => setExternalPageState(p),
    [],
  );

  const registerPdfDoc = useCallback((doc: PdfJsDocLike | null) => {
    setSharedPdfDoc(doc);
  }, []);

  const registerLocateHandler = useCallback(
    (fn: ((page: number, relY?: number, sentenceIndex?: number | null) => void) | null) => {
      locateHandlerRef.current = fn;
    },
    [],
  );

  // 1-Tap "Highlight Currently Spoken Line" directly from Voice Dock (works in Liquid Mode & PDF Mode without pausing!)
  const handleHighlightSpoken = useCallback(async () => {
    const ss = studioStateRef.current;
    if (!firebaseUser || !book || !ss || savingSpokenHl) return;
    const text = (ss.sentenceText || "").trim();
    if (!text || text.length < 4 || text.startsWith("Press Play") || text.startsWith("Opening document")) {
      return;
    }
    setSavingSpokenHl(true);
    try {
      const rects: NoteRect[] = (ss.lineRects || [])
        .map((r) => ({
          x: Number(Math.max(0, Math.min(1, r[0])).toFixed(4)),
          y: Number(Math.max(0, Math.min(1, r[1])).toFixed(4)),
          w: Number(Math.max(0, Math.min(1 - r[0], r[2] - r[0])).toFixed(4)),
          h: Number(Math.max(0, Math.min(1 - r[1], r[3] - r[1])).toFixed(4)),
        }))
        .filter((r) => r.w > 0.002 && r.h > 0.002);
      const ch = chapterForPageIndex(book.epub_chapter_map, ss.page);
      await createNote(firebaseUser.uid, book.id, {
        type: "highlight",
        quote: text,
        color: "#E8C766",
        body: "",
        anchor: {
          ...emptyAnchor("pdf"),
          chapter_index: ch.index,
          chapter_title: ch.title,
          page: ss.page,
          paragraph_index: ss.sentenceIndex,
          rects: rects.length > 0 ? rects : null,
        },
      });
      setSpokenHlSaved(true);
      window.setTimeout(() => setSpokenHlSaved(false), 1800);
    } catch (err) {
      console.error("[voice] quick highlight failed", err);
    } finally {
      setSavingSpokenHl(false);
    }
  }, [firebaseUser, book, savingSpokenHl]);

  // Read live studioState from ref so currentSeed identity stays 100% stable!
  const currentSeed = useCallback((): NoteSeed => {
    const ss = studioStateRef.current;
    const ch = chapterForPageIndex(book?.epub_chapter_map, page ?? undefined);
    const quoteText =
      activeEngine === "studio"
        ? (ss?.sentenceText ?? "")
        : (narratingParagraph?.text ?? "");
    return {
      type: "reflection",
      quote: quoteText,
      anchor: {
        ...emptyAnchor("audio"),
        chapter_index: ch.index,
        chapter_title: ch.title,
        page,
        paragraph_index:
          activeEngine === "studio"
            ? (ss?.sentenceIndex ?? null)
            : (narratingParagraph?.paragraphIndex ?? null),
      },
    };
  }, [book, page, activeEngine, narratingParagraph]);

  // Global keyboard shortcuts on /read:
  // Space = Play/Pause, [ = Prev Sentence, ] = Next Sentence, F = Toggle Follow
  useEffect(() => {
    if (!isReadRoute || !hasVoice) return;
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      } else if (e.key === "[") {
        e.preventDefault();
        stepParagraph(-1);
      } else if (e.key === "]") {
        e.preventDefault();
        stepParagraph(1);
      } else if (e.key.toLowerCase() === "f" && activeEngine === "studio") {
        e.preventDefault();
        const curFollow = studioStateRef.current?.followSpeech ?? true;
        studioRef.current?.setFollowSpeech(!curFollow);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isReadRoute, hasVoice, toggle, stepParagraph, activeEngine]);

  const ready = activeEngine === "studio" ? studioReady : legacyReady;

  const paused = Boolean(studioState?.paused);
  // Stable low-frequency context value (never invalidated by word ticks!)
  const value = useMemo<BookAudioValue>(
    () => ({
      hasVoice,
      ready,
      playing,
      paused,
      narratingPage,
      narratingParagraph,
      followSpeech,
      page,
      toggle,
      nudge,
      stepParagraph,
      playFromPage,
      seekToSentence,
      syncVoiceToPage,
      setExternalPage,
      registerPdfDoc,
      registerLocateHandler,
      userDetachedFollow,
      setUserDetachedFollow,
      dockMinimized,
      setDockMinimized,
      immersiveOpen,
      setImmersiveOpen,
      expanded: sleepPopoverOpen,
      setExpanded: setSleepPopoverOpen,
      currentSeed,
    }),
    [
      hasVoice,
      ready,
      playing,
      paused,
      narratingPage,
      narratingParagraph,
      followSpeech,
      page,
      toggle,
      nudge,
      stepParagraph,
      playFromPage,
      seekToSentence,
      syncVoiceToPage,
      setExternalPage,
      registerPdfDoc,
      registerLocateHandler,
      userDetachedFollow,
      dockMinimized,
      immersiveOpen,
      sleepPopoverOpen,
      currentSeed,
    ],
  );

  // High-frequency karaoke context value (consumed ONLY by active page overlay & follow controller)
  const karaokeValue = useMemo<BookKaraokeValue>(
    () => ({
      playing,
      paused,
      spokenPage: studioState?.page ?? narratingPage ?? null,
      sentenceIndex: studioState?.sentenceIndex ?? null,
      wordIndex: studioState?.wordIndex ?? null,
      sentenceText: studioState?.sentenceText ?? "",
      words: studioState?.words ?? [],
      lineRects: studioState?.lineRects ?? [],
      wordRect: studioState?.wordRect ?? null,
      bbox: studioState?.bbox ?? null,
      followSpeech: studioState?.followSpeech ?? followSpeech,
    }),
    [playing, studioState, narratingPage, followSpeech],
  );

  const canMount = Boolean(book && firebaseUser && resume && hasVoice);
  const chap = book ? chapterForPage(book.epub_chapter_map, page) : null;
  const activeChapterTitle = (() => {
    const p = studioState?.page ?? externalPage ?? page ?? 1;
    if (book?.smart_outline?.length) {
      let bestTitle = "";
      let bestPg = -1;
      for (const item of book.smart_outline) {
        if (item.page <= p && item.page >= bestPg) {
          bestPg = item.page;
          bestTitle = item.title;
        }
      }
      if (bestTitle) return bestTitle;
    }
    return chap?.title ?? "";
  })();
  const showLocateSpeech =
    (playing || paused) &&
    activeEngine === "studio" &&
    studioState?.page != null &&
    (!studioState.followSpeech ||
      userDetachedFollow ||
      (externalPage != null && externalPage !== studioState.page));

  const [ambienceActive, setAmbienceActive] = useState(false);

  useEffect(() => {
    const syncAmb = () => setAmbienceActive(getStudioAmbienceEngine().getPlaying());
    syncAmb();
    window.addEventListener(AMBIENCE_PLAYSTATE_EVENT, syncAmb);
    return () => window.removeEventListener(AMBIENCE_PLAYSTATE_EVENT, syncAmb);
  }, []);

  // Keep OS Lock-Screen & Notification-Shade Media Player visible whenever EITHER voice OR background soundscape is playing!
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !book) {
      return;
    }
    if (!playing && ambienceActive) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: book.title,
          artist: "Background Soundscape · My Library Studio",
          album: activeChapterTitle || `Page ${page ?? 1}`,
          artwork: book.cover_url
            ? [{ src: book.cover_url, sizes: "512x512", type: "image/jpeg" }]
            : [],
        });
        navigator.mediaSession.playbackState = "playing";
        navigator.mediaSession.setActionHandler("play", () => {
          toggle();
        });
        navigator.mediaSession.setActionHandler("pause", () => {
          const cur = loadAmbienceSettings();
          saveAmbienceSettings({ ...cur, preset: "off" });
          getStudioAmbienceEngine().stop(300);
          try {
            navigator.mediaSession.playbackState = "paused";
          } catch {}
        });
      } catch {}
    } else if (!playing && !ambienceActive) {
      try {
        navigator.mediaSession.playbackState = "paused";
      } catch {}
    }
  }, [playing, ambienceActive, book, activeChapterTitle, page, toggle]);

  return (
    <Ctx.Provider value={value}>
      <KaraokeCtx.Provider value={karaokeValue}>
        {children}

        {/* Always-mounted headless Studio Ambience Engine + AI Dynamic Score Director */}
        {canMount && (
          <AmbienceEngineHost
            book={book}
            voicePlaying={playing || podcastPlaying}
            activePage={studioState?.page ?? externalPage ?? page ?? 1}
            totalPages={book?.page_count ?? undefined}
            chapterTitle={activeChapterTitle}
            sentenceText={studioState?.sentenceText ?? ""}
            sharedPdfDoc={sharedPdfDoc}
            idTokenGetter={idTokenGetter}
          />
        )}

        {/* Always-mounted headless Studio Neural engine while inside /book/[bookId]/* */}
        {canMount && hasStudio && (
          <StudioNeuralPlayer
            key={`studio-${book!.id}`}
            book={book!}
            userId={firebaseUser!.uid}
            idTokenGetter={idTokenGetter}
            sharedPdfDoc={sharedPdfDoc}
            initialPage={resume!.initialPage}
            initialSentence={resume!.initialSentence}
            initialWord={resume!.initialWord}
            initialSeconds={resume!.initialSeconds}
            initialVoice={resume!.initialVoice}
            externalPage={playing ? null : externalPage}
            chapterMap={book!.epub_chapter_map}
            onStateChange={handleStudioStateChange}
            onParagraphSync={setNarratingParagraph}
            onControlsReady={handleStudioControlsReady}
          />
        )}

        {/* Legacy Pre-Recorded Voice Engine (hidden when using Studio Neural) */}
        {canMount && hasRecorded && (
          <div
            style={{
              display:
                isReadRoute && activeEngine === "recorded" && sleepPopoverOpen
                  ? "block"
                  : "none",
            }}
            className="fixed inset-x-0 bottom-20 z-40 mx-auto max-w-2xl px-4"
          >
            <div className="ml-card p-4 shadow-paper-lg">
              <VoiceReader
                key={`rec-${book!.id}`}
                segments={book!.voice_segments!}
                userId={firebaseUser!.uid}
                bookId={book!.id}
                initialPage={resume!.initialPage}
                initialSegmentIndex={resume!.initialSegmentIndex}
                initialSeconds={resume!.initialSeconds}
                externalPage={playing ? null : externalPage}
                totalPages={book!.page_count ?? undefined}
                chapterMap={book!.epub_chapter_map}
                bookTitle={book!.title}
                bookAuthors={book!.authors}
                coverUrl={book!.cover_url}
                onPageChange={setPage}
                onNarratingPage={(p) => {
                  if (activeEngine === "recorded") {
                    setNarratingPage(p);
                    if (p != null) setPage(p);
                  }
                }}
                onNarratingParagraph={(info) => {
                  if (activeEngine === "recorded") {
                    setNarratingParagraph(info);
                    if (info) setPage(info.page);
                  }
                }}
                onPlayingChange={(pl) => {
                  if (activeEngine === "recorded") setPlaying(pl);
                }}
                onControlsReady={(h) => {
                  legacyRef.current = h;
                  setLegacyReady(!!h);
                }}
              />
            </div>
          </div>
        )}

        {/* ================================================================
            COMPACT FLOATING PILL WHEN VOICE DOCK IS MINIMIZED (ZEN READING!)
            ================================================================ */}
        {canMount && isReadRoute && dockMinimized && (
          <div className="fixed bottom-4 right-4 z-40 flex items-center gap-1.5 rounded-full border ml-hairline bg-surface/95 px-2.5 py-1.5 shadow-paper-lg backdrop-blur-md">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? "Pause narration" : "Read aloud"}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-oxblood-600 text-white shadow-sm hover:bg-oxblood-700"
            >
              {studioState?.loading ? (
                <Loader2 size={14} className="animate-spin" />
              ) : playing ? (
                <Pause size={14} fill="currentColor" />
              ) : (
                <Play size={14} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            {showLocateSpeech && studioState?.page && (
              <button
                type="button"
                onClick={() => {
                  setUserDetachedFollow(false);
                  studioRef.current?.setFollowSpeech(true);
                  const relY =
                    studioState.wordRect?.[1] ??
                    studioState.lineRects[0]?.[1] ??
                    studioState.bbox?.[1];
                  locateHandlerRef.current?.(
                    studioState.page,
                    relY,
                    studioState.sentenceIndex,
                  );
                }}
                className="inline-flex items-center gap-1 rounded-full bg-oxblood-50 px-2 py-1 text-[11px] font-semibold text-oxblood-700 hover:bg-oxblood-100"
              >
                <Crosshair size={11} />
                p.{studioState.page}
              </button>
            )}
            <AmbienceControl book={book} voicePlaying={playing || podcastPlaying} compact />
            <button
              type="button"
              onClick={() => setImmersiveOpen(true)}
              title="Immersive Listening Mode (L)"
              aria-label="Immersive Listening Mode"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-indigo-500/15 px-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-500/25 dark:text-indigo-300"
            >
              <Headphones size={12} />
            </button>
            <button
              type="button"
              onClick={() => setDockMinimized(false)}
              title="Expand Voice Dock"
              aria-label="Expand Voice Dock"
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-ink-700 hover:bg-parchment-100"
            >
              <Volume2 size={13} className="text-oxblood-600" />
              <ChevronUp size={13} />
            </button>
          </div>
        )}

        {/* ================================================================
            SLEEK CHAPTER-READER-STUDIO VOICE DOCK (Shown on /book/[id]/read)
            ================================================================ */}
        {canMount && isReadRoute && !dockMinimized && (
          <footer
            aria-label="Studio Neural Voice Controls"
            className="fixed inset-x-0 bottom-0 z-40 border-t ml-hairline bg-surface/95 shadow-[0_-6px_28px_rgba(15,23,42,0.08)] backdrop-blur-md"
          >
            <div className="mx-auto max-w-[1600px]">
              {/* Collapsible Live Teleprompter Strip (shown while playing, erroring, or toggled on) */}
              {activeEngine === "studio" &&
                studioState &&
                (showTeleprompter || Boolean(studioState.errorMessage)) && (
                  <div className="flex items-center gap-2.5 border-b ml-hairline bg-parchment-50/80 px-3 py-1 sm:px-5">
                    {studioState.errorMessage ? (
                      <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2 text-xs text-oxblood-700">
                          <AlertCircle size={13} className="shrink-0" />
                          <span className="truncate font-medium">
                            {studioState.errorMessage}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void studioRef.current?.retry()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                        >
                          <RotateCcw size={11} /> Retry
                        </button>
                      </div>
                    ) : (
                      <>
                        <span
                          className={
                            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.65rem] font-semibold " +
                            (studioState.loading
                              ? "bg-gold-50 text-gold-600"
                              : playing
                                ? "bg-oxblood-50 text-oxblood-700"
                                : "bg-parchment-200/80 text-ink-600")
                          }
                        >
                          <span
                            className={
                              "h-1.5 w-1.5 rounded-full " +
                              (studioState.loading
                                ? "animate-pulse bg-gold-500"
                                : playing
                                  ? "animate-pulse bg-oxblood-600"
                                  : "bg-forest-600")
                            }
                          />
                          {studioState.loading
                            ? "Synthesizing…"
                            : playing
                              ? studioState.duoConfig?.enabled
                                ? `🎙️ ${studioState.activeSpeakerVoice} · p.${studioState.page}`
                                : `Page ${studioState.page}`
                              : paused
                                ? `Paused · p. ${studioState.page}`
                                : "Ready"}
                        </span>

                        {studioState.bufferedAheadSec >= 5 && (
                          <span
                            title={`${studioState.bufferedSentences} upcoming sentences pre-buffered in RAM for instant gapless playback`}
                            className="hidden shrink-0 items-center rounded-full bg-forest-50 px-2 py-0.5 font-mono text-[0.64rem] font-semibold text-forest-700 sm:inline-flex"
                          >
                            {studioState.bufferedAheadSec >= 60
                              ? `${Math.floor(studioState.bufferedAheadSec / 60)}m ${studioState.bufferedAheadSec % 60}s buffered`
                              : `${studioState.bufferedAheadSec}s buffered`}
                          </span>
                        )}

                        <p
                          className="min-w-0 flex-1 truncate font-serif text-xs text-ink-700 sm:text-[0.8rem]"
                          title={studioState.sentenceText}
                        >
                          {studioState.words.length > 0
                            ? studioState.words.map((w, i) => (
                                <span
                                  key={i}
                                  className={
                                    (playing || paused) && studioState.wordIndex === i
                                      ? "rounded bg-oxblood-600/15 px-1 font-semibold text-oxblood-700"
                                      : ""
                                  }
                                >
                                  {w}{" "}
                                </span>
                              ))
                            : studioState.sentenceText}
                        </p>

                        {/* 1-Tap Highlight Currently Spoken Passage */}
                        {(playing || paused) && studioState.words.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleHighlightSpoken()}
                            disabled={savingSpokenHl}
                            title="Highlight the sentence currently being read aloud"
                            className={
                              "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.68rem] font-semibold transition-colors " +
                              (spokenHlSaved
                                ? "bg-emerald-600 text-white"
                                : "border border-amber-500/40 bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-300")
                            }
                          >
                            {spokenHlSaved ? (
                              <>
                                <Check size={11} />
                                Highlighted
                              </>
                            ) : (
                              <>
                                <Highlighter size={11} />
                                <span className="hidden xs:inline">Highlight</span>
                              </>
                            )}
                          </button>
                        )}

                        {showLocateSpeech && (
                          <button
                            type="button"
                            onClick={() => {
                              setUserDetachedFollow(false);
                              studioRef.current?.setFollowSpeech(true);
                              if (studioState.page) {
                                const relY =
                                  studioState.wordRect?.[1] ??
                                  studioState.lineRects[0]?.[1] ??
                                  studioState.bbox?.[1];
                                locateHandlerRef.current?.(
                                  studioState.page,
                                  relY,
                                  studioState.sentenceIndex,
                                );
                              }
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-oxblood-600 px-2.5 py-0.5 text-[0.68rem] font-semibold text-white hover:bg-oxblood-700"
                          >
                            <Crosshair size={11} />
                            Locate p.{studioState.page}
                          </button>
                        )}

                        {studioState.sleepLabel && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-oxblood-50 px-2 py-0.5 text-[0.66rem] font-semibold text-oxblood-700">
                            <Moon size={10} />
                            {studioState.sleepLabel}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => setShowTeleprompter(false)}
                          title="Hide caption strip for extra book space"
                          aria-label="Hide caption strip"
                          className="rounded p-0.5 text-ink-400 hover:bg-parchment-200/70 hover:text-ink-800"
                        >
                          <XIcon size={12} />
                        </button>
                      </>
                    )}
                  </div>
                )}

              {/* Compact Main Transport & Direct Voice/Speed Pickers */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-5">
                {/* Left: Prev / Play / Next */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => stepParagraph(-1)}
                    title="Previous sentence ([)"
                    aria-label="Previous sentence"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border ml-hairline bg-parchment-50 text-ink-700 transition-colors hover:bg-parchment-100 hover:text-ink-900"
                  >
                    <SkipBack size={13} />
                  </button>

                  <button
                    type="button"
                    onClick={toggle}
                    title={
                      playing ? "Pause narration (Space)" : "Read aloud (Space)"
                    }
                    aria-label={playing ? "Pause narration" : "Read aloud"}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-oxblood-600 text-white shadow-sm transition-transform hover:bg-oxblood-700 active:scale-95"
                  >
                    {studioState?.loading ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : playing ? (
                      <Pause size={15} fill="currentColor" />
                    ) : (
                      <Play size={15} fill="currentColor" className="ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => stepParagraph(1)}
                    title="Next sentence (])"
                    aria-label="Next sentence"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border ml-hairline bg-parchment-50 text-ink-700 transition-colors hover:bg-parchment-100 hover:text-ink-900"
                  >
                    <SkipForward size={13} />
                  </button>

                  <div className="ml-1 hidden items-center gap-2 xl:flex">
                    <span className="max-w-[180px] truncate text-xs font-semibold text-ink-800">
                      {chap?.title ??
                        (page ? `Page ${page}` : "Studio Neural Voice")}
                    </span>
                    {!showTeleprompter && (
                      <button
                        type="button"
                        onClick={() => setShowTeleprompter(true)}
                        className="rounded-md border ml-hairline bg-parchment-50 px-1.5 py-0.5 text-[10px] font-medium text-ink-500 hover:text-ink-900"
                      >
                        Captions
                      </button>
                    )}
                  </div>
                </div>

                {/* Right: Voice Dropdown, Sample, Speed, Follow, Sleep, Minimize */}
                {activeEngine === "studio" && studioState ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {showLocateSpeech && !showTeleprompter && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserDetachedFollow(false);
                          studioRef.current?.setFollowSpeech(true);
                          if (studioState.page) {
                            const relY =
                              studioState.wordRect?.[1] ??
                              studioState.lineRects[0]?.[1] ??
                              studioState.bbox?.[1];
                            locateHandlerRef.current?.(
                              studioState.page,
                              relY,
                              studioState.sentenceIndex,
                            );
                          }
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-oxblood-600 px-2 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                      >
                        <Crosshair size={11} />
                        p.{studioState.page}
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      {!studioState.duoConfig?.enabled && (
                        <>
                          <select
                            aria-label="Studio Neural Narrator"
                            value={studioState.voiceId}
                            onChange={(e) =>
                              studioRef.current?.setVoice(e.target.value)
                            }
                            className="h-7 max-w-[155px] rounded-lg border ml-hairline bg-parchment-50 px-2 text-xs font-medium text-ink-800 focus:border-oxblood-600 focus:outline-none sm:max-w-[205px]"
                          >
                            {STUDIO_VOICES.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.short} — {v.accent}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => void studioRef.current?.sampleVoice()}
                            disabled={studioState.samplingVoice}
                            title="Preview selected narrator"
                            aria-label="Sample voice"
                            className="hidden h-7 items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2 text-xs font-medium text-ink-700 hover:bg-parchment-100 sm:inline-flex"
                          >
                            {studioState.samplingVoice ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Volume2 size={11} />
                            )}
                            <span className="hidden md:inline">Sample</span>
                          </button>
                        </>
                      )}
                      <DuoControl
                        duoConfig={studioState.duoConfig}
                        activeSpeakerRole={studioState.activeSpeakerRole}
                        onChangeDuo={(patch) => studioRef.current?.setDuoConfig(patch)}
                        onSampleVoice={(v) => void studioRef.current?.sampleVoice(v)}
                        onLaunchPodcast={(style) => {
                          setPodcastLaunchStyle(style);
                          setImmersiveOpen(true);
                        }}
                      />
                    </div>

                    <select
                      aria-label="Playback speed"
                      value={studioState.speed}
                      onChange={(e) =>
                        studioRef.current?.setSpeed(Number(e.target.value))
                      }
                      className="h-7 rounded-lg border ml-hairline bg-parchment-50 px-1.5 font-mono text-xs font-medium text-ink-800 focus:border-oxblood-600 focus:outline-none"
                    >
                      {STUDIO_SPEEDS.map((s) => (
                        <option key={s} value={s}>
                          {s}×
                        </option>
                      ))}
                    </select>

                    {/* Always-accessible Locate Speech button (matches Desktop Studio) */}
                    {studioState.page > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserDetachedFollow(false);
                          studioRef.current?.setFollowSpeech(true);
                          const relY =
                            studioState.wordRect?.[1] ??
                            studioState.lineRects[0]?.[1] ??
                            studioState.bbox?.[1];
                          locateHandlerRef.current?.(
                            studioState.page,
                            relY,
                            studioState.sentenceIndex,
                          );
                        }}
                        title={`Jump straight to spoken word on page ${studioState.page}`}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2 text-xs font-semibold text-ink-700 hover:border-oxblood-600/40 hover:bg-oxblood-50 hover:text-oxblood-700"
                      >
                        <Crosshair size={12} />
                        <span className="hidden sm:inline">Locate</span>
                      </button>
                    )}

                    {/* Follow Speech Toggle */}
                    <button
                      type="button"
                      onClick={() => {
                        const next =
                          userDetachedFollow || !studioState.followSpeech
                            ? true
                            : false;
                        studioRef.current?.setFollowSpeech(next);
                        if (next) {
                          setUserDetachedFollow(false);
                          if (studioState.page) {
                            const relY =
                              studioState.wordRect?.[1] ??
                              studioState.lineRects[0]?.[1] ??
                              studioState.bbox?.[1];
                            locateHandlerRef.current?.(
                              studioState.page,
                              relY,
                              studioState.sentenceIndex,
                            );
                          }
                        }
                      }}
                      title="Auto-scroll page to keep spoken word centered (F)"
                      className={
                        "inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors " +
                        (studioState.followSpeech && !userDetachedFollow
                          ? "border-transparent bg-oxblood-600 text-white shadow-sm hover:bg-oxblood-700"
                          : "ml-hairline bg-parchment-50 text-ink-600 hover:bg-parchment-100")
                      }
                    >
                      <span
                        className={
                          "h-1.5 w-1.5 rounded-full " +
                          (studioState.followSpeech && !userDetachedFollow
                            ? "bg-white"
                            : "bg-ink-400")
                        }
                      />
                      Follow
                    </button>

                    {/* Immersive Audio-First Listening Mode */}
                    <button
                      type="button"
                      onClick={() => setImmersiveOpen(true)}
                      title="Immersive Listening Mode — Audio-reactive visuals & synced captions (L)"
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
                    >
                      <Headphones size={12} />
                      <span className="hidden sm:inline">Listen</span>
                    </button>

                    {/* Background Music & Soundscapes */}
                    <AmbienceControl book={book} voicePlaying={playing || podcastPlaying} />

                    {/* Sleep Timer & Offline Cache Popover Trigger */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setSleepPopoverOpen((v) => !v)}
                        aria-expanded={sleepPopoverOpen}
                        className={
                          "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors " +
                          (sleepPopoverOpen || studioState.sleepLabel
                            ? "border-oxblood-600/40 bg-oxblood-50 text-oxblood-700"
                            : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                        }
                        title="Sleep Timer, Auto-Next Chapter & Offline Audio Cache"
                      >
                        <Moon size={12} />
                        <span className="hidden sm:inline">
                          {studioState.sleepLabel ?? "Sleep"}
                        </span>
                      </button>

                      {sleepPopoverOpen && (
                        <div className="absolute bottom-10 right-0 z-50 w-80 max-w-[92vw] rounded-2xl border ml-hairline bg-surface p-4 shadow-paper-lg">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-900">
                              <Moon size={14} className="text-oxblood-600" />
                              Sleep Timer &amp; Audio
                            </span>
                            <button
                              type="button"
                              onClick={() => setSleepPopoverOpen(false)}
                              className="rounded-lg p-1 text-ink-500 hover:bg-parchment-100"
                              aria-label="Close sleep menu"
                            >
                              <XIcon size={14} />
                            </button>
                          </div>

                          {studioState.sleepLabel && (
                            <div className="mt-3 flex items-center justify-between rounded-xl bg-oxblood-50 px-3 py-2 text-xs">
                              <span className="font-semibold text-oxblood-700">
                                Active: {studioState.sleepLabel}
                              </span>
                              <div className="flex items-center gap-1">
                                {studioState.sleepHasDeadline && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      studioRef.current?.extendSleepMinutes(5)
                                    }
                                    className="rounded-lg bg-surface px-2 py-0.5 font-medium text-ink-700 hover:bg-parchment-100"
                                  >
                                    +5m
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    studioRef.current?.clearSleep()
                                  }
                                  className="rounded-lg bg-oxblood-600 px-2 py-0.5 font-medium text-white hover:bg-oxblood-700"
                                >
                                  Off
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="mt-3 grid grid-cols-3 gap-1.5">
                            {[5, 10, 15, 30, 45, 60].map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() =>
                                  studioRef.current?.setSleepMinutes(m)
                                }
                                className="rounded-xl border ml-hairline bg-parchment-50 py-1.5 text-xs font-medium text-ink-800 hover:bg-parchment-100"
                              >
                                {m} min
                              </button>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              studioRef.current?.toggleSleepEndChapter()
                            }
                            className={
                              "mt-2 w-full rounded-xl border py-2 text-xs font-semibold transition-colors " +
                              (studioState.sleepEndChapter
                                ? "border-transparent bg-oxblood-600 text-white"
                                : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                            }
                          >
                            Stop at End of Current Chapter
                          </button>

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const mins = Number(customSleepMin);
                              if (mins >= 1 && mins <= 360) {
                                studioRef.current?.setSleepMinutes(mins);
                                setCustomSleepMin("");
                              }
                            }}
                            className="mt-2 flex gap-1.5"
                          >
                            <input
                              type="number"
                              min={1}
                              max={360}
                              value={customSleepMin}
                              onChange={(e) =>
                                setCustomSleepMin(e.target.value)
                              }
                              placeholder="Custom minutes…"
                              className="flex-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-xs text-ink-900"
                            />
                            <button
                              type="submit"
                              className="rounded-xl bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                            >
                              Set
                            </button>
                          </form>

                          <div className="mt-3 space-y-2 border-t ml-hairline pt-3 text-xs text-ink-700">
                            <label className="flex cursor-pointer items-center justify-between">
                              <span>Follow speech (auto-scroll)</span>
                              <input
                                type="checkbox"
                                checked={studioState.followSpeech}
                                onChange={(e) =>
                                  studioRef.current?.setFollowSpeech(
                                    e.target.checked,
                                  )
                                }
                              />
                            </label>
                            <label className="flex cursor-pointer items-center justify-between">
                              <span>Auto-continue next chapter</span>
                              <input
                                type="checkbox"
                                checked={studioState.continuousChapter}
                                onChange={(e) =>
                                  studioRef.current?.setContinuousChapter(
                                    e.target.checked,
                                  )
                                }
                              />
                            </label>

                            <button
                              type="button"
                              onClick={() =>
                                void studioRef.current?.precacheOfflinePages()
                              }
                              disabled={studioState.precaching}
                              className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl border border-forest-600/30 bg-forest-50 py-2 text-xs font-semibold text-forest-700 hover:bg-forest-100/60 disabled:opacity-50"
                            >
                              {studioState.precaching ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <CloudDownload size={13} />
                              )}
                              Cache Next 8 Pages Offline
                            </button>
                            {studioState.precacheMsg && (
                              <p className="text-[0.7rem] text-forest-700">
                                {studioState.precacheMsg}
                              </p>
                            )}

                            {hasRecorded && (
                              <button
                                type="button"
                                onClick={() => setEngineMode("recorded")}
                                className="w-full rounded-xl border ml-hairline py-1.5 text-center text-[0.7rem] font-medium text-ink-600 hover:bg-parchment-100"
                              >
                                Switch to Pre-Recorded Segments
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Minimize Voice Dock for Maximum Book Space */}
                    <button
                      type="button"
                      onClick={() => setDockMinimized(true)}
                      title="Minimize Voice Dock for more book space"
                      aria-label="Minimize Voice Dock"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border ml-hairline bg-parchment-50 text-ink-600 hover:bg-parchment-100 hover:text-ink-900"
                    >
                      <ChevronDown size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1.5 text-xs text-ink-600">
                      <Headphones size={13} />
                      Pre-Recorded Voice
                    </span>
                    {hasStudio && (
                      <button
                        type="button"
                        onClick={() => setEngineMode("studio")}
                        className="rounded-lg bg-oxblood-600 px-3 py-1 text-xs font-semibold text-white hover:bg-oxblood-700"
                      >
                        Use Studio Neural (Free)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSleepPopoverOpen((v) => !v)}
                      className="rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-xs font-medium text-ink-700"
                    >
                      Controls
                    </button>
                    <button
                      type="button"
                      onClick={() => setDockMinimized(true)}
                      aria-label="Minimize Voice Dock"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border ml-hairline bg-parchment-50 text-ink-600 hover:bg-parchment-100"
                    >
                      <ChevronDown size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </footer>
        )}

        {/* Full-Viewport 5-Style Immersive Listening Mode + NotebookLM AI Chapter Podcast */}
        {canMount && (
          <ImmersiveListeningModal
            open={immersiveOpen}
            onClose={() => {
              setImmersiveOpen(false);
              setPodcastPlaying(false);
            }}
            book={book}
            userId={firebaseUser?.uid ?? null}
            chapterTitle={activeChapterTitle}
            studioState={studioState}
            studioHandle={studioRef.current}
            idTokenGetter={idTokenGetter}
            playing={playing}
            initialPodcastStyle={podcastLaunchStyle}
            onPodcastConsumed={() => setPodcastLaunchStyle(null)}
            onPodcastPlayingChange={setPodcastPlaying}
            onTogglePlay={toggle}
            onStepSentence={stepParagraph}
            onOpenSleep={() => {
              setImmersiveOpen(false);
              setDockMinimized(false);
              setSleepPopoverOpen(true);
            }}
          />
        )}

        {/* Compact Floating Mini-Player on /book/[id] & /book/[id]/notes whenever Voice OR Background Soundscape is playing */}
        {canMount && !isReadRoute && (playing || ambienceActive) && (
          <div className="fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-full border ml-hairline bg-surface/95 px-3 py-2 shadow-paper-lg backdrop-blur lg:bottom-5">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? "Pause narration" : "Resume narration"}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-oxblood-600 text-white hover:bg-oxblood-700"
            >
              {playing ? (
                <Pause size={14} fill="currentColor" />
              ) : (
                <Play size={14} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <div className="max-w-[165px] pr-1">
              <p className="truncate text-xs font-semibold text-ink-900">
                {book?.title}
              </p>
              <p className="truncate text-[0.68rem] text-ink-500">
                {playing
                  ? `Page ${page ?? 1} · ${studioState?.voiceId ?? "Voice"}`
                  : "Background sound playing"}
              </p>
            </div>
            <AmbienceControl book={book} voicePlaying={playing || podcastPlaying} compact />
          </div>
        )}
      </KaraokeCtx.Provider>
    </Ctx.Provider>
  );
}
