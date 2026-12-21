"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams, notFound } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Columns2,
  FileText,
  Headphones,
  Mic,
  NotebookPen,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
} from "lucide-react";
import { AuthGuard } from "@/components/library/AuthGuard";
import {
  getAppColorScheme,
  getAppPaperTint,
  setAppColorScheme,
  setAppPaperTint,
} from "@/components/pwa/PwaRegistrar";
import { AskBookDrawer } from "@/components/readers/AskBookDrawer";
import { SessionCheckoutModal } from "@/components/readers/SessionCheckoutModal";
import { Button } from "@/components/ui/Button";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { useAuth } from "@/contexts/AuthContext";
import { getBook, listBooks } from "@/lib/books";
import { proxyFileUrl } from "@/lib/cloudinary";
import { getOfflineBookBlobUrl } from "@/lib/offline-cache";
import { getProgress } from "@/lib/progress";
import type { Book, ReadingProgressDoc } from "@/lib/types";
import { useBookAudio } from "@/components/audio/BookAudioProvider";

const PDFReader = dynamic(
  () => import("@/components/readers/PDFReader").then((m) => m.PDFReader),
  { ssr: false, loading: () => <ReaderSkeleton kind="PDF" /> },
);

const EPUBReader = dynamic(
  () => import("@/components/readers/EPUBReader").then((m) => m.EPUBReader),
  { ssr: false, loading: () => <ReaderSkeleton kind="EPUB" /> },
);

const AudioPlayer = dynamic(
  () => import("@/components/readers/AudioPlayer").then((m) => m.AudioPlayer),
  { ssr: false, loading: () => <ReaderSkeleton kind="audio summary" /> },
);

function ReaderSkeleton({ kind }: { kind: string }) {
  return (
    <div className="flex h-[60vh] items-center justify-center font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
      Loading {kind} reader…
    </div>
  );
}

type Mode = "pdf" | "voice" | "epub" | "audio";

export default function ReadPage() {
  return (
    <AuthGuard>
      <ReadContent />
    </AuthGuard>
  );
}

function ReadContent() {
  const params = useParams<{ bookId: string }>();
  const bookId = params?.bookId;
  const search = useSearchParams();
  const requestedMode = search.get("mode") as Mode | null;
  const autoOpenVoice = search.get("voice") === "1";
  const requestedMinutes = Number(search.get("minutes") || 0);
  const { firebaseUser } = useAuth();
  const router = useRouter();

  const [book, setBook] = useState<Book | null | undefined>(undefined);
  const [progress, setProgress] = useState<ReadingProgressDoc | null>(null);
  const [livePct, setLivePct] = useState<number | null>(null);
  const [livePage, setLivePage] = useState<number | null>(null);
  const [sessionStartPage, setSessionStartPage] = useState<number>(1);
  const sessionOpenedMsRef = useRef<number>(Date.now());

  const audio = useBookAudio();
  const [proxyUrls, setProxyUrls] = useState<Partial<Record<Mode, string>>>({});

  // Studio Panels: Study Timer, Split View, Ask Book, Appearance, Session Check-Out
  const [timerPresetMin, setTimerPresetMin] = useState<number>(() =>
    requestedMinutes >= 5 && requestedMinutes <= 240 ? requestedMinutes : 45,
  );
  const [timerRemainingSec, setTimerRemainingSec] = useState<number>(() =>
    (requestedMinutes >= 5 && requestedMinutes <= 240 ? requestedMinutes : 45) *
    60,
  );
  const [timerRunning, setTimerRunning] = useState<boolean>(
    requestedMinutes >= 5,
  );
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const [askOpen, setAskOpen] = useState(false);
  const [askPassage, setAskPassage] = useState<string | null>(null);

  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [scheme, setScheme] = useState<"system" | "light" | "dark">("system");
  const [paperTint, setPaperTint] = useState<"crisp" | "warm" | "dim">("crisp");

  // Side-by-Side Split View (same book reference page OR any other library book!)
  const [splitOpen, setSplitOpen] = useState(false);
  const [allBooks, setAllBooks] = useState<Book[]>([]);
  const [splitBookId, setSplitBookId] = useState<string>("");
  const [splitUrl, setSplitUrl] = useState<string | null>(null);

  useEffect(() => {
    setScheme(getAppColorScheme());
    setPaperTint(getAppPaperTint());
  }, []);

  // Auto-expand voice dock if launched with ?voice=1
  useEffect(() => {
    if (autoOpenVoice) {
      audio.setExpanded(true);
    }
  }, [autoOpenVoice, audio]);

  // Study Block Timer countdown
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setCheckoutOpen(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Offline-first file resolution (checks IndexedDB offline cache before network proxy!)
  useEffect(() => {
    if (!book || !firebaseUser) return;
    let cancelled = false;
    (async () => {
      const next: Partial<Record<Mode, string>> = {};
      if (book.pdf_url) {
        const offlinePdf = await getOfflineBookBlobUrl(book.id, "pdf");
        next.pdf = offlinePdf ?? (await proxyFileUrl(book.id, "pdf"));
      }
      if (book.epub_url) {
        const offlineEpub = await getOfflineBookBlobUrl(book.id, "epub");
        next.epub = offlineEpub ?? (await proxyFileUrl(book.id, "epub"));
      }
      if (book.audio_summary_url) {
        next.audio = await proxyFileUrl(book.id, "audio");
      }
      if (!cancelled) setProxyUrls(next);
    })().catch((err) => console.warn("[read] file resolve failed", err));
    return () => {
      cancelled = true;
    };
  }, [book, firebaseUser]);

  // Split View secondary book resolver
  useEffect(() => {
    if (!splitOpen) return;
    if (allBooks.length === 0) {
      listBooks({ status: "published" })
        .then((bs) => setAllBooks(bs.filter((b) => Boolean(b.pdf_url))))
        .catch(() => {});
    }
  }, [splitOpen, allBooks.length]);

  useEffect(() => {
    if (!splitOpen || !book) return;
    const targetId = splitBookId || book.id;
    let cancelled = false;
    (async () => {
      if (targetId === book.id && proxyUrls.pdf) {
        setSplitUrl(proxyUrls.pdf);
        return;
      }
      const offline = await getOfflineBookBlobUrl(targetId, "pdf");
      const url = offline ?? (await proxyFileUrl(targetId, "pdf"));
      if (!cancelled) setSplitUrl(url);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [splitOpen, splitBookId, book, proxyUrls.pdf]);

  // Keyboard shortcut Ctrl+\ for Split View
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        setSplitOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!bookId) return;
    getBook(bookId).then((b) => {
      setBook(b);
      if (b) setSplitBookId(b.id);
    });
  }, [bookId]);

  useEffect(() => {
    if (!firebaseUser || !bookId) return;
    getProgress(firebaseUser.uid, bookId).then((p) => {
      setProgress(p);
      setLivePct(p?.current_percent ?? null);
      setLivePage(p?.current_page ?? null);
      setSessionStartPage(p?.current_page ?? 1);
    });
  }, [firebaseUser, bookId]);

  const idTokenGetter = useCallback(async () => {
    if (!firebaseUser) return null;
    try {
      return await firebaseUser.getIdToken();
    } catch {
      return null;
    }
  }, [firebaseUser]);

  if (book === undefined) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-16">
        <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
          Pulling the volume…
        </p>
      </main>
    );
  }
  if (book === null) return notFound();
  if (!firebaseUser) return null;

  const hasVoice = Boolean(
    book.pdf_url || (book.voice_segments && book.voice_segments.length > 0),
  );

  const available: Mode[] = [];
  if (book.pdf_url) available.push("pdf");
  if (hasVoice) available.push("voice");
  if (book.epub_url) available.push("epub");
  if (book.audio_summary_url) available.push("audio");

  if (available.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-16">
        <div className="ml-card mt-8 p-8 text-center">
          <p className="font-display text-2xl">Nothing to read yet.</p>
          <p className="mt-3 text-sm text-ink-600">
            Upload a PDF, EPUB, or audio summary to begin reading.
          </p>
        </div>
      </main>
    );
  }

  const mode: Mode =
    requestedMode && available.includes(requestedMode)
      ? requestedMode
      : available[0];

  const timerMM = Math.floor(timerRemainingSec / 60)
    .toString()
    .padStart(2, "0");
  const timerSS = (timerRemainingSec % 60).toString().padStart(2, "0");
  const elapsedMinutes = Math.max(
    1,
    Math.round(
      Math.max(
        (Date.now() - sessionOpenedMsRef.current) / 60000,
        (timerPresetMin * 60 - timerRemainingSec) / 60,
      ),
    ),
  );

  return (
    <main
      className={
        "mx-auto pb-24 pt-5 sm:px-6 " +
        (splitOpen ? "max-w-[1600px] px-2" : "max-w-6xl px-3")
      }
    >
      {/* Top Studio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b ml-hairline pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href={`/book/${bookId}`}
            className="flex items-center gap-1.5 text-sm text-ink-700 hover:text-ink-900"
          >
            <ArrowLeft size={14} />
            <span className="truncate font-display text-base">{book.title}</span>
          </Link>
          {livePct !== null && (
            <div className="hidden items-center gap-1.5 sm:flex">
              <div className="h-1 w-20 overflow-hidden rounded-full bg-parchment-200">
                <div
                  className="h-full bg-oxblood-600"
                  style={{ width: `${livePct}%` }}
                />
              </div>
              <span className="font-mono text-[0.65rem] text-ink-600">
                {livePct}%
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Study Block Timer */}
          <div className="inline-flex items-center gap-1 rounded-full border border-ink-500/25 bg-parchment-50 px-2 py-0.5 font-mono text-[0.62rem]">
            <Timer
              size={12}
              className={timerRunning ? "text-oxblood-700" : "text-ink-500"}
            />
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="inline-flex items-center gap-1 font-medium text-ink-800 hover:text-oxblood-700"
              title={timerRunning ? "Pause Study Block Timer" : "Start Study Block Timer"}
            >
              {timerRunning ? <Pause size={10} /> : <Play size={10} />}
              {timerMM}:{timerSS}
            </button>
            <select
              aria-label="Study block length"
              value={timerPresetMin}
              onChange={(e) => {
                const m = Number(e.target.value);
                setTimerPresetMin(m);
                setTimerRemainingSec(m * 60);
                setTimerRunning(false);
              }}
              className="bg-transparent text-[0.6rem] text-ink-600 focus:outline-none"
            >
              <option value={25}>25m</option>
              <option value={45}>45m</option>
              <option value={90}>90m</option>
              <option value={120}>2h</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerRemainingSec(timerPresetMin * 60);
              }}
              aria-label="Reset study timer"
              title="Reset study timer"
              className="text-ink-500 hover:text-ink-900"
            >
              <RotateCcw size={10} />
            </button>
          </div>

          {/* 30-Second Session Check-Out */}
          <button
            type="button"
            onClick={() => setCheckoutOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-forest-600/35 bg-forest-50 px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-forest-700 hover:bg-forest-400/15"
            title="Log your session takeaway & action item"
          >
            <CheckCircle2 size={12} />
            <span className="hidden sm:inline">Check Out</span>
          </button>

          {/* Ask This Book AI Study Companion */}
          <button
            type="button"
            onClick={() => setAskOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-oxblood-600/40 bg-oxblood-50 px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-oxblood-700 hover:bg-oxblood-400/20"
            title="Ask questions about this book or passage"
          >
            <Sparkles size={12} />
            <span>Ask Book</span>
          </button>

          {/* Side-by-Side Split View (Desktop) */}
          {book.pdf_url && (
            <button
              type="button"
              onClick={() => setSplitOpen((v) => !v)}
              className={
                "hidden items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.12em] lg:inline-flex " +
                (splitOpen
                  ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                  : "border-ink-500/25 bg-parchment-50 text-ink-700 hover:bg-parchment-100")
              }
              title="Toggle Side-by-Side Split View (Ctrl+\)"
            >
              <Columns2 size={12} />
              Split
            </button>
          )}

          {/* Appearance & Paper Tint */}
          <button
            type="button"
            onClick={() => setAppearanceOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-ink-500/25 bg-parchment-50 px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-ink-700 hover:bg-parchment-100"
            title="Theme & PDF Paper Tint"
          >
            <Palette size={12} />
            Aa
          </button>

          {/* Notebook */}
          <Link
            href={`/book/${bookId}/notes`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-ink-500/25 bg-parchment-50 px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-ink-700 hover:bg-parchment-100"
          >
            <NotebookPen size={12} />
            <span className="hidden sm:inline">Notes</span>
          </Link>
        </div>
      </div>

      {/* Mode switcher */}
      {available.length > 1 && (
        <div className="my-3 flex flex-wrap items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.15em]">
          {available.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                if (m === "voice") {
                  audio.setExpanded(true);
                  if (book.pdf_url) {
                    router.replace(`/book/${bookId}/read?mode=pdf&voice=1`, {
                      scroll: false,
                    });
                    return;
                  }
                }
                router.replace(`/book/${bookId}/read?mode=${m}`, {
                  scroll: false,
                });
              }}
              className={
                "flex items-center gap-1.5 rounded-full border px-2.5 py-1 " +
                (mode === m
                  ? "border-oxblood-600/60 bg-oxblood-50 text-oxblood-700"
                  : "border-ink-500/25 bg-parchment-50 text-ink-700 hover:bg-parchment-100")
              }
            >
              {m === "pdf" && <FileText size={11} />}
              {m === "voice" && <Mic size={11} />}
              {m === "epub" && <BookOpen size={11} />}
              {m === "audio" && <Headphones size={11} />}
              {m === "audio"
                ? "summary"
                : m === "voice"
                  ? "studio voice"
                  : m}
            </button>
          ))}
        </div>
      )}

      {/* Primary + Optional Split-View Stage */}
      <div
        className={
          "mt-3 " +
          (splitOpen && mode === "pdf"
            ? "grid grid-cols-1 gap-4 lg:grid-cols-2"
            : "")
        }
      >
        <div>
          {mode === "pdf" && proxyUrls.pdf && (
            <PDFReader
              url={proxyUrls.pdf}
              userId={firebaseUser.uid}
              bookId={book.id}
              bookTitle={book.title}
              initialPage={livePage ?? progress?.current_page}
              currentReadingPage={audio.narratingPage}
              currentReadingParagraph={audio.narratingParagraph}
              studioVoiceBbox={audio.studioState?.bbox ?? null}
              voicePlaying={audio.playing}
              onVoiceTogglePlay={hasVoice ? audio.toggle : undefined}
              onVoiceNudgeBackward={
                hasVoice ? () => audio.stepParagraph(-1) : undefined
              }
              onVoiceNudgeForward={
                hasVoice ? () => audio.stepParagraph(1) : undefined
              }
              onPlayFromPage={hasVoice ? audio.playFromPage : undefined}
              onAskBookPassage={(txt) => {
                setAskPassage(txt);
                setAskOpen(true);
              }}
              onPercentChange={setLivePct}
              onPageChange={(p) => {
                setLivePage(p);
                audio.setExternalPage(p);
              }}
              chapterMap={book.epub_chapter_map}
              compact={splitOpen}
            />
          )}

          {mode === "epub" && proxyUrls.epub && (
            <EPUBReader
              url={proxyUrls.epub}
              userId={firebaseUser.uid}
              bookId={book.id}
              initialCfi={progress?.current_cfi}
              chapterMap={book.epub_chapter_map}
              externalPage={livePage}
              currentReadingPage={audio.narratingPage}
              currentReadingParagraph={audio.narratingParagraph}
              onPercentChange={setLivePct}
              onAskBookPassage={(txt) => {
                setAskPassage(txt);
                setAskOpen(true);
              }}
              enableStandaloneNeuralTts={!hasVoice}
              idTokenGetter={idTokenGetter}
            />
          )}

          {mode === "voice" && (
            <div className="ml-card mt-2 px-6 py-12 text-center">
              <p className="font-display text-xl text-ink-800">
                {hasVoice
                  ? "Studio Neural narration plays in the dock below."
                  : "No narration available for this book yet."}
              </p>
              {hasVoice && (
                <button
                  type="button"
                  onClick={() => audio.setExpanded(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-sm border border-oxblood-700 bg-oxblood-600 px-4 py-2 text-sm font-medium text-parchment-50 hover:bg-oxblood-700"
                >
                  Open Voice & Sleep Timer
                </button>
              )}
            </div>
          )}

          {mode === "audio" && proxyUrls.audio && (
            <AudioPlayer
              url={proxyUrls.audio}
              userId={firebaseUser.uid}
              bookId={book.id}
              initialSeconds={progress?.current_audio_seconds}
              durationHint={book.audio_summary_duration_seconds}
              onPercentChange={setLivePct}
            />
          )}

          {mode !== "voice" && !proxyUrls[mode as Exclude<Mode, "voice">] && (
            <p className="py-10 text-center font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
              Preparing the {mode} reader…
            </p>
          )}
        </div>

        {/* Secondary Split-View Pane */}
        {splitOpen && mode === "pdf" && (
          <div className="hidden rounded-sm border ml-hairline bg-parchment-100/30 p-2 lg:block">
            <div className="mb-2 flex items-center justify-between gap-2 border-b ml-hairline pb-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="font-mono text-[0.58rem] uppercase tracking-[0.15em] text-oxblood-700">
                  Split Pane:
                </span>
                <select
                  aria-label="Secondary split pane book"
                  value={splitBookId}
                  onChange={(e) => setSplitBookId(e.target.value)}
                  className="min-w-0 flex-1 rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-1 text-xs text-ink-900"
                >
                  <option value={book.id}>
                    {book.title} (Reference / Another Page)
                  </option>
                  {allBooks
                    .filter((b) => b.id !== book.id)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => setSplitOpen(false)}
                className="rounded-sm px-2 py-0.5 font-mono text-xs text-ink-600 hover:bg-parchment-100"
              >
                ✕ Close
              </button>
            </div>
            {splitUrl ? (
              <PDFReader
                key={`split-${splitBookId}`}
                url={splitUrl}
                userId={firebaseUser.uid}
                bookId={splitBookId || book.id}
                bookTitle={
                  allBooks.find((b) => b.id === splitBookId)?.title ?? book.title
                }
                initialPage={livePage ?? 1}
                compact
              />
            ) : (
              <p className="py-12 text-center font-mono text-xs text-ink-500">
                Opening secondary pane…
              </p>
            )}
          </div>
        )}
      </div>

      {/* Mark-as-finished prompt */}
      {livePct !== null && livePct >= 95 && progress?.status !== "finished" && (
        <div className="mt-6 flex items-center justify-between gap-3 rounded-sm border border-forest-600/40 bg-forest-50 px-5 py-4">
          <div>
            <p className="font-display text-lg text-forest-600">
              You’re nearly through. Mark as finished?
            </p>
            <p className="mt-1 text-xs text-ink-600">
              You’ll be prompted for a rating and a closing note.
            </p>
          </div>
          <Link href={`/book/${bookId}?finish=1`}>
            <Button variant="primary">Mark finished</Button>
          </Link>
        </div>
      )}

      {/* Ask This Book Study Companion Drawer */}
      <AskBookDrawer
        open={askOpen}
        onClose={() => setAskOpen(false)}
        book={book}
        userId={firebaseUser.uid}
        currentPage={livePage ?? progress?.current_page ?? 1}
        selectedPassage={askPassage}
        idTokenGetter={idTokenGetter}
      />

      {/* 30-Second Session Check-Out Modal */}
      <SessionCheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        book={book}
        userId={firebaseUser.uid}
        startPage={sessionStartPage}
        currentPage={livePage ?? progress?.current_page ?? 1}
        elapsedMinutes={elapsedMinutes}
      />

      {/* Appearance & Reading Surface Dialog */}
      <StudioDialog
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
        title="Appearance & Reading Surface"
        subtitle="Customize workspace color scheme and PDF glare reduction"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-5">
          <div>
            <span className="block font-mono text-[0.65rem] uppercase tracking-[0.16em] text-ink-600">
              Workspace Color Scheme
            </span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(
                [
                  { id: "system", label: "System" },
                  { id: "light", label: "Warm Light" },
                  { id: "dark", label: "Nocturne Dark" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setScheme(opt.id);
                    setAppColorScheme(opt.id);
                  }}
                  className={
                    "rounded-sm border py-2 text-xs font-medium " +
                    (scheme === opt.id
                      ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                      : "border-ink-500/25 bg-parchment-100/50 text-ink-800 hover:bg-parchment-100")
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block font-mono text-[0.65rem] uppercase tracking-[0.16em] text-ink-600">
              PDF Page Paper Tint
            </span>
            <p className="mt-0.5 text-xs text-ink-500">
              Reduces eye fatigue during long evening or sprint reading blocks.
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(
                [
                  { id: "crisp", label: "Crisp White" },
                  { id: "warm", label: "Warm Sepia" },
                  { id: "dim", label: "Soft Night" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPaperTint(opt.id);
                    setAppPaperTint(opt.id);
                  }}
                  className={
                    "rounded-sm border py-2 text-xs font-medium " +
                    (paperTint === opt.id
                      ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                      : "border-ink-500/25 bg-parchment-100/50 text-ink-800 hover:bg-parchment-100")
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </StudioDialog>
    </main>
  );
}
