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
import {
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ChevronUp,
  FastForward,
  Headphones,
  Loader2,
  Moon,
  Pause,
  Play,
  Rewind,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getBook } from "@/lib/books";
import { getProgress } from "@/lib/progress";
import { chapterForPage } from "@/lib/chapters";
import { chapterForPageIndex, emptyAnchor, type NoteSeed } from "@/lib/notes";
import type { SmartTocEntry } from "@/lib/studio-pdf-model";
import type { Book } from "@/lib/types";
import type {
  NarratingParagraph,
  VoiceReaderHandle,
} from "@/components/readers/VoiceReader";
import type {
  StudioNarrationState,
  StudioNeuralHandle,
} from "./StudioNeuralPlayer";

const VoiceReader = dynamic(
  () => import("@/components/readers/VoiceReader").then((m) => m.VoiceReader),
  { ssr: false },
);

const StudioNeuralPlayer = dynamic(
  () => import("./StudioNeuralPlayer").then((m) => m.StudioNeuralPlayer),
  { ssr: false },
);

interface BookAudioValue {
  /** True when the book has narration available (Studio Neural PDF or recorded segments). */
  hasVoice: boolean;
  /** True once the engine handle is registered (controls usable). */
  ready: boolean;
  playing: boolean;
  /** Page currently narrated (null when paused) — drives reader highlight. */
  narratingPage: number | null;
  narratingParagraph: NarratingParagraph | null;
  /** Live Studio Neural word-level teleprompter state. */
  studioState: StudioNarrationState | null;
  /** Synthesized Smart Auto-TOC when PDF has no embedded bookmarks. */
  smartOutline: SmartTocEntry[];
  /** Last known page, retained across pauses — for sync + "note this moment". */
  page: number | null;
  toggle: () => void;
  /** Positive = forward, negative = back. */
  nudge: (seconds: number) => void;
  /** Step to previous (-1) or next (+1) sentence/paragraph. */
  stepParagraph: (dir: 1 | -1) => void;
  /** Start narration from a page (and optional selected phrase/word snippet). */
  playFromPage: (page: number, snippet?: string) => void;
  /** Tell the engine where the member is reading (PDF/EPUB), so that when
   *  paused, playback realigns to follow them. Ignored while playing. */
  setExternalPage: (page: number | null) => void;
  expanded: boolean;
  setExpanded: (v: boolean) => void;
  /** Build a note seed for whatever is being narrated right now. */
  currentSeed: () => NoteSeed;
}

const inert: BookAudioValue = {
  hasVoice: false,
  ready: false,
  playing: false,
  narratingPage: null,
  narratingParagraph: null,
  studioState: null,
  smartOutline: [],
  page: null,
  toggle: () => {},
  nudge: () => {},
  stepParagraph: () => {},
  playFromPage: () => {},
  setExternalPage: () => {},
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
  const { firebaseUser } = useAuth();
  const [book, setBook] = useState<Book | null>(null);
  const [resume, setResume] = useState<{
    initialPage?: number;
    initialSentence?: number;
    initialVoice?: string;
    initialSegmentIndex?: number;
    initialSeconds?: number;
  } | null>(null);

  const [engineMode, setEngineMode] = useState<"studio" | "recorded">("studio");
  const [playing, setPlaying] = useState(false);
  const [narratingPage, setNarratingPage] = useState<number | null>(null);
  const [narratingParagraph, setNarratingParagraph] =
    useState<NarratingParagraph | null>(null);
  const [studioState, setStudioState] = useState<StudioNarrationState | null>(
    null,
  );
  const [smartOutline, setSmartOutline] = useState<SmartTocEntry[]>([]);
  const [page, setPage] = useState<number | null>(null);
  const [externalPage, setExternalPageState] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [legacyReady, setLegacyReady] = useState(false);

  const legacyRef = useRef<VoiceReaderHandle | null>(null);
  const studioRef = useRef<StudioNeuralHandle | null>(null);

  useEffect(() => {
    if (!bookId) return;
    let cancelled = false;
    getBook(bookId)
      .then((b) => {
        if (!cancelled) {
          setBook(b);
          if (b && !b.pdf_url && b.voice_segments && b.voice_segments.length > 0) {
            setEngineMode("recorded");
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
    getProgress(firebaseUser.uid, bookId)
      .then((p) => {
        if (cancelled) return;
        setResume({
          initialPage: p?.current_page,
          initialSentence: p?.current_sentence,
          initialVoice: p?.preferred_voice,
          initialSegmentIndex: p?.current_voice_segment_index,
          initialSeconds: p?.current_voice_seconds,
        });
        setPage(p?.current_page ?? null);
      })
      .catch(() => {
        if (!cancelled) setResume({});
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

  const idTokenGetter = useCallback(async () => {
    if (!firebaseUser) return null;
    try {
      return await firebaseUser.getIdToken();
    } catch {
      return null;
    }
  }, [firebaseUser]);

  const handleStudioStateChange = useCallback((s: StudioNarrationState) => {
    setStudioState(s);
    setPlaying(s.playing);
    setPage(s.page);
    setNarratingPage(s.playing && s.followSpeech ? s.page : null);
  }, []);

  const toggle = useCallback(() => {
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
      if (activeEngine === "studio") {
        void studioRef.current?.playFromPage(p, snippet);
      } else {
        void legacyRef.current?.playFromPage(p);
      }
    },
    [activeEngine],
  );

  const setExternalPage = useCallback(
    (p: number | null) => setExternalPageState(p),
    [],
  );

  const currentSeed = useCallback((): NoteSeed => {
    const ch = chapterForPageIndex(book?.epub_chapter_map, page ?? undefined);
    const quoteText =
      activeEngine === "studio"
        ? (studioState?.sentenceText ?? "")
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
            ? (studioState?.sentenceIndex ?? null)
            : (narratingParagraph?.paragraphIndex ?? null),
      },
    };
  }, [book, page, activeEngine, studioState, narratingParagraph]);

  const ready = activeEngine === "studio" ? hasStudio : legacyReady;

  const value = useMemo<BookAudioValue>(
    () => ({
      hasVoice,
      ready,
      playing,
      narratingPage,
      narratingParagraph,
      studioState,
      smartOutline,
      page,
      toggle,
      nudge,
      stepParagraph,
      playFromPage,
      setExternalPage,
      expanded,
      setExpanded,
      currentSeed,
    }),
    [
      hasVoice,
      ready,
      playing,
      narratingPage,
      narratingParagraph,
      studioState,
      smartOutline,
      page,
      toggle,
      nudge,
      stepParagraph,
      playFromPage,
      setExternalPage,
      expanded,
      currentSeed,
    ],
  );

  const canMount = Boolean(book && firebaseUser && resume && hasVoice);
  const chap = book ? chapterForPage(book.epub_chapter_map, page) : null;
  const nowPlaying = chap
    ? `${chap.title}${page ? ` · p.${page}` : ""}`
    : page
      ? `Page ${page}`
      : "Studio Voice";

  return (
    <Ctx.Provider value={value}>
      {children}

      {canMount && (
        <div className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-4xl px-2 pb-2">
          <div className="overflow-hidden rounded-md border ml-hairline bg-parchment-50/95 shadow-paper-lg backdrop-blur">
            {/* Compact live teleprompter strip when collapsed & playing */}
            {!expanded && activeEngine === "studio" && studioState && playing && (
              <div
                onClick={() => setExpanded(true)}
                className="cursor-pointer border-b ml-hairline bg-parchment-100/80 px-3 py-1.5 text-xs text-ink-800"
                title="Tap to open Studio Voice & Sleep Timer settings"
              >
                <p className="line-clamp-1 font-serif">
                  {studioState.words.length > 0
                    ? studioState.words.map((w, i) => (
                        <span
                          key={i}
                          className={
                            studioState.wordIndex === i
                              ? "rounded bg-gold-400/75 px-0.5 font-semibold text-ink-900"
                              : ""
                          }
                        >
                          {w}{" "}
                        </span>
                      ))
                    : studioState.sentenceText}
                </p>
              </div>
            )}

            {/* Slim transport — always visible */}
            <div className="flex items-center gap-2 px-3 py-2">
              <button
                type="button"
                onClick={toggle}
                aria-label={playing ? "Pause" : "Play"}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-oxblood-700 bg-oxblood-600 text-parchment-50 hover:bg-oxblood-700"
              >
                {studioState?.loading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : playing ? (
                  <Pause size={16} fill="currentColor" />
                ) : (
                  <Play size={16} fill="currentColor" />
                )}
              </button>
              <button
                type="button"
                onClick={() => nudge(-15)}
                aria-label="Back 15 seconds"
                className="hidden items-center gap-1 rounded-sm border border-ink-500/20 px-2 py-1 font-mono text-[0.6rem] uppercase tracking-[0.1em] text-ink-700 hover:bg-parchment-100 sm:inline-flex"
              >
                <Rewind size={12} /> 15
              </button>
              <button
                type="button"
                onClick={() => nudge(15)}
                aria-label="Forward 15 seconds"
                className="hidden items-center gap-1 rounded-sm border border-ink-500/20 px-2 py-1 font-mono text-[0.6rem] uppercase tracking-[0.1em] text-ink-700 hover:bg-parchment-100 sm:inline-flex"
              >
                15 <FastForward size={12} />
              </button>
              <button
                type="button"
                onClick={() => stepParagraph(-1)}
                aria-label="Previous sentence"
                title="Previous sentence ([)"
                className="shrink-0 rounded-sm border border-ink-500/20 p-1 text-ink-700 hover:bg-parchment-100"
              >
                <ChevronsLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => stepParagraph(1)}
                aria-label="Next sentence"
                title="Next sentence (])"
                className="shrink-0 rounded-sm border border-ink-500/20 p-1 text-ink-700 hover:bg-parchment-100"
              >
                <ChevronsRight size={15} />
              </button>

              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                {activeEngine === "studio" ? (
                  <Sparkles size={12} className="shrink-0 text-oxblood-700" />
                ) : (
                  <Headphones size={12} className="shrink-0 text-ink-500" />
                )}
                <p className="truncate font-mono text-[0.62rem] uppercase tracking-[0.12em] text-ink-700">
                  {nowPlaying}
                  {activeEngine === "studio" && studioState
                    ? ` · ${studioState.voiceId} ${studioState.speed}×`
                    : ""}
                </p>
                {studioState?.sleepLabel && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-oxblood-50 px-2 py-0.5 font-mono text-[0.58rem] text-oxblood-700">
                    <Moon size={10} />
                    {studioState.sleepLabel}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? "Collapse player" : "Expand voice & sleep timer"}
                className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-ink-500/20 px-2 py-1 font-mono text-[0.58rem] uppercase tracking-[0.1em] text-ink-700 hover:bg-parchment-100"
              >
                <span className="hidden sm:inline">Voice & Sleep</span>
                {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            </div>

            {/* Expanded controls — kept mounted (display:none when collapsed) so audio never interrupts */}
            <div
              style={{ display: expanded ? "block" : "none" }}
              className="border-t ml-hairline p-2.5 sm:p-3.5"
            >
              {hasStudio && hasRecorded && (
                <div className="mb-3 flex items-center gap-1.5 font-mono text-[0.6rem] uppercase tracking-[0.14em]">
                  <button
                    type="button"
                    onClick={() => setEngineMode("studio")}
                    className={
                      "rounded-full border px-2.5 py-1 " +
                      (activeEngine === "studio"
                        ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                        : "border-ink-500/25 bg-parchment-50 text-ink-700")
                    }
                  >
                    Studio Neural (13 Voices · Free)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEngineMode("recorded")}
                    className={
                      "rounded-full border px-2.5 py-1 " +
                      (activeEngine === "recorded"
                        ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                        : "border-ink-500/25 bg-parchment-50 text-ink-700")
                    }
                  >
                    Pre-Recorded Segments
                  </button>
                </div>
              )}

              {hasStudio && (
                <div style={{ display: activeEngine === "studio" ? "block" : "none" }}>
                  <StudioNeuralPlayer
                    ref={studioRef}
                    key={`studio-${book!.id}`}
                    book={book!}
                    userId={firebaseUser!.uid}
                    idTokenGetter={idTokenGetter}
                    initialPage={resume!.initialPage}
                    initialSentence={resume!.initialSentence}
                    initialVoice={resume!.initialVoice}
                    externalPage={playing ? null : externalPage}
                    chapterMap={book!.epub_chapter_map}
                    onStateChange={handleStudioStateChange}
                    onParagraphSync={setNarratingParagraph}
                    onSmartOutlineReady={setSmartOutline}
                  />
                </div>
              )}

              {hasRecorded && (
                <div style={{ display: activeEngine === "recorded" ? "block" : "none" }}>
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
              )}
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
