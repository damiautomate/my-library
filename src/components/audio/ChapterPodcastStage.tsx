"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Clock,
  Hand,
  History,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Send,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { getStudioAmbienceEngine } from "@/lib/studio-ambience";
import type {
  ChapterPodcastPayload,
  PodcastLength,
  PodcastQuality,
  PodcastScope,
  PodcastStyle,
} from "@/app/api/ai/chapter-podcast/route";
import {
  calibrateWordStarts,
  decodeAudioBlobToHardwareWav,
  getSilentUnlockWavUrl,
} from "@/lib/audio-wav-decode";
import {
  fetchOrCacheStudioTts,
  peekMemoryTtsClip,
  type StudioTtsClipResult,
} from "@/lib/offline-cache";
import { createNote, emptyAnchor, listBookNotes } from "@/lib/notes";
import type { DuoConfig } from "@/lib/studio-duo";
import type { Book } from "@/lib/types";
import type {
  PodcastChapterInfo,
  StudioNeuralHandle,
} from "./StudioNeuralPlayer";

function isPodcastSilentUnlockSrc(src: string | null | undefined): boolean {
  if (!src) return false;
  const u = getSilentUnlockWavUrl();
  return Boolean(u && src === u);
}

const SAVED_EPISODES_KEY = "ml.podcast.saved.v2";
const MAX_SAVED_EPISODES = 24;

interface SavedPodcastRecord {
  id: string;
  bookId: string;
  createdAt: number;
  hostA: string;
  hostB: string;
  customFocus: string;
  payload: ChapterPodcastPayload;
}

function loadSavedEpisodes(bookId?: string): SavedPodcastRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SAVED_EPISODES_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as SavedPodcastRecord[];
    if (!Array.isArray(list)) return [];
    const filtered = bookId ? list.filter((e) => e.bookId === bookId) : list;
    return filtered.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

function saveEpisodeToLocal(rec: SavedPodcastRecord): void {
  if (typeof window === "undefined") return;
  try {
    const all = loadSavedEpisodes();
    const dedup = all.filter(
      (x) =>
        !(
          x.bookId === rec.bookId &&
          x.payload.scope === rec.payload.scope &&
          x.payload.scopeLabel === rec.payload.scopeLabel &&
          x.payload.style === rec.payload.style &&
          x.payload.length === rec.payload.length &&
          x.customFocus === rec.customFocus
        ),
    );
    const next = [rec, ...dedup].slice(0, MAX_SAVED_EPISODES);
    window.localStorage.setItem(SAVED_EPISODES_KEY, JSON.stringify(next));
  } catch {}
}

function deleteSavedEpisode(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const all = loadSavedEpisodes().filter((x) => x.id !== id);
    window.localStorage.setItem(SAVED_EPISODES_KEY, JSON.stringify(all));
  } catch {}
}

const SCOPE_OPTIONS: Array<{
  id: PodcastScope;
  label: string;
  emoji: string;
  desc: string;
  costHint: number;
}> = [
  { id: "chapter", label: "This Chapter", emoji: "📖", desc: "Full current chapter", costHint: 0.0015 },
  { id: "section", label: "Current Pages", emoji: "📄", desc: "Immediate 5–6 pages", costHint: 0.001 },
  { id: "selected_chapters", label: "Pick Chapters", emoji: "📑", desc: "Choose specific chapters", costHint: 0.0022 },
  { id: "highlights", label: "My Highlights", emoji: "✨", desc: "Your notes & quotes", costHint: 0.0015 },
  { id: "whole_book", label: "Whole Book", emoji: "📚", desc: "Complete book overview", costHint: 0.0038 },
];

const STYLE_PILLS: Array<{ id: PodcastStyle; label: string; emoji: string }> = [
  { id: "deep_dive", label: "Deep Dive", emoji: "🎙️" },
  { id: "quick_recap", label: "Recap", emoji: "⚡" },
  { id: "debate", label: "Debate", emoji: "⚖️" },
  { id: "coach", label: "Coach", emoji: "🎯" },
];

const LENGTH_OPTIONS: Array<{
  id: PodcastLength;
  label: string;
  mins: string;
  mult: number;
}> = [
  { id: "focused", label: "⚡ Focused", mins: "Sharp insight", mult: 0.72 },
  { id: "deep", label: "🧠 Deep", mins: "Unhurried", mult: 1.0 },
  { id: "masterclass", label: "🔥 Masterclass", mins: "2-Act seminar", mult: 1.9 },
];

const QUALITY_OPTIONS: Array<{
  id: PodcastQuality;
  label: string;
  desc: string;
  baseCost: number;
}> = [
  { id: "flagship", label: "💎 Sonnet 5.6", desc: "Deepest dialogue", baseCost: 0.032 },
  { id: "synthesis", label: "🌌 Gemini Neon", desc: "Heavy reasoning", baseCost: 0.048 },
  { id: "smart", label: "🧭 GPT Terra", desc: "Smart & value", baseCost: 0.016 },
  { id: "fast", label: "⚡ Haiku 5.5", desc: "Ultra-budget", baseCost: 0.0018 },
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
  // Builder controls
  const [scope, setScope] = useState<PodcastScope>("chapter");
  const [style, setStyle] = useState<PodcastStyle>(initialStyle);
  const [length, setLength] = useState<PodcastLength>(
    initialStyle === "quick_recap" ? "focused" : "deep",
  );
  const [quality, setQuality] = useState<PodcastQuality>("flagship");
  const [customFocus, setCustomFocus] = useState("");
  const [chapters, setChapters] = useState<PodcastChapterInfo[]>([]);
  const [selectedChapters, setSelectedChapters] = useState<number[]>([]);
  const [showBuilder, setShowBuilder] = useState(true);

  // Saved local episodes (instant $0 replay)
  const [savedEpisodes, setSavedEpisodes] = useState<SavedPodcastRecord[]>([]);
  const [viewSavedList, setViewSavedList] = useState(false);

  // Active playback state
  const [episode, setEpisode] = useState<ChapterPodcastPayload | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genStatus, setGenStatus] = useState("");
  const [genError, setGenError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [turnIndex, setTurnIndex] = useState(0);
  const [wordIndex, setWordIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [loadingTurn, setLoadingTurn] = useState(false);
  const [bufferedTurns, setBufferedTurns] = useState(0);
  const [savedTurns, setSavedTurns] = useState<Set<number>>(() => new Set());

  // NotebookLM Interactive Mode ("Jump In / Ask the Hosts" mid-podcast)
  const [joinInput, setJoinInput] = useState("");
  const [joiningLive, setJoiningLive] = useState(false);
  const [joinListening, setJoinListening] = useState(false);
  const joinRecogRef = useRef<{ stop?: () => void } | null>(null);

  // Single persistent <audio> element keeps iOS Safari & Android Chrome lock-screen podcast playback alive across turns!
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const startsRef = useRef<number[]>([]);
  // Separate episode buffer gen from per-turn play gen so advancing turns NEVER kills prefetch!
  const episodeGenRef = useRef(0);
  const genRef = useRef(0);
  const playingRef = useRef(false);
  const episodeRef = useRef<ChapterPodcastPayload | null>(null);
  const turnIdxRef = useRef(0);
  const speedRef = useRef(speed);
  const duoRef = useRef(duoConfig);
  const activeTurnElRef = useRef<HTMLDivElement | null>(null);
  // Shared in-flight map prevents duplicate concurrent requests for the same turn!
  const inflightTtsRef = useRef<Map<string, Promise<StudioTtsClipResult>>>(
    new Map(),
  );

  episodeRef.current = episode;
  turnIdxRef.current = turnIndex;
  speedRef.current = speed;
  duoRef.current = duoConfig;

  // Load book chapters & saved local episodes on mount
  useEffect(() => {
    if (!book) return;
    const saved = loadSavedEpisodes(book.id);
    setSavedEpisodes(saved);
    let active = true;
    if (studioHandle?.getPodcastChapters) {
      void studioHandle.getPodcastChapters().then((list) => {
        if (!active) return;
        setChapters(list);
        const curIdx = list.findIndex(
          (c) => activePage >= c.startPage && activePage <= c.endPage,
        );
        if (curIdx >= 0) setSelectedChapters([curIdx]);
        else if (list.length > 0) setSelectedChapters([0]);
      });
    }
    return () => {
      active = false;
    };
  }, [activePage, book, studioHandle]);

  const estimatedCost = useMemo(() => {
    const q = QUALITY_OPTIONS.find((x) => x.id === quality) ?? QUALITY_OPTIONS[0];
    const scMult = scope === "whole_book" ? 1.45 : scope === "selected_chapters" ? 1.2 : 1.0;
    const l = LENGTH_OPTIONS.find((x) => x.id === length)?.mult ?? 1;
    const val = Math.max(0.0008, q.baseCost * scMult * l);
    return val >= 0.01 ? `~$${val.toFixed(2)}` : `~$${val.toFixed(3)}`;
  }, [length, quality, scope]);

  const unlockAudio = useCallback(() => {
    try {
      getStudioAmbienceEngine().ensureContext();
    } catch {}
    const el = audioRef.current;
    const unlockUrl = getSilentUnlockWavUrl();
    if (!el || !unlockUrl) return;
    if (el.src && el.src !== unlockUrl) return;
    try {
      el.muted = true;
      el.src = unlockUrl;
      void el
        .play()
        .then(() => {
          if (el.src === unlockUrl) el.muted = false;
        })
        .catch(() => {
          el.muted = false;
        });
    } catch {}
  }, []);

  const stopAudio = useCallback(
    (stopBuffer = false) => {
      genRef.current += 1;
      if (stopBuffer) episodeGenRef.current += 1;
      playingRef.current = false;
      setPlaying(false);
      setLoadingTurn(false);
      const el = audioRef.current;
      if (el) {
        el.onended = null;
        el.onerror = null;
        el.pause();
      }
      onRuntimeChange({ playing: false, speakerRole: "A", wordPulse: 0 });
    },
    [onRuntimeChange],
  );

  const voiceForTurn = useCallback((speaker: "A" | "B") => {
    return speaker === "B" ? duoRef.current.hostB : duoRef.current.hostA;
  }, []);

  // Deduplicated, generous-timeout (38s) single-turn voice fetcher so Edge retries never abort early
  const fetchTurnClip = useCallback(
    async (
      text: string,
      voice: string,
      spd: number,
      maxAttempts = 3,
    ): Promise<StudioTtsClipResult> => {
      const mem = peekMemoryTtsClip(voice, spd, text);
      if (mem) return mem;
      const key = `${voice}|${spd}|${text}`;
      const existing = inflightTtsRef.current.get(key);
      if (existing) return existing;

      const promise = (async () => {
        let lastErr: unknown = null;
        let forceRef = false;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          let tok: string | null = null;
          if (idTokenGetter) {
            try {
              tok = await idTokenGetter(forceRef);
            } catch {}
          }
          try {
            return await fetchOrCacheStudioTts({
              text,
              voice,
              speed: spd,
              idToken: tok,
              bookId: book?.id,
              timeoutMs: 38_000,
            });
          } catch (err) {
            lastErr = err;
            const status = (err as { status?: number })?.status;
            if (status === 401 && !forceRef) {
              forceRef = true;
              continue;
            }
            if (attempt < maxAttempts - 1) {
              await new Promise((r) => setTimeout(r, 550 + attempt * 750));
            }
          }
        }
        throw lastErr instanceof Error
          ? lastErr
          : new Error("Temporary voice hiccup — tap Retry Turn");
      })();

      inflightTtsRef.current.set(key, promise);
      try {
        return await promise;
      } finally {
        if (inflightTtsRef.current.get(key) === promise) {
          inflightTtsRef.current.delete(key);
        }
      }
    },
    [book?.id, idTokenGetter],
  );

  // Continuous, uninterrupted strict-order episode bufferer!
  // NEVER aborted by advancing Turn 0 -> Turn 1 -> Turn 2; prioritizes earliest unbuffered turns strictly in order.
  const startEpisodeBuffer = useCallback(
    (ep: ChapterPodcastPayload, epGen: number) => {
      const spd = speedRef.current;
      const updateCount = () => {
        if (epGen !== episodeGenRef.current) return;
        let ready = 0;
        for (const t of ep.turns) {
          if (peekMemoryTtsClip(voiceForTurn(t.speaker), spd, t.text)) ready++;
        }
        setBufferedTurns(ready);
      };
      updateCount();

      const claimed = new Set<number>();
      const failCounts = new Map<number, number>();
      const MAX_BG_FAILS_PER_TURN = 2;
      const pickNextIdx = () => {
        const cur = Math.max(0, Math.min(ep.turns.length - 1, turnIdxRef.current || 0));
        for (let i = cur; i < ep.turns.length; i++) {
          if (claimed.has(i) || (failCounts.get(i) ?? 0) >= MAX_BG_FAILS_PER_TURN) continue;
          const t = ep.turns[i];
          if (!peekMemoryTtsClip(voiceForTurn(t.speaker), spd, t.text)) {
            claimed.add(i);
            return i;
          }
        }
        for (let i = 0; i < cur; i++) {
          if (claimed.has(i) || (failCounts.get(i) ?? 0) >= MAX_BG_FAILS_PER_TURN) continue;
          const t = ep.turns[i];
          if (!peekMemoryTtsClip(voiceForTurn(t.speaker), spd, t.text)) {
            claimed.add(i);
            return i;
          }
        }
        return -1;
      };

      const worker = async (wIdx: number) => {
        if (wIdx > 0) await new Promise((r) => setTimeout(r, 240 * wIdx));
        while (epGen === episodeGenRef.current) {
          const idx = pickNextIdx();
          if (idx < 0) return;
          const turn = ep.turns[idx];
          const v = voiceForTurn(turn.speaker);
          try {
            await fetchTurnClip(turn.text, v, spd, 2);
            updateCount();
          } catch {
            const fails = (failCounts.get(idx) ?? 0) + 1;
            failCounts.set(idx, fails);
            if (fails < MAX_BG_FAILS_PER_TURN) {
              claimed.delete(idx);
              await new Promise((r) => setTimeout(r, 1200));
            }
          }
        }
      };

      void Promise.all([worker(0), worker(1)]);
    },
    [fetchTurnClip, voiceForTurn],
  );

  const playTurn = useCallback(
    async (idx: number, epOverride?: ChapterPodcastPayload) => {
      const ep = epOverride ?? episodeRef.current;
      if (!ep || idx < 0 || idx >= ep.turns.length) {
        stopAudio(false);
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
        try {
          clip = await fetchTurnClip(turn.text, v, spd, 3);
        } catch (err) {
          if (myGen !== genRef.current) return;
          setLoadingTurn(false);
          setAudioError(
            err instanceof Error
              ? err.message
              : "Temporary voice hiccup — tap Retry Turn",
          );
          stopAudio(false);
          return;
        }
      }

      if (myGen !== genRef.current || !clip) return;
      setLoadingTurn(false);
      // Refresh ready count immediately
      let readyNow = 0;
      for (const t of ep.turns) {
        if (peekMemoryTtsClip(voiceForTurn(t.speaker), spd, t.text)) readyNow++;
      }
      setBufferedTurns(readyNow);
      const decoded = await decodeAudioBlobToHardwareWav(clip.audioBlob);
      if (myGen !== genRef.current) {
        try {
          URL.revokeObjectURL(decoded.url);
        } catch {}
        return;
      }
      startsRef.current = calibrateWordStarts(
        clip.wordStarts,
        clip.duration,
        decoded.duration,
        clip.engine,
      );

      const el = audioRef.current;
      if (!el) {
        try {
          URL.revokeObjectURL(decoded.url);
        } catch {}
        return;
      }
      el.onended = null;
      el.onerror = null;
      el.pause();
      const prevUrl = blobUrlRef.current;
      const objUrl = decoded.url;
      blobUrlRef.current = objUrl;

      const targetRate = clip.engine === "polly" ? spd : 1.0;
      el.muted = false;
      el.src = objUrl;
      el.load();
      el.defaultPlaybackRate = targetRate;
      el.playbackRate = targetRate;
      if ("preservesPitch" in el) el.preservesPitch = true;
      if (prevUrl && prevUrl !== objUrl) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {}
      }
      el.onended = () => {
        if (myGen !== genRef.current || !playingRef.current) return;
        if (idx + 1 < ep.turns.length) {
          void playTurn(idx + 1, ep);
        } else {
          stopAudio(false);
          onToast("🎙️ Podcast episode finished!");
        }
      };
      el.onerror = () => {
        if (myGen === genRef.current && playingRef.current) {
          setPlaying(false);
          playingRef.current = false;
          setAudioError("Audio turn failed to play — tap Retry Turn");
          onRuntimeChange({ playing: false, speakerRole: turn.speaker, wordPulse: 0 });
        }
      };

      try {
        await el.play();
        if (el.playbackRate !== targetRate) el.playbackRate = targetRate;
        if ("preservesPitch" in el) el.preservesPitch = true;
      } catch (playErr) {
        setPlaying(false);
        playingRef.current = false;
        const pname = playErr instanceof Error ? playErr.name : "autoplay paused";
        setAudioError(`Tap ▶ Play to start audio (${pname})`);
        onRuntimeChange({ playing: false, speakerRole: turn.speaker, wordPulse: 0 });
      }
    },
    [fetchTurnClip, onRuntimeChange, onToast, stopAudio, voiceForTurn],
  );

  // Pre-buffer opening 2-turn runway before pressing Play while the full episode fills continuously!
  const startEpisodeWithRunway = useCallback(
    async (ep: ChapterPodcastPayload) => {
      const epGen = ++episodeGenRef.current;
      const playGen = ++genRef.current;
      const spd = speedRef.current;
      setTurnIndex(0);
      turnIdxRef.current = 0;
      setWordIndex(0);
      setAudioError(null);
      playingRef.current = true;
      setPlaying(true);
      setLoadingTurn(true);
      onRuntimeChange({
        playing: true,
        speakerRole: ep.turns[0]?.speaker ?? "A",
        wordPulse: performance.now(),
      });

      startEpisodeBuffer(ep, epGen);

      const runway = ep.turns.slice(0, Math.min(2, ep.turns.length));
      try {
        await Promise.all(
          runway.map((t) => fetchTurnClip(t.text, voiceForTurn(t.speaker), spd, 2)),
        );
      } catch {}

      if (epGen !== episodeGenRef.current || playGen !== genRef.current) return;
      void playTurn(0, ep);
    },
    [fetchTurnClip, playTurn, startEpisodeBuffer, voiceForTurn],
  );

  // Word-by-word karaoke sync
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const el = audioRef.current;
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

  useEffect(() => {
    if (activeTurnElRef.current) {
      activeTurnElRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [turnIndex]);

  useEffect(() => {
    return () => {
      episodeGenRef.current += 1;
      genRef.current += 1;
      const el = audioRef.current;
      if (el) {
        el.onended = null;
        el.onerror = null;
        el.pause();
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      try {
        joinRecogRef.current?.stop?.();
      } catch {}
      joinRecogRef.current = null;
    };
  }, []);

  const launchSavedEpisode = useCallback(
    (rec: SavedPodcastRecord) => {
      stopAudio(true);
      studioHandle?.stop();
      unlockAudio();
      setEpisode(rec.payload);
      episodeRef.current = rec.payload;
      setScope(rec.payload.scope);
      setStyle(rec.payload.style);
      const rawLen = rec.payload.length;
      setLength(
        rawLen === "short"
          ? "focused"
          : rawLen === "long"
            ? "masterclass"
            : rawLen === "standard" || rawLen === "extended"
              ? "deep"
              : rawLen,
      );
      if (
        rec.payload.quality === "flagship" ||
        rec.payload.quality === "synthesis" ||
        rec.payload.quality === "smart" ||
        rec.payload.quality === "fast"
      ) {
        setQuality(rec.payload.quality);
      }
      setCustomFocus(rec.customFocus);
      setShowBuilder(false);
      setViewSavedList(false);
      setGenError(null);
      setAudioError(null);
      setTurnIndex(0);
      setWordIndex(-1);
      onToast("⚡ Loaded saved episode ($0 AI credits)");
      void startEpisodeWithRunway(rec.payload);
    },
    [onToast, startEpisodeWithRunway, stopAudio, studioHandle, unlockAudio],
  );

  const generateEpisode = useCallback(
    async (
      overrides?: {
        scope?: PodcastScope;
        style?: PodcastStyle;
        length?: PodcastLength;
        forceRefresh?: boolean;
      },
    ) => {
      if (!book || !studioHandle) return;
      const targetScope = overrides?.scope ?? scope;
      const targetStyle = overrides?.style ?? style;
      const targetLength = overrides?.length ?? length;
      const forceRefresh = Boolean(overrides?.forceRefresh);

      stopAudio(true);
      studioHandle.stop();
      unlockAudio();
      setScope(targetScope);
      setStyle(targetStyle);
      setLength(targetLength);
      setShowBuilder(false);
      setViewSavedList(false);
      setGenerating(true);
      setGenError(null);
      setAudioError(null);
      setBufferedTurns(0);
      setTurnIndex(0);
      setWordIndex(-1);

      try {
        let excerpt = "";
        let scopeLabel = chapterTitle || `Page ${activePage}`;

        if (targetScope === "highlights") {
          setGenStatus("Gathering your highlights, boxes & book notes…");
          if (!userId) {
            throw new Error("Sign in to build a podcast from your Highlights & Notes.");
          }
          const notes = await listBookNotes(userId, book.id);
          const sorted = [...notes].sort(
            (a, b) => (a.anchor?.page ?? 0) - (b.anchor?.page ?? 0),
          );
          const lines: string[] = [];
          for (const n of sorted) {
            const pg = n.anchor?.page ? `p.${n.anchor.page}` : "";
            const ch = n.anchor?.chapter_title ? `${n.anchor.chapter_title}` : "";
            const tag = [ch, pg, n.type].filter(Boolean).join(" · ");
            const q = (n.quote ?? "").trim();
            const b = (n.body ?? "").trim();
            if (!q && !b) continue;
            lines.push(
              `[${tag}] ${q ? `"${q}"` : ""}${q && b ? " — Reader note: " : ""}${b}`,
            );
          }
          excerpt = lines.join("\n\n").slice(0, 19500);
          scopeLabel = `My ${lines.length} Highlights & Notes`;
          if (excerpt.length < 60) {
            throw new Error(
              "You don't have enough highlights or notes in this book yet — highlight a few passages first, or choose Full Chapter / Whole Book!",
            );
          }
        } else {
          setGenStatus(
            targetScope === "whole_book"
              ? "Sampling chapters across the entire book…"
              : targetScope === "selected_chapters"
                ? "Reading your selected chapters…"
                : targetScope === "chapter"
                  ? "Reading the full current chapter…"
                  : `Reading pages around p.${activePage}…`,
          );
          const mat = await studioHandle.extractPodcastMaterial({
            scope: targetScope,
            anchorPage: activePage,
            selectedChapterIndices: selectedChapters,
          });
          excerpt = mat.excerpt;
          scopeLabel = mat.scopeLabel || scopeLabel;
        }

        if (!excerpt || excerpt.length < 60) {
          throw new Error("Could not extract enough readable text for this selection.");
        }

        setGenStatus(
          targetLength === "masterclass" || targetLength === "long"
            ? `${duoRef.current.hostA} & ${duoRef.current.hostB} are crafting a deep 2-act seminar…`
            : `${duoRef.current.hostA} & ${duoRef.current.hostB} are thinking deeply through your selection…`,
        );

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
            scope: targetScope,
            scopeLabel,
            length: targetLength,
            quality,
            customFocus: customFocus.trim(),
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
          episodeTitle: data.episodeTitle || `Thinking Deeply: ${scopeLabel}`,
          hook: data.hook || "",
          style: data.style ?? targetStyle,
          scope: data.scope ?? targetScope,
          scopeLabel: data.scopeLabel || scopeLabel,
          length: data.length ?? targetLength,
          quality: data.quality ?? quality,
          estimatedMinutes: data.estimatedMinutes ?? 8,
          takeaways: data.takeaways ?? [],
          turns: data.turns,
        };

        const rec: SavedPodcastRecord = {
          id: `pod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          bookId: book.id,
          createdAt: Date.now(),
          hostA: duoRef.current.hostA,
          hostB: duoRef.current.hostB,
          customFocus: customFocus.trim(),
          payload,
        };
        saveEpisodeToLocal(rec);
        setSavedEpisodes(loadSavedEpisodes(book.id));

        setEpisode(payload);
        episodeRef.current = payload;
        setGenerating(false);
        setGenStatus("");
        void startEpisodeWithRunway(payload);
      } catch (err) {
        setGenerating(false);
        setGenStatus("");
        setGenError(err instanceof Error ? err.message : "Could not generate episode");
      }
    },
    [
      activePage,
      book,
      chapterTitle,
      customFocus,
      idTokenGetter,
      length,
      quality,
      scope,
      selectedChapters,
      startEpisodeWithRunway,
      stopAudio,
      studioHandle,
      style,
      unlockAudio,
      userId,
    ],
  );

  const handleTogglePlay = useCallback(() => {
    const el = audioRef.current;
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      el?.pause();
      const sp = episodeRef.current?.turns[turnIdxRef.current]?.speaker ?? "A";
      onRuntimeChange({ playing: false, speakerRole: sp, wordPulse: 0 });
      return;
    }
    if (el && el.src && !isPodcastSilentUnlockSrc(el.src) && !el.ended && el.currentTime > 0) {
      playingRef.current = true;
      setPlaying(true);
      if ("preservesPitch" in el) el.preservesPitch = true;
      const sp = episodeRef.current?.turns[turnIdxRef.current]?.speaker ?? "A";
      onRuntimeChange({ playing: true, speakerRole: sp, wordPulse: performance.now() });
      void el.play().catch(() => void playTurn(turnIdxRef.current));
      return;
    }
    if (episodeRef.current) {
      void playTurn(turnIdxRef.current, episodeRef.current);
    }
  }, [onRuntimeChange, playTurn]);

  // Lock-screen & Bluetooth MediaSession controls while an AI Podcast episode is active
  useEffect(() => {
    if (!episode || typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: episode.episodeTitle || book?.title || "AI Chapter Podcast",
        artist: `${duoConfig.hostA} & ${duoConfig.hostB} · My Library Podcast`,
        album: book?.title || episode.scopeLabel || "Podcast",
        artwork: book?.cover_url
          ? [{ src: book.cover_url, sizes: "512x512", type: "image/jpeg" }]
          : [],
      });
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
      navigator.mediaSession.setActionHandler("play", () => {
        if (!playingRef.current) handleTogglePlay();
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        if (playingRef.current) handleTogglePlay();
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        if (turnIdxRef.current > 0) void playTurn(turnIdxRef.current - 1);
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        const ep = episodeRef.current;
        if (ep && turnIdxRef.current + 1 < ep.turns.length) {
          void playTurn(turnIdxRef.current + 1, ep);
        }
      });
    } catch {}
  }, [episode, book?.title, book?.cover_url, duoConfig.hostA, duoConfig.hostB, playing, handleTogglePlay, playTurn]);

  const handleSaveTurnQuote = useCallback(
    async (idx: number) => {
      const turn = episodeRef.current?.turns[idx];
      if (!turn || !book || !userId) return;
      const hostName = turn.speaker === "B" ? duoConfig.hostB : duoConfig.hostA;
      setSavedTurns((prev) => new Set(prev).add(idx));
      try {
        await createNote(userId, book.id, {
          type: "highlight",
          color: "#E8C766",
          quote: turn.text,
          body: `🎙️ AI Podcast (${hostName} · ${episodeRef.current?.scopeLabel ?? chapterTitle})`,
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

  const toggleJoinMic = useCallback(() => {
    if (joinListening) {
      try {
        joinRecogRef.current?.stop?.();
      } catch {}
      setJoinListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      onToast("Voice mic isn't supported in this browser — type your question!");
      return;
    }
    try {
      const rec = new SR();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setJoinInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setJoinListening(false);
      rec.onend = () => setJoinListening(false);
      joinRecogRef.current = rec;
      setJoinListening(true);
      rec.start();
    } catch {
      setJoinListening(false);
    }
  }, [joinListening, onToast]);

  const handleJumpIn = useCallback(async () => {
    const ep = episodeRef.current;
    const q = joinInput.trim();
    if (!ep || !q || joiningLive || !book) return;
    unlockAudio();
    stopAudio(false);
    setJoiningLive(true);
    setJoinInput("");
    setAudioError(null);

    try {
      const curIdx = Math.max(0, Math.min(ep.turns.length - 1, turnIdxRef.current));
      const recentTurns = ep.turns
        .slice(Math.max(0, curIdx - 4), curIdx + 1)
        .map((t) => ({ speaker: t.speaker, text: t.text }));
      const nextTurnHint = ep.turns[curIdx + 1]?.text ?? "";

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (idTokenGetter) {
        try {
          const tok = await idTokenGetter(false);
          if (tok) headers.Authorization = `Bearer ${tok}`;
        } catch {}
      }

      const res = await fetch("/api/ai/podcast-join", {
        method: "POST",
        headers,
        body: JSON.stringify({
          bookTitle: book.title,
          scopeLabel: ep.scopeLabel,
          hostAName: duoRef.current.hostA,
          hostBName: duoRef.current.hostB,
          listenerQuestion: q,
          recentTurns,
          nextTurnHint,
          takeaways: ep.takeaways,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        turns?: ChapterPodcastPayload["turns"];
        error?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.turns) || !data.turns.length) {
        throw new Error(data.error || "Could not connect live to the hosts");
      }

      const insertAt = curIdx + 1;
      const mergedTurns = [
        ...ep.turns.slice(0, insertAt),
        ...data.turns,
        ...ep.turns.slice(insertAt),
      ];
      const updated: ChapterPodcastPayload = { ...ep, turns: mergedTurns };
      setEpisode(updated);
      episodeRef.current = updated;

      // Persist updated episode with your live Q&A locally
      saveEpisodeToLocal({
        id: `pod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        bookId: book.id,
        createdAt: Date.now(),
        hostA: duoRef.current.hostA,
        hostB: duoRef.current.hostB,
        customFocus: customFocus.trim(),
        payload: updated,
      });
      setSavedEpisodes(loadSavedEpisodes(book.id));

      const epGen = ++episodeGenRef.current;
      startEpisodeBuffer(updated, epGen);
      setJoiningLive(false);
      onToast(`✋ ${duoRef.current.hostA} & ${duoRef.current.hostB} are answering you live!`);
      void playTurn(insertAt, updated);
    } catch (err) {
      setJoiningLive(false);
      onToast(err instanceof Error ? err.message : "Could not jump in right now");
    }
  }, [
    book,
    customFocus,
    idTokenGetter,
    joinInput,
    joiningLive,
    onToast,
    playTurn,
    startEpisodeBuffer,
    stopAudio,
    unlockAudio,
  ]);

  const toggleChapterSelection = (idx: number) => {
    setSelectedChapters((prev) =>
      prev.includes(idx)
        ? prev.length > 1
          ? prev.filter((x) => x !== idx)
          : prev
        : [...prev, idx].sort((a, b) => a - b),
    );
  };

  const curTurn = episode?.turns[turnIndex] ?? null;
  const activeSpeaker = curTurn?.speaker ?? "A";

  return (
    <div className="grid h-full max-h-full w-full max-w-5xl grid-cols-1 gap-3.5 md:grid-cols-12">
      <audio ref={audioRef} preload="auto" playsInline className="hidden" />

      {/* LEFT CARD: Either Studio Episode Builder OR Active On-Air Desk */}
      <div className="flex min-h-0 flex-col justify-between gap-2.5 overflow-y-auto rounded-2xl border border-white/14 bg-slate-950/78 p-4 backdrop-blur-xl md:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/40 bg-violet-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-200">
            <Radio size={10} className={playing ? "animate-pulse" : ""} />
            {showBuilder ? "Podcast Studio Builder" : "On Air · AI Podcast"}
          </span>
          <div className="flex items-center gap-1.5">
            {episode && (
              <button
                type="button"
                onClick={() => setShowBuilder((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full border border-indigo-400/35 bg-indigo-500/20 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/35"
              >
                <SlidersHorizontal size={10} />
                {showBuilder ? "Now Playing" : "Configure"}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                stopAudio();
                onExitPodcast();
              }}
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/8 px-2.5 py-0.5 text-[10px] font-semibold text-white/85 hover:bg-white/18"
            >
              <BookOpen size={10} />
              Book
            </button>
          </div>
        </div>

        {showBuilder ? (
          /* ================= STUDIO EPISODE BUILDER ================= */
          <div className="flex flex-1 flex-col justify-between gap-2.5">
            <div className="space-y-2.5">
              {/* 1. Scope Picker */}
              <div>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-white/55">
                  1. What Should {duoConfig.hostA} &amp; {duoConfig.hostB} Cover?
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {SCOPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setScope(opt.id)}
                      className={
                        "flex flex-col items-start rounded-xl border px-2.5 py-1.5 text-left transition-all " +
                        (scope === opt.id
                          ? "border-indigo-400/70 bg-indigo-500/25 text-white shadow-[0_0_16px_rgba(99,102,241,0.28)]"
                          : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10 hover:text-white")
                      }
                    >
                      <span className="text-[11px] font-bold">
                        {opt.emoji} {opt.label}
                      </span>
                      <span className="line-clamp-1 text-[9.5px] text-white/50">
                        {opt.desc}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Multi-Chapter Picker when "Pick Chapters" is chosen */}
                {scope === "selected_chapters" && (
                  <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto rounded-xl border border-white/12 bg-black/40 p-1.5">
                    {chapters.length === 0 ? (
                      <div className="px-2 py-1 text-[10px] text-white/50">
                        Loading book chapters…
                      </div>
                    ) : (
                      chapters.map((ch) => {
                        const checked = selectedChapters.includes(ch.index);
                        return (
                          <button
                            key={ch.index}
                            type="button"
                            onClick={() => toggleChapterSelection(ch.index)}
                            className={
                              "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] transition-colors " +
                              (checked
                                ? "bg-indigo-500/30 font-semibold text-white"
                                : "text-white/65 hover:bg-white/8")
                            }
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={
                                  "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border " +
                                  (checked
                                    ? "border-indigo-300 bg-indigo-500 text-white"
                                    : "border-white/25")
                                }
                              >
                                {checked && <Check size={9} strokeWidth={3} />}
                              </span>
                              <span className="truncate">{ch.title}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[9.5px] text-white/45">
                              p.{ch.startPage}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* 2. Conversation Style */}
              <div>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-white/55">
                  2. Conversation Style
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {STYLE_PILLS.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => setStyle(sp.id)}
                      className={
                        "rounded-xl border py-1.5 text-[10.5px] font-semibold transition-all " +
                        (style === sp.id
                          ? "border-violet-400/70 bg-violet-500/28 text-white"
                          : "border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10 hover:text-white")
                      }
                    >
                      {sp.emoji} {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Discussion Depth & AI Mind */}
              <div>
                <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-white/55">
                  <span className="inline-flex items-center gap-1">
                    <Clock size={10} /> 3. Depth &amp; AI Mind
                  </span>
                  <span className="font-mono text-[9.5px] font-normal text-emerald-300/90">
                    Est. AI: {estimatedCost} · Voices Free
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {LENGTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLength(opt.id)}
                      className={
                        "flex flex-col items-center rounded-xl border py-1.5 transition-all " +
                        (length === opt.id
                          ? "border-sky-400/70 bg-sky-500/25 text-white"
                          : "border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10 hover:text-white")
                      }
                    >
                      <span className="text-[10.5px] font-bold">{opt.label}</span>
                      <span className="text-[9.5px] text-white/55">{opt.mins}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-1 grid grid-cols-2 gap-1">
                  {QUALITY_OPTIONS.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setQuality(q.id)}
                      className={
                        "flex items-center justify-between rounded-lg border px-2.5 py-1 text-left transition-all " +
                        (quality === q.id
                          ? "border-violet-400/75 bg-violet-500/28 text-white"
                          : "border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10 hover:text-white")
                      }
                    >
                      <span className="text-[10px] font-bold">{q.label}</span>
                      <span className="text-[9px] text-white/50">{q.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Optional Custom Question / Angle */}
              <div>
                <input
                  type="text"
                  value={customFocus}
                  onChange={(e) => setCustomFocus(e.target.value)}
                  maxLength={240}
                  placeholder="Optional question or angle (e.g. challenge my assumptions…)"
                  className="w-full rounded-xl border border-white/12 bg-black/45 px-3 py-1.5 text-[11px] text-white placeholder:text-white/38 focus:border-indigo-400/70 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void generateEpisode({ forceRefresh: false })}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 py-2.5 text-xs font-bold text-white shadow-[0_8px_28px_rgba(99,102,241,0.4)] transition-transform hover:scale-[1.01] disabled:opacity-50"
            >
              {generating ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Sparkles size={14} />
              )}
              <span>
                {generating
                  ? "Thinking Deeply…"
                  : `Start ${(LENGTH_OPTIONS.find((x) => x.id === length)?.label ?? "Deep").replace(/^[^A-Za-z]+/, "")} Conversation`}
              </span>
            </button>
          </div>
        ) : (
          /* ================= ACTIVE ON-AIR DESK ================= */
          <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="rounded-full border border-white/12 bg-white/8 px-2 py-0.5 font-semibold text-white/80">
                  {episode?.scopeLabel || chapterTitle || `Page ${activePage}`}
                </span>
                {episode && (
                  <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 font-mono text-sky-200">
                    ~{episode.estimatedMinutes} min · {episode.turns.length} turns
                  </span>
                )}
              </div>

              <div>
                <h2 className="font-serif text-lg font-bold leading-snug text-white sm:text-xl">
                  {generating
                    ? "Preparing Your Studio Episode…"
                    : episode?.episodeTitle || chapterTitle || book?.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-white/60">
                  {generating
                    ? genStatus || `${duoConfig.hostA} & ${duoConfig.hostB} are preparing…`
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
                        {isTalking
                          ? loadingTurn
                            ? "Loading voice…"
                            : "🎙️ Speaking…"
                          : `Host ${role}`}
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
                  {episode.takeaways.slice(0, 4).map((t, i) => (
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
                  onClick={() => void generateEpisode({ forceRefresh: true })}
                  title="Generate a fresh angle with the same settings"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-white/8 text-white/80 hover:bg-white/18 disabled:opacity-40"
                >
                  <RefreshCw size={12} className={generating ? "animate-spin" : ""} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* RIGHT CARD: Live Transcript OR Saved Episodes Shelf */}
      <div className="flex min-h-0 flex-col rounded-2xl border border-white/14 bg-slate-950/78 p-4 backdrop-blur-xl md:col-span-7">
        <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white">
              {episode && !viewSavedList
                ? "Live Podcast Conversation"
                : savedEpisodes.length > 0
                  ? `Saved Episodes for This Book (${savedEpisodes.length})`
                  : "Your Personal Studio Desk"}
            </div>
            <div className="text-[10px] text-white/50">
              {episode && !viewSavedList
                ? "Tap any turn to replay · Tap ✨ to save an insight to Book Notes"
                : savedEpisodes.length > 0
                  ? "Tap any saved episode to replay instantly ($0 AI credits) — or build a new one on the left"
                  : "Pick a scope, style & duration on the left — Andrew & Ava will script and host it live"}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {episode && savedEpisodes.length > 0 && (
              <button
                type="button"
                onClick={() => setViewSavedList((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full border border-white/14 bg-white/8 px-2.5 py-0.5 text-[10px] font-semibold text-white/85 hover:bg-white/18"
              >
                <History size={10} />
                {viewSavedList ? "Transcript" : `Saved (${savedEpisodes.length})`}
              </button>
            )}
            {episode && !viewSavedList && (
              <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/75">
                Turn {turnIndex + 1} / {episode.turns.length}
              </span>
            )}
          </div>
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
                {genStatus || `Scripting ${duoConfig.hostA} & ${duoConfig.hostB}’s conversation…`}
              </div>
              <p className="max-w-xs text-xs text-white/55">
                Voices are 100% free neural audio and cache automatically so replaying later is instant.
              </p>
            </div>
          ) : genError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 py-10 text-center">
              <p className="max-w-sm text-xs text-rose-300">{genError}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBuilder(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20"
                >
                  <SlidersHorizontal size={12} /> Adjust Settings
                </button>
                <button
                  type="button"
                  onClick={() => void generateEpisode({ forceRefresh: true })}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-600"
                >
                  <RefreshCw size={12} /> Try Again
                </button>
              </div>
            </div>
          ) : episode && !viewSavedList ? (
            episode.turns.map((turn, idx) => {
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
                    {turn.listenerPrompt && (
                      <div className="mb-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1 text-[11px] text-emerald-200">
                        <span className="font-bold">✋ You jumped in:</span> “{turn.listenerPrompt}”
                      </div>
                    )}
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
                      {turn.kind === "live_reply" && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-200">
                          ✋ Live Q&amp;A
                        </span>
                      )}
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
          ) : savedEpisodes.length > 0 ? (
            savedEpisodes.map((rec) => (
              <div
                key={rec.id}
                onClick={() => launchSavedEpisode(rec)}
                className="group flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3 transition-all hover:border-indigo-400/50 hover:bg-indigo-500/12"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/25 px-2 py-0.5 font-semibold text-indigo-200">
                      <History size={9} /> {rec.payload.scopeLabel}
                    </span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/65">
                      ~{rec.payload.estimatedMinutes}m · {rec.payload.turns.length} turns
                    </span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300">
                      Saved · Free Replay
                    </span>
                  </div>
                  <div className="truncate text-sm font-bold text-white">
                    {rec.payload.episodeTitle}
                  </div>
                  <p className="line-clamp-1 text-xs text-white/55">
                    {rec.payload.hook}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/12 text-white group-hover:bg-indigo-500">
                    <Play size={12} fill="currentColor" className="ml-0.5" />
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSavedEpisode(rec.id);
                      setSavedEpisodes(loadSavedEpisodes(book?.id));
                    }}
                    title="Delete saved episode"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/50 hover:border-rose-400/40 hover:text-rose-300"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-indigo-400/35 bg-indigo-500/20 text-indigo-200">
                <Radio size={22} />
              </div>
              <div className="text-sm font-bold text-white">
                Build Your Custom Book Podcast
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-white/60">
                Choose <strong className="text-white/90">Whole Book</strong>,{" "}
                <strong className="text-white/90">This Chapter</strong>,{" "}
                <strong className="text-white/90">Pick Chapters</strong>, or{" "}
                <strong className="text-white/90">My Highlights</strong> on the left — set the
                duration from 2 to 13 minutes — and press{" "}
                <strong className="text-indigo-200">Generate Podcast</strong>.
              </p>
            </div>
          )}
        </div>

        {/* NotebookLM-Style LIVE "Jump In & Ask the Hosts" Bar */}
        {episode && !viewSavedList && !generating && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleJumpIn();
            }}
            className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-black/50 px-2.5 py-1.5"
          >
            <Hand size={13} className="shrink-0 text-emerald-300" />
            <input
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value)}
              disabled={joiningLive}
              maxLength={400}
              placeholder={
                joiningLive
                  ? `${duoConfig.hostA} & ${duoConfig.hostB} are listening to you…`
                  : `Jump in & ask ${duoConfig.hostA} & ${duoConfig.hostB} live…`
              }
              className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
            />
            <button
              type="button"
              onClick={toggleJoinMic}
              disabled={joiningLive}
              title={joinListening ? "Stop voice mic" : "Speak your question"}
              className={
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors " +
                (joinListening
                  ? "border-rose-400 bg-rose-500 text-white animate-pulse"
                  : "border-white/12 bg-white/8 text-white/75 hover:bg-white/16")
              }
            >
              {joinListening ? <MicOff size={12} /> : <Mic size={12} />}
            </button>
            <button
              type="submit"
              disabled={joiningLive || !joinInput.trim()}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              {joiningLive ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <Send size={11} />
              )}
              <span>{joiningLive ? "Live…" : "Jump In"}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
