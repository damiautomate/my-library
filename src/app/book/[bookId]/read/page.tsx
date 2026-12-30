"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams, notFound } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  Columns2,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  Loader2,
  Maximize2,
  NotebookPen,
  Palette,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
} from "lucide-react";
import { AuthGuard } from "@/components/library/AuthGuard";
import {
  getAppPaperTint,
  getAppTheme,
  setAppPaperTint,
  setAppTheme,
  type AppThemeMode,
} from "@/components/pwa/PwaRegistrar";
import { AskBookDrawer } from "@/components/readers/AskBookDrawer";
import { BookCompletionModal } from "@/components/readers/BookCompletionModal";
import { SessionCheckoutModal } from "@/components/readers/SessionCheckoutModal";
import { Button } from "@/components/ui/Button";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { useAuth } from "@/contexts/AuthContext";
import { getBook, getCachedBook, listBooks } from "@/lib/books";
import { proxyFileUrl } from "@/lib/cloudinary";
import { getOfflineBookBlobUrl } from "@/lib/offline-cache";
import {
  PROGRESS_SYNC_EVENT,
  getProgress,
  readLocalPosition,
  recordReadingPosition,
  resolveAuthoritativePosition,
  type ProgressSyncStatus,
} from "@/lib/progress";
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

const VoiceReader = dynamic(
  () => import("@/components/readers/VoiceReader").then((m) => m.VoiceReader),
  { ssr: false, loading: () => <ReaderSkeleton kind="voice narration" /> },
);

function ReaderSkeleton({ kind }: { kind: string }) {
  return (
    <div className="flex h-[65vh] flex-col items-center justify-center gap-3 text-ink-500">
      <Loader2 size={22} className="animate-spin text-oxblood-600" />
      <span className="text-xs font-medium">Opening {kind} workspace…</span>
    </div>
  );
}

type Mode = "pdf" | "epub" | "audio" | "voice";

export default function ReadPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<ReaderSkeleton kind="Studio" />}>
        <ReadContent />
      </Suspense>
    </AuthGuard>
  );
}

function ReadContent() {
  const params = useParams<{ bookId: string }>();
  const bookId = params?.bookId;
  const search = useSearchParams();
  const rawMode = search.get("mode");
  const requestedPageParam = Number(search.get("page") || 0);
  const requestedMinutes = Number(search.get("minutes") || 0);
  const { firebaseUser } = useAuth();
  const router = useRouter();

  const [book, setBook] = useState<Book | null | undefined>(() =>
    bookId ? (getCachedBook(bookId) ?? undefined) : undefined,
  );
  const [progress, setProgress] = useState<ReadingProgressDoc | null>(null);
  const [progressLoaded, setProgressLoaded] = useState<boolean>(false);
  const [livePct, setLivePct] = useState<number | null>(null);
  const [livePage, setLivePage] = useState<number | null>(null);
  const [syncBadge, setSyncBadge] = useState<ProgressSyncStatus | null>(null);
  const [sessionStartPage, setSessionStartPage] = useState<number>(1);
  const sessionOpenedMsRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!bookId) return;
    let hideTimer: number | null = null;
    const onStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<ProgressSyncStatus>).detail;
      if (!detail || detail.bookId !== bookId) return;
      setSyncBadge(detail);
      if (hideTimer) window.clearTimeout(hideTimer);
      if (detail.state === "saved") {
        hideTimer = window.setTimeout(() => setSyncBadge(null), 2400);
      }
    };
    window.addEventListener(PROGRESS_SYNC_EVENT, onStatus);
    return () => {
      window.removeEventListener(PROGRESS_SYNC_EVENT, onStatus);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [bookId]);

  const audio = useBookAudio();
  const [proxyUrls, setProxyUrls] = useState<Partial<Record<Mode, string>>>({});
  const ownedBlobUrlsRef = useRef<string[]>([]);
  const splitOwnedBlobUrlRef = useRef<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileReloadNonce, setFileReloadNonce] = useState(0);
  const [zenMode, setZenMode] = useState(false);

  // Study Block Timer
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
  const [completionOpen, setCompletionOpen] = useState(false);

  // Ask Book AI Companion & Appearance
  const [askOpen, setAskOpen] = useState(false);
  const [askPassage, setAskPassage] = useState<string | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [scheme, setScheme] = useState<AppThemeMode>("light");
  const [paperTint, setPaperTint] = useState<"crisp" | "warm" | "dim" | "oled">("crisp");

  // Side-by-Side Split View (Desktop)
  const [splitOpen, setSplitOpen] = useState(false);
  const [allBooks, setAllBooks] = useState<Book[]>([]);
  const [splitBookId, setSplitBookId] = useState<string>("");
  const [splitUrl, setSplitUrl] = useState<string | null>(null);

  useEffect(() => {
    setScheme(getAppTheme());
    setPaperTint(getAppPaperTint());
  }, []);

  // Honor ?voice=1 deep-links by expanding the Studio Voice Dock on entry
  const requestedVoice = search.get("voice") === "1";
  const setAudioDockMinimized = audio.setDockMinimized;
  useEffect(() => {
    if (requestedVoice) {
      setAudioDockMinimized(false);
    }
  }, [requestedVoice, setAudioDockMinimized]);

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

  // Offline-first file resolution (depends on stable URL fields, never recreates blob URLs on metadata refresh!)
  const bookDocId = book?.id ?? null;
  const bookPdfUrl = book?.pdf_url ?? null;
  const bookEpubUrl = book?.epub_url ?? null;
  const bookAudioUrl = book?.audio_summary_url ?? null;
  const uid = firebaseUser?.uid ?? null;

  useEffect(() => {
    if (!bookDocId || !uid || !firebaseUser) return;
    let cancelled = false;
    setFileError(null);
    const createdBlobs: string[] = [];

    (async () => {
      if (fileReloadNonce > 0) {
        try {
          await firebaseUser.getIdToken(true);
        } catch {}
      }
      const next: Partial<Record<Mode, string>> = {};
      const bust = fileReloadNonce > 0 ? `&r=${fileReloadNonce}` : "";
      if (bookPdfUrl) {
        const offlinePdf = await getOfflineBookBlobUrl(bookDocId, "pdf");
        if (offlinePdf) createdBlobs.push(offlinePdf);
        next.pdf =
          offlinePdf ?? ((await proxyFileUrl(bookDocId, "pdf")) + bust);
      }
      if (bookEpubUrl) {
        const offlineEpub = await getOfflineBookBlobUrl(bookDocId, "epub");
        if (offlineEpub) createdBlobs.push(offlineEpub);
        next.epub =
          offlineEpub ?? ((await proxyFileUrl(bookDocId, "epub")) + bust);
      }
      if (bookAudioUrl) {
        next.audio = (await proxyFileUrl(bookDocId, "audio")) + bust;
      }
      if (cancelled) {
        for (const u of createdBlobs) URL.revokeObjectURL(u);
        return;
      }
      // Revoke prior blob URLs only once replacement URLs are ready
      const prevBlobs = ownedBlobUrlsRef.current;
      ownedBlobUrlsRef.current = createdBlobs;
      setProxyUrls(next);
      if (prevBlobs.length > 0) {
        setTimeout(() => {
          for (const u of prevBlobs) URL.revokeObjectURL(u);
        }, 1500);
      }
    })().catch((err) => {
      for (const u of createdBlobs) URL.revokeObjectURL(u);
      if (!cancelled) {
        setFileError(
          err instanceof Error ? err.message : "Could not open book file.",
        );
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookDocId, bookPdfUrl, bookEpubUrl, bookAudioUrl, uid, fileReloadNonce]);

  useEffect(() => {
    return () => {
      for (const u of ownedBlobUrlsRef.current) URL.revokeObjectURL(u);
      ownedBlobUrlsRef.current = [];
      if (splitOwnedBlobUrlRef.current) {
        URL.revokeObjectURL(splitOwnedBlobUrlRef.current);
        splitOwnedBlobUrlRef.current = null;
      }
    };
  }, []);

  const handleRetryFileLoad = useCallback(() => {
    setFileReloadNonce((n) => n + 1);
  }, []);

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
    if (!splitOpen || !bookDocId) return;
    const targetId = splitBookId || bookDocId;
    let cancelled = false;
    let newBlob: string | null = null;
    (async () => {
      if (targetId === bookDocId && proxyUrls.pdf) {
        setSplitUrl(proxyUrls.pdf);
        return;
      }
      const offline = await getOfflineBookBlobUrl(targetId, "pdf");
      if (offline) newBlob = offline;
      const url = offline ?? (await proxyFileUrl(targetId, "pdf"));
      if (cancelled) {
        if (newBlob) URL.revokeObjectURL(newBlob);
        return;
      }
      const prev = splitOwnedBlobUrlRef.current;
      splitOwnedBlobUrlRef.current = newBlob;
      setSplitUrl(url);
      if (prev && prev !== newBlob) {
        setTimeout(() => URL.revokeObjectURL(prev), 1500);
      }
    })().catch(() => {
      if (newBlob) URL.revokeObjectURL(newBlob);
    });
    return () => {
      cancelled = true;
    };
  }, [splitOpen, splitBookId, bookDocId, proxyUrls.pdf]);

  // Toggle True Full-Screen Pure Book Mode (hides all chrome + enters native Fullscreen without stopping sound)
  const setFullBookMode = useCallback(
    (next: boolean) => {
      setZenMode(next);
      audio.setDockMinimized(next);
      if (next) {
        setSplitOpen(false);
        try {
          if (!document.fullscreenElement) {
            void document.documentElement.requestFullscreen?.().catch(() => {});
          }
        } catch {}
      } else {
        try {
          if (document.fullscreenElement) {
            void document.exitFullscreen?.().catch(() => {});
          }
        } catch {}
      }
    },
    [audio],
  );

  // Keep Zen Full-Book cleanly synced when user presses Esc to exit native Fullscreen
  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement && zenMode) {
        setZenMode(false);
        audio.setDockMinimized(false);
      }
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, [zenMode, audio]);

  // Ctrl+\ toggles Split View, Z / Shift+F toggles Full-Screen Pure Book Mode, L toggles Immersive Listening Mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        setSplitOpen((v) => !v);
      } else if (
        (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "z") ||
        (e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "f")
      ) {
        e.preventDefault();
        setFullBookMode(!zenMode);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        audio.setImmersiveOpen(!audio.immersiveOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [audio, zenMode, setFullBookMode]);

  useEffect(() => {
    if (!bookId) return;
    let cancelled = false;
    getBook(bookId)
      .then((b) => {
        if (cancelled) return;
        setBook(b);
        if (b) setSplitBookId(b.id);
      })
      .catch(() => {
        if (!cancelled) setBook(null);
      });
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  useEffect(() => {
    if (!firebaseUser || !bookId) return;
    let cancelled = false;
    setProgressLoaded(false);

    getProgress(firebaseUser.uid, bookId)
      .then((p) => {
        if (cancelled) return;
        setProgress(p);
        setLivePct(p?.current_percent ?? null);
        const authPos = resolveAuthoritativePosition(firebaseUser.uid, bookId, p);
        const resolvedPage =
          requestedPageParam >= 1 ? requestedPageParam : authPos.page;
        setLivePage(resolvedPage);
        setSessionStartPage(resolvedPage);
        setProgressLoaded(true);

        // If this is a brand-new book with no cloud or local progress yet, register Page 1 cleanly!
        if (!p && !readLocalPosition(firebaseUser.uid, bookId)) {
          recordReadingPosition(firebaseUser.uid, bookId, {
            page: resolvedPage,
            percent: 0,
            sentence: 0,
            word: null,
            voiceSeconds: 0,
            source: "manual",
            immediate: true,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          const local = readLocalPosition(firebaseUser.uid, bookId);
          const fallback =
            requestedPageParam >= 1 ? requestedPageParam : (local?.page ?? 1);
          setLivePage(fallback);
          setSessionStartPage(fallback);
          setProgressLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, bookId, requestedPageParam]);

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
      <div className="flex min-h-screen items-center justify-center bg-parchment-50 text-ink-500">
        <Loader2 size={22} className="animate-spin text-oxblood-600" />
      </div>
    );
  }
  if (book === null) return notFound();
  if (!firebaseUser) return null;

  const hasVoice = Boolean(
    book.pdf_url || (book.voice_segments && book.voice_segments.length > 0),
  );

  const available: Mode[] = [];
  if (book.pdf_url) available.push("pdf");
  if (book.epub_url) available.push("epub");
  if (book.audio_summary_url) available.push("audio");
  if (
    available.length === 0 &&
    book.voice_segments &&
    book.voice_segments.length > 0
  ) {
    available.push("voice");
  }

  if (available.length === 0) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-20">
        <div className="ml-card p-8 text-center">
          <p className="text-xl font-bold text-ink-900">Nothing to read yet</p>
          <p className="mt-2 text-sm text-ink-600">
            Upload a PDF, EPUB, or audio summary to start reading in Studio.
          </p>
          <Link href={`/book/${bookId}`} className="mt-5 inline-block">
            <Button variant="primary">Back to Book</Button>
          </Link>
        </div>
      </main>
    );
  }

  // Legacy ?mode=voice links cleanly open PDF (where Studio Voice Dock lives), EPUB, or standalone VoiceReader
  const normalizedRequested: Mode | null =
    rawMode === "voice"
      ? available.includes("pdf")
        ? "pdf"
        : available.includes("voice")
          ? "voice"
          : null
      : (rawMode as Mode | null);
  const mode: Mode =
    normalizedRequested && available.includes(normalizedRequested)
      ? normalizedRequested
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

  const isMastered = Boolean(progress?.completion_reflection?.completed_at);
  const displayPct =
    livePct === null
      ? null
      : isMastered
        ? 100
        : Math.min(95, livePct);

  return (
    <div
      className={
        "min-h-screen " +
        (paperTint === "oled" ? "bg-black " : "bg-parchment-100/75 ") +
        (audio.dockMinimized ? "pb-12" : "pb-28")
      }
    >
      {/* Floating Exit-Full-Book Pill when Full-Screen Pure Book Mode hides all chrome */}
      {zenMode && (
        <div className="fixed right-4 top-3 z-40 flex items-center gap-1.5 rounded-full border ml-hairline bg-surface/90 p-1 shadow-paper-lg backdrop-blur-md">
          {hasVoice && (
            <button
              type="button"
              onClick={() => audio.setImmersiveOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-500/25 dark:text-indigo-300"
              title="Switch to Immersive Listening Mode (L)"
            >
              <Headphones size={12} />
              Listen
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullBookMode(false)}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-ink-800 hover:bg-parchment-100"
            title="Exit Full-Screen Book Mode (Esc / Z)"
          >
            <Eye size={13} className="text-oxblood-600" />
            Exit Full
          </button>
        </div>
      )}

      {/* ONE Sleek Persistent Top Workspace Bar (48px — hidden in Zen Mode) */}
      {!zenMode && (
      <header className="sticky top-0 z-30 flex h-12 items-center justify-between gap-2 border-b ml-hairline bg-surface/95 px-3 backdrop-blur-md sm:px-5">
        {/* Left: Back + Book Title + Live % */}
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href={`/book/${bookId}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ml-hairline bg-parchment-50 text-ink-700 transition-colors hover:bg-parchment-100 hover:text-ink-900"
            title="Back to book details"
            aria-label="Back to book"
          >
            <ArrowLeft size={15} />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-ink-900 sm:text-[0.95rem]">
              {book.title}
            </h1>
            {displayPct !== null && (
              <div className="flex items-center gap-1.5">
                <div className="h-1 w-16 overflow-hidden rounded-full bg-parchment-200">
                  <div
                    className={
                      "h-full transition-all " +
                      (isMastered ? "bg-forest-600" : "bg-oxblood-600")
                    }
                    style={{ width: `${displayPct}%` }}
                  />
                </div>
                <span className="font-mono text-[0.65rem] text-ink-500">
                  {displayPct}%
                </span>
                {syncBadge && (
                  <span
                    className={
                      "text-[10px] font-medium " +
                      (syncBadge.state === "saved"
                        ? "text-forest-700"
                        : syncBadge.state === "offline"
                          ? "text-amber-600"
                          : "text-ink-400")
                    }
                  >
                    {syncBadge.state === "saved"
                      ? `· Saved p.${syncBadge.page}`
                      : syncBadge.state === "offline"
                        ? "· Saved locally"
                        : "· Saving…"}
                  </span>
                )}
                {displayPct >= 95 && !isMastered && (
                  <Link
                    href={`/book/${book.id}/reflect`}
                    className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
                    title="Open Reflection Studio to unlock 100%"
                  >
                    Reflect → 100%
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Center: Format Switcher (ONLY when multiple formats exist) */}
        {available.length > 1 && (
          <div className="hidden items-center rounded-xl border ml-hairline bg-parchment-50 p-0.5 text-xs md:flex">
            {available.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() =>
                  router.replace(`/book/${bookId}/read?mode=${m}`, {
                    scroll: false,
                  })
                }
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium uppercase transition-colors " +
                  (mode === m
                    ? "bg-surface text-ink-900 shadow-sm"
                    : "text-ink-500 hover:text-ink-800")
                }
              >
                {m === "pdf" && <FileText size={12} />}
                {m === "epub" && <BookOpen size={12} />}
                {m === "audio" && <Headphones size={12} />}
                {m === "audio" ? "Summary" : m}
              </button>
            ))}
          </div>
        )}

        {/* Right: Study Timer, Check Out, Ask Book, Split, Appearance, Notes */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Study Block Timer */}
          <div className="hidden items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2 py-1 font-mono text-xs sm:inline-flex">
            <Timer
              size={12}
              className={timerRunning ? "text-oxblood-600" : "text-ink-500"}
            />
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="inline-flex items-center gap-1 font-semibold text-ink-800 hover:text-oxblood-700"
              title={timerRunning ? "Pause Study Timer" : "Start Study Timer"}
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
              className="bg-transparent text-[0.68rem] text-ink-500 focus:outline-none"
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
              className="text-ink-400 hover:text-ink-900"
            >
              <RotateCcw size={10} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCheckoutOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-forest-600/30 bg-forest-50 px-2.5 text-xs font-semibold text-forest-700 hover:bg-forest-100/70"
            title="Log session takeaway & action item"
          >
            <CheckCircle2 size={13} />
            <span className="hidden lg:inline">Check Out</span>
          </button>

          <button
            type="button"
            onClick={() => setAskOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-oxblood-600/35 bg-oxblood-50 px-2.5 text-xs font-semibold text-oxblood-700 hover:bg-oxblood-100/80"
            title="Ask AI Study Companion about this book"
          >
            <Sparkles size={13} />
            <span className="hidden sm:inline">Ask Book</span>
          </button>

          {book.pdf_url && mode === "pdf" && (
            <button
              type="button"
              onClick={() => setSplitOpen((v) => !v)}
              className={
                "hidden h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium lg:inline-flex " +
                (splitOpen
                  ? "border-transparent bg-oxblood-600 text-white"
                  : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
              }
              title="Toggle Side-by-Side Split View (Ctrl+\)"
            >
              <Columns2 size={13} />
              Split
            </button>
          )}

          <button
            type="button"
            onClick={() => setAppearanceOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100"
            title="Theme & PDF Paper Tint"
          >
            <Palette size={13} />
            <span>Aa</span>
          </button>

          {hasVoice && (
            <button
              type="button"
              onClick={() => audio.setImmersiveOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
              title="Immersive Listening Mode — Audio-reactive visuals & synced captions (L)"
            >
              <Headphones size={13} />
              <span className="hidden lg:inline">Listen</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setFullBookMode(true)}
            className="inline-flex h-8 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2 text-xs font-medium text-ink-700 hover:bg-parchment-100"
            title="Full-Screen Book Mode — Pure book on screen (Z / Shift+F)"
          >
            <Maximize2 size={13} />
            <span className="hidden xl:inline">Full Book</span>
          </button>

          <Link
            href={`/book/${bookId}/notes`}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border ml-hairline bg-parchment-50 px-2.5 text-xs font-medium text-ink-700 hover:bg-parchment-100"
            title="Open Book Notebook"
          >
            <NotebookPen size={13} />
            <span className="hidden md:inline">Notes</span>
          </Link>
        </div>
      </header>
      )}

      {/* Mobile Format Switcher (only if multiple formats exist & not in Zen Mode) */}
      {!zenMode && available.length > 1 && (
        <div className="flex items-center justify-center gap-1.5 border-b ml-hairline bg-surface px-3 py-1.5 md:hidden">
          {available.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() =>
                router.replace(`/book/${bookId}/read?mode=${m}`, {
                  scroll: false,
                })
              }
              className={
                "inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-medium uppercase " +
                (mode === m
                  ? "bg-oxblood-600 text-white"
                  : "bg-parchment-100 text-ink-600")
              }
            >
              {m === "audio" ? "Summary" : m}
            </button>
          ))}
        </div>
      )}

      {/* Main Reading Stage */}
      <main className={splitOpen && mode === "pdf" ? "grid grid-cols-1 lg:grid-cols-2" : ""}>
        <div>
          {fileError && (
            <div className="mx-auto my-8 max-w-md space-y-3 rounded-2xl border border-oxblood-600/30 bg-oxblood-50 p-5 text-center text-sm text-oxblood-700">
              <p>{fileError}</p>
              <button
                type="button"
                onClick={handleRetryFileLoad}
                className="inline-flex items-center gap-1.5 rounded-xl bg-oxblood-600 px-4 py-2 text-xs font-semibold text-white hover:bg-oxblood-700"
              >
                <RefreshCw size={13} />
                Retry
              </button>
            </div>
          )}

          {mode === "pdf" && proxyUrls.pdf && progressLoaded && (
            <PDFReader
              url={proxyUrls.pdf}
              userId={firebaseUser.uid}
              bookId={book.id}
              bookTitle={book.title}
              initialPage={livePage ?? progress?.current_page ?? 1}
              onPdfDocReady={audio.registerPdfDoc}
              onRegisterLocate={audio.registerLocateHandler}
              currentReadingPage={audio.narratingPage}
              spokenPage={audio.page ?? audio.narratingPage}
              followSpeech={audio.followSpeech}
              userDetachedFollow={audio.userDetachedFollow}
              onUserDetachFollow={audio.setUserDetachedFollow}
              currentReadingParagraph={audio.narratingParagraph}
              voicePlaying={audio.playing}
              voicePaused={audio.paused}
              onPlayFromPage={hasVoice ? audio.playFromPage : undefined}
              onSeekToSentence={hasVoice ? audio.seekToSentence : undefined}
              onSyncVoiceToPage={hasVoice ? audio.syncVoiceToPage : undefined}
              onAskBookPassage={(txt) => {
                setAskPassage(txt);
                setAskOpen(true);
              }}
              onRetryLoad={handleRetryFileLoad}
              onPercentChange={setLivePct}
              onPageChange={(p) => {
                setLivePage(p);
                audio.setExternalPage(p);
              }}
              chapterMap={book.epub_chapter_map}
              compact={splitOpen}
              zenMode={zenMode}
              dockMinimized={audio.dockMinimized}
              paperTint={paperTint}
              onPaperTintChange={(tint) => {
                setPaperTint(tint);
                setAppPaperTint(tint);
              }}
              scheme={scheme}
              onSchemeChange={(s) => {
                setScheme(s);
                setAppTheme(s);
              }}
            />
          )}

          {mode === "epub" && proxyUrls.epub && progressLoaded && (
            <div className="mx-auto max-w-5xl px-3 py-5 sm:px-6">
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
            </div>
          )}

          {mode === "audio" && proxyUrls.audio && (
            <div className="mx-auto max-w-3xl px-4 py-8">
              <AudioPlayer
                url={proxyUrls.audio}
                userId={firebaseUser.uid}
                bookId={book.id}
                initialSeconds={progress?.current_audio_seconds}
                durationHint={book.audio_summary_duration_seconds}
                onPercentChange={setLivePct}
              />
            </div>
          )}

          {mode === "voice" && book.voice_segments && book.voice_segments.length > 0 && progressLoaded && (
            <div className="mx-auto max-w-3xl px-4 py-8">
              <VoiceReader
                segments={book.voice_segments}
                userId={firebaseUser.uid}
                bookId={book.id}
                initialPage={livePage ?? 1}
                totalPages={book.page_count}
                initialSegmentIndex={progress?.current_voice_segment_index}
                initialSeconds={progress?.current_voice_seconds}
                onPercentChange={setLivePct}
                onPageChange={setLivePage}
                chapterMap={book.epub_chapter_map}
                bookTitle={book.title}
                bookAuthors={book.authors}
                coverUrl={book.cover_url}
              />
            </div>
          )}

          {!fileError &&
            ((mode !== "voice" && !proxyUrls[mode]) || !progressLoaded) && (
              <ReaderSkeleton kind={mode.toUpperCase()} />
            )}
        </div>

        {/* Optional Split-View Secondary Pane (Desktop) */}
        {splitOpen && mode === "pdf" && (
          <div className="hidden border-l ml-hairline bg-parchment-50/50 lg:block">
            <div className="sticky top-14 z-20 flex items-center justify-between gap-2 border-b ml-hairline bg-surface/95 px-3 py-2 backdrop-blur-md">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0 text-xs font-semibold text-oxblood-700">
                  Split Pane
                </span>
                <select
                  aria-label="Secondary split pane book"
                  value={splitBookId}
                  onChange={(e) => setSplitBookId(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1 text-xs text-ink-900"
                >
                  <option value={book.id}>{book.title} (Reference Page)</option>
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
                className="rounded-lg px-2 py-1 text-xs font-medium text-ink-600 hover:bg-parchment-100"
              >
                Close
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
              <ReaderSkeleton kind="Split Pane" />
            )}
          </div>
        )}
      </main>

      {/* Near-Finished Mastery Gate Banner (95% until Reflection Exercise is completed!) */}
      {displayPct !== null && displayPct >= 95 && !isMastered && (
        <div className="mx-auto mt-6 max-w-3xl px-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-forest-600/35 bg-forest-50 px-5 py-4">
            <div>
              <p className="text-base font-semibold text-forest-700">
                🎓 You reached {displayPct}% — Write what you learned to unlock 100%!
              </p>
              <p className="mt-0.5 text-xs text-ink-600">
                Review all your highlights &amp; notes side by side and synthesize your key lessons.
              </p>
            </div>
            <Link href={`/book/${book.id}/reflect`}>
              <Button variant="primary">
                <Award size={14} className="mr-1.5" />
                {progress?.completion_reflection?.lessons_learned?.trim() ||
                progress?.completion_reflection?.core_thesis?.trim() ||
                progress?.completion_reflection?.action_commitments?.trim()
                  ? "Continue Reflection Draft"
                  : "Open Reflection Studio"}
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* Book Completion Mastery Exercise Modal */}
      <BookCompletionModal
        open={completionOpen}
        onClose={() => setCompletionOpen(false)}
        book={book}
        userId={firebaseUser.uid}
        progress={progress}
        onDraftSaved={(reflection) => {
          setProgress((prev) => ({
            ...(prev ?? {
              user_id: firebaseUser.uid,
              book_id: book.id,
              status: "currently_reading",
            }),
            completion_reflection: reflection,
          }));
        }}
        onCompleted={(reflection) => {
          setLivePct(100);
          setProgress((prev) => ({
            ...(prev ?? { user_id: firebaseUser.uid, book_id: book.id, status: "finished" }),
            status: "finished",
            current_percent: 100,
            completion_reflection: reflection,
          }));
        }}
      />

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
            <span className="block text-xs font-semibold text-ink-700">
              Studio Theme
            </span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(
                [
                  { id: "light", label: "Daylight" },
                  { id: "warm", label: "Warm Paper" },
                  { id: "dark", label: "Midnight" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setScheme(opt.id);
                    setAppTheme(opt.id);
                  }}
                  className={
                    "rounded-xl border py-2 text-xs font-semibold transition-colors " +
                    (scheme === opt.id
                      ? "border-transparent bg-oxblood-600 text-white"
                      : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-ink-700">
              PDF Page Tint
            </span>
            <p className="mt-0.5 text-xs text-ink-500">
              Reduces glare during evening sessions or weekend reading sprints.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  { id: "crisp", label: "Crisp White" },
                  { id: "warm", label: "Warm Sepia" },
                  { id: "dim", label: "Soft Night" },
                  { id: "oled", label: "OLED Black" },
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
                    "rounded-xl border py-2 text-xs font-semibold transition-colors " +
                    (paperTint === opt.id
                      ? "border-transparent bg-oxblood-600 text-white"
                      : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </StudioDialog>
    </div>
  );
}
