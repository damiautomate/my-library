"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  forwardRef,
} from "react";
import { pdfjs } from "react-pdf";
import {
  CloudDownload,
  Loader2,
  Moon,
  Volume2,
} from "lucide-react";
import { proxyFileUrl } from "@/lib/cloudinary";
import {
  fetchOrCacheStudioTts,
  getOfflineBookBlobUrl,
} from "@/lib/offline-cache";
import { makeDebouncedSaver } from "@/lib/progress";
import {
  StudioPdfModel,
  type PdfJsDocLike,
  type SmartTocEntry,
  type StudioSentence,
} from "@/lib/studio-pdf-model";
import {
  normalizeStudioVoice,
  STUDIO_SPEEDS,
  STUDIO_VOICES,
} from "@/lib/studio-voices";
import type { Book, EpubChapterMapping } from "@/lib/types";
import type { NarratingParagraph } from "@/components/readers/VoiceReader";

pdfjs.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

export interface StudioNeuralHandle {
  togglePlay: () => Promise<void>;
  stepSentence: (dir: 1 | -1) => void;
  nudgeSeconds: (delta: number) => void;
  playFromPage: (page: number, snippet?: string) => Promise<void>;
}

export interface StudioNarrationState {
  playing: boolean;
  loading: boolean;
  page: number;
  sentenceIndex: number;
  wordIndex: number | null;
  sentenceText: string;
  words: string[];
  bbox: [number, number, number, number] | null;
  voiceId: string;
  speed: number;
  sleepLabel: string | null;
  followSpeech: boolean;
}

interface StudioNeuralPlayerProps {
  book: Book;
  userId: string;
  idTokenGetter: () => Promise<string | null>;
  initialPage?: number;
  initialSentence?: number;
  initialVoice?: string;
  externalPage?: number | null;
  chapterMap?: EpubChapterMapping[];
  onStateChange: (s: StudioNarrationState) => void;
  onParagraphSync: (p: NarratingParagraph | null) => void;
  onSmartOutlineReady?: (entries: SmartTocEntry[]) => void;
}

export const StudioNeuralPlayer = forwardRef<
  StudioNeuralHandle,
  StudioNeuralPlayerProps
>(function StudioNeuralPlayer(
  {
    book,
    userId,
    idTokenGetter,
    initialPage = 1,
    initialSentence = 0,
    initialVoice,
    externalPage,
    chapterMap,
    onStateChange,
    onParagraphSync,
    onSmartOutlineReady,
  },
  ref,
) {
  const [model, setModel] = useState<StudioPdfModel | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [loadingClip, setLoadingClip] = useState(false);
  const [curPage, setCurPage] = useState<number>(Math.max(1, initialPage || 1));
  const [curSentIdx, setCurSentIdx] = useState<number>(
    Math.max(0, initialSentence || 0),
  );
  const [curWordIdx, setCurWordIdx] = useState<number | null>(null);
  const [pageSentences, setPageSentences] = useState<StudioSentence[]>([]);

  const [voiceId, setVoiceId] = useState<string>(() =>
    normalizeStudioVoice(initialVoice || book.preferred_studio_voice || "Ava").id,
  );
  const [speed, setSpeed] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const saved = Number(window.localStorage.getItem("ml.studio.speed"));
      if (saved >= 0.75 && saved <= 2.0) return saved;
    }
    return 1.0;
  });
  const [followSpeech, setFollowSpeech] = useState<boolean>(true);
  const [continuousChapter, setContinuousChapter] = useState<boolean>(true);

  // Sleep Timer state
  const [sleepDeadlineMs, setSleepDeadlineMs] = useState<number | null>(null);
  const [sleepEndChapter, setSleepEndChapter] = useState<boolean>(false);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(
    null,
  );
  const [customSleepMin, setCustomSleepMin] = useState<string>("");

  // Offline audio precache state
  const [precaching, setPrecaching] = useState(false);
  const [precacheMsg, setPrecacheMsg] = useState<string | null>(null);
  const [samplingVoice, setSamplingVoice] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const activeStartsRef = useRef<number[]>([]);
  const activeWordsRef = useRef<string[]>([]);
  const playingRef = useRef(false);
  const jobGenRef = useRef(0);
  const smartTocRef = useRef<SmartTocEntry[]>([]);
  const activePlayStartMsRef = useRef<number | null>(null);

  const saver = useMemo(
    () => makeDebouncedSaver(userId, book.id, 1500),
    [userId, book.id],
  );

  // Sync initialVoice once loaded from progress
  useEffect(() => {
    if (initialVoice) {
      setVoiceId(normalizeStudioVoice(initialVoice).id);
    }
  }, [initialVoice]);

  // Load PDF document into StudioPdfModel (offline IndexedDB first, then proxy URL)
  useEffect(() => {
    if (!book.pdf_url) return;
    let cancelled = false;
    (async () => {
      try {
        setModelError(null);
        let srcUrl = await getOfflineBookBlobUrl(book.id, "pdf");
        if (!srcUrl) {
          srcUrl = await proxyFileUrl(book.id, "pdf");
        }
        const loadingTask = pdfjs.getDocument({
          url: srcUrl,
          withCredentials: false,
        });
        const pdfDoc = (await loadingTask.promise) as unknown as PdfJsDocLike;
        if (cancelled) return;
        const m = new StudioPdfModel(pdfDoc);
        setModel(m);

        // Extract smart outline in background for chapter boundaries & books lacking bookmarks
        m.extractSmartOutline()
          .then((entries) => {
            if (!cancelled) {
              smartTocRef.current = entries;
              onSmartOutlineReady?.(entries);
            }
          })
          .catch(() => {});
      } catch (err) {
        if (!cancelled) {
          setModelError(
            err instanceof Error ? err.message : "Could not open PDF for Studio Voice",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [book.id, book.pdf_url, onSmartOutlineReady]);

  // Keep external page aligned when paused
  useEffect(() => {
    if (!playing && externalPage && externalPage !== curPage) {
      setCurPage(externalPage);
      setCurSentIdx(0);
      setCurWordIdx(null);
    }
  }, [externalPage, playing, curPage]);

  // Load current page sentences whenever curPage or model changes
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

  // Compute sleep label
  const sleepLabel = useMemo(() => {
    if (sleepEndChapter) return "End of Ch.";
    if (sleepRemainingSec !== null && sleepRemainingSec > 0) {
      const m = Math.floor(sleepRemainingSec / 60);
      const s = sleepRemainingSec % 60;
      return `${m}:${s.toString().padStart(2, "0")}`;
    }
    return null;
  }, [sleepEndChapter, sleepRemainingSec]);

  // Broadcast live state upward to BookAudioProvider -> PDFReader / EPUBReader
  useEffect(() => {
    const words =
      activeWordsRef.current.length > 0 && playing
        ? activeWordsRef.current
        : (currentSentence?.words ?? []);
    onStateChange({
      playing,
      loading: loadingClip,
      page: curPage,
      sentenceIndex: curSentIdx,
      wordIndex: playing ? curWordIdx : null,
      sentenceText:
        currentSentence?.text ??
        (model
          ? "Press Play or tap any passage on the page to listen."
          : modelError ?? "Loading Studio Neural text engine…"),
      words,
      bbox: playing ? (currentSentence?.bbox ?? null) : null,
      voiceId,
      speed,
      sleepLabel,
      followSpeech,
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
    curPage,
    curSentIdx,
    curWordIdx,
    currentSentence,
    pageSentences,
    voiceId,
    speed,
    sleepLabel,
    followSpeech,
    model,
    modelError,
    onStateChange,
    onParagraphSync,
  ]);

  // Helper: determine chapter end page for "Stop at End of Current Chapter"
  const getChapterEndPage = useCallback(
    (pg: number): number => {
      const mapPages = (chapterMap ?? [])
        .map((c) => c.source_page_start)
        .filter((p) => typeof p === "number" && p > 0)
        .sort((a, b) => a - b);
      const tocPages =
        mapPages.length > 0
          ? mapPages
          : smartTocRef.current
              .filter((e) => e.level === 1)
              .map((e) => e.page)
              .sort((a, b) => a - b);
      for (const p of tocPages) {
        if (p > pg) return p;
      }
      return model?.numPages ? model.numPages + 1 : 999999;
    },
    [chapterMap, model],
  );

  // Stop & record reading minutes delta
  const stopPlayback = useCallback(() => {
    jobGenRef.current += 1;
    playingRef.current = false;
    setPlaying(false);
    setLoadingClip(false);
    setCurWordIdx(null);
    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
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

  // Sleep Timer countdown interval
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

  // Resolve next or previous speakable sentence across pages
  const resolveAdjacentCursor = useCallback(
    async (
      fromPage: number,
      fromSent: number,
      dir: 1 | -1,
    ): Promise<{ page: number; sent: number; text: string } | null> => {
      if (!model) return null;
      let pg = fromPage;
      let si = fromSent + dir;

      while (pg >= 1 && pg <= model.numPages) {
        const sents = await model.getPageSentences(pg);
        if (si >= 0 && si < sents.length) {
          return { page: pg, sent: si, text: sents[si].text };
        }
        pg += dir;
        if (pg >= 1 && pg <= model.numPages) {
          const nextSents = await model.getPageSentences(pg);
          if (nextSents.length > 0) {
            return {
              page: pg,
              sent: dir > 0 ? 0 : nextSents.length - 1,
              text: nextSents[dir > 0 ? 0 : nextSents.length - 1].text,
            };
          }
        }
      }
      return null;
    },
    [model],
  );

  // Core sentence playback + warm lookahead prefetch
  const playCursor = useCallback(
    async (targetPage: number, targetSent: number) => {
      if (!model) return;
      const myGen = ++jobGenRef.current;
      playingRef.current = true;
      setPlaying(true);
      if (!activePlayStartMsRef.current) {
        activePlayStartMsRef.current = Date.now();
      }

      let pg = Math.max(1, Math.min(targetPage, model.numPages));
      let si = Math.max(0, targetSent);

      let sents = await model.getPageSentences(pg);
      if (myGen !== jobGenRef.current) return;

      // Advance past blank/image-only page if needed
      while (sents.length === 0 && pg < model.numPages) {
        pg += 1;
        si = 0;
        sents = await model.getPageSentences(pg);
        if (myGen !== jobGenRef.current) return;
      }

      if (sents.length === 0) {
        stopPlayback();
        return;
      }
      if (si >= sents.length) si = 0;

      setCurPage(pg);
      setCurSentIdx(si);
      setPageSentences(sents);
      setCurWordIdx(0);

      const pct = Math.round(((pg - 1) / Math.max(1, model.numPages - 1)) * 100);
      saver.save({
        current_page: pg,
        current_sentence: si,
        current_percent: pct,
        preferred_voice: voiceId,
      });

      const sentence = sents[si];
      setLoadingClip(true);

      // Warm lookahead: prefetch next 2 sentences in background while current synthesizes/plays!
      void (async () => {
        try {
          const idTok = await idTokenGetter();
          const nxt1 = await resolveAdjacentCursor(pg, si, 1);
          if (nxt1 && myGen === jobGenRef.current) {
            await fetchOrCacheStudioTts({
              text: nxt1.text,
              voice: voiceId,
              speed,
              idToken: idTok,
              bookId: book.id,
            });
            const nxt2 = await resolveAdjacentCursor(nxt1.page, nxt1.sent, 1);
            if (nxt2 && myGen === jobGenRef.current) {
              await fetchOrCacheStudioTts({
                text: nxt2.text,
                voice: voiceId,
                speed,
                idToken: idTok,
                bookId: book.id,
              });
            }
          }
        } catch {}
      })();

      const advanceAfterFinish = async () => {
        if (myGen !== jobGenRef.current || !playingRef.current) return;
        const chEnd = getChapterEndPage(pg);
        const nxt = await resolveAdjacentCursor(pg, si, 1);
        if (!nxt) {
          stopPlayback();
          return;
        }
        if (nxt.page >= chEnd) {
          if (sleepEndChapter) {
            setSleepEndChapter(false);
            stopPlayback();
            return;
          }
          if (!continuousChapter) {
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
          voice: voiceId,
          speed,
          idToken,
          bookId: book.id,
        });
        if (myGen !== jobGenRef.current) return;

        setLoadingClip(false);
        activeStartsRef.current = clip.wordStarts;
        activeWordsRef.current = clip.words;

        if (blobUrlRef.current) {
          URL.revokeObjectURL(blobUrlRef.current);
        }
        const objUrl = URL.createObjectURL(clip.audioBlob);
        blobUrlRef.current = objUrl;

        const audio = audioRef.current;
        if (!audio) return;
        audio.src = objUrl;
        audio.playbackRate = 1.0; // Edge Neural already synthesized at exact requested prosody speed!
        audio.onended = () => {
          void advanceAfterFinish();
        };
        await audio.play();
      } catch (err) {
        if (myGen !== jobGenRef.current) return;
        setLoadingClip(false);
        // Offline graceful fallback: browser Web Speech API with word boundary events
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(sentence.text);
          utter.rate = Math.max(0.6, Math.min(2.0, speed));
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
            stopPlayback();
          };
          window.speechSynthesis.speak(utter);
        } else {
          console.warn("[StudioNeural] synthesis failed", err);
          stopPlayback();
        }
      }
    },
    [
      model,
      voiceId,
      speed,
      saver,
      idTokenGetter,
      book.id,
      resolveAdjacentCursor,
      getChapterEndPage,
      sleepEndChapter,
      continuousChapter,
      stopPlayback,
    ],
  );

  // Smooth 30fps word-highlight tracker driven by <audio> currentTime vs WordBoundary starts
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

  // Lock-screen & Bluetooth headset MediaSession API integration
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
        void playCursor(curPage, curSentIdx);
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        stopPlayback();
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        void (async () => {
          const prev = await resolveAdjacentCursor(curPage, curSentIdx, -1);
          if (prev) await playCursor(prev.page, prev.sent);
        })();
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        void (async () => {
          const nxt = await resolveAdjacentCursor(curPage, curSentIdx, 1);
          if (nxt) await playCursor(nxt.page, nxt.sent);
        })();
      });
    } catch {}
  }, [
    book.title,
    book.authors,
    book.cover_url,
    curPage,
    curSentIdx,
    playing,
    playCursor,
    stopPlayback,
    resolveAdjacentCursor,
  ]);

  // Imperative handle for BookAudioProvider & PDFReader
  useImperativeHandle(
    ref,
    () => ({
      async togglePlay() {
        if (playingRef.current) {
          stopPlayback();
        } else {
          await playCursor(curPage, curSentIdx);
        }
      },
      stepSentence(dir: 1 | -1) {
        void (async () => {
          const target = await resolveAdjacentCursor(curPage, curSentIdx, dir);
          if (!target) return;
          if (playingRef.current) {
            await playCursor(target.page, target.sent);
          } else {
            setCurPage(target.page);
            setCurSentIdx(target.sent);
          }
        })();
      },
      nudgeSeconds(delta: number) {
        const audio = audioRef.current;
        if (audio && !audio.paused && Number.isFinite(audio.duration)) {
          const nextT = audio.currentTime + delta;
          if (nextT < 0) {
            void (async () => {
              const prev = await resolveAdjacentCursor(curPage, curSentIdx, -1);
              if (prev) await playCursor(prev.page, prev.sent);
            })();
          } else if (nextT >= audio.duration - 0.1) {
            void (async () => {
              const nxt = await resolveAdjacentCursor(curPage, curSentIdx, 1);
              if (nxt) await playCursor(nxt.page, nxt.sent);
            })();
          } else {
            audio.currentTime = nextT;
          }
        } else {
          const dir: 1 | -1 = delta >= 0 ? 1 : -1;
          void (async () => {
            const target = await resolveAdjacentCursor(curPage, curSentIdx, dir);
            if (target && playingRef.current) {
              await playCursor(target.page, target.sent);
            } else if (target) {
              setCurPage(target.page);
              setCurSentIdx(target.sent);
            }
          })();
        }
      },
      async playFromPage(page: number, snippet?: string) {
        if (!model) return;
        const sents = await model.getPageSentences(page);
        let bestIdx = 0;
        if (snippet && snippet.trim() && sents.length > 0) {
          const needle = snippet.trim().toLowerCase().slice(0, 48);
          const found = sents.findIndex((s) =>
            s.text.toLowerCase().includes(needle),
          );
          if (found >= 0) bestIdx = found;
        }
        await playCursor(page, bestIdx);
      },
    }),
    [curPage, curSentIdx, model, playCursor, resolveAdjacentCursor, stopPlayback],
  );

  // Voice change restarts active sentence immediately in the new narrator
  const handleVoiceChange = (newVoice: string) => {
    setVoiceId(newVoice);
    saver.save({ preferred_voice: newVoice });
    if (playingRef.current) {
      setTimeout(() => {
        void playCursor(curPage, curSentIdx);
      }, 30);
    }
  };

  const handleSpeedChange = (newSpeed: number) => {
    setSpeed(newSpeed);
    try {
      window.localStorage.setItem("ml.studio.speed", String(newSpeed));
    } catch {}
    if (playingRef.current) {
      setTimeout(() => {
        void playCursor(curPage, curSentIdx);
      }, 30);
    }
  };

  const handleSampleVoice = async () => {
    try {
      setSamplingVoice(true);
      const idTok = await idTokenGetter();
      const info = normalizeStudioVoice(voiceId);
      const clip = await fetchOrCacheStudioTts({
        text: `Hello! I am ${info.id}, ready to read ${book.title} clearly with you.`,
        voice: info.id,
        speed,
        idToken: idTok,
        bookId: book.id,
      });
      const sampleAudio = new Audio(URL.createObjectURL(clip.audioBlob));
      await sampleAudio.play();
    } catch {
      // Ignore preview errors
    } finally {
      setSamplingVoice(false);
    }
  };

  const handlePrecacheOfflineAudio = async () => {
    if (!model || precaching) return;
    setPrecaching(true);
    setPrecacheMsg("Caching neural audio for offline listening…");
    try {
      const idTok = await idTokenGetter();
      const endPg = Math.min(model.numPages, curPage + 7);
      let cachedCount = 0;
      for (let p = curPage; p <= endPg; p++) {
        const sents = await model.getPageSentences(p);
        for (const s of sents) {
          await fetchOrCacheStudioTts({
            text: s.text,
            voice: voiceId,
            speed,
            idToken: idTok,
            bookId: book.id,
          });
          cachedCount += 1;
          setPrecacheMsg(`Cached ${cachedCount} sentences (pp. ${curPage}–${p})…`);
        }
      }
      setPrecacheMsg(`Ready offline: ${cachedCount} sentences cached (pp. ${curPage}–${endPg}).`);
    } catch (err) {
      setPrecacheMsg(
        err instanceof Error ? `Offline cache stopped: ${err.message}` : "Cache paused",
      );
    } finally {
      setPrecaching(false);
    }
  };

  // Cleanup audio element on unmount
  useEffect(() => {
    return () => {
      jobGenRef.current += 1;
      playingRef.current = false;
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
      void saver.flush();
    };
  }, [saver]);

  const displayWords =
    activeWordsRef.current.length > 0 && playing
      ? activeWordsRef.current
      : (currentSentence?.words ?? []);

  return (
    <div className="space-y-3 text-ink-800">
      <audio ref={audioRef} preload="auto" className="hidden" />

      {/* Live Word-by-Word Teleprompter */}
      <div className="rounded-sm border ml-hairline bg-parchment-100/70 px-3.5 py-2.5">
        <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[0.6rem] uppercase tracking-[0.15em] text-ink-500">
          <span>
            Studio Neural Teleprompter · Page {curPage}
            {pageSentences.length > 0
              ? ` · Sentence ${curSentIdx + 1} of ${pageSentences.length}`
              : ""}
          </span>
          <span>{normalizeStudioVoice(voiceId).short} · {speed}×</span>
        </div>
        <p className="max-h-24 overflow-y-auto font-serif text-sm leading-relaxed text-ink-900">
          {displayWords.length > 0 ? (
            displayWords.map((w, idx) => (
              <span
                key={idx}
                className={
                  "inline-block rounded px-0.5 transition-colors " +
                  (playing && curWordIdx === idx
                    ? "bg-gold-400/70 font-semibold text-ink-900 shadow-sm"
                    : "text-ink-800")
                }
              >
                {w}{" "}
              </span>
            ))
          ) : (
            <span className="italic text-ink-500">
              {modelError
                ? modelError
                : model
                  ? "Tap Play to begin instant Studio Neural narration — no pre-generation required."
                  : "Preparing book pages for Studio Neural voice…"}
            </span>
          )}
        </p>
      </div>

      {/* Narrator Picker + Sample + Speed */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              htmlFor="studio-voice-select"
              className="font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600"
            >
              Studio Neural Narrator (Free · 13 Accents)
            </label>
            <button
              type="button"
              onClick={handleSampleVoice}
              disabled={samplingVoice}
              className="inline-flex items-center gap-1 rounded-full border border-ink-500/25 bg-parchment-50 px-2 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.12em] text-ink-700 hover:bg-parchment-100"
            >
              {samplingVoice ? (
                <Loader2 size={10} className="animate-spin" />
              ) : (
                <Volume2 size={10} />
              )}
              Sample
            </button>
          </div>
          <select
            id="studio-voice-select"
            value={voiceId}
            onChange={(e) => handleVoiceChange(e.target.value)}
            className="w-full rounded-sm border border-ink-500/30 bg-parchment-50 px-2.5 py-1.5 text-xs text-ink-900"
          >
            {STUDIO_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="mb-1 block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
            Reading Speed
          </span>
          <div className="flex flex-wrap gap-1">
            {STUDIO_SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => handleSpeedChange(s)}
                className={
                  "rounded-sm border px-2 py-1 font-mono text-[0.62rem] transition-colors " +
                  (Math.abs(speed - s) < 0.01
                    ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                    : "border-ink-500/25 bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                }
              >
                {s}×
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sleep Timer + Follow Speech + Offline Audio Precache */}
      <div className="rounded-sm border ml-hairline bg-parchment-50 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-700">
            <Moon size={12} className="text-oxblood-700" />
            <span>Sleep Timer</span>
            {sleepLabel && (
              <span className="rounded-full bg-oxblood-50 px-2 py-0.5 text-oxblood-700">
                Active: {sleepLabel}
              </span>
            )}
          </div>

          {(sleepDeadlineMs || sleepEndChapter) && (
            <div className="flex items-center gap-1">
              {sleepDeadlineMs && (
                <button
                  type="button"
                  onClick={() =>
                    setSleepDeadlineMs((prev) => (prev ?? Date.now()) + 5 * 60_000)
                  }
                  className="rounded-sm border border-ink-500/25 px-2 py-0.5 font-mono text-[0.58rem] text-ink-700 hover:bg-parchment-100"
                >
                  +5m
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSleepDeadlineMs(null);
                  setSleepEndChapter(false);
                }}
                className="rounded-sm border border-oxblood-600/40 bg-oxblood-50 px-2 py-0.5 font-mono text-[0.58rem] text-oxblood-700"
              >
                Off
              </button>
            </div>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {[5, 10, 15, 30, 45, 60].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setSleepEndChapter(false);
                setSleepDeadlineMs(Date.now() + m * 60_000);
              }}
              className="rounded-sm border border-ink-500/20 bg-parchment-100/70 px-2 py-0.5 font-mono text-[0.6rem] text-ink-700 hover:bg-parchment-200"
            >
              {m}m
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSleepDeadlineMs(null);
              setSleepEndChapter((v) => !v);
            }}
            className={
              "rounded-sm border px-2.5 py-0.5 font-mono text-[0.6rem] " +
              (sleepEndChapter
                ? "border-oxblood-700 bg-oxblood-600 text-parchment-50"
                : "border-ink-500/25 bg-parchment-100/70 text-ink-700 hover:bg-parchment-200")
            }
          >
            📖 Stop at End of Chapter
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const mins = Number(customSleepMin);
              if (mins >= 1 && mins <= 360) {
                setSleepEndChapter(false);
                setSleepDeadlineMs(Date.now() + mins * 60_000);
                setCustomSleepMin("");
              }
            }}
            className="inline-flex items-center gap-1"
          >
            <input
              type="number"
              min={1}
              max={360}
              value={customSleepMin}
              onChange={(e) => setCustomSleepMin(e.target.value)}
              placeholder="Min…"
              aria-label="Custom sleep timer minutes"
              className="w-16 rounded-sm border border-ink-500/25 bg-parchment-50 px-1.5 py-0.5 font-mono text-[0.6rem]"
            />
            <button
              type="submit"
              className="rounded-sm border border-ink-500/25 px-2 py-0.5 font-mono text-[0.6rem] text-ink-700 hover:bg-parchment-100"
            >
              Set
            </button>
          </form>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t ml-hairline pt-2 text-xs text-ink-700">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={followSpeech}
                onChange={(e) => setFollowSpeech(e.target.checked)}
              />
              <span>Follow speech (auto-turn page)</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={continuousChapter}
                onChange={(e) => setContinuousChapter(e.target.checked)}
              />
              <span>Auto-next chapter</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handlePrecacheOfflineAudio}
            disabled={precaching || !model}
            className="inline-flex items-center gap-1.5 rounded-sm border border-forest-600/35 bg-forest-50 px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.1em] text-forest-700 hover:bg-forest-400/15 disabled:opacity-50"
          >
            {precaching ? (
              <Loader2 size={11} className="animate-spin" />
            ) : (
              <CloudDownload size={11} />
            )}
            Cache 8 Pages Offline Audio
          </button>
        </div>
        {precacheMsg && (
          <p className="mt-1 font-mono text-[0.6rem] text-forest-700">
            {precacheMsg}
          </p>
        )}
      </div>
    </div>
  );
});
