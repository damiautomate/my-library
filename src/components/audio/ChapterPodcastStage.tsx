"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  SkipBack,
  SkipForward,
  Sparkles,
} from "lucide-react";
import type {
  ChapterPodcastPayload,
  PodcastStyle,
} from "@/app/api/ai/chapter-podcast/route";
import {
  fetchOrCacheStudioTts,
  peekMemoryTtsClip,
  type StudioTtsClipResult,
} from "@/lib/offline-cache";
import { createNote, emptyAnchor } from "@/lib/notes";
import type { DuoConfig } from "@/lib/studio-duo";
import type { Book } from "@/lib/types";
import type { StudioNeuralHandle } from "./StudioNeuralPlayer";

const SILENT_WAV =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

const STYLE_PILLS: Array<{ id: PodcastStyle; label: string; emoji: string }> = [
  { id: "deep_dive", label: "Deep Dive", emoji: "🎙️" },
  { id: "quick_recap", label: "Quick Recap", emoji: "⚡" },
  { id: "debate", label: "Debate", emoji: "⚖️" },
];

export interface PodcastRuntimeUpdate {
  playing: boolean;
  speakerRole: "A" | "B";
  wordPulse: number;
}

export function ChapterPodcastStage({
  book,
  userId,
  chapterTitle,
  activePage,
  duoConfig,
  speed,
  studioHandle,
  idTokenGetter,
  initialStyle,
  onExitPodcast,
  onRuntimeChange,
  onToast,
}: {
  book: Book | null;
  userId: string | null;
  chapterTitle: string;
  activePage: number;
  duoConfig: DuoConfig;
  speed: number;
  studioHandle: StudioNeuralHandle | null;
  idTokenGetter?: (forceRefresh?: boolean) => Promise<string | null>;
  initialStyle: PodcastStyle;
  onExitPodcast: () => void;
  onRuntimeChange: (rt: PodcastRuntimeUpdate) => void;
  onToast: (msg: string) => void;
}) {
  const [style, setStyle] = useState<PodcastStyle>(initialStyle);
  const [episode, setEpisode] = useState<ChapterPodcastPayload | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [turnIndex, setTurnIndex] = useState(0);
  const [wordIndex, setWordIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [loadingTurn, setLoadingTurn] = useState(false);
  const [bufferedTurns, setBufferedTurns] = useState(0);
  const [savedTurns, setSavedTurns] = useState<Set<number>>(() => new Set());

  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioBRef = useRef<HTMLAudioElement | null>(null);
  const activeSlotRef = useRef<0 | 1>(0);
  const blobUrlsRef = useRef<[string | null, string | null]>([null, null]);
  const startsRef = useRef<number[]>([]);
  const genRef = useRef(0);
  const playingRef = useRef(false);
  const episodeRef = useRef<ChapterPodcastPayload | null>(null);
  const turnIdxRef = useRef(0);
  const speedRef = useRef(speed);
  const duoRef = useRef(duoConfig);
  const activeTurnElRef = useRef<HTMLDivElement | null>(null);

  episodeRef.current = episode;
  turnIdxRef.current = turnIndex;
  speedRef.current = speed;
  duoRef.current = duoConfig;

  const unlockAudio = useCallback(() => {
    for (const el of [audioARef.current, audioBRef.current]) {
      if (!el) continue;
      try {
        el.muted = true;
        el.src = SILENT_WAV;
        void el.play().then(() => {
          if (el.src === SILENT_WAV) el.muted = false;
        }).catch(() => {
          el.muted = false;
        });
      } catch {}
    }
  }, []);

  const stopAudio = useCallback(() => {
    genRef.current += 1;
    playingRef.current = false;
    setPlaying(false);
    setLoadingTurn(false);
    for (const el of [audioARef.current, audioBRef.current]) {
      if (!el) continue;
      el.onended = null;
      el.onerror = null;
      el.pause();
    }
    onRuntimeChange({ playing: false, speakerRole: "A", wordPulse: 0 });
  }, [onRuntimeChange]);

  const voiceForTurn = useCallback((speaker: "A" | "B") => {
    return speaker === "B" ? duoRef.current.hostB : duoRef.current.hostA;
  }, []);

  // Parallel 3-worker advance buffer across ALL turns of the generated episode
  const bufferAllTurns = useCallback(
    async (ep: ChapterPodcastPayload, myGen: number) => {
      let tok: string | null = null;
      if (idTokenGetter) {
        try {
          tok = await idTokenGetter(false);
        } catch {}
      }
      const spd = speedRef.current;
      const updateCount = () => {
        if (myGen !== genRef.current) return;
        let ready = 0;
        for (const t of ep.turns) {
          if (peekMemoryTtsClip(voiceForTurn(t.speaker), spd, t.text)) ready++;
        }
        setBufferedTurns(ready);
      };
      updateCount();

      let cursor = 0;
      const worker = async () => {
        while (cursor < ep.turns.length) {
          if (myGen !== genRef.current) return;
          const idx = cursor++;
          const turn = ep.turns[idx];
          if (!turn) return;
          const v = voiceForTurn(turn.speaker);
          if (peekMemoryTtsClip(v, spd, turn.text)) {
            updateCount();
            continue;
          }
          try {
            await fetchOrCacheStudioTts({
              text: turn.text,
              voice: v,
              speed: spd,
              idToken: tok,
              bookId: book?.id,
              timeoutMs: 14_000,
            });
            updateCount();
          } catch {}
        }
      };

      // Use 2 gentle parallel workers so Vercel never trips Edge TTS ECONNRESET bursts
      await Promise.all([worker(), worker()]);
    },
    [book?.id, idTokenGetter, voiceForTurn],
  );

  const playTurn = useCallback(
    async (idx: number, epOverride?: ChapterPodcastPayload) => {
      const ep = epOverride ?? episodeRef.current;
      if (!ep || idx < 0 || idx >= ep.turns.length) {
        stopAudio();
        return;
      }
      const myGen = ++genRef.current;
      const turn = ep.turns[idx];
      const v = voiceForTurn(turn.speaker);
      const spd = speedRef.current;

      setTurnIndex(idx);
      turnIdxRef.current = idx;
      setWordIndex(0);
      setAudioError(null);
      playingRef.current = true;
      setPlaying(true);
      onRuntimeChange({
        playing: true,
        speakerRole: turn.speaker,
        wordPulse: performance.now(),
      });

      const memHit = peekMemoryTtsClip(v, spd, turn.text);
      setLoadingTurn(!memHit);

      let clip: StudioTtsClipResult | null = memHit;
      if (!clip) {
        let lastErr: unknown = null;
        let forceRef = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (myGen !== genRef.current) return;
          let tok: string | null = null;
          if (idTokenGetter) {
            try {
              tok = await idTokenGetter(forceRef);
            } catch {}
          }
          try {
            clip = await fetchOrCacheStudioTts({
              text: turn.text,
              voice: v,
              speed: spd,
              idToken: tok,
              bookId: book?.id,
              timeoutMs: 16_000,
            });
            break;
          } catch (err) {
            lastErr = err;
            const status = (err as { status?: number })?.status;
            if (status === 401 && !forceRef) {
              forceRef = true;
              continue;
            }
            if (attempt < 2) {
              await new Promise((r) => setTimeout(r, 450 + attempt * 650));
            }
          }
        }
        if (!clip) {
          if (myGen !== genRef.current) return;
          setLoadingTurn(false);
          // Keep the full generated 12-turn transcript visible! Show inline audio retry banner only.
          setAudioError(
            lastErr instanceof Error
              ? lastErr.message
              : "Temporary voice connection hiccup — tap Retry Turn",
          );
          stopAudio();
          return;
        }
      }

      if (myGen !== genRef.current || !clip) return;
      setLoadingTurn(false);
      startsRef.current = clip.wordStarts;

      // Ping-pong to alternate <audio> slot for crisp zero-click turn handoff
      const nextSlot: 0 | 1 = activeSlotRef.current === 0 ? 1 : 0;
      const prevEl = activeSlotRef.current === 0 ? audioARef.current : audioBRef.current;
      const nextEl = nextSlot === 0 ? audioARef.current : audioBRef.current;
      if (prevEl) {
        prevEl.onended = null;
        prevEl.onerror = null;
        prevEl.pause();
      }
      if (!nextEl) return;
      if (blobUrlsRef.current[nextSlot]) {
        try {
          URL.revokeObjectURL(blobUrlsRef.current[nextSlot]!);
        } catch {}
      }
      const objUrl = URL.createObjectURL(clip.audioBlob);
      blobUrlsRef.current[nextSlot] = objUrl;
      activeSlotRef.current = nextSlot;

      nextEl.muted = false;
      nextEl.src = objUrl;
      nextEl.load();
      nextEl.playbackRate = clip.engine === "polly" ? spd : 1.0;
      nextEl.onended = () => {
        if (myGen !== genRef.current || !playingRef.current) return;
        if (idx + 1 < ep.turns.length) {
          void playTurn(idx + 1, ep);
        } else {
          stopAudio();
          onToast("🎙️ Chapter Podcast finished!");
        }
      };
      nextEl.onerror = () => {
        if (myGen === genRef.current && playingRef.current) {
          if (idx + 1 < ep.turns.length) void playTurn(idx + 1, ep);
          else stopAudio();
        }
      };

      try {
        await nextEl.play();
      } catch {
        setPlaying(false);
        playingRef.current = false;
        onRuntimeChange({ playing: false, speakerRole: turn.speaker, wordPulse: 0 });
      }

      // Kick parallel buffering for all remaining turns right away
      void bufferAllTurns(ep, myGen);
    },
    [book?.id, bufferAllTurns, idTokenGetter, onRuntimeChange, onToast, stopAudio, voiceForTurn],
  );

  // Word-by-word karaoke sync for active podcast turn
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const el = activeSlotRef.current === 0 ? audioARef.current : audioBRef.current;
      const starts = startsRef.current;
      if (el && !el.paused && starts.length > 0) {
        const t = el.currentTime;
        let idx = 0;
        for (let i = 0; i < starts.length; i++) {
          if (t + 0.085 >= starts[i]) idx = i;
          else break;
        }
        setWordIndex((prev) => {
          if (prev !== idx) {
            const sp = episodeRef.current?.turns[turnIdxRef.current]?.speaker ?? "A";
            onRuntimeChange({ playing: true, speakerRole: sp, wordPulse: performance.now() });
          }
          return idx;
        });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, onRuntimeChange]);

  // Keep active turn centered in scrollable podcast transcript
  useEffect(() => {
    if (activeTurnElRef.current) {
      activeTurnElRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [turnIndex]);

  // Generate episode via /api/ai/chapter-podcast
  const generateEpisode = useCallback(
    async (targetStyle: PodcastStyle, forceRefresh = false) => {
      if (!book || !studioHandle) return;
      stopAudio();
      studioHandle.stop();
      unlockAudio();
      setStyle(targetStyle);
      setGenerating(true);
      setGenError(null);
      setAudioError(null);
      setBufferedTurns(0);
      setTurnIndex(0);
      setWordIndex(-1);

      try {
        const excerpt = await studioHandle.extractChapterExcerpt(activePage, 6200);
        if (!excerpt || excerpt.length < 80) {
          throw new Error("Could not read enough text on this page to script a discussion.");
        }
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (idTokenGetter) {
          try {
            const tok = await idTokenGetter(false);
            if (tok) headers.Authorization = `Bearer ${tok}`;
          } catch {}
        }
        const res = await fetch("/api/ai/chapter-podcast", {
          method: "POST",
          headers,
          body: JSON.stringify({
            bookTitle: book.title,
            authors: book.authors ?? [],
            chapterTitle,
            page: activePage,
            excerpt,
            hostAName: duoRef.current.hostA,
            hostBName: duoRef.current.hostB,
            style: targetStyle,
            forceRefresh,
          }),
        });
        const data = (await res.json()) as Partial<ChapterPodcastPayload> & {
          ok?: boolean;
          error?: string;
        };
        if (!res.ok || !data.ok || !Array.isArray(data.turns) || !data.turns.length) {
          throw new Error(data.error || `Podcast API HTTP ${res.status}`);
        }
        const payload: ChapterPodcastPayload = {
          episodeTitle: data.episodeTitle || `Unpacking ${chapterTitle || book.title}`,
          hook: data.hook || "",
          style: targetStyle,
          takeaways: data.takeaways ?? [],
          turns: data.turns,
        };
        setEpisode(payload);
        episodeRef.current = payload;
        setGenerating(false);
        void playTurn(0, payload);
      } catch (err) {
        setGenerating(false);
        setGenError(err instanceof Error ? err.message : "Could not generate episode");
      }
    },
    [activePage, book, chapterTitle, idTokenGetter, playTurn, stopAudio, studioHandle, unlockAudio],
  );

  // Auto-generate when mounted
  useEffect(() => {
    void generateEpisode(initialStyle, false);
    return () => {
      genRef.current += 1;
      for (const el of [audioARef.current, audioBRef.current]) {
        if (el) {
          el.onended = null;
          el.onerror = null;
          el.pause();
        }
      }
      for (const u of blobUrlsRef.current) {
        if (u) URL.revokeObjectURL(u);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTogglePlay = useCallback(() => {
    const el = activeSlotRef.current === 0 ? audioARef.current : audioBRef.current;
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      el?.pause();
      const sp = episodeRef.current?.turns[turnIdxRef.current]?.speaker ?? "A";
      onRuntimeChange({ playing: false, speakerRole: sp, wordPulse: 0 });
      return;
    }
    if (el && el.src && el.src !== SILENT_WAV && !el.ended && el.currentTime > 0) {
      playingRef.current = true;
      setPlaying(true);
      const sp = episodeRef.current?.turns[turnIdxRef.current]?.speaker ?? "A";
      onRuntimeChange({ playing: true, speakerRole: sp, wordPulse: performance.now() });
      void el.play().catch(() => void playTurn(turnIdxRef.current));
      return;
    }
    if (episodeRef.current) {
      void playTurn(turnIdxRef.current, episodeRef.current);
    }
  }, [onRuntimeChange, playTurn]);

  const handleSaveTurnQuote = useCallback(
    async (idx: number) => {
      const turn = episodeRef.current?.turns[idx];
      if (!turn || !book || !userId) return;
      const hostName = turn.speaker === "B" ? duoConfig.hostB : duoConfig.hostA;
      setSavedTurns((prev) => new Set(prev).add(idx));
      try {
        await createNote(userId, book.id, {
          type: "highlight",
          color: "gold",
          quote: turn.text,
          body: `🎙️ AI Chapter Podcast (${hostName})`,
          anchor: {
            ...emptyAnchor("pdf"),
            page: activePage,
            chapter_title: chapterTitle || null,
          },
        });
        onToast(`✨ Saved ${hostName}'s insight to Notes`);
      } catch {
        onToast("Could not save note right now");
      }
    },
    [activePage, book, chapterTitle, duoConfig.hostA, duoConfig.hostB, onToast, userId],
  );

  const curTurn = episode?.turns[turnIndex] ?? null;
  const activeSpeaker = curTurn?.speaker ?? "A";

  return (
    <div className="grid h-full max-h-full w-full max-w-5xl grid-cols-1 gap-3.5 md:grid-cols-12">
      <audio ref={audioARef} preload="auto" playsInline className="hidden" />
      <audio ref={audioBRef} preload="auto" playsInline className="hidden" />

      {/* Left Studio Desk Card */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/14 bg-slate-950/75 p-4 backdrop-blur-xl md:col-span-5">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/40 bg-violet-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-200">
              <Radio size={10} className={playing ? "animate-pulse" : ""} />
              AI Chapter Podcast
            </span>
            <button
              type="button"
              onClick={() => {
                stopAudio();
                onExitPodcast();
              }}
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2.5 py-0.5 text-[10px] font-semibold text-white/85 hover:bg-white/18"
            >
              <BookOpen size={10} />
              Back to Book
            </button>
          </div>

          {/* Style Switcher */}
          <div className="grid grid-cols-3 gap-1">
            {STYLE_PILLS.map((sp) => (
              <button
                key={sp.id}
                type="button"
                disabled={generating}
                onClick={() => void generateEpisode(sp.id, false)}
                className={
                  "rounded-xl border py-1.5 text-[11px] font-semibold transition-all " +
                  (style === sp.id
                    ? "border-indigo-400/60 bg-indigo-500/30 text-white"
                    : "border-white/10 bg-white/5 text-white/65 hover:bg-white/12 hover:text-white")
                }
              >
                {sp.emoji} {sp.label}
              </button>
            ))}
          </div>

          <div>
            <h2 className="font-serif text-lg font-bold leading-snug text-white sm:text-xl">
              {generating
                ? `Preparing ${chapterTitle || "Chapter"} Deep Dive…`
                : episode?.episodeTitle || chapterTitle || book?.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-white/60">
              {generating
                ? `${duoConfig.hostA} & ${duoConfig.hostB} are reading pages around p.${activePage} and scripting a natural conversation…`
                : episode?.hook || `${book?.title} · Page ${activePage}`}
            </p>
          </div>
        </div>

        {/* Live Co-Host Avatars */}
        <div className="grid grid-cols-2 gap-2.5">
          {(["A", "B"] as const).map((role) => {
            const name = role === "A" ? duoConfig.hostA : duoConfig.hostB;
            const isTalking = playing && activeSpeaker === role;
            const accent =
              role === "A"
                ? isTalking
                  ? "border-sky-400/75 bg-sky-500/20 shadow-[0_0_24px_rgba(56,189,248,0.35)]"
                  : "border-white/10 bg-white/5"
                : isTalking
                  ? "border-amber-400/75 bg-amber-500/20 shadow-[0_0_24px_rgba(251,191,36,0.35)]"
                  : "border-white/10 bg-white/5";
            return (
              <div
                key={role}
                className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition-all duration-300 ${accent}`}
              >
                <div
                  className={
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white " +
                    (role === "A"
                      ? "bg-gradient-to-br from-sky-400 to-indigo-600"
                      : "bg-gradient-to-br from-amber-400 to-rose-500")
                  }
                >
                  {name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-white">{name}</div>
                  <div className="text-[10px] text-white/60">
                    {isTalking ? "🎙️ Speaking…" : `Host ${role}`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Key Takeaways */}
        {episode && episode.takeaways.length > 0 && (
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-2.5">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-amber-200/80">
              Key Takeaways
            </div>
            <ul className="space-y-1 text-[11px] leading-snug text-white/75">
              {episode.takeaways.slice(0, 3).map((t, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="text-indigo-300">•</span>
                  <span className="line-clamp-2">{t}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Podcast Transport Controls */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={generating || turnIndex <= 0}
              onClick={() => void playTurn(turnIndex - 1)}
              aria-label="Previous turn"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/8 text-white hover:bg-white/18 disabled:opacity-35"
            >
              <SkipBack size={13} />
            </button>
            <button
              type="button"
              disabled={generating || !episode}
              onClick={handleTogglePlay}
              aria-label={playing ? "Pause podcast" : "Play podcast"}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-950 shadow-lg hover:scale-105 disabled:opacity-45"
            >
              {generating || loadingTurn ? (
                <Loader2 size={16} className="animate-spin" />
              ) : playing ? (
                <Pause size={16} fill="currentColor" />
              ) : (
                <Play size={16} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <button
              type="button"
              disabled={generating || !episode || turnIndex >= episode.turns.length - 1}
              onClick={() => void playTurn(turnIndex + 1)}
              aria-label="Next turn"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/8 text-white hover:bg-white/18 disabled:opacity-35"
            >
              <SkipForward size={13} />
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-white/65">
            {episode && (
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                {bufferedTurns}/{episode.turns.length} ready
              </span>
            )}
            <button
              type="button"
              disabled={generating}
              onClick={() => void generateEpisode(style, true)}
              title="Generate a fresh conversation angle"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-white/8 text-white/80 hover:bg-white/18 disabled:opacity-40"
            >
              <RefreshCw size={12} className={generating ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </div>

      {/* Right Interactive Podcast Transcript */}
      <div className="flex min-h-0 flex-col rounded-2xl border border-white/14 bg-slate-950/75 p-4 backdrop-blur-xl md:col-span-7">
        <div className="mb-2.5 flex items-center justify-between border-b border-white/10 pb-2">
          <div>
            <div className="text-xs font-semibold text-white">
              Live Podcast Conversation
            </div>
            <div className="text-[10px] text-white/50">
              Tap any turn to replay · Tap ✨ to save an insight to Book Notes
            </div>
          </div>
          {episode && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/75">
              Turn {turnIndex + 1} / {episode.turns.length}
            </span>
          )}
        </div>

        {audioError && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            <span className="truncate">{audioError}</span>
            <button
              type="button"
              onClick={() => void playTurn(turnIndex)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-400"
            >
              <RefreshCw size={10} /> Retry Turn
            </button>
          </div>
        )}

        <div className="flex-1 space-y-2 overflow-y-auto pr-1">
          {generating ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 py-12 text-center">
              <Loader2 size={28} className="animate-spin text-indigo-400" />
              <div className="text-sm font-semibold text-white">
                Scripting {duoConfig.hostA} &amp; {duoConfig.hostB}’s conversation…
              </div>
              <p className="max-w-xs text-xs text-white/55">
                Reading pages around p.{activePage} and distilling the strongest insights into natural back-and-forth dialogue.
              </p>
            </div>
          ) : genError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 py-10 text-center">
              <p className="max-w-sm text-xs text-rose-300">{genError}</p>
              <button
                type="button"
                onClick={() => void generateEpisode(style, true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-600"
              >
                <RefreshCw size={12} /> Try Again
              </button>
            </div>
          ) : (
            episode?.turns.map((turn, idx) => {
              const isCur = idx === turnIndex;
              const isSaved = savedTurns.has(idx);
              const hostName = turn.speaker === "B" ? duoConfig.hostB : duoConfig.hostA;
              const words = turn.text.trim().split(/\s+/).filter(Boolean);
              return (
                <div
                  key={idx}
                  ref={isCur ? activeTurnElRef : undefined}
                  onClick={() => void playTurn(idx)}
                  className={
                    "group flex cursor-pointer items-start justify-between gap-2.5 rounded-xl border p-3 transition-all " +
                    (isCur
                      ? turn.speaker === "A"
                        ? "border-sky-400/55 bg-sky-500/15"
                        : "border-amber-400/55 bg-amber-500/15"
                      : isSaved
                        ? "border-amber-400/35 bg-amber-400/10"
                        : "border-white/8 bg-white/[0.03] hover:bg-white/[0.08]")
                  }
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold " +
                          (turn.speaker === "A"
                            ? "bg-sky-500/25 text-sky-200"
                            : "bg-amber-500/25 text-amber-200")
                        }
                      >
                        {hostName}
                      </span>
                      {turn.highlight && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-300">
                          <Sparkles size={9} /> Key Insight
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs leading-relaxed sm:text-sm ${
                        isCur ? "font-medium text-white" : "text-white/65"
                      }`}
                    >
                      {isCur
                        ? words.map((w, wi) => (
                            <span
                              key={wi}
                              className={
                                wordIndex < 0 || wi < wordIndex
                                  ? "text-white/95"
                                  : wi === wordIndex
                                    ? "rounded bg-white/20 px-1 py-0.5 text-white"
                                    : "text-white/45"
                              }
                            >
                              {w}{" "}
                            </span>
                          ))
                        : turn.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSaveTurnQuote(idx);
                    }}
                    title="Save insight to Book Notes"
                    className="h-7 w-7 shrink-0 rounded-lg border border-white/12 bg-white/8 text-xs text-amber-200 hover:bg-amber-400/25"
                  >
                    {isSaved ? "★" : "✨"}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
