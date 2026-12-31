"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { pdfjs } from "react-pdf";
import { proxyFileUrl } from "@/lib/cloudinary";
import {
  calibrateWordStarts,
  decodeAudioBlobToHardwareWav,
  getSilentUnlockWavUrl,
} from "@/lib/audio-wav-decode";
import {
  fetchOrCacheStudioTts,
  getOfflineBookBlobUrl,
  isInflightTtsClip,
  peekMemoryTtsClip,
  type StudioTtsClipResult,
} from "@/lib/offline-cache";
import {
  flushReadingPositionKeepalive,
  makeDebouncedSaver,
  recordReadingPosition,
} from "@/lib/progress";
import {
  DUO_SYNC_EVENT,
  loadDuoConfig,
  pickMatchingDeviceVoice,
  resolveDuoSpeaker,
  saveDuoConfig,
  type DuoConfig,
} from "@/lib/studio-duo";
import {
  StudioPdfModel,
  type NormRect,
  type PdfJsDocLike,
  type StudioSentence,
} from "@/lib/studio-pdf-model";
import { getStudioAmbienceEngine } from "@/lib/studio-ambience";
import {
  normalizeStudioVoice,
} from "@/lib/studio-voices";
import type { Book, EpubChapterMapping } from "@/lib/types";
import type { NarratingParagraph } from "@/components/readers/VoiceReader";

if (typeof window !== "undefined") {
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
}

// Helper to test if an <audio> src is currently holding the silent click-unlock WAV
function isSilentUnlockSrc(src: string | null | undefined): boolean {
  if (!src) return false;
  const u = getSilentUnlockWavUrl();
  return Boolean(u && src === u);
}

export interface PodcastChapterInfo {
  index: number;
  title: string;
  startPage: number;
  endPage: number;
}

export interface StudioNeuralHandle {
  togglePlay: () => Promise<void>;
  stop: () => void;
  stepSentence: (dir: 1 | -1) => void;
  nudgeSeconds: (delta: number) => void;
  playFromPage: (page: number, snippet?: string) => Promise<void>;
  syncCursorToPage: (page: number, opts?: { clearPaused?: boolean }) => void;
  seekToSentence: (page: number, sentenceIndex: number) => Promise<void>;
  getPageSentences: (page: number) => Promise<Array<{ index: number; text: string }>>;
  extractChapterExcerpt: (startPage?: number, maxChars?: number) => Promise<string>;
  getPodcastChapters: () => Promise<PodcastChapterInfo[]>;
  extractPodcastMaterial: (opts: {
    scope: "section" | "chapter" | "selected_chapters" | "whole_book";
    anchorPage?: number;
    selectedChapterIndices?: number[];
    maxChars?: number;
  }) => Promise<{ excerpt: string; scopeLabel: string }>;
  setVoice: (voiceId: string) => void;
  setDuoConfig: (patch: Partial<DuoConfig>) => void;
  setSpeed: (speed: number) => void;
  setFollowSpeech: (v: boolean) => void;
  setContinuousChapter: (v: boolean) => void;
  sampleVoice: (overrideVoiceId?: string) => Promise<void>;
  setSleepMinutes: (mins: number) => void;
  toggleSleepEndChapter: () => void;
  extendSleepMinutes: (mins: number) => void;
  clearSleep: () => void;
  precacheOfflinePages: () => Promise<void>;
  retry: () => Promise<void>;
}

export interface StudioNarrationState {
  playing: boolean;
  paused: boolean;
  loading: boolean;
  modelReady: boolean;
  page: number;
  sentenceIndex: number;
  totalSentences: number;
  wordIndex: number | null;
  sentenceText: string;
  words: string[];
  /** Per-line normalized rects of the active sentence (drives Chapter Reader blue .sent-band). */
  lineRects: NormRect[];
  /** Exact normalized rect of the active spoken word (drives Chapter Reader amber .word-pill). */
  wordRect: NormRect | null;
  bbox: NormRect | null;
  voiceId: string;
  duoConfig: DuoConfig;
  activeSpeakerRole: "A" | "B";
  activeSpeakerVoice: string;
  bufferedAheadSec: number;
  bufferedSentences: number;
  speed: number;
  sleepLabel: string | null;
  sleepHasDeadline: boolean;
  sleepEndChapter: boolean;
  followSpeech: boolean;
  continuousChapter: boolean;
  samplingVoice: boolean;
  precaching: boolean;
  precacheMsg: string | null;
  errorMessage: string | null;
  engine: string | null;
}

interface StudioNeuralPlayerProps {
  book: Book;
  userId: string;
  idTokenGetter: (forceRefresh?: boolean) => Promise<string | null>;
  sharedPdfDoc?: PdfJsDocLike | null;
  initialPage?: number;
  initialSentence?: number;
  initialWord?: number | null;
  initialSeconds?: number | null;
  initialVoice?: string;
  externalPage?: number | null;
  chapterMap?: EpubChapterMapping[];
  onStateChange: (s: StudioNarrationState) => void;
  onParagraphSync: (p: NarratingParagraph | null) => void;
  onControlsReady: (handle: StudioNeuralHandle | null) => void;
}

interface PackedTokenTarget {
  page: number;
  sent: number;
  wordIdx: number;
  wordNorm: string;
}

interface PackedWebChunk {
  text: string;
  voice: string;
  speakerRole: "A" | "B";
  tier: "cold" | "warm" | "deep";
  nextTier: "warm" | "deep";
  tokenMap: PackedTokenTarget[];
  sentencesByPage: Map<number, StudioSentence[]>;
  startPage: number;
  startSent: number;
  nextCursor: { page: number; sent: number } | null;
  sentenceCount: number;
}

interface RollingBufferTarget {
  m: StudioPdfModel;
  nextCursor: { page: number; sent: number } | null;
  soloVoice: string;
  speed: number;
  duo: DuoConfig;
  bufGen: number;
  firstTier: "warm" | "deep";
  targetKey: string;
}

function normWordTok(w: string): string {
  return w.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function StudioNeuralPlayer({
  book,
  userId,
  idTokenGetter,
  sharedPdfDoc,
  initialPage = 1,
  initialSentence = 0,
  initialWord = null,
  initialSeconds = null,
  initialVoice,
  externalPage,
  chapterMap,
  onStateChange,
  onParagraphSync,
  onControlsReady,
}: StudioNeuralPlayerProps) {
  const [model, setModel] = useState<StudioPdfModel | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [engineUsed, setEngineUsed] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [hasPausedSession, setHasPausedSession] = useState(false);
  const [loadingClip, setLoadingClip] = useState(false);
  const [curPage, setCurPage] = useState<number>(Math.max(1, initialPage || 1));
  const [curSentIdx, setCurSentIdx] = useState<number>(
    Math.max(0, initialSentence || 0),
  );
  const [curWordIdx, setCurWordIdx] = useState<number | null>(
    typeof initialWord === "number" && initialWord >= 0 ? initialWord : null,
  );
  const [pageSentences, setPageSentences] = useState<StudioSentence[]>([]);

  const [voiceId, setVoiceIdState] = useState<string>(() =>
    normalizeStudioVoice(initialVoice || book.preferred_studio_voice || "Ava").id,
  );
  const [duoConfig, setDuoConfigState] = useState<DuoConfig>(() => loadDuoConfig());
  const [activeSpeakerRole, setActiveSpeakerRole] = useState<"A" | "B">("A");
  const [activeSpeakerVoice, setActiveSpeakerVoice] = useState<string>(() =>
    normalizeStudioVoice(initialVoice || book.preferred_studio_voice || "Ava").id,
  );
  const [bufferedAheadSec, setBufferedAheadSec] = useState<number>(0);
  const [bufferedSentences, setBufferedSentences] = useState<number>(0);
  const [speed, setSpeedState] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const saved = Number(window.localStorage.getItem("ml.studio.speed"));
      if (saved >= 0.75 && saved <= 2.0) return saved;
    }
    return 1.0;
  });
  const [followSpeech, setFollowSpeechState] = useState<boolean>(true);
  const [continuousChapter, setContinuousChapterState] = useState<boolean>(true);

  const [sleepDeadlineMs, setSleepDeadlineMs] = useState<number | null>(null);
  const [sleepEndChapter, setSleepEndChapter] = useState<boolean>(false);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  const [precaching, setPrecaching] = useState(false);
  const [precacheMsg, setPrecacheMsg] = useState<string | null>(null);
  const [samplingVoice, setSamplingVoice] = useState(false);

  // Single persistent <audio> element (required by iOS Safari & Android Chrome for uninterrupted background/lock-screen playback!)
  // Paired with a pre-built Blob URL in `standbyReadyRef` for 0ms gapless chunk transitions!
  const modelRef = useRef<StudioPdfModel | null>(null);
  const modelLoadPromiseRef = useRef<Promise<StudioPdfModel | null> | null>(null);
  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const currentBlobUrlRef = useRef<string | null>(null);
  const standbyReadyRef = useRef<{
    key: string;
    clip: StudioTtsClipResult;
    objUrl: string;
    decodedDuration: number;
  } | null>(null);
  const standbyDecodingKeyRef = useRef<string | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const bufferGenRef = useRef(0);
  const bufferTargetRef = useRef<RollingBufferTarget | null>(null);
  const bufferPlanRef = useRef<{
    targetKey: string;
    bufGen: number;
    speed: number;
    chunks: PackedWebChunk[];
  } | null>(null);
  const planInflightRef = useRef<{
    targetKey: string;
    promise: Promise<PackedWebChunk[]>;
  } | null>(null);
  const pumpRunningGenRef = useRef<number>(-1);
  const failedCooldownRef = useRef<Map<string, { until: number; strikes: number }>>(
    new Map(),
  );
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const lastAudioTimeRef = useRef<{ t: number; at: number }>({ t: 0, at: 0 });
  const activeStartsRef = useRef<number[]>([]);
  const activeWordsRef = useRef<string[]>([]);
  const chunkWordMapRef = useRef<Array<{ page: number; sent: number; wordIdx: number }>>([]);
  const chunkPagesRef = useRef<Map<number, StudioSentence[]>>(new Map());
  const activeChunkRef = useRef<PackedWebChunk | null>(null);
  const lastFirestoreSyncRef = useRef<{ page: number; at: number }>({
    page: -1,
    at: 0,
  });
  const playingRef = useRef(false);
  const hasPausedSessionRef = useRef(false);
  const voiceSessionTouchedRef = useRef(false);
  const jobGenRef = useRef(0);
  const curPageRef = useRef(curPage);
  const curSentIdxRef = useRef(curSentIdx);
  const curWordIdxRef = useRef<number | null>(curWordIdx);
  const loadedClipKeyRef = useRef<string | null>(null);
  const pausedTimeSecRef = useRef<number>(
    typeof initialSeconds === "number" && initialSeconds > 0 ? initialSeconds : 0,
  );
  const advanceAfterFinishRef = useRef<(() => Promise<void>) | null>(null);
  const lastExternalPageRef = useRef<number | null>(null);
  const voiceIdRef = useRef(voiceId);
  const duoConfigRef = useRef<DuoConfig>(duoConfig);
  const speedRef = useRef(speed);
  const followSpeechRef = useRef(followSpeech);
  const continuousChapterRef = useRef(continuousChapter);
  const sleepEndChapterRef = useRef(sleepEndChapter);
  const activePlayStartMsRef = useRef<number | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleBlobUrlRef = useRef<string | null>(null);
  const modelBlobUrlRef = useRef<string | null>(null);
  const handleRef = useRef<StudioNeuralHandle | null>(null);

  curPageRef.current = curPage;
  curSentIdxRef.current = curSentIdx;
  curWordIdxRef.current = curWordIdx;
  hasPausedSessionRef.current = hasPausedSession;
  voiceIdRef.current = voiceId;
  duoConfigRef.current = duoConfig;
  speedRef.current = speed;
  followSpeechRef.current = followSpeech;
  continuousChapterRef.current = continuousChapter;
  sleepEndChapterRef.current = sleepEndChapter;

  // Keep external Duo config changes synchronized across Voice Dock & Immersive Mode
  useEffect(() => {
    const onDuo = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as DuoConfig | undefined;
      const next = detail ?? loadDuoConfig();
      setDuoConfigState(next);
      duoConfigRef.current = next;
    };
    window.addEventListener(DUO_SYNC_EVENT, onDuo);
    return () => window.removeEventListener(DUO_SYNC_EVENT, onDuo);
  }, []);

  // Keep audioRef synced with our single persistent background-safe <audio> element
  useEffect(() => {
    audioRef.current = audioARef.current;
  });

  const saver = useMemo(
    () => makeDebouncedSaver(userId, book.id, 1500),
    [userId, book.id],
  );

  // Sync initialVoice once loaded from Firestore reading progress
  useEffect(() => {
    if (initialVoice) {
      const normalized = normalizeStudioVoice(initialVoice).id;
      setVoiceIdState(normalized);
      voiceIdRef.current = normalized;
    }
  }, [initialVoice]);

  // Immediately adopt PDF document shared by PDFReader (zero duplicate download!)
  useEffect(() => {
    if (!sharedPdfDoc) return;
    const m = new StudioPdfModel(sharedPdfDoc);
    modelRef.current = m;
    setModel(m);
    setErrorMessage(null);
  }, [sharedPdfDoc]);

  // Lazy fallback PDF loader ONLY if PDFReader hasn't mounted / shared a doc yet
  const ensureModel = useCallback(async (): Promise<StudioPdfModel | null> => {
    if (modelRef.current) return modelRef.current;
    if (!book.pdf_url) return null;
    if (modelLoadPromiseRef.current) return modelLoadPromiseRef.current;

    const p = (async () => {
      try {
        setErrorMessage(null);
        let srcUrl = await getOfflineBookBlobUrl(book.id, "pdf");
        if (srcUrl) {
          if (modelBlobUrlRef.current) URL.revokeObjectURL(modelBlobUrlRef.current);
          modelBlobUrlRef.current = srcUrl;
        } else {
          srcUrl = await proxyFileUrl(book.id, "pdf");
        }
        const loadingTask = pdfjs.getDocument({
          url: srcUrl,
          withCredentials: false,
        });
        const pdfDoc = (await loadingTask.promise) as unknown as PdfJsDocLike;
        const m = new StudioPdfModel(pdfDoc);
        modelRef.current = m;
        setModel(m);
        return m;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Could not open PDF for Studio Voice";
        setErrorMessage(msg);
        return null;
      } finally {
        modelLoadPromiseRef.current = null;
      }
    })();

    modelLoadPromiseRef.current = p;
    return p;
  }, [book.id, book.pdf_url]);

  // Synchronously unlock the persistent <audio> element inside the user click gesture
  // using a canonical hardware-rate 16-bit PCM silent WAV (never 44.1kHz-vs-24kHz mismatch!)
  const unlockAudio = useCallback(() => {
    if (audioUnlockedRef.current) return;
    const el = audioARef.current;
    if (!el) return;
    const unlockUrl = getSilentUnlockWavUrl();
    if (!unlockUrl) return;
    if (el.src && el.src !== unlockUrl) {
      audioUnlockedRef.current = true;
      return;
    }
    audioUnlockedRef.current = true;
    try {
      el.muted = true;
      el.src = unlockUrl;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            if (el.src === unlockUrl) {
              el.muted = false;
            }
          })
          .catch(() => {
            el.muted = false;
            audioUnlockedRef.current = false;
          });
      } else {
        el.muted = false;
      }
    } catch {
      el.muted = false;
      audioUnlockedRef.current = false;
    }
  }, []);

  // When the user has NOT paused an active voice session, keep the idle voice start cursor
  // aligned with the page they are reading manually so pressing Play starts right where they are
  // AND leaving the book NEVER overwrites their manual reading progress with stale page 1!
  // When the user HAS paused an active voice session (`hasPausedSession === true`), keep the
  // paused voice highlight parked where they paused while they scroll to peek (unless they
  // explicitly jump to a chapter / tap "Start here" / double-click text).
  useEffect(() => {
    if (
      typeof externalPage !== "number" ||
      externalPage < 1 ||
      playingRef.current ||
      hasPausedSessionRef.current
    ) {
      return;
    }
    if (externalPage === lastExternalPageRef.current) return;
    lastExternalPageRef.current = externalPage;
    if (externalPage !== curPageRef.current) {
      setCurPage(externalPage);
      curPageRef.current = externalPage;
      setCurSentIdx(0);
      curSentIdxRef.current = 0;
      setCurWordIdx(null);
      curWordIdxRef.current = null;
      pausedTimeSecRef.current = 0;
      loadedClipKeyRef.current = null;
      activeChunkRef.current = null;
    }
  }, [externalPage]);

  // Load sentences for the current page once model is ready (instant, non-blocking)
  useEffect(() => {
    if (!model) return;
    let cancelled = false;
    model
      .getPageSentences(curPage)
      .then((sents) => {
        if (!cancelled) setPageSentences(sents);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [model, curPage]);

  const currentSentence = pageSentences[curSentIdx] ?? null;

  const sleepLabel = useMemo(() => {
    if (sleepEndChapter) return "End of Ch.";
    if (sleepRemainingSec !== null && sleepRemainingSec > 0) {
      const m = Math.floor(sleepRemainingSec / 60);
      const s = sleepRemainingSec % 60;
      return `${m}:${s.toString().padStart(2, "0")}`;
    }
    return null;
  }, [sleepEndChapter, sleepRemainingSec]);

  // Broadcast state upward to BookAudioProvider & PDFReader
  useEffect(() => {
    const sentWords = currentSentence?.words ?? [];
    const lineRects = currentSentence?.lineRects ?? [];
    const wordRects = currentSentence?.wordRects ?? [];
    const showPausedCursor =
      !playing &&
      hasPausedSession &&
      curWordIdx !== null &&
      (pausedTimeSecRef.current > 0 || curSentIdx > 0 || curWordIdx > 0);

    let wordRect: NormRect | null = null;
    if ((playing || showPausedCursor) && curWordIdx !== null && wordRects.length > 0) {
      const clampedIdx = Math.min(wordRects.length - 1, Math.max(0, curWordIdx));
      wordRect = wordRects[clampedIdx] ?? null;
    }

    onStateChange({
      playing,
      paused: !playing && hasPausedSession,
      loading: loadingClip,
      modelReady: Boolean(model),
      page: curPage,
      sentenceIndex: curSentIdx,
      totalSentences: pageSentences.length,
      wordIndex: playing || showPausedCursor ? curWordIdx : null,
      sentenceText:
        currentSentence?.text ??
        (model
          ? "Press Play (Space) or double-click any line on the page to listen."
          : "Opening document for Studio Neural voice…"),
      words: sentWords,
      lineRects: playing || showPausedCursor ? lineRects : [],
      wordRect,
      bbox: playing || showPausedCursor ? (currentSentence?.bbox ?? null) : null,
      voiceId,
      duoConfig,
      activeSpeakerRole,
      activeSpeakerVoice,
      bufferedAheadSec,
      bufferedSentences,
      speed,
      sleepLabel,
      sleepHasDeadline: Boolean(sleepDeadlineMs),
      sleepEndChapter,
      followSpeech,
      continuousChapter,
      samplingVoice,
      precaching,
      precacheMsg,
      errorMessage,
      engine: engineUsed,
    });

    if (playing && currentSentence) {
      const nextSent = pageSentences[curSentIdx + 1];
      onParagraphSync({
        page: curPage,
        paragraphIndex: curSentIdx,
        text: currentSentence.text,
        nextText: nextSent?.text ?? null,
        nextIsSamePage: Boolean(nextSent),
      });
    } else {
      onParagraphSync(null);
    }
  }, [
    playing,
    hasPausedSession,
    loadingClip,
    model,
    curPage,
    curSentIdx,
    curWordIdx,
    currentSentence,
    pageSentences,
    voiceId,
    duoConfig,
    activeSpeakerRole,
    activeSpeakerVoice,
    bufferedAheadSec,
    bufferedSentences,
    speed,
    sleepLabel,
    sleepDeadlineMs,
    sleepEndChapter,
    followSpeech,
    continuousChapter,
    samplingVoice,
    precaching,
    precacheMsg,
    errorMessage,
    engineUsed,
    onStateChange,
    onParagraphSync,
  ]);

  const getChapterEndPage = useCallback(
    (pg: number, totalPages: number): number => {
      const mapPages = (chapterMap ?? [])
        .map((c) => c.source_page_start)
        .filter((p) => typeof p === "number" && p > 0)
        .sort((a, b) => a - b);
      for (const p of mapPages) {
        if (p > pg) return p;
      }
      return totalPages + 1;
    },
    [chapterMap],
  );

  const stopPlayback = useCallback(
    (preserveExactPosition = true) => {
      const wasPlaying = playingRef.current;
      jobGenRef.current += 1;
      playingRef.current = false;
      setPlaying(false);
      setLoadingClip(false);

      // Abort active foreground fetch & stop rolling prefetch pump cleanly
      bufferGenRef.current += 1;
      bufferTargetRef.current = null;
      bufferPlanRef.current = null;
      planInflightRef.current = null;
      pumpRunningGenRef.current = -1;
      failedCooldownRef.current.clear();
      try {
        fetchAbortRef.current?.abort();
        fetchAbortRef.current = null;
      } catch {}

      const activeEl = audioARef.current;
      audioRef.current = activeEl;
      let savedSec = pausedTimeSecRef.current;
      if (activeEl) {
        activeEl.onended = null;
        activeEl.onerror = null;
        activeEl.onstalled = null;
        activeEl.ontimeupdate = null;
        if (preserveExactPosition && Number.isFinite(activeEl.currentTime) && activeEl.currentTime > 0) {
          savedSec = activeEl.currentTime;
          pausedTimeSecRef.current = savedSec;
        }
        activeEl.pause();
      }
      if (!preserveExactPosition && standbyReadyRef.current) {
        try {
          URL.revokeObjectURL(standbyReadyRef.current.objUrl);
        } catch {}
        standbyReadyRef.current = null;
        standbyDecodingKeyRef.current = null;
      }

      if (!preserveExactPosition) {
        setCurWordIdx(null);
        curWordIdxRef.current = null;
        pausedTimeSecRef.current = 0;
        loadedClipKeyRef.current = null;
        activeChunkRef.current = null;
      }

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }

      // ONLY persist voice cursor if voice was actively playing — calling stop() while
      // idle/already paused (e.g. launching an AI Podcast) must NEVER clobber manual page progress!
      if (!wasPlaying) return;

      const m = modelRef.current;
      const pct = m
        ? Math.min(95, Math.round(((curPageRef.current - 1) / Math.max(1, m.numPages - 1)) * 100))
        : undefined;
      let minutesDelta: number | undefined;
      if (activePlayStartMsRef.current) {
        const elapsedMin =
          Math.round(((Date.now() - activePlayStartMsRef.current) / 60000) * 10) /
          10;
        activePlayStartMsRef.current = null;
        if (elapsedMin >= 0.2) minutesDelta = elapsedMin;
      }

      recordReadingPosition(userId, book.id, {
        page: curPageRef.current,
        percent: pct,
        sentence: curSentIdxRef.current,
        word: curWordIdxRef.current,
        voiceSeconds: Number(savedSec.toFixed(2)),
        minutesDelta,
        source: "voice",
        immediate: true,
      });
    },
    [userId, book.id],
  );

  // Sleep Timer countdown
  useEffect(() => {
    if (!sleepDeadlineMs) {
      setSleepRemainingSec(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((sleepDeadlineMs - Date.now()) / 1000));
      setSleepRemainingSec(rem);
      if (rem <= 0) {
        setSleepDeadlineMs(null);
        stopPlayback();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepDeadlineMs, stopPlayback]);

  const resolveAdjacentCursor = useCallback(
    async (
      m: StudioPdfModel,
      fromPage: number,
      fromSent: number,
      dir: 1 | -1,
    ): Promise<{ page: number; sent: number; text: string; pageSentences: StudioSentence[] } | null> => {
      let pg = fromPage;
      let si = fromSent + dir;
      let scanned = 0;

      while (pg >= 1 && pg <= m.numPages && scanned < 25) {
        const sents = await m.getPageSentences(pg);
        if (si >= 0 && si < sents.length) {
          return { page: pg, sent: si, text: sents[si].text, pageSentences: sents };
        }
        pg += dir;
        scanned += 1;
        if (pg >= 1 && pg <= m.numPages) {
          const nextSents = await m.getPageSentences(pg);
          if (nextSents.length > 0) {
            const idx = dir > 0 ? 0 : nextSents.length - 1;
            return { page: pg, sent: idx, text: nextSents[idx].text, pageSentences: nextSents };
          }
        }
      }
      return null;
    },
    [],
  );

  /**
   * Pack consecutive same-speaker sentences (even across page turns!) into smooth
   * multi-sentence audiobook chunks tuned for fast serverless Edge Neural synthesis:
   * - cold: ~16-26 words (~7-9s audio) for near-instant startup
   * - warm: ~46-66 words (~18-25s audio) so Chunk #1 finishes well before Cold ends
   * - deep: ~72-96 words (~28-36s audio per chunk -> 12 lookahead chunks = 5.5 to 7 MINUTES buffered!)
   */
  const packWebChunk = useCallback(
    async (
      m: StudioPdfModel,
      startPage: number,
      startSent: number,
      soloVoice: string,
      activeDuo: DuoConfig,
      tier: "cold" | "warm" | "deep",
    ): Promise<PackedWebChunk | null> => {
      const [targetWords, maxWords] =
        tier === "cold" ? [16, 26] : tier === "warm" ? [46, 66] : [72, 96];

      let pg = Math.max(1, Math.min(startPage, m.numPages));
      let si = Math.max(0, startSent);

      let sents = await m.getPageSentences(pg);
      let skipped = 0;
      while (sents.length === 0 && pg < m.numPages && skipped < 15) {
        pg += 1;
        si = 0;
        skipped += 1;
        sents = await m.getPageSentences(pg);
      }
      if (!sents.length) return null;
      if (si >= sents.length) si = 0;

      const chEnd = getChapterEndPage(pg, m.numPages);
      const limitChapter = !continuousChapterRef.current || sleepEndChapterRef.current;

      const firstSpeaker = resolveDuoSpeaker(sents, pg, si, activeDuo, soloVoice);
      const sentencesByPage = new Map<number, StudioSentence[]>();
      const partsText: string[] = [];
      const tokenMap: PackedTokenTarget[] = [];
      let totalWords = 0;
      let sentenceCount = 0;
      let curPg = pg;
      let curSi = si;
      let curSents = sents;
      let nextCursor: { page: number; sent: number } | null = null;
      const startPgResolved = pg;
      const startSiResolved = si;

      while (true) {
        const sObj = curSents[curSi];
        if (!sObj) break;
        const sp = resolveDuoSpeaker(curSents, curPg, curSi, activeDuo, soloVoice);

        // In Duo Mode, break cleanly at the exact speaker turn so each host speaks in one smooth breath!
        if (sentenceCount > 0 && activeDuo.enabled && sp.role !== firstSpeaker.role) {
          nextCursor = { page: curPg, sent: curSi };
          break;
        }

        const wLen = sObj.words.length;
        if (sentenceCount > 0 && totalWords + wLen > maxWords) {
          nextCursor = { page: curPg, sent: curSi };
          break;
        }

        if (!sentencesByPage.has(curPg)) sentencesByPage.set(curPg, curSents);
        const trimmed = sObj.text.trim();
        if (trimmed) {
          partsText.push(trimmed);
          for (let wi = 0; wi < sObj.words.length; wi++) {
            tokenMap.push({
              page: curPg,
              sent: curSi,
              wordIdx: wi,
              wordNorm: normWordTok(sObj.words[wi] ?? ""),
            });
          }
          totalWords += wLen;
          sentenceCount += 1;
        }

        const nxt = await resolveAdjacentCursor(m, curPg, curSi, 1);
        if (!nxt) {
          nextCursor = null;
          break;
        }
        if (limitChapter && nxt.page >= chEnd) {
          nextCursor = { page: nxt.page, sent: nxt.sent };
          break;
        }
        if (totalWords >= targetWords) {
          nextCursor = { page: nxt.page, sent: nxt.sent };
          break;
        }

        curPg = nxt.page;
        curSi = nxt.sent;
        curSents = nxt.pageSentences;
      }

      if (partsText.length === 0) return null;
      return {
        text: partsText.join(" "),
        voice: firstSpeaker.voiceId,
        speakerRole: firstSpeaker.role,
        tier,
        nextTier: tier === "cold" ? "warm" : "deep",
        tokenMap,
        sentencesByPage,
        startPage: startPgResolved,
        startSent: startSiResolved,
        nextCursor,
        sentenceCount,
      };
    },
    [getChapterEndPage, resolveAdjacentCursor],
  );

  // Pre-decode the immediate next packed chunk into a hardware-rate 16-bit PCM WAV Blob URL
  // in RAM while the current chunk plays -> 0ms gapless handoff AND zero 24 kHz MP3 pitch bugs!
  const primeStandbyAudio = useCallback(
    (chunk: PackedWebChunk, nextSpeed: number) => {
      const clip = peekMemoryTtsClip(chunk.voice, nextSpeed, chunk.text);
      if (!clip) return;
      const targetKey = `${chunk.startPage}:${chunk.startSent}:${chunk.voice}:${nextSpeed}:${chunk.text.length}`;
      if (
        standbyReadyRef.current?.key === targetKey ||
        standbyDecodingKeyRef.current === targetKey
      ) {
        return;
      }
      standbyDecodingKeyRef.current = targetKey;
      const genAtStart = bufferGenRef.current;

      void decodeAudioBlobToHardwareWav(clip.audioBlob)
        .then((decoded) => {
          if (standbyDecodingKeyRef.current === targetKey) {
            standbyDecodingKeyRef.current = null;
          }
          const planFirst = bufferPlanRef.current?.chunks[0];
          const isPlanFirst =
            genAtStart === bufferGenRef.current &&
            Boolean(planFirst) &&
            `${planFirst!.startPage}:${planFirst!.startSent}:${planFirst!.voice}:${bufferPlanRef.current?.speed}:${planFirst!.text.length}` ===
              targetKey;
          const isIdlePrewarm =
            !playingRef.current &&
            `${curPageRef.current}:${curSentIdxRef.current}:${chunk.voice}:${speedRef.current}:${chunk.text.length}` ===
              targetKey;

          if (!isPlanFirst && !isIdlePrewarm) {
            try {
              URL.revokeObjectURL(decoded.url);
            } catch {}
            return;
          }

          if (standbyReadyRef.current && standbyReadyRef.current.objUrl !== decoded.url) {
            try {
              URL.revokeObjectURL(standbyReadyRef.current.objUrl);
            } catch {}
          }
          standbyReadyRef.current = {
            key: targetKey,
            clip,
            objUrl: decoded.url,
            decodedDuration: decoded.duration,
          };
        })
        .catch(() => {
          if (standbyDecodingKeyRef.current === targetKey) {
            standbyDecodingKeyRef.current = null;
          }
        });
    },
    [],
  );

  // Recompute live buffered seconds + standby Blob URL strictly from the LATEST active plan (never stale closures!)
  const recomputeBufferTelemetryAndStandby = useCallback(() => {
    const plan = bufferPlanRef.current;
    const target = bufferTargetRef.current;
    if (
      !plan ||
      !target ||
      plan.bufGen !== bufferGenRef.current ||
      plan.targetKey !== target.targetKey
    ) {
      return;
    }
    const el = audioRef.current;
    const remCurrent =
      playingRef.current && el && Number.isFinite(el.duration) && el.duration > 0
        ? Math.max(0, el.duration - (el.currentTime || 0))
        : 0;
    let sec = remCurrent;
    let sentCnt = 0;
    for (const ch of plan.chunks) {
      const hit = peekMemoryTtsClip(ch.voice, plan.speed, ch.text);
      if (!hit) break;
      sec += hit.duration;
      sentCnt += ch.sentenceCount;
    }
    setBufferedAheadSec(Math.round(sec));
    setBufferedSentences(sentCnt);
    if (plan.chunks[0]) {
      primeStandbyAudio(plan.chunks[0], plan.speed);
    }
  }, [primeStandbyAudio]);

  // Pack the next 12 chunks (~5.5 to 7 minutes!) for the current rolling target, deduplicated across workers
  const ensurePlanForTarget = useCallback(
    async (target: RollingBufferTarget): Promise<PackedWebChunk[]> => {
      if (target.bufGen !== bufferGenRef.current || !target.nextCursor) return [];
      if (
        bufferPlanRef.current &&
        bufferPlanRef.current.targetKey === target.targetKey &&
        bufferPlanRef.current.bufGen === target.bufGen
      ) {
        return bufferPlanRef.current.chunks;
      }
      if (planInflightRef.current?.targetKey === target.targetKey) {
        return planInflightRef.current.promise;
      }

      const LOOKAHEAD_CHUNKS = 12;
      const work = (async (): Promise<PackedWebChunk[]> => {
        const chunks: PackedWebChunk[] = [];
        let cur: { page: number; sent: number } | null = target.nextCursor;
        const chEnd = target.nextCursor
          ? getChapterEndPage(target.nextCursor.page, target.m.numPages)
          : Infinity;

        for (let k = 0; k < LOOKAHEAD_CHUNKS && cur; k++) {
          if (target.bufGen !== bufferGenRef.current) return [];
          if (bufferTargetRef.current?.targetKey !== target.targetKey) return [];
          if (!continuousChapterRef.current && cur.page >= chEnd) break;
          // Exact tier alignment with advanceAfterFinish: k===0 uses `firstTier`, all subsequent chunks use "deep"!
          const tier: "warm" | "deep" = k === 0 ? target.firstTier : "deep";
          const packed = await packWebChunk(
            target.m,
            cur.page,
            cur.sent,
            target.soloVoice,
            target.duo,
            tier,
          );
          if (!packed) break;
          chunks.push(packed);
          cur = packed.nextCursor;
        }

        if (
          target.bufGen === bufferGenRef.current &&
          bufferTargetRef.current?.targetKey === target.targetKey
        ) {
          bufferPlanRef.current = {
            targetKey: target.targetKey,
            bufGen: target.bufGen,
            speed: target.speed,
            chunks,
          };
          recomputeBufferTelemetryAndStandby();
        }
        return chunks;
      })();

      planInflightRef.current = { targetKey: target.targetKey, promise: work };
      work.finally(() => {
        if (planInflightRef.current?.promise === work) {
          planInflightRef.current = null;
        }
      });
      return work;
    },
    [getChapterEndPage, packWebChunk, recomputeBufferTelemetryAndStandby],
  );

  // Singleton Self-Healing 2-Worker Rolling Buffer Pump (12 deep packed chunks = 5.5 to 7 MINUTES buffered!)
  // Guarantees at most ONE pump (2 controlled workers max) runs per bufGen, strictly fills earliest gaps
  // first (k=0, 1, 2...), auto-retries transient misses after cooldown, and NEVER overwrites standby with stale chunks!
  const kickRollingBuffer = useCallback(
    (
      m: StudioPdfModel,
      nextCursor: { page: number; sent: number } | null,
      soloVoice: string,
      activeSpeed: number,
      activeDuo: DuoConfig,
      myBufGen: number,
      firstTier: "warm" | "deep",
    ) => {
      if (myBufGen !== bufferGenRef.current) return;
      if (!nextCursor) {
        bufferTargetRef.current = null;
        bufferPlanRef.current = null;
        setBufferedAheadSec(0);
        setBufferedSentences(0);
        return;
      }

      const targetKey = `${myBufGen}:${nextCursor.page}:${nextCursor.sent}:${firstTier}:${soloVoice}:${activeSpeed}:${activeDuo.enabled ? `${activeDuo.hostA}-${activeDuo.hostB}-${activeDuo.cadence}` : "solo"}`;
      const target: RollingBufferTarget = {
        m,
        nextCursor,
        soloVoice,
        speed: activeSpeed,
        duo: activeDuo,
        bufGen: myBufGen,
        firstTier,
        targetKey,
      };

      const changed = bufferTargetRef.current?.targetKey !== targetKey;
      bufferTargetRef.current = target;
      if (changed) {
        // Immediately refresh lookahead plan so standbyReadyRef & telemetry advance in <2ms!
        void ensurePlanForTarget(target);
      } else {
        recomputeBufferTelemetryAndStandby();
      }

      // SINGLETON GUARD: if a pump is already active for this bufGen, it dynamically reads the updated
      // `bufferTargetRef.current` on its next tick — eliminating multi-chunk worker storms!
      if (pumpRunningGenRef.current === myBufGen) return;
      pumpRunningGenRef.current = myBufGen;

      const PREFETCH_CONCURRENCY = 2;
      const MAX_RETRY_STRIKES = 6;
      const inPumpKeys = new Set<string>();
      let waitingForRetry = false;

      void (async () => {
        let idTok: string | null = null;
        try {
          idTok = await idTokenGetter(false);
        } catch {}

        const pickNextChunk = async (): Promise<
          | { kind: "work"; chunk: PackedWebChunk; speed: number; key: string }
          | { kind: "wait"; delayMs: number }
          | { kind: "done" }
        > => {
          if (myBufGen !== bufferGenRef.current) return { kind: "done" };
          const curTarget = bufferTargetRef.current;
          if (!curTarget || curTarget.bufGen !== myBufGen || !curTarget.nextCursor) {
            return { kind: "done" };
          }
          const chunks = await ensurePlanForTarget(curTarget);
          if (myBufGen !== bufferGenRef.current) return { kind: "done" };
          if (bufferTargetRef.current?.targetKey !== curTarget.targetKey) {
            return { kind: "wait", delayMs: 25 };
          }

          const now = Date.now();
          let earliestRetryAt = Infinity;

          // Strict sequential priority: ALWAYS fill k=0, then k=1, then k=2... first!
          for (const ch of chunks) {
            const key = `${ch.voice}|${curTarget.speed.toFixed(2)}|${ch.text}`;
            if (peekMemoryTtsClip(ch.voice, curTarget.speed, ch.text)) continue;
            if (inPumpKeys.has(key) || isInflightTtsClip(ch.voice, curTarget.speed, ch.text)) {
              continue;
            }
            const cd = failedCooldownRef.current.get(key);
            if (cd && cd.until > now) {
              if (cd.strikes < MAX_RETRY_STRIKES && cd.until < earliestRetryAt) {
                earliestRetryAt = cd.until;
              }
              continue;
            }
            if (cd && cd.strikes >= MAX_RETRY_STRIKES) {
              continue;
            }
            // Claim synchronously before yielding so sibling worker never duplicates this chunk!
            inPumpKeys.add(key);
            return { kind: "work", chunk: ch, speed: curTarget.speed, key };
          }

          if (Number.isFinite(earliestRetryAt)) {
            return {
              kind: "wait",
              delayMs: Math.max(250, Math.min(4_500, earliestRetryAt - now + 60)),
            };
          }
          return { kind: "done" };
        };

        const runWorker = async (workerIdx: number) => {
          // Gentle stagger lets worker #0 secure Chunk #0/#1 first without simultaneous TLS bursts
          if (workerIdx > 0) {
            await new Promise((r) => setTimeout(r, 320 * workerIdx));
          }
          while (myBufGen === bufferGenRef.current) {
            const task = await pickNextChunk();
            if (myBufGen !== bufferGenRef.current) return;
            if (task.kind === "done") return;
            if (task.kind === "wait") {
              // Only one worker sleeps on retry cooldowns; sibling worker exits cleanly
              if (waitingForRetry) return;
              waitingForRetry = true;
              try {
                await new Promise((r) => setTimeout(r, task.delayMs));
              } finally {
                waitingForRetry = false;
              }
              continue;
            }

            const { chunk: item, speed: itemSpeed, key } = task;
            let ok = false;
            try {
              for (let attempt = 0; attempt < 2; attempt++) {
                if (myBufGen !== bufferGenRef.current) return;
                try {
                  await fetchOrCacheStudioTts({
                    text: item.text,
                    voice: item.voice,
                    speed: itemSpeed,
                    idToken: idTok,
                    bookId: book.id,
                    timeoutMs: 26_000,
                  });
                  failedCooldownRef.current.delete(key);
                  ok = true;
                  break;
                } catch (err) {
                  const status = (err as { status?: number })?.status;
                  if (status === 401) {
                    try {
                      idTok = await idTokenGetter(true);
                    } catch {}
                  }
                  if (attempt < 1 && myBufGen === bufferGenRef.current) {
                    await new Promise((r) => setTimeout(r, 650));
                  }
                }
              }
              if (!ok) {
                const prev = failedCooldownRef.current.get(key);
                const strikes = (prev?.strikes ?? 0) + 1;
                const backoffMs = Math.min(18_000, 3_500 * strikes);
                failedCooldownRef.current.set(key, {
                  until: Date.now() + backoffMs,
                  strikes,
                });
              }
            } finally {
              inPumpKeys.delete(key);
              recomputeBufferTelemetryAndStandby();
            }

            // Calm 140ms breathing gap keeps Edge TTS fast and rate-limit free
            if (myBufGen === bufferGenRef.current) {
              await new Promise((r) => setTimeout(r, 140));
            }
          }
        };

        try {
          await Promise.all(
            Array.from({ length: PREFETCH_CONCURRENCY }, (_, idx) => runWorker(idx)),
          );
        } finally {
          if (pumpRunningGenRef.current === myBufGen) {
            pumpRunningGenRef.current = -1;
          }
          // If target advanced right as the final worker exited, schedule a clean top-up pass
          const latest = bufferTargetRef.current;
          if (latest && latest.bufGen === myBufGen && myBufGen === bufferGenRef.current) {
            const plan = bufferPlanRef.current;
            const now = Date.now();
            let retryDelay = 50;
            let hasActionableGap = !plan || plan.targetKey !== latest.targetKey;
            if (!hasActionableGap && plan) {
              let earliestWait = Infinity;
              for (const ch of plan.chunks) {
                if (peekMemoryTtsClip(ch.voice, latest.speed, ch.text)) continue;
                const cd = failedCooldownRef.current.get(
                  `${ch.voice}|${latest.speed.toFixed(2)}|${ch.text}`,
                );
                if (!cd) {
                  hasActionableGap = true;
                  retryDelay = 50;
                  break;
                }
                if (cd.strikes < MAX_RETRY_STRIKES) {
                  hasActionableGap = true;
                  earliestWait = Math.min(earliestWait, Math.max(80, cd.until - now + 60));
                }
              }
              if (hasActionableGap && Number.isFinite(earliestWait)) {
                retryDelay = Math.min(4_500, earliestWait);
              }
            }
            if (hasActionableGap) {
              window.setTimeout(() => {
                const cur = bufferTargetRef.current;
                if (cur && cur.bufGen === bufferGenRef.current) {
                  kickRollingBuffer(
                    cur.m,
                    cur.nextCursor,
                    cur.soloVoice,
                    cur.speed,
                    cur.duo,
                    cur.bufGen,
                    cur.firstTier,
                  );
                }
              }, retryDelay);
            }
          }
        }
      })();
    },
    [
      book.id,
      ensurePlanForTarget,
      idTokenGetter,
      recomputeBufferTelemetryAndStandby,
    ],
  );

  // Keep bufferedAheadSec countdown live every 2s while actively playing
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      recomputeBufferTelemetryAndStandby();
    }, 2_000);
    return () => window.clearInterval(id);
  }, [playing, recomputeBufferTelemetryAndStandby]);

  // Auto-heal any failed prefetch gaps immediately when mobile/desktop regains network connectivity
  useEffect(() => {
    const onOnline = () => {
      failedCooldownRef.current.clear();
      const cur = bufferTargetRef.current;
      if (playingRef.current && cur && cur.bufGen === bufferGenRef.current) {
        kickRollingBuffer(
          cur.m,
          cur.nextCursor,
          cur.soloVoice,
          cur.speed,
          cur.duo,
          cur.bufGen,
          cur.firstTier,
        );
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [kickRollingBuffer]);

  // Quietly pre-warm Cold Chunk #0 + Warm Chunk #1 + Deep Chunk #2 (~55-65s of audio!) as soon as book opens
  useEffect(() => {
    if (!model || playing || !book.id) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const duo = duoConfigRef.current;
          const solo = voiceIdRef.current;
          const spd = speedRef.current;
          const idTok = await idTokenGetter(false);
          if (cancelled) return;

          const tiers: Array<"cold" | "warm" | "deep"> = ["cold", "warm", "deep"];
          let cur: { page: number; sent: number } | null = { page: curPage, sent: curSentIdx };
          let totalSec = 0;
          let totalSents = 0;

          for (const tier of tiers) {
            if (cancelled || !cur) break;
            const ch = await packWebChunk(model, cur.page, cur.sent, solo, duo, tier);
            if (cancelled || !ch) break;
            await fetchOrCacheStudioTts({
              text: ch.text,
              voice: ch.voice,
              speed: spd,
              idToken: idTok,
              bookId: book.id,
              timeoutMs: 26_000,
            }).catch(() => {});
            if (cancelled) break;
            const hit = peekMemoryTtsClip(ch.voice, spd, ch.text);
            if (!hit) break;
            // Pre-decode Cold Chunk #0 to hardware-rate PCM WAV so tapping Play starts in 0ms!
            if (tier === "cold") {
              primeStandbyAudio(ch, spd);
            }
            totalSec += hit.duration;
            totalSents += ch.sentenceCount;
            setBufferedAheadSec(Math.round(totalSec));
            setBufferedSentences(totalSents);
            cur = ch.nextCursor;
          }
        } catch {}
      })();
    }, 550);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [model, playing, book.id, curPage, curSentIdx, voiceId, speed, duoConfig, idTokenGetter, packWebChunk, primeStandbyAudio]);

  // Core playback engine: Multi-sentence packed chunks + 0ms dual-audio ping-pong + 3.5-5 min buffer + Duo Co-Host
  const playCursor = useCallback(
    async (
      targetPage: number,
      targetSent: number,
      overrides?: {
        voice?: string;
        duo?: DuoConfig;
        speed?: number;
        resumeSeconds?: number;
        resumeWord?: number | null;
        isSequentialAdvance?: boolean;
        chunkTier?: "cold" | "warm" | "deep";
      },
    ) => {
      const myGen = ++jobGenRef.current;
      const isSeq = Boolean(overrides?.isSequentialAdvance);
      voiceSessionTouchedRef.current = true;
      playingRef.current = true;
      setPlaying(true);
      setHasPausedSession(false);
      setErrorMessage(null);

      // NEVER kill our rolling advance buffer on normal sequential chunk-to-chunk advance!
      if (!isSeq) {
        bufferGenRef.current += 1;
        bufferTargetRef.current = null;
        bufferPlanRef.current = null;
        planInflightRef.current = null;
        pumpRunningGenRef.current = -1;
        failedCooldownRef.current.clear();
      }
      const myBufGen = bufferGenRef.current;

      const soloVoice = overrides?.voice ?? voiceIdRef.current;
      const activeDuo = overrides?.duo ?? duoConfigRef.current;
      const activeSpeed = overrides?.speed ?? speedRef.current;
      const wantResumeSec =
        typeof overrides?.resumeSeconds === "number" && overrides.resumeSeconds > 0.05
          ? overrides.resumeSeconds
          : 0;
      const wantResumeWord =
        typeof overrides?.resumeWord === "number" && overrides.resumeWord > 0
          ? overrides.resumeWord
          : null;
      const tier: "cold" | "warm" | "deep" =
        overrides?.chunkTier ?? (isSeq ? "deep" : "cold");

      const m = await ensureModel();
      if (myGen !== jobGenRef.current) return;
      if (!m) {
        setLoadingClip(false);
        playingRef.current = false;
        setPlaying(false);
        return;
      }

      if (!activePlayStartMsRef.current) {
        activePlayStartMsRef.current = Date.now();
      }

      const chunk = await packWebChunk(
        m,
        targetPage,
        targetSent,
        soloVoice,
        activeDuo,
        tier,
      );
      if (myGen !== jobGenRef.current) return;
      if (!chunk) {
        setErrorMessage(
          "No readable text layer found on these pages (scanned image PDF).",
        );
        stopPlayback();
        return;
      }

      const pg = chunk.startPage;
      const si = chunk.startSent;
      const startPageSents = chunk.sentencesByPage.get(pg) ?? (await m.getPageSentences(pg));
      if (myGen !== jobGenRef.current) return;

      const activeVoice = chunk.voice;
      activeChunkRef.current = chunk;
      chunkPagesRef.current = chunk.sentencesByPage;
      setActiveSpeakerRole(chunk.speakerRole);
      setActiveSpeakerVoice(activeVoice);

      const targetKey = `${pg}:${si}:${activeVoice}:${activeSpeed}:${chunk.text.length}`;
      const standbyHit =
        wantResumeSec <= 0.05 &&
        wantResumeWord === null &&
        standbyReadyRef.current?.key === targetKey
          ? standbyReadyRef.current
          : null;
      if (!standbyHit && !isSeq && standbyReadyRef.current) {
        try {
          URL.revokeObjectURL(standbyReadyRef.current.objUrl);
        } catch {}
        standbyReadyRef.current = null;
        standbyDecodingKeyRef.current = null;
      }
      const memReady = Boolean(
        standbyHit || peekMemoryTtsClip(activeVoice, activeSpeed, chunk.text),
      );
      setLoadingClip(!memReady);

      setCurPage(pg);
      curPageRef.current = pg;
      setCurSentIdx(si);
      curSentIdxRef.current = si;
      setPageSentences(startPageSents);
      activeStartsRef.current = [];
      activeWordsRef.current = [];
      chunkWordMapRef.current = [];
      const initWord = wantResumeWord ?? 0;
      setCurWordIdx(initWord);
      curWordIdxRef.current = initWord;
      if (wantResumeSec === 0 && wantResumeWord === null) {
        pausedTimeSecRef.current = 0;
      }

      const pct = Math.min(
        95,
        Math.round(((pg - 1) / Math.max(1, m.numPages - 1)) * 100),
      );
      const nowMs = Date.now();
      const pageTurned = pg !== lastFirestoreSyncRef.current.page;
      if (pageTurned || nowMs - lastFirestoreSyncRef.current.at >= 12_000) {
        lastFirestoreSyncRef.current = { page: pg, at: nowMs };
        recordReadingPosition(userId, book.id, {
          page: pg,
          percent: pct,
          sentence: si,
          word: initWord,
          voiceSeconds: Number(wantResumeSec.toFixed(2)),
          preferredVoice: soloVoice,
          source: "voice",
          immediate: pageTurned,
        });
      }

      // Abort ONLY a superseded foreground fetch — NEVER abort rolling background prefetches!
      try {
        fetchAbortRef.current?.abort();
      } catch {}
      const mainAbort = new AbortController();
      fetchAbortRef.current = mainAbort;

      const chEnd = getChapterEndPage(pg, m.numPages);
      const nextTier: "warm" | "deep" = chunk.nextTier;

      const advanceAfterFinish = async () => {
        if (myGen !== jobGenRef.current || !playingRef.current) return;
        const nxt = chunk.nextCursor;
        if (!nxt) {
          stopPlayback();
          return;
        }
        if (nxt.page >= chEnd) {
          if (sleepEndChapterRef.current) {
            setSleepEndChapter(false);
            stopPlayback(false);
            return;
          }
          if (!continuousChapterRef.current) {
            stopPlayback(false);
            return;
          }
        }
        pausedTimeSecRef.current = 0;
        loadedClipKeyRef.current = null;
        await playCursor(nxt.page, nxt.sent, {
          isSequentialAdvance: true,
          chunkTier: nextTier,
        });
      };
      advanceAfterFinishRef.current = advanceAfterFinish;

      // Kick background lookahead IMMEDIATELY with EXACT matching `nextTier` so every upcoming chunk is a 100% cache hit!
      kickRollingBuffer(m, chunk.nextCursor, soloVoice, activeSpeed, activeDuo, myBufGen, nextTier);

      const fetchClipResilient = async () => {
        if (standbyHit) return standbyHit.clip;
        let forceRefresh = false;
        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (myGen !== jobGenRef.current) return null;
          try {
            const idToken = await idTokenGetter(forceRefresh);
            if (myGen !== jobGenRef.current) return null;
            return await fetchOrCacheStudioTts({
              text: chunk.text,
              voice: activeVoice,
              speed: activeSpeed,
              idToken,
              bookId: book.id,
              signal: mainAbort.signal,
              timeoutMs: 26_000,
            });
          } catch (err) {
            lastErr = err;
            if (myGen !== jobGenRef.current) return null;
            const status = (err as { status?: number })?.status;
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.toLowerCase().includes("no speakable text")) {
              return "SKIP" as const;
            }
            if (status === 401 && !forceRefresh) {
              forceRefresh = true;
              continue;
            }
            if (attempt < 2) {
              await new Promise((r) => setTimeout(r, 400 + attempt * 600));
              continue;
            }
          }
        }
        throw lastErr ?? new Error("Voice synthesis failed");
      };

      try {
        const clip = await fetchClipResilient();
        if (myGen !== jobGenRef.current || clip === null) return;
        if (clip === "SKIP") {
          setLoadingClip(false);
          await advanceAfterFinish();
          return;
        }

        setLoadingClip(false);
        setEngineUsed(clip.engine ?? "edge");

        // Decode compressed 24 kHz MP3 into a canonical hardware-rate 16-bit PCM WAV Blob URL
        // (0ms if already pre-decoded in `standbyHit`, ~10-25ms otherwise!) so Chromium/Android
        // NEVER suffers 24 kHz resampler pitch drop or clock drift!
        let objUrl: string;
        let decodedDuration = 0;
        if (standbyHit) {
          objUrl = standbyHit.objUrl;
          decodedDuration = standbyHit.decodedDuration;
          standbyReadyRef.current = null;
        } else {
          const decoded = await decodeAudioBlobToHardwareWav(clip.audioBlob);
          if (myGen !== jobGenRef.current) {
            try {
              URL.revokeObjectURL(decoded.url);
            } catch {}
            return;
          }
          objUrl = decoded.url;
          decodedDuration = decoded.duration;
        }

        const calibratedStarts = calibrateWordStarts(
          clip.wordStarts,
          clip.duration,
          decodedDuration,
          clip.engine,
        );
        activeStartsRef.current = calibratedStarts;
        activeWordsRef.current = clip.words;

        // Precompute exact monotonic TTS-word -> (page, sentIdx, wordIdx) map across the whole packed chunk!
        const tMap = chunk.tokenMap;
        const aligned: Array<{ page: number; sent: number; wordIdx: number }> = [];
        let cursorJ = 0;
        const nClip = Math.max(1, clip.words.length);
        const nMap = tMap.length;
        for (let i = 0; i < clip.words.length; i++) {
          if (nMap === 0) {
            aligned.push({ page: pg, sent: si, wordIdx: 0 });
            continue;
          }
          const tTok = normWordTok(clip.words[i] ?? "");
          let matched = -1;
          if (tTok) {
            const winEnd = Math.min(nMap - 1, cursorJ + 6);
            for (let j = cursorJ; j <= winEnd; j++) {
              const sTok = tMap[j].wordNorm;
              if (
                sTok === tTok ||
                (tTok.length >= 3 && sTok.length >= 3 && (sTok.includes(tTok) || tTok.includes(sTok)))
              ) {
                matched = j;
                break;
              }
            }
          }
          if (matched >= 0) {
            aligned.push({
              page: tMap[matched].page,
              sent: tMap[matched].sent,
              wordIdx: tMap[matched].wordIdx,
            });
            cursorJ = Math.min(nMap - 1, matched + 1);
          } else {
            const est = Math.round((i / Math.max(1, nClip - 1)) * Math.max(0, nMap - 1));
            const picked = tMap[Math.max(cursorJ > 0 ? cursorJ - 1 : 0, Math.min(nMap - 1, est))];
            aligned.push({
              page: picked.page,
              sent: picked.sent,
              wordIdx: picked.wordIdx,
            });
          }
        }
        chunkWordMapRef.current = aligned;

        // ALWAYS reuse the single persistent `<audio>` element so Android Chrome & iOS Safari
        // keep background / lock-screen playback running uninterrupted for hours!
        const audio = audioARef.current;
        audioRef.current = audio;
        if (!audio) {
          try {
            URL.revokeObjectURL(objUrl);
          } catch {}
          setErrorMessage("Audio element unavailable.");
          stopPlayback(false);
          return;
        }

        const prevUrl = currentBlobUrlRef.current;
        currentBlobUrlRef.current = objUrl;

        const targetRate = clip.engine === "polly" ? activeSpeed : 1.0;
        audio.onended = null;
        audio.onerror = null;
        audio.onstalled = null;
        audio.ontimeupdate = null;
        audio.pause();
        audio.muted = false;
        audio.src = objUrl;
        audio.load();
        audio.defaultPlaybackRate = targetRate;
        audio.playbackRate = targetRate;
        if ("preservesPitch" in audio) audio.preservesPitch = true;

        if (prevUrl && prevUrl !== objUrl) {
          try {
            URL.revokeObjectURL(prevUrl);
          } catch {}
        }

        loadedClipKeyRef.current = targetKey;

        // Seek to exact resumed word or timestamp before starting playback!
        let seekTo = wantResumeSec;
        if (seekTo <= 0.05 && wantResumeWord !== null) {
          const matchClipIdx = aligned.findIndex(
            (a) => a.page === pg && a.sent === si && a.wordIdx >= wantResumeWord,
          );
          if (matchClipIdx >= 0 && calibratedStarts[matchClipIdx] !== undefined) {
            seekTo = calibratedStarts[matchClipIdx];
          }
        }
        if (seekTo > 0.05) {
          await new Promise<void>((resolve) => {
            if (audio.readyState >= 1) {
              resolve();
              return;
            }
            const onMeta = () => {
              audio.removeEventListener("loadedmetadata", onMeta);
              resolve();
            };
            audio.addEventListener("loadedmetadata", onMeta, { once: true });
            setTimeout(resolve, 450);
          });
          if (myGen !== jobGenRef.current) return;
          const maxSeek =
            Number.isFinite(audio.duration) && audio.duration > 0.25
              ? audio.duration - 0.15
              : seekTo;
          audio.currentTime = Math.max(0, Math.min(seekTo, maxSeek));
        }

        // Native `timeupdate` keeps cursor, progress & watchdog alive even when screen is locked / app backgrounded (rAF paused!)
        audio.ontimeupdate = () => {
          if (myGen !== jobGenRef.current || !playingRef.current) return;
          const tNow = audio.currentTime || 0;
          if (Math.abs(tNow - lastAudioTimeRef.current.t) > 0.01) {
            lastAudioTimeRef.current = { t: tNow, at: Date.now() };
          }
          // Sync page & sentence cursor cleanly in background when rAF is suspended
          if (typeof document !== "undefined" && document.visibilityState === "hidden") {
            const st = activeStartsRef.current;
            const mp = chunkWordMapRef.current;
            if (st.length > 0 && mp.length > 0) {
              let ci = 0;
              for (let i = 0; i < st.length; i++) {
                if (tNow + 0.035 >= st[i]) ci = i;
                else break;
              }
              const tgt = mp[Math.min(mp.length - 1, ci)];
              if (tgt) {
                if (tgt.page !== curPageRef.current) {
                  curPageRef.current = tgt.page;
                  setCurPage(tgt.page);
                  const ps = chunkPagesRef.current.get(tgt.page);
                  if (ps) setPageSentences(ps);
                  const pctBg = Math.min(
                    95,
                    Math.round(((tgt.page - 1) / Math.max(1, m.numPages - 1)) * 100),
                  );
                  recordReadingPosition(userId, book.id, {
                    page: tgt.page,
                    percent: pctBg,
                    sentence: tgt.sent,
                    word: tgt.wordIdx,
                    voiceSeconds: Number(tNow.toFixed(2)),
                    source: "voice",
                    immediate: true,
                  });
                }
                if (tgt.sent !== curSentIdxRef.current) {
                  curSentIdxRef.current = tgt.sent;
                  setCurSentIdx(tgt.sent);
                }
                curWordIdxRef.current = tgt.wordIdx;
              }
            }
          }
        };

        audio.onended = () => {
          pausedTimeSecRef.current = 0;
          loadedClipKeyRef.current = null;
          void advanceAfterFinish();
        };
        audio.onerror = () => {
          if (myGen === jobGenRef.current && playingRef.current) {
            void playCursor(curPageRef.current, curSentIdxRef.current, {
              resumeWord: curWordIdxRef.current,
            });
          }
        };
        audio.onstalled = () => {
          if (myGen === jobGenRef.current && playingRef.current && audio.paused) {
            void audio.play().catch(() => {});
          }
        };

        lastAudioTimeRef.current = { t: audio.currentTime || 0, at: Date.now() };
        await audio.play();
        if (audio.playbackRate !== targetRate) audio.playbackRate = targetRate;
        if ("preservesPitch" in audio) audio.preservesPitch = true;
      } catch (err) {
        if (myGen !== jobGenRef.current) return;
        setLoadingClip(false);
        const msg = err instanceof Error ? err.message : String(err);

        // Fall back to gender-matched local device speechSynthesis ONLY if offline or cloud completely unavailable
        const canLocalSpeak =
          typeof window !== "undefined" &&
          "speechSynthesis" in window &&
          !msg.includes("NotAllowedError") &&
          !msg.toLowerCase().includes("interact");
        if (canLocalSpeak) {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(chunk.text);
            const matchedLocal = pickMatchingDeviceVoice(activeVoice);
            if (matchedLocal) utter.voice = matchedLocal;
            utter.rate = Math.max(0.6, Math.min(2.0, activeSpeed));
            setEngineUsed("device");
            utter.onboundary = (ev) => {
              if (ev.name === "word" && typeof ev.charIndex === "number") {
                const prefix = chunk.text.slice(0, ev.charIndex);
                const wIdx = prefix.trim() ? prefix.trim().split(/\s+/).length : 0;
                const mapped = chunk.tokenMap[Math.min(chunk.tokenMap.length - 1, wIdx)];
                if (mapped) {
                  if (mapped.page !== curPageRef.current) {
                    curPageRef.current = mapped.page;
                    setCurPage(mapped.page);
                    const ps = chunk.sentencesByPage.get(mapped.page);
                    if (ps) setPageSentences(ps);
                  }
                  if (mapped.sent !== curSentIdxRef.current) {
                    curSentIdxRef.current = mapped.sent;
                    setCurSentIdx(mapped.sent);
                  }
                  setCurWordIdx(mapped.wordIdx);
                }
              }
            };
            utter.onend = () => {
              if (myGen === jobGenRef.current) {
                void advanceAfterFinish();
              }
            };
            utter.onerror = () => {
              if (myGen === jobGenRef.current) {
                setErrorMessage("Voice interrupted on slow network. Tap Retry.");
                stopPlayback(true);
              }
            };
            window.speechSynthesis.speak(utter);
            return;
          } catch {}
        }

        console.error("[StudioNeural] synthesis/playback failed:", err);
        setErrorMessage(
          msg.includes("NotAllowedError") || msg.toLowerCase().includes("interact")
            ? "Browser paused autoplay — tap Play again to resume."
            : msg,
        );
        stopPlayback(true);
      }
    },
    [
      ensureModel,
      idTokenGetter,
      userId,
      book.id,
      packWebChunk,
      getChapterEndPage,
      stopPlayback,
      kickRollingBuffer,
    ],
  );

  // Smooth 60fps word + sentence + page karaoke loop across packed multi-sentence chunks!
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const audio = audioRef.current;
      const starts = activeStartsRef.current;
      const map = chunkWordMapRef.current;
      if (audio && !audio.paused && starts.length > 0 && map.length > 0) {
        const t = audio.currentTime;
        if (Math.abs(t - lastAudioTimeRef.current.t) > 0.02) {
          lastAudioTimeRef.current = { t, at: Date.now() };
        }
        let clipIdx = 0;
        // +0.035s lead compensates ~2 frames of React paint latency on sample-accurate PCM WAV without jumping early
        for (let i = 0; i < starts.length; i++) {
          if (t + 0.035 >= starts[i]) clipIdx = i;
          else break;
        }
        const target = map[Math.min(map.length - 1, clipIdx)];
        if (target) {
          if (target.page !== curPageRef.current) {
            curPageRef.current = target.page;
            setCurPage(target.page);
            const ps = chunkPagesRef.current.get(target.page);
            if (ps) setPageSentences(ps);
            const m = modelRef.current;
            const pct = m
              ? Math.min(95, Math.round(((target.page - 1) / Math.max(1, m.numPages - 1)) * 100))
              : undefined;
            lastFirestoreSyncRef.current = { page: target.page, at: Date.now() };
            recordReadingPosition(userId, book.id, {
              page: target.page,
              percent: pct,
              sentence: target.sent,
              word: target.wordIdx,
              voiceSeconds: Number(t.toFixed(2)),
              source: "voice",
              immediate: true,
            });
          }
          if (target.sent !== curSentIdxRef.current) {
            curSentIdxRef.current = target.sent;
            setCurSentIdx(target.sent);
          }
          setCurWordIdx((prev) => (prev === target.wordIdx ? prev : target.wordIdx));
        }
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [playing, userId, book.id]);

  // Foreground-only Playback Stall Watchdog:
  // NEVER kills or restarts healthy background audio when screen is locked / app is hidden!
  useEffect(() => {
    if (!playing || loadingClip || engineUsed === "device") return;
    lastAudioTimeRef.current = {
      t: audioRef.current?.currentTime ?? 0,
      at: Date.now(),
    };
    const id = window.setInterval(() => {
      const audio = audioRef.current;
      if (!playingRef.current || !audio) return;
      const now = Date.now();
      const t = audio.currentTime || 0;
      if (Math.abs(t - lastAudioTimeRef.current.t) > 0.04) {
        lastAudioTimeRef.current = { t, at: now };
        return;
      }
      // If clip finished but mobile Chrome failed to fire onended, advance cleanly!
      if (
        audio.ended ||
        (Number.isFinite(audio.duration) &&
          audio.duration > 0.2 &&
          t >= audio.duration - 0.08)
      ) {
        lastAudioTimeRef.current = { t: 0, at: now };
        pausedTimeSecRef.current = 0;
        loadedClipKeyRef.current = null;
        void advanceAfterFinishRef.current?.();
        return;
      }
      // NEVER kill background playback while tab is hidden (OS handles audio pacing in background!)
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      // If frozen for >= 12 seconds in the foreground without moving, nudge audio.play() or recover
      if (now - lastAudioTimeRef.current.at >= 12_000) {
        lastAudioTimeRef.current = { t, at: now };
        if (audio.paused && audio.src && !isSilentUnlockSrc(audio.src)) {
          void audio.play().catch(() => {
            void playCursor(curPageRef.current, curSentIdxRef.current, {
              resumeSeconds: t,
              resumeWord: curWordIdxRef.current,
            });
          });
        } else {
          void playCursor(curPageRef.current, curSentIdxRef.current, {
            resumeSeconds: t,
            resumeWord: curWordIdxRef.current,
          });
        }
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, [playing, loadingClip, engineUsed, playCursor]);

  // Mobile Screen Wake Lock while actively narrating so phone browsers don't suspend between sentences
  useEffect(() => {
    if (!playing || typeof navigator === "undefined") return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock?.request) return;
    let cancelled = false;
    const acquire = async () => {
      try {
        const sentinel = await nav.wakeLock!.request("screen");
        if (cancelled) {
          void sentinel.release().catch(() => {});
        } else {
          wakeLockRef.current = sentinel;
        }
      } catch {}
    };
    void acquire();
    const onVis = () => {
      if (document.visibilityState === "visible" && playingRef.current) {
        void acquire();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      const s = wakeLockRef.current;
      wakeLockRef.current = null;
      if (s) void s.release().catch(() => {});
    };
  }, [playing]);

  // Lock-screen & Bluetooth MediaSession integration
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: book.title,
        artist: (book.authors ?? []).join(", ") || "My Library Studio",
        album: `Page ${curPage}`,
        artwork: book.cover_url
          ? [{ src: book.cover_url, sizes: "512x512", type: "image/jpeg" }]
          : [],
      });
      const ambOn = getStudioAmbienceEngine().getPlaying();
      navigator.mediaSession.playbackState = playing || ambOn ? "playing" : "paused";
      navigator.mediaSession.setActionHandler("play", () => {
        if (!playingRef.current) {
          void handleRef.current?.togglePlay();
        }
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        if (playingRef.current) {
          setHasPausedSession(true);
          stopPlayback(true);
        } else if (getStudioAmbienceEngine().getPlaying()) {
          getStudioAmbienceEngine().stop(300);
        }
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        void (async () => {
          const m = await ensureModel();
          if (!m) return;
          const prev = await resolveAdjacentCursor(
            m,
            curPageRef.current,
            curSentIdxRef.current,
            -1,
          );
          if (prev) await playCursor(prev.page, prev.sent);
        })();
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        void (async () => {
          const m = await ensureModel();
          if (!m) return;
          const nxt = await resolveAdjacentCursor(
            m,
            curPageRef.current,
            curSentIdxRef.current,
            1,
          );
          if (nxt) await playCursor(nxt.page, nxt.sent);
        })();
      });
    } catch {}
  }, [
    book.title,
    book.authors,
    book.cover_url,
    curPage,
    playing,
    playCursor,
    stopPlayback,
    ensureModel,
    resolveAdjacentCursor,
  ]);

  const handle = useMemo<StudioNeuralHandle>(
    () => ({
      async togglePlay() {
        if (playingRef.current) {
          setHasPausedSession(true);
          stopPlayback(true);
          return;
        }
        setHasPausedSession(false);
        unlockAudio();
        const el = audioRef.current;
        const activeChunk = activeChunkRef.current;
        // Fast exact-millisecond resume when paused mid-chunk on the same loaded clip (Solo OR Duo)!
        if (
          el &&
          activeChunk &&
          loadedClipKeyRef.current &&
          loadedClipKeyRef.current.includes(`:${speedRef.current}:`) &&
          el.src &&
          !isSilentUnlockSrc(el.src) &&
          Number.isFinite(el.duration) &&
          el.currentTime > 0 &&
          el.currentTime < el.duration - 0.08
        ) {
          playingRef.current = true;
          setPlaying(true);
          setErrorMessage(null);
          if (!activePlayStartMsRef.current) {
            activePlayStartMsRef.current = Date.now();
          }
          el.muted = false;
          if ("preservesPitch" in el) el.preservesPitch = true;
          const resumeGen = jobGenRef.current;
          const resumeNextTier: "warm" | "deep" = activeChunk.nextTier;
          // Rebuild advanceAfterFinish bound to current `resumeGen` & exact matching `resumeNextTier`!
          // (Without this, `stopPlayback` incremented `jobGenRef` so the old closure would see
          // `myGen !== jobGenRef.current` and silently freeze, OR pausing during Chunk #0 would miss warm Chunk #1!)
          const resumeAdvance = async () => {
            if (resumeGen !== jobGenRef.current || !playingRef.current) return;
            const nxt = activeChunk.nextCursor;
            if (!nxt) {
              stopPlayback(false);
              return;
            }
            const mNow = modelRef.current;
            const chEndNow = mNow
              ? getChapterEndPage(activeChunk.startPage, mNow.numPages)
              : Infinity;
            if (nxt.page >= chEndNow) {
              if (sleepEndChapterRef.current) {
                setSleepEndChapter(false);
                stopPlayback(false);
                return;
              }
              if (!continuousChapterRef.current) {
                stopPlayback(false);
                return;
              }
            }
            pausedTimeSecRef.current = 0;
            loadedClipKeyRef.current = null;
            await playCursor(nxt.page, nxt.sent, {
              isSequentialAdvance: true,
              chunkTier: resumeNextTier,
            });
          };
          advanceAfterFinishRef.current = resumeAdvance;

          // Re-attach native timeupdate + stalled handlers (cleared by stopPlayback) so
          // background cursor tracking, page progress saves, and stall recovery survive Pause -> Resume!
          el.ontimeupdate = () => {
            if (resumeGen !== jobGenRef.current || !playingRef.current) return;
            const tNow = el.currentTime || 0;
            if (Math.abs(tNow - lastAudioTimeRef.current.t) > 0.01) {
              lastAudioTimeRef.current = { t: tNow, at: Date.now() };
            }
            if (typeof document !== "undefined" && document.visibilityState === "hidden") {
              const st = activeStartsRef.current;
              const mp = chunkWordMapRef.current;
              if (st.length > 0 && mp.length > 0) {
                let ci = 0;
                for (let i = 0; i < st.length; i++) {
                  if (tNow + 0.035 >= st[i]) ci = i;
                  else break;
                }
                const tgt = mp[Math.min(mp.length - 1, ci)];
                if (tgt) {
                  if (tgt.page !== curPageRef.current) {
                    curPageRef.current = tgt.page;
                    setCurPage(tgt.page);
                    const ps = chunkPagesRef.current.get(tgt.page);
                    if (ps) setPageSentences(ps);
                    const mBg = modelRef.current;
                    const pctBg = mBg
                      ? Math.min(
                          95,
                          Math.round(((tgt.page - 1) / Math.max(1, mBg.numPages - 1)) * 100),
                        )
                      : undefined;
                    recordReadingPosition(userId, book.id, {
                      page: tgt.page,
                      percent: pctBg,
                      sentence: tgt.sent,
                      word: tgt.wordIdx,
                      voiceSeconds: Number(tNow.toFixed(2)),
                      source: "voice",
                      immediate: true,
                    });
                  }
                  if (tgt.sent !== curSentIdxRef.current) {
                    curSentIdxRef.current = tgt.sent;
                    setCurSentIdx(tgt.sent);
                  }
                  curWordIdxRef.current = tgt.wordIdx;
                }
              }
            }
          };
          el.onended = () => {
            pausedTimeSecRef.current = 0;
            loadedClipKeyRef.current = null;
            void advanceAfterFinishRef.current?.();
          };
          el.onerror = () => {
            setErrorMessage("Audio playback interrupted. Tap Retry.");
            stopPlayback(true);
          };
          el.onstalled = () => {
            if (resumeGen === jobGenRef.current && playingRef.current && el.paused) {
              void el.play().catch(() => {});
            }
          };
          lastAudioTimeRef.current = { t: el.currentTime || 0, at: Date.now() };
          try {
            await el.play();
            const m = modelRef.current;
            if (m) {
              const myBufGen = ++bufferGenRef.current;
              bufferTargetRef.current = null;
              bufferPlanRef.current = null;
              planInflightRef.current = null;
              pumpRunningGenRef.current = -1;
              failedCooldownRef.current.clear();
              kickRollingBuffer(
                m,
                activeChunk.nextCursor,
                voiceIdRef.current,
                speedRef.current,
                duoConfigRef.current,
                myBufGen,
                resumeNextTier,
              );
            }
            return;
          } catch {
            // Fall through to full playCursor resume below
          }
        }
        await playCursor(curPageRef.current, curSentIdxRef.current, {
          resumeSeconds: pausedTimeSecRef.current,
          resumeWord: curWordIdxRef.current,
        });
      },
      stop() {
        stopPlayback(true);
      },
      stepSentence(dir: 1 | -1) {
        voiceSessionTouchedRef.current = true;
        void (async () => {
          const m = await ensureModel();
          if (!m) return;
          const target = await resolveAdjacentCursor(
            m,
            curPageRef.current,
            curSentIdxRef.current,
            dir,
          );
          if (!target) return;
          pausedTimeSecRef.current = 0;
          loadedClipKeyRef.current = null;
          if (playingRef.current) {
            unlockAudio();
            await playCursor(target.page, target.sent);
          } else {
            setCurPage(target.page);
            curPageRef.current = target.page;
            setCurSentIdx(target.sent);
            curSentIdxRef.current = target.sent;
            setCurWordIdx(null);
            curWordIdxRef.current = null;
          }
        })();
      },
      nudgeSeconds(delta: number) {
        const audio = audioRef.current;
        if (audio && !audio.paused && Number.isFinite(audio.duration)) {
          const nextT = audio.currentTime + delta;
          if (nextT < 0) {
            void (async () => {
              const m = await ensureModel();
              if (!m) return;
              const prev = await resolveAdjacentCursor(
                m,
                curPageRef.current,
                curSentIdxRef.current,
                -1,
              );
              if (prev) await playCursor(prev.page, prev.sent);
            })();
          } else if (nextT >= audio.duration - 0.1) {
            void (async () => {
              const m = await ensureModel();
              if (!m) return;
              const nxt = await resolveAdjacentCursor(
                m,
                curPageRef.current,
                curSentIdxRef.current,
                1,
              );
              if (nxt) await playCursor(nxt.page, nxt.sent);
            })();
          } else {
            audio.currentTime = nextT;
          }
        } else {
          const dir: 1 | -1 = delta >= 0 ? 1 : -1;
          void (async () => {
            const m = await ensureModel();
            if (!m) return;
            const target = await resolveAdjacentCursor(
              m,
              curPageRef.current,
              curSentIdxRef.current,
              dir,
            );
            if (!target) return;
            if (playingRef.current) {
              await playCursor(target.page, target.sent);
            } else {
              setCurPage(target.page);
              curPageRef.current = target.page;
              setCurSentIdx(target.sent);
              curSentIdxRef.current = target.sent;
            }
          })();
        }
      },
      async playFromPage(page: number, snippet?: string) {
        unlockAudio();
        voiceSessionTouchedRef.current = true;
        const m = await ensureModel();
        if (!m) return;
        const sents = await m.getPageSentences(page);
        let bestIdx = 0;
        if (snippet && snippet.trim() && sents.length > 0) {
          const needle = snippet.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 42);
          const found = sents.findIndex((s) =>
            s.text.toLowerCase().includes(needle),
          );
          if (found >= 0) {
            bestIdx = found;
          } else {
            // Try matching first 3 significant words
            const words = needle.split(" ").filter((w) => w.length >= 3).slice(0, 3);
            if (words.length > 0) {
              const fuzzy = sents.findIndex((s) => {
                const low = s.text.toLowerCase();
                return words.every((w) => low.includes(w));
              });
              if (fuzzy >= 0) bestIdx = fuzzy;
            }
          }
        }
        pausedTimeSecRef.current = 0;
        loadedClipKeyRef.current = null;
        await playCursor(page, bestIdx);
      },
      syncCursorToPage(page: number, opts?: { clearPaused?: boolean }) {
        const clamped = Math.max(1, Math.round(page));
        const shouldClear = opts?.clearPaused ?? true;
        if (shouldClear) {
          setHasPausedSession(false);
          hasPausedSessionRef.current = false;
        }
        if (playingRef.current) return;
        setCurPage(clamped);
        curPageRef.current = clamped;
        setCurSentIdx(0);
        curSentIdxRef.current = 0;
        setCurWordIdx(null);
        curWordIdxRef.current = null;
        pausedTimeSecRef.current = 0;
        loadedClipKeyRef.current = null;
        activeChunkRef.current = null;
        lastExternalPageRef.current = clamped;
        // Keep unified position store aligned when user explicitly jumps to a chapter/page
        const m = modelRef.current;
        const pct = m
          ? Math.min(95, Math.round(((clamped - 1) / Math.max(1, m.numPages - 1)) * 100))
          : undefined;
        recordReadingPosition(userId, book.id, {
          page: clamped,
          percent: pct,
          sentence: 0,
          word: null,
          voiceSeconds: 0,
          source: "jump",
          immediate: true,
        });
      },
      async seekToSentence(page: number, sentenceIndex: number) {
        unlockAudio();
        voiceSessionTouchedRef.current = true;
        const m = await ensureModel();
        if (!m) return;
        const sents = await m.getPageSentences(page);
        if (!sents.length) return;
        const idx = Math.max(0, Math.min(sents.length - 1, sentenceIndex));
        pausedTimeSecRef.current = 0;
        loadedClipKeyRef.current = null;
        await playCursor(page, idx);
      },
      async getPageSentences(page: number) {
        const m = await ensureModel();
        if (!m) return [];
        try {
          const sents = await m.getPageSentences(page);
          return sents.map((s, idx) => ({ index: idx, text: s.text }));
        } catch {
          return [];
        }
      },
      async getPodcastChapters(): Promise<PodcastChapterInfo[]> {
        const m = await ensureModel();
        const totalPages = m?.numPages ?? book.page_count ?? 1;
        const raw: Array<{ title: string; page: number }> = [];
        const smart = (book as unknown as { smart_outline?: Array<{ title?: string; page?: number }> })
          ?.smart_outline;
        if (Array.isArray(smart) && smart.length > 0) {
          for (const item of smart) {
            const t = String(item?.title ?? "").trim();
            const p = Number(item?.page ?? 0);
            if (t && p >= 1 && p <= totalPages) raw.push({ title: t, page: p });
          }
        }
        if (raw.length === 0 && Array.isArray(chapterMap) && chapterMap.length > 0) {
          for (const c of chapterMap) {
            const t = String(c?.title ?? "").trim();
            const p = Number(c?.source_page_start ?? 0);
            if (t && p >= 1 && p <= totalPages) raw.push({ title: t, page: p });
          }
        }
        // Deduplicate & sort by starting page
        raw.sort((a, b) => a.page - b.page);
        const dedup: Array<{ title: string; page: number }> = [];
        for (const item of raw) {
          if (dedup.length > 0 && dedup[dedup.length - 1].page === item.page) continue;
          dedup.push(item);
        }
        if (dedup.length === 0) {
          // Synthesize clean ~15-page sections if PDF has no outline
          const step = Math.max(8, Math.ceil(totalPages / 10));
          for (let p = 1; p <= totalPages; p += step) {
            const end = Math.min(totalPages, p + step - 1);
            dedup.push({ title: `Pages ${p}–${end}`, page: p });
          }
        }
        return dedup.map((item, idx) => ({
          index: idx,
          title: item.title,
          startPage: item.page,
          endPage:
            idx + 1 < dedup.length
              ? Math.max(item.page, dedup[idx + 1].page - 1)
              : totalPages,
        }));
      },
      async extractPodcastMaterial(opts: {
        scope: "section" | "chapter" | "selected_chapters" | "whole_book";
        anchorPage?: number;
        selectedChapterIndices?: number[];
        maxChars?: number;
      }): Promise<{ excerpt: string; scopeLabel: string }> {
        const m = await ensureModel();
        if (!m) return { excerpt: "", scopeLabel: "" };
        const totalPages = m.numPages;
        const anchorPg = Math.max(1, Math.min(opts.anchorPage ?? curPageRef.current, totalPages));

        // Build chapter list directly
        const raw: Array<{ title: string; page: number }> = [];
        const smart = (book as unknown as { smart_outline?: Array<{ title?: string; page?: number }> })
          ?.smart_outline;
        if (Array.isArray(smart) && smart.length > 0) {
          for (const item of smart) {
            const t = String(item?.title ?? "").trim();
            const p = Number(item?.page ?? 0);
            if (t && p >= 1 && p <= totalPages) raw.push({ title: t, page: p });
          }
        }
        if (raw.length === 0 && Array.isArray(chapterMap) && chapterMap.length > 0) {
          for (const c of chapterMap) {
            const t = String(c?.title ?? "").trim();
            const p = Number(c?.source_page_start ?? 0);
            if (t && p >= 1 && p <= totalPages) raw.push({ title: t, page: p });
          }
        }
        raw.sort((a, b) => a.page - b.page);
        const dedup: Array<{ title: string; page: number }> = [];
        for (const item of raw) {
          if (dedup.length > 0 && dedup[dedup.length - 1].page === item.page) continue;
          dedup.push(item);
        }
        const chapters: PodcastChapterInfo[] = dedup.map((item, idx) => ({
          index: idx,
          title: item.title,
          startPage: item.page,
          endPage:
            idx + 1 < dedup.length
              ? Math.max(item.page, dedup[idx + 1].page - 1)
              : totalPages,
        }));

        const readPages = async (pages: number[], budget: number, labelPrefix?: (p: number) => string) => {
          const out: string[] = [];
          let total = 0;
          const perPageCap = Math.max(700, Math.floor(budget / Math.max(1, pages.length)));
          for (const p of pages) {
            if (total >= budget) break;
            if (p < 1 || p > totalPages) continue;
            try {
              const sents = await m.getPageSentences(p);
              const joined = sents.map((s) => s.text).join(" ").trim();
              if (!joined) continue;
              const slice = joined.length > perPageCap + 300 ? joined.slice(0, perPageCap + 200) : joined;
              const hdr = labelPrefix ? labelPrefix(p) : `[Page ${p}]`;
              out.push(`${hdr} ${slice}`);
              total += slice.length + hdr.length + 3;
            } catch {}
          }
          return out.join("\n\n").slice(0, budget);
        };

        const sampleRange = (lo: number, hi: number, maxPages: number): number[] => {
          const span = hi - lo + 1;
          if (span <= maxPages) {
            const arr: number[] = [];
            for (let p = lo; p <= hi; p++) arr.push(p);
            return arr;
          }
          const arr: number[] = [];
          for (let i = 0; i < maxPages; i++) {
            const p = lo + Math.round((i * (span - 1)) / Math.max(1, maxPages - 1));
            if (arr[arr.length - 1] !== p) arr.push(p);
          }
          return arr;
        };

        if (opts.scope === "section") {
          const budget = opts.maxChars ?? 6800;
          const lo = Math.max(1, anchorPg - 1);
          const hi = Math.min(totalPages, anchorPg + 4);
          const pages = sampleRange(lo, hi, 6);
          const excerpt = await readPages(pages, budget);
          return { excerpt, scopeLabel: `Pages ${lo}–${hi}` };
        }

        if (opts.scope === "chapter") {
          const budget = opts.maxChars ?? 18500;
          let curCh: PodcastChapterInfo | null = null;
          for (const ch of chapters) {
            if (anchorPg >= ch.startPage && anchorPg <= ch.endPage) {
              curCh = ch;
              break;
            }
          }
          const lo = curCh ? curCh.startPage : Math.max(1, anchorPg - 2);
          const hi = curCh ? curCh.endPage : Math.min(totalPages, anchorPg + 10);
          const pages = sampleRange(lo, hi, 14);
          const excerpt = await readPages(pages, budget);
          return {
            excerpt,
            scopeLabel: curCh ? `${curCh.title} (pp. ${lo}–${hi})` : `Pages ${lo}–${hi}`,
          };
        }

        if (opts.scope === "selected_chapters") {
          const budget = opts.maxChars ?? 28000;
          const wanted = (opts.selectedChapterIndices ?? [])
            .map((i) => chapters[i])
            .filter((c): c is PodcastChapterInfo => Boolean(c));
          const chosen = wanted.length > 0 ? wanted : chapters.slice(0, 2);
          const perChBudget = Math.max(1800, Math.floor(budget / Math.max(1, chosen.length)));
          const blocks: string[] = [];
          for (const ch of chosen) {
            const pgs = sampleRange(ch.startPage, ch.endPage, Math.max(3, Math.min(8, Math.floor(20 / chosen.length))));
            const txt = await readPages(pgs, perChBudget, (p) => `[${ch.title} · p.${p}]`);
            if (txt) blocks.push(txt);
          }
          const label =
            chosen.length <= 2
              ? chosen.map((c) => c.title).join(" + ")
              : `${chosen[0].title} + ${chosen.length - 1} more chapters`;
          return {
            excerpt: blocks.join("\n\n").slice(0, budget),
            scopeLabel: label,
          };
        }

        // whole_book: TOC overview + evenly sampled pages across the entire book
        const budget = opts.maxChars ?? 36000;
        const tocHeader =
          chapters.length > 0
            ? `BOOK TABLE OF CONTENTS (${totalPages} pages):\n` +
              chapters.slice(0, 40).map((c) => `- ${c.title} (p.${c.startPage})`).join("\n") +
              "\n\nEXCERPTS ACROSS THE BOOK:\n"
            : `WHOLE BOOK (${totalPages} pages):\n`;
        const chapterFor = (p: number) => {
          for (let i = chapters.length - 1; i >= 0; i--) {
            if (p >= chapters[i].startPage) return chapters[i].title;
          }
          return "";
        };
        const pages = sampleRange(1, totalPages, Math.min(28, totalPages));
        const body = await readPages(pages, Math.max(4000, budget - tocHeader.length), (p) => {
          const ct = chapterFor(p);
          return ct ? `[${ct} · p.${p}]` : `[Page ${p}]`;
        });
        return {
          excerpt: (tocHeader + body).slice(0, budget),
          scopeLabel: `Whole Book (${totalPages} pages)`,
        };
      },
      async extractChapterExcerpt(startPage?: number, maxChars = 6500) {
        const m = await ensureModel();
        if (!m) return "";
        const anchorPg = Math.max(1, Math.min(startPage ?? curPageRef.current, m.numPages));
        // Find chapter bounds around anchorPg so the NotebookLM podcast covers the full current chapter!
        const chStarts = (chapterMap ?? [])
          .map((c) => c.source_page_start)
          .filter((p) => typeof p === "number" && p > 0)
          .sort((a, b) => a - b);
        let lo = Math.max(1, anchorPg - 1);
        let hi = Math.min(m.numPages, anchorPg + 5);
        for (let i = 0; i < chStarts.length; i++) {
          const s = chStarts[i];
          const nextS = chStarts[i + 1] ?? m.numPages + 1;
          if (anchorPg >= s && anchorPg < nextS) {
            lo = Math.max(s, anchorPg - 2);
            hi = Math.min(nextS - 1, lo + 7);
            break;
          }
        }
        const chunks: string[] = [];
        let total = 0;
        for (let p = lo; p <= hi && total < maxChars; p++) {
          try {
            const sents = await m.getPageSentences(p);
            const joined = sents.map((s) => s.text).join(" ").trim();
            if (joined) {
              chunks.push(`[Page ${p}] ${joined}`);
              total += joined.length;
            }
          } catch {}
        }
        return chunks.join("\n\n").slice(0, maxChars);
      },
      setVoice(newVoice: string) {
        const normalized = normalizeStudioVoice(newVoice).id;
        setVoiceIdState(normalized);
        voiceIdRef.current = normalized;
        saver.save({ preferred_voice: normalized });
        if (playingRef.current) {
          unlockAudio();
          void playCursor(curPageRef.current, curSentIdxRef.current, {
            voice: normalized,
            resumeWord: curWordIdxRef.current,
          });
        } else {
          loadedClipKeyRef.current = null;
        }
      },
      setDuoConfig(patch: Partial<DuoConfig>) {
        const next = saveDuoConfig({ ...duoConfigRef.current, ...patch });
        setDuoConfigState(next);
        duoConfigRef.current = next;
        loadedClipKeyRef.current = null;
        if (playingRef.current) {
          unlockAudio();
          void playCursor(curPageRef.current, curSentIdxRef.current, {
            duo: next,
            resumeWord: curWordIdxRef.current,
          });
        }
      },
      setSpeed(newSpeed: number) {
        setSpeedState(newSpeed);
        speedRef.current = newSpeed;
        try {
          window.localStorage.setItem("ml.studio.speed", String(newSpeed));
        } catch {}
        if (playingRef.current) {
          unlockAudio();
          void playCursor(curPageRef.current, curSentIdxRef.current, {
            speed: newSpeed,
            resumeWord: curWordIdxRef.current,
          });
        } else {
          loadedClipKeyRef.current = null;
        }
      },
      setFollowSpeech(v: boolean) {
        setFollowSpeechState(v);
        followSpeechRef.current = v;
      },
      setContinuousChapter(v: boolean) {
        setContinuousChapterState(v);
        continuousChapterRef.current = v;
      },
      async sampleVoice(overrideVoiceId?: string) {
        unlockAudio();
        // Stop any previous voice sample & revoke its blob URL cleanly so samples never overlap or leak memory
        if (sampleAudioRef.current) {
          try {
            sampleAudioRef.current.onended = null;
            sampleAudioRef.current.onerror = null;
            sampleAudioRef.current.pause();
          } catch {}
          sampleAudioRef.current = null;
        }
        if (sampleBlobUrlRef.current) {
          try {
            URL.revokeObjectURL(sampleBlobUrlRef.current);
          } catch {}
          sampleBlobUrlRef.current = null;
        }
        setSamplingVoice(true);
        setErrorMessage(null);
        let sampleUrl: string | null = null;
        try {
          const idTok = await idTokenGetter();
          const info = normalizeStudioVoice(overrideVoiceId || voiceIdRef.current);
          const clip = await fetchOrCacheStudioTts({
            text: `Hello, I am ${info.id}, ready to read ${book.title} clearly with you.`,
            voice: info.id,
            speed: speedRef.current,
            idToken: idTok,
            bookId: book.id,
          });
          const decodedSample = await decodeAudioBlobToHardwareWav(clip.audioBlob);
          sampleUrl = decodedSample.url;
          sampleBlobUrlRef.current = sampleUrl;
          const sampleAudio = new Audio(sampleUrl);
          if ("preservesPitch" in sampleAudio) sampleAudio.preservesPitch = true;
          sampleAudioRef.current = sampleAudio;
          const cleanupSample = () => {
            if (sampleBlobUrlRef.current === sampleUrl && sampleUrl) {
              URL.revokeObjectURL(sampleUrl);
              sampleBlobUrlRef.current = null;
            }
            if (sampleAudioRef.current === sampleAudio) {
              sampleAudioRef.current = null;
            }
          };
          sampleAudio.onended = cleanupSample;
          sampleAudio.onerror = cleanupSample;
          await sampleAudio.play();
        } catch (err) {
          if (sampleUrl && sampleBlobUrlRef.current === sampleUrl) {
            URL.revokeObjectURL(sampleUrl);
            sampleBlobUrlRef.current = null;
          }
          setErrorMessage(
            err instanceof Error ? err.message : "Could not preview voice",
          );
        } finally {
          setSamplingVoice(false);
        }
      },
      setSleepMinutes(mins: number) {
        setSleepEndChapter(false);
        setSleepDeadlineMs(Date.now() + mins * 60_000);
      },
      toggleSleepEndChapter() {
        setSleepDeadlineMs(null);
        setSleepEndChapter((v) => !v);
      },
      extendSleepMinutes(mins: number) {
        setSleepDeadlineMs((prev) => (prev ?? Date.now()) + mins * 60_000);
      },
      clearSleep() {
        setSleepDeadlineMs(null);
        setSleepEndChapter(false);
      },
      async precacheOfflinePages() {
        if (precaching) return;
        const m = await ensureModel();
        if (!m) return;
        setPrecaching(true);
        setPrecacheMsg("Caching neural audio chunks for offline listening…");
        try {
          let idTok = await idTokenGetter(false);
          const startPg = curPageRef.current;
          const endPg = Math.min(m.numPages, startPg + 7);
          const soloVoice = voiceIdRef.current;
          const activeDuo = duoConfigRef.current;
          const activeSpeed = speedRef.current;
          let cursor: { page: number; sent: number } | null = {
            page: startPg,
            sent: curSentIdxRef.current,
          };
          let cachedChunks = 0;
          let cachedSents = 0;
          let lastPage = startPg;

          // Pack chunks in the EXACT cold -> warm -> deep cadence that playCursor uses
          // so offline playback hits 100% of cached entries!
          while (cursor && cursor.page <= endPg && cachedChunks < 60) {
            const tier: "cold" | "warm" | "deep" =
              cachedChunks === 0 ? "cold" : cachedChunks === 1 ? "warm" : "deep";
            const packed = await packWebChunk(
              m,
              cursor.page,
              cursor.sent,
              soloVoice,
              activeDuo,
              tier,
            );
            if (!packed) break;
            try {
              await fetchOrCacheStudioTts({
                text: packed.text,
                voice: packed.voice,
                speed: activeSpeed,
                idToken: idTok,
                bookId: book.id,
                timeoutMs: 26_000,
              });
            } catch (err) {
              if ((err as { status?: number })?.status === 401) {
                idTok = await idTokenGetter(true);
                await fetchOrCacheStudioTts({
                  text: packed.text,
                  voice: packed.voice,
                  speed: activeSpeed,
                  idToken: idTok,
                  bookId: book.id,
                  timeoutMs: 26_000,
                });
              } else {
                throw err;
              }
            }
            cachedChunks += 1;
            cachedSents += packed.sentenceCount;
            lastPage = packed.startPage;
            setPrecacheMsg(
              `Cached ${cachedChunks} chunks / ${cachedSents} sentences (pp. ${startPg}–${lastPage})…`,
            );
            cursor = packed.nextCursor;
          }
          setPrecacheMsg(
            `Ready offline: ${cachedChunks} chunks (${cachedSents} sentences, pp. ${startPg}–${lastPage}).`,
          );
        } catch (err) {
          setPrecacheMsg(
            err instanceof Error
              ? `Offline cache stopped: ${err.message}`
              : "Cache paused",
          );
        } finally {
          setPrecaching(false);
        }
      },
      async retry() {
        unlockAudio();
        setErrorMessage(null);
        await playCursor(curPageRef.current, curSentIdxRef.current);
      },
    }),
    [
      stopPlayback,
      unlockAudio,
      playCursor,
      ensureModel,
      resolveAdjacentCursor,
      getChapterEndPage,
      packWebChunk,
      saver,
      idTokenGetter,
      book.id,
      book.title,
      chapterMap,
      kickRollingBuffer,
      precaching,
    ],
  );

  // Register controls via callback prop (immune to next/dynamic ref stripping!)
  useEffect(() => {
    handleRef.current = handle;
    onControlsReady(handle);
    return () => {
      handleRef.current = null;
      onControlsReady(null);
    };
  }, [handle, onControlsReady]);

  // Flush exact voice cursor on pagehide, tab switch, and unmount — ONLY when voice is ACTIVELY playing!
  // If voice is paused/idle, NEVER clobber newer manual reading progress — just keepalive-flush whatever is dirty!
  useEffect(() => {
    const flushNow = () => {
      if (playingRef.current) {
        const el = audioRef.current;
        const curSec =
          el && Number.isFinite(el.currentTime) && el.currentTime > 0
            ? el.currentTime
            : pausedTimeSecRef.current;
        const m = modelRef.current;
        const pct = m
          ? Math.min(95, Math.round(((curPageRef.current - 1) / Math.max(1, m.numPages - 1)) * 100))
          : undefined;
        recordReadingPosition(userId, book.id, {
          page: curPageRef.current,
          percent: pct,
          sentence: curSentIdxRef.current,
          word: curWordIdxRef.current,
          voiceSeconds: Number(curSec.toFixed(2)),
          source: "voice",
          immediate: false,
        });
      }
      flushReadingPositionKeepalive(userId, book.id);
      void saver.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushNow();
    };
    window.addEventListener("pagehide", flushNow);
    window.addEventListener("beforeunload", flushNow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flushNow);
      window.removeEventListener("beforeunload", flushNow);
      document.removeEventListener("visibilitychange", onVisibility);
      flushNow();
      jobGenRef.current += 1;
      bufferGenRef.current += 1;
      playingRef.current = false;
      if (currentBlobUrlRef.current) {
        URL.revokeObjectURL(currentBlobUrlRef.current);
        currentBlobUrlRef.current = null;
      }
      if (standbyReadyRef.current) {
        URL.revokeObjectURL(standbyReadyRef.current.objUrl);
      }
      if (sampleAudioRef.current) {
        try {
          sampleAudioRef.current.pause();
        } catch {}
        sampleAudioRef.current = null;
      }
      if (sampleBlobUrlRef.current) {
        URL.revokeObjectURL(sampleBlobUrlRef.current);
        sampleBlobUrlRef.current = null;
      }
      if (modelBlobUrlRef.current) {
        URL.revokeObjectURL(modelBlobUrlRef.current);
        modelBlobUrlRef.current = null;
      }
    };
  }, [saver, userId, book.id]);

  // Single persistent headless <audio> element (keeps Android/iOS background audio session alive across chunks!)
  return <audio ref={audioARef} preload="auto" playsInline className="hidden" />;
}
