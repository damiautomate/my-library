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
  fetchOrCacheStudioTts,
  getOfflineBookBlobUrl,
} from "@/lib/offline-cache";
import { makeDebouncedSaver } from "@/lib/progress";
import {
  StudioPdfModel,
  type NormRect,
  type PdfJsDocLike,
  type StudioSentence,
} from "@/lib/studio-pdf-model";
import {
  normalizeStudioVoice,
} from "@/lib/studio-voices";
import type { Book, EpubChapterMapping } from "@/lib/types";
import type { NarratingParagraph } from "@/components/readers/VoiceReader";

if (typeof window !== "undefined") {
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
}

// Tiny silent WAV used synchronously on user click to unlock browser audio autoplay before async fetch
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

export interface StudioNeuralHandle {
  togglePlay: () => Promise<void>;
  stop: () => void;
  stepSentence: (dir: 1 | -1) => void;
  nudgeSeconds: (delta: number) => void;
  playFromPage: (page: number, snippet?: string) => Promise<void>;
  setVoice: (voiceId: string) => void;
  setSpeed: (speed: number) => void;
  setFollowSpeech: (v: boolean) => void;
  setContinuousChapter: (v: boolean) => void;
  sampleVoice: () => Promise<void>;
  setSleepMinutes: (mins: number) => void;
  toggleSleepEndChapter: () => void;
  extendSleepMinutes: (mins: number) => void;
  clearSleep: () => void;
  precacheOfflinePages: () => Promise<void>;
  retry: () => Promise<void>;
}

export interface StudioNarrationState {
  playing: boolean;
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
  idTokenGetter: () => Promise<string | null>;
  sharedPdfDoc?: PdfJsDocLike | null;
  initialPage?: number;
  initialSentence?: number;
  initialVoice?: string;
  externalPage?: number | null;
  chapterMap?: EpubChapterMapping[];
  onStateChange: (s: StudioNarrationState) => void;
  onParagraphSync: (p: NarratingParagraph | null) => void;
  onControlsReady: (handle: StudioNeuralHandle | null) => void;
}

export function StudioNeuralPlayer({
  book,
  userId,
  idTokenGetter,
  sharedPdfDoc,
  initialPage = 1,
  initialSentence = 0,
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
  const [loadingClip, setLoadingClip] = useState(false);
  const [curPage, setCurPage] = useState<number>(Math.max(1, initialPage || 1));
  const [curSentIdx, setCurSentIdx] = useState<number>(
    Math.max(0, initialSentence || 0),
  );
  const [curWordIdx, setCurWordIdx] = useState<number | null>(null);
  const [pageSentences, setPageSentences] = useState<StudioSentence[]>([]);

  const [voiceId, setVoiceIdState] = useState<string>(() =>
    normalizeStudioVoice(initialVoice || book.preferred_studio_voice || "Ava").id,
  );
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

  // Refs prevent stale closures across async synthesis & voice/speed changes
  const modelRef = useRef<StudioPdfModel | null>(null);
  const modelLoadPromiseRef = useRef<Promise<StudioPdfModel | null> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const blobUrlRef = useRef<string | null>(null);
  const activeStartsRef = useRef<number[]>([]);
  const activeWordsRef = useRef<string[]>([]);
  const playingRef = useRef(false);
  const jobGenRef = useRef(0);
  const curPageRef = useRef(curPage);
  const curSentIdxRef = useRef(curSentIdx);
  const voiceIdRef = useRef(voiceId);
  const speedRef = useRef(speed);
  const followSpeechRef = useRef(followSpeech);
  const continuousChapterRef = useRef(continuousChapter);
  const sleepEndChapterRef = useRef(sleepEndChapter);
  const activePlayStartMsRef = useRef<number | null>(null);

  curPageRef.current = curPage;
  curSentIdxRef.current = curSentIdx;
  voiceIdRef.current = voiceId;
  speedRef.current = speed;
  followSpeechRef.current = followSpeech;
  continuousChapterRef.current = continuousChapter;
  sleepEndChapterRef.current = sleepEndChapter;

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
        if (!srcUrl) {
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

  // Synchronously unlock <audio> inside the user click gesture before async TTS fetch
  // (Never asynchronously calls pause() later, avoiding any race with cached 0ms playback!)
  const unlockAudio = useCallback(() => {
    const el = audioRef.current;
    if (!el || audioUnlockedRef.current) return;
    audioUnlockedRef.current = true;
    try {
      el.muted = true;
      el.src = SILENT_WAV_DATA_URI;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            if (el.src === SILENT_WAV_DATA_URI) {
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

  // Align voice cursor to visible PDF page when paused
  useEffect(() => {
    if (!playing && externalPage && externalPage !== curPage) {
      setCurPage(externalPage);
      curPageRef.current = externalPage;
      setCurSentIdx(0);
      curSentIdxRef.current = 0;
      setCurWordIdx(null);
    }
  }, [externalPage, playing, curPage]);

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
    const words =
      activeWordsRef.current.length > 0 && playing
        ? activeWordsRef.current
        : (currentSentence?.words ?? []);

    const lineRects = currentSentence?.lineRects ?? [];
    const wordRects = currentSentence?.wordRects ?? [];
    let wordRect: NormRect | null = null;
    if (playing && curWordIdx !== null && wordRects.length > 0) {
      // Map active word index safely even if cleaned displayWords differed by 1 token
      const mappedIdx =
        words.length === wordRects.length
          ? Math.min(wordRects.length - 1, Math.max(0, curWordIdx))
          : Math.min(
              wordRects.length - 1,
              Math.max(
                0,
                Math.round(
                  (curWordIdx / Math.max(1, words.length - 1)) *
                    (wordRects.length - 1),
                ),
              ),
            );
      wordRect = wordRects[mappedIdx] ?? null;
    }

    onStateChange({
      playing,
      loading: loadingClip,
      modelReady: Boolean(model),
      page: curPage,
      sentenceIndex: curSentIdx,
      totalSentences: pageSentences.length,
      wordIndex: playing ? curWordIdx : null,
      sentenceText:
        currentSentence?.text ??
        (model
          ? "Press Play (Space) or double-click any line on the page to listen."
          : "Opening document for Studio Neural voice…"),
      words,
      lineRects: playing ? lineRects : [],
      wordRect,
      bbox: playing ? (currentSentence?.bbox ?? null) : null,
      voiceId,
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
    loadingClip,
    model,
    curPage,
    curSentIdx,
    curWordIdx,
    currentSentence,
    pageSentences,
    voiceId,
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

  const stopPlayback = useCallback(() => {
    jobGenRef.current += 1;
    playingRef.current = false;
    setPlaying(false);
    setLoadingClip(false);
    setCurWordIdx(null);
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (activePlayStartMsRef.current) {
      const elapsedMin =
        Math.round(((Date.now() - activePlayStartMsRef.current) / 60000) * 10) /
        10;
      activePlayStartMsRef.current = null;
      if (elapsedMin >= 0.2) {
        saver.save({ minutes_delta: elapsedMin });
      }
    }
  }, [saver]);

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
    ): Promise<{ page: number; sent: number; text: string } | null> => {
      let pg = fromPage;
      let si = fromSent + dir;
      let scanned = 0;

      while (pg >= 1 && pg <= m.numPages && scanned < 25) {
        const sents = await m.getPageSentences(pg);
        if (si >= 0 && si < sents.length) {
          return { page: pg, sent: si, text: sents[si].text };
        }
        pg += dir;
        scanned += 1;
        if (pg >= 1 && pg <= m.numPages) {
          const nextSents = await m.getPageSentences(pg);
          if (nextSents.length > 0) {
            const idx = dir > 0 ? 0 : nextSents.length - 1;
            return { page: pg, sent: idx, text: nextSents[idx].text };
          }
        }
      }
      return null;
    },
    [],
  );

  // Core playback engine with explicit override support (zero stale closures!)
  const playCursor = useCallback(
    async (
      targetPage: number,
      targetSent: number,
      overrides?: { voice?: string; speed?: number },
    ) => {
      const myGen = ++jobGenRef.current;
      playingRef.current = true;
      setPlaying(true);
      setLoadingClip(true);
      setErrorMessage(null);

      const activeVoice = overrides?.voice ?? voiceIdRef.current;
      const activeSpeed = overrides?.speed ?? speedRef.current;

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

      let pg = Math.max(1, Math.min(targetPage, m.numPages));
      let si = Math.max(0, targetSent);

      let sents = await m.getPageSentences(pg);
      if (myGen !== jobGenRef.current) return;

      // Skip blank/cover/image-only pages gracefully (up to 15 pages forward)
      let skipped = 0;
      while (sents.length === 0 && pg < m.numPages && skipped < 15) {
        pg += 1;
        si = 0;
        skipped += 1;
        sents = await m.getPageSentences(pg);
        if (myGen !== jobGenRef.current) return;
      }

      if (sents.length === 0) {
        setErrorMessage(
          "No readable text layer found on these pages (scanned image PDF).",
        );
        stopPlayback();
        return;
      }
      if (si >= sents.length) si = 0;

      setCurPage(pg);
      curPageRef.current = pg;
      setCurSentIdx(si);
      curSentIdxRef.current = si;
      setPageSentences(sents);
      activeStartsRef.current = [];
      activeWordsRef.current = [];
      setCurWordIdx(0);

      const pct = Math.round(((pg - 1) / Math.max(1, m.numPages - 1)) * 100);
      saver.save({
        current_page: pg,
        current_sentence: si,
        current_percent: pct,
        preferred_voice: activeVoice,
      });

      const sentence = sents[si];

      // Lookahead prefetch next 2 sentences silently in background
      void (async () => {
        try {
          const idTok = await idTokenGetter();
          const nxt1 = await resolveAdjacentCursor(m, pg, si, 1);
          if (nxt1 && myGen === jobGenRef.current) {
            await fetchOrCacheStudioTts({
              text: nxt1.text,
              voice: activeVoice,
              speed: activeSpeed,
              idToken: idTok,
              bookId: book.id,
            });
            const nxt2 = await resolveAdjacentCursor(m, nxt1.page, nxt1.sent, 1);
            if (nxt2 && myGen === jobGenRef.current) {
              await fetchOrCacheStudioTts({
                text: nxt2.text,
                voice: activeVoice,
                speed: activeSpeed,
                idToken: idTok,
                bookId: book.id,
              });
            }
          }
        } catch {}
      })();

      const advanceAfterFinish = async () => {
        if (myGen !== jobGenRef.current || !playingRef.current) return;
        const chEnd = getChapterEndPage(pg, m.numPages);
        const nxt = await resolveAdjacentCursor(m, pg, si, 1);
        if (!nxt) {
          stopPlayback();
          return;
        }
        if (nxt.page >= chEnd) {
          if (sleepEndChapterRef.current) {
            setSleepEndChapter(false);
            stopPlayback();
            return;
          }
          if (!continuousChapterRef.current) {
            stopPlayback();
            return;
          }
        }
        await playCursor(nxt.page, nxt.sent);
      };

      try {
        const idToken = await idTokenGetter();
        const clip = await fetchOrCacheStudioTts({
          text: sentence.text,
          voice: activeVoice,
          speed: activeSpeed,
          idToken,
          bookId: book.id,
        });
        if (myGen !== jobGenRef.current) return;

        setLoadingClip(false);
        setEngineUsed(clip.engine ?? "edge");
        activeStartsRef.current = clip.wordStarts;
        activeWordsRef.current = clip.words;

        if (blobUrlRef.current) {
          URL.revokeObjectURL(blobUrlRef.current);
        }
        const objUrl = URL.createObjectURL(clip.audioBlob);
        blobUrlRef.current = objUrl;

        const audio = audioRef.current;
        if (!audio) {
          setErrorMessage("Audio element unavailable.");
          stopPlayback();
          return;
        }
        audio.muted = false;
        audio.src = objUrl;
        audio.playbackRate = clip.engine === "polly" ? activeSpeed : 1.0;
        audio.onended = () => {
          void advanceAfterFinish();
        };
        audio.onerror = () => {
          if (myGen === jobGenRef.current) {
            setErrorMessage("Audio playback interrupted. Tap Retry.");
            stopPlayback();
          }
        };
        await audio.play();
      } catch (err) {
        if (myGen !== jobGenRef.current) return;
        setLoadingClip(false);
        const msg = err instanceof Error ? err.message : String(err);

        // If truly offline, fall back gracefully to local browser speechSynthesis
        const isOffline =
          typeof navigator !== "undefined" && navigator.onLine === false;
        if (isOffline && typeof window !== "undefined" && "speechSynthesis" in window) {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(sentence.text);
            utter.rate = Math.max(0.6, Math.min(2.0, activeSpeed));
            const words = sentence.words;
            activeWordsRef.current = words;
            utter.onboundary = (ev) => {
              if (ev.name === "word" && typeof ev.charIndex === "number") {
                const prefix = sentence.text.slice(0, ev.charIndex);
                const wIdx = prefix.trim() ? prefix.trim().split(/\s+/).length : 0;
                setCurWordIdx(Math.min(words.length - 1, wIdx));
              }
            };
            utter.onend = () => {
              void advanceAfterFinish();
            };
            utter.onerror = () => {
              setErrorMessage("Offline browser voice could not start.");
              stopPlayback();
            };
            window.speechSynthesis.speak(utter);
            return;
          } catch {}
        }

        console.error("[StudioNeural] synthesis/playback failed:", err);
        setErrorMessage(
          msg.includes("NotAllowedError") || msg.toLowerCase().includes("interact")
            ? "Browser paused autoplay — tap Play again to start audio."
            : msg,
        );
        stopPlayback();
      }
    },
    [
      ensureModel,
      saver,
      idTokenGetter,
      book.id,
      resolveAdjacentCursor,
      getChapterEndPage,
      stopPlayback,
    ],
  );

  // Smooth word-highlight loop synced with <audio> currentTime
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const audio = audioRef.current;
      const starts = activeStartsRef.current;
      if (audio && !audio.paused && starts.length > 0) {
        const t = audio.currentTime;
        let idx = 0;
        for (let i = 0; i < starts.length; i++) {
          if (t + 0.03 >= starts[i]) idx = i;
          else break;
        }
        setCurWordIdx((prev) => (prev === idx ? prev : idx));
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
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
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
      navigator.mediaSession.setActionHandler("play", () => {
        void playCursor(curPageRef.current, curSentIdxRef.current);
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        stopPlayback();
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
          stopPlayback();
        } else {
          unlockAudio();
          await playCursor(curPageRef.current, curSentIdxRef.current);
        }
      },
      stop() {
        stopPlayback();
      },
      stepSentence(dir: 1 | -1) {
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
            unlockAudio();
            await playCursor(target.page, target.sent);
          } else {
            setCurPage(target.page);
            curPageRef.current = target.page;
            setCurSentIdx(target.sent);
            curSentIdxRef.current = target.sent;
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
        await playCursor(page, bestIdx);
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
          });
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
      async sampleVoice() {
        unlockAudio();
        setSamplingVoice(true);
        setErrorMessage(null);
        try {
          const idTok = await idTokenGetter();
          const info = normalizeStudioVoice(voiceIdRef.current);
          const clip = await fetchOrCacheStudioTts({
            text: `Hello, I am ${info.id}, ready to read ${book.title} clearly with you.`,
            voice: info.id,
            speed: speedRef.current,
            idToken: idTok,
            bookId: book.id,
          });
          const sampleUrl = URL.createObjectURL(clip.audioBlob);
          const sampleAudio = new Audio(sampleUrl);
          sampleAudio.onended = () => URL.revokeObjectURL(sampleUrl);
          await sampleAudio.play();
        } catch (err) {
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
        setPrecacheMsg("Caching neural audio for offline listening…");
        try {
          const idTok = await idTokenGetter();
          const startPg = curPageRef.current;
          const endPg = Math.min(m.numPages, startPg + 7);
          let cachedCount = 0;
          for (let p = startPg; p <= endPg; p++) {
            const sents = await m.getPageSentences(p);
            for (const s of sents) {
              await fetchOrCacheStudioTts({
                text: s.text,
                voice: voiceIdRef.current,
                speed: speedRef.current,
                idToken: idTok,
                bookId: book.id,
              });
              cachedCount += 1;
              setPrecacheMsg(
                `Cached ${cachedCount} sentences (pp. ${startPg}–${p})…`,
              );
            }
          }
          setPrecacheMsg(
            `Ready offline: ${cachedCount} sentences cached (pp. ${startPg}–${endPg}).`,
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
      saver,
      idTokenGetter,
      book.id,
      book.title,
      precaching,
    ],
  );

  // Register controls via callback prop (immune to next/dynamic ref stripping!)
  useEffect(() => {
    onControlsReady(handle);
    return () => onControlsReady(null);
  }, [handle, onControlsReady]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      jobGenRef.current += 1;
      playingRef.current = false;
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
      void saver.flush();
    };
  }, [saver]);

  // Headless audio element — all UI renders smoothly in BookAudioProvider's Chapter-Reader Dock
  return <audio ref={audioRef} preload="auto" playsInline className="hidden" />;
}
