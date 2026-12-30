"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Pin,
  PinOff,
  Play,
  Radio,
  RefreshCw,
  SkipBack,
  SkipForward,
  Sparkles,
} from "lucide-react";
import {
  AMBIENCE_DIRECTOR_EVENT,
  AMBIENCE_PRESETS,
  AMBIENCE_SYNC_EVENT,
  getStudioAmbienceEngine,
  loadAmbienceSettings,
  type AmbienceSettings,
  type ConcreteSoundscapeId,
  type DirectedSoundScore,
} from "@/lib/studio-ambience";
import {
  AmbienceControl,
  getLatestDirectedScore,
  toggleAmbiencePin,
  triggerAmbienceRescore,
} from "./AmbienceControl";
import { DuoControl } from "./DuoControl";
import {
  ChapterPodcastStage,
  type PodcastRuntimeUpdate,
} from "./ChapterPodcastStage";
import type { PodcastStyle } from "@/app/api/ai/chapter-podcast/route";
import { createNote, emptyAnchor } from "@/lib/notes";
import { DEFAULT_DUO_CONFIG, resolveDuoSpeaker } from "@/lib/studio-duo";
import { STUDIO_SPEEDS, STUDIO_VOICES } from "@/lib/studio-voices";
import type { Book } from "@/lib/types";
import type { StudioNarrationState, StudioNeuralHandle } from "./StudioNeuralPlayer";

type ImmersiveStyle = "aura" | "cinema" | "vinyl" | "split" | "zen";
type CaptionMode = "flowing" | "single" | "hidden";

const STYLE_KEY = "ml.immersive.style.v1";
const CAPTION_KEY = "ml.immersive.caption.v1";

const STYLES: Array<{ id: ImmersiveStyle; label: string; emoji: string; title: string }> = [
  { id: "aura", label: "Aura", emoji: "✨", title: "Aura Orb & Floating Lyrics" },
  { id: "cinema", label: "Cinema", emoji: "🎬", title: "Cinema OLED Waveform & Subtitles" },
  { id: "vinyl", label: "Vinyl", emoji: "💿", title: "Studio Vinyl & Radial Halo" },
  { id: "split", label: "Split", emoji: "📑", title: "Split Wave + Clickable Transcript" },
  { id: "zen", label: "Zen", emoji: "🌌", title: "Zen Pure OLED Eyes-Rest" },
];

const CAT_PALETTES: Record<
  string,
  { primary: string; secondary: string; accent: string; glow: string }
> = {
  cinema: { primary: "#f97316", secondary: "#ef4444", accent: "#fbbf24", glow: "rgba(249,115,22,0.85)" },
  lively: { primary: "#fbbf24", secondary: "#f472b6", accent: "#38bdf8", glow: "rgba(251,191,36,0.85)" },
  scene: { primary: "#ec4899", secondary: "#8b5cf6", accent: "#f43f5e", glow: "rgba(236,72,153,0.85)" },
  keys: { primary: "#818cf8", secondary: "#38bdf8", accent: "#c084fc", glow: "rgba(129,140,248,0.85)" },
  worship: { primary: "#6366f1", secondary: "#38bdf8", accent: "#a78bfa", glow: "rgba(99,102,241,0.85)" },
  chill: { primary: "#34d399", secondary: "#2dd4bf", accent: "#60a5fa", glow: "rgba(52,211,153,0.85)" },
  acoustic: { primary: "#f59e0b", secondary: "#fb923c", accent: "#fde047", glow: "rgba(245,158,11,0.85)" },
  nature: { primary: "#2dd4bf", secondary: "#38bdf8", accent: "#34d399", glow: "rgba(45,212,191,0.85)" },
  default: { primary: "#818cf8", secondary: "#38bdf8", accent: "#c084fc", glow: "rgba(129,140,248,0.85)" },
};

function bookInitials(title: string): string {
  const words = title.replace(/[^A-Za-z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "BK";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function formatBuffered(sec: number): string {
  if (sec < 5) return "";
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s buffered`;
  }
  return `${sec}s buffered`;
}

export function ImmersiveListeningModal({
  open,
  onClose,
  book,
  userId,
  chapterTitle,
  studioState,
  studioHandle,
  idTokenGetter,
  playing,
  initialPodcastStyle = null,
  onPodcastConsumed,
  onPodcastPlayingChange,
  onTogglePlay,
  onStepSentence,
  onOpenSleep,
}: {
  open: boolean;
  onClose: () => void;
  book: Book | null;
  userId: string | null;
  chapterTitle: string;
  studioState: StudioNarrationState | null;
  studioHandle: StudioNeuralHandle | null;
  idTokenGetter?: (forceRefresh?: boolean) => Promise<string | null>;
  playing: boolean;
  initialPodcastStyle?: PodcastStyle | null;
  onPodcastConsumed?: () => void;
  onPodcastPlayingChange?: (playing: boolean) => void;
  onTogglePlay: () => void;
  onStepSentence: (dir: 1 | -1) => void;
  onOpenSleep: () => void;
}) {
  const [style, setStyle] = useState<ImmersiveStyle>(() => {
    if (typeof window === "undefined") return "aura";
    const saved = window.localStorage.getItem(STYLE_KEY) as ImmersiveStyle | null;
    return saved && STYLES.some((s) => s.id === saved) ? saved : "aura";
  });
  const [captionMode, setCaptionMode] = useState<CaptionMode>(() => {
    if (typeof window === "undefined") return "flowing";
    const saved = window.localStorage.getItem(CAPTION_KEY) as CaptionMode | null;
    return saved === "flowing" || saved === "single" || saved === "hidden" ? saved : "flowing";
  });
  const [ambSettings, setAmbSettings] = useState<AmbienceSettings>(() => loadAmbienceSettings());
  const [director, setDirector] = useState<DirectedSoundScore | null>(() => getLatestDirectedScore());
  const [pageSentences, setPageSentences] = useState<Array<{ index: number; text: string }>>([]);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(() => new Set());
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const [podcastStyle, setPodcastStyle] = useState<PodcastStyle | null>(null);
  const [podcastRuntime, setPodcastRuntime] = useState<PodcastRuntimeUpdate>({
    playing: false,
    speakerRole: "A",
    wordPulse: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const vinylRef = useRef<HTMLDivElement | null>(null);
  const eqBarsRef = useRef<HTMLDivElement | null>(null);
  const activeRowRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastWordPulseRef = useRef<number>(0);
  const speechEnergyRef = useRef<number>(0.25);
  const musicEnergyRef = useRef<number>(0.2);

  const activePage = studioState?.page ?? 1;
  const activeSentIdx = studioState?.sentenceIndex ?? 0;
  const activeWordIdx = studioState?.wordIndex ?? -1;
  const totalPages = book?.page_count ?? Math.max(1, activePage);
  const progressPct = Math.max(1, Math.min(100, Math.round((activePage / Math.max(1, totalPages)) * 100)));

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2200);
  }, []);

  // Enter AI Chapter Podcast immediately when launched from Voice Dock Duo menu
  useEffect(() => {
    if (open && initialPodcastStyle) {
      setPodcastStyle(initialPodcastStyle);
      onPodcastConsumed?.();
    }
    if (!open && podcastStyle) {
      setPodcastStyle(null);
      setPodcastRuntime({ playing: false, speakerRole: "A", wordPulse: 0 });
      onPodcastPlayingChange?.(false);
    }
  }, [open, initialPodcastStyle, onPodcastConsumed, onPodcastPlayingChange, podcastStyle]);

  const handlePodcastRuntimeChange = useCallback(
    (rt: PodcastRuntimeUpdate) => {
      setPodcastRuntime(rt);
      if (rt.wordPulse > 0) {
        lastWordPulseRef.current = rt.wordPulse;
      }
      onPodcastPlayingChange?.(rt.playing);
    },
    [onPodcastPlayingChange],
  );

  // Pulse visual energy on every spoken word tick
  useEffect(() => {
    if (open && playing) {
      lastWordPulseRef.current = performance.now();
    }
  }, [open, playing, activePage, activeSentIdx, activeWordIdx]);

  // Sync ambience settings & AI director broadcasts
  useEffect(() => {
    if (!open) return;
    setAmbSettings(loadAmbienceSettings());
    const latest = getLatestDirectedScore();
    if (latest) setDirector(latest);
    const onSync = () => setAmbSettings(loadAmbienceSettings());
    const onDir = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as DirectedSoundScore | null;
      if (detail?.id) setDirector(detail);
    };
    const onFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      getStudioAmbienceEngine().ensureContext();
    };
    window.addEventListener(AMBIENCE_SYNC_EVENT, onSync);
    window.addEventListener(AMBIENCE_DIRECTOR_EVENT, onDir);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener(AMBIENCE_SYNC_EVENT, onSync);
      window.removeEventListener(AMBIENCE_DIRECTOR_EVENT, onDir);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [open]);

  // Fetch full page sentences for synced Lyrics & clickable Split transcript
  useEffect(() => {
    if (!open || !studioHandle || activePage < 1) return;
    let cancelled = false;
    void studioHandle.getPageSentences(activePage).then((list) => {
      if (!cancelled) setPageSentences(list);
    });
    return () => {
      cancelled = true;
    };
  }, [open, studioHandle, activePage]);

  // Keep active sentence scrolled cleanly in Split Studio view
  useEffect(() => {
    if (open && style === "split" && activeRowRef.current) {
      activeRowRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [open, style, activeSentIdx, activePage]);

  const isPinned = Boolean(ambSettings.pinned && ambSettings.pinnedPreset);
  const activeSoundId: ConcreteSoundscapeId | null = useMemo(() => {
    if (isPinned && ambSettings.pinnedPreset) return ambSettings.pinnedPreset;
    if (ambSettings.preset === "auto") return director?.id ?? "grand_keys";
    if (ambSettings.preset !== "off" && ambSettings.preset !== "custom") return ambSettings.preset;
    return null;
  }, [isPinned, ambSettings.pinnedPreset, ambSettings.preset, director?.id]);

  const soundMeta = useMemo(() => {
    if (ambSettings.preset === "off") return { short: "Off", emoji: "🔇", cat: "default" };
    if (ambSettings.preset === "custom") return { short: "Custom MP3", emoji: "🎵", cat: "keys" };
    const found = AMBIENCE_PRESETS.find((p) => p.id === activeSoundId);
    return found ? { short: found.short, emoji: found.emoji, cat: found.cat } : { short: "Ambience", emoji: "🎵", cat: "default" };
  }, [ambSettings.preset, activeSoundId]);

  const duoConfig = studioState?.duoConfig ?? DEFAULT_DUO_CONFIG;
  const effectivePlaying = podcastStyle ? podcastRuntime.playing : playing;
  const activeRole: "A" | "B" = podcastStyle
    ? podcastRuntime.speakerRole
    : (studioState?.activeSpeakerRole ?? "A");

  const palette = useMemo(() => {
    if (podcastStyle || duoConfig.enabled) {
      return activeRole === "B"
        ? { primary: "#f59e0b", secondary: "#f43f5e", accent: "#fde047", glow: "rgba(245,158,11,0.85)" }
        : { primary: "#38bdf8", secondary: "#818cf8", accent: "#c084fc", glow: "rgba(56,189,248,0.85)" };
    }
    return CAT_PALETTES[soundMeta.cat] ?? CAT_PALETTES.default;
  }, [podcastStyle, duoConfig.enabled, activeRole, soundMeta.cat]);

  const chooseStyle = useCallback((next: ImmersiveStyle) => {
    setStyle(next);
    try {
      window.localStorage.setItem(STYLE_KEY, next);
    } catch {}
  }, []);

  const cycleCaption = useCallback(() => {
    setCaptionMode((prev) => {
      const next: CaptionMode = prev === "flowing" ? "single" : prev === "single" ? "hidden" : "flowing";
      try {
        window.localStorage.setItem(CAPTION_KEY, next);
      } catch {}
      showToast(
        next === "flowing"
          ? "💬 Synced Lyrics"
          : next === "single"
            ? "💬 Single Subtitle"
            : "💬 Pure Visual Mode",
      );
      return next;
    });
  }, [showToast]);

  const handleTogglePin = useCallback(() => {
    const next = toggleAmbiencePin(activeSoundId);
    setAmbSettings(next);
    if (next.pinned) {
      showToast(`📌 Pinned ${soundMeta.short} — AI held until released`);
    } else {
      showToast("✨ Pin released — AI Sound Director resumed");
    }
  }, [activeSoundId, soundMeta.short, showToast]);

  const handleSaveQuote = useCallback(
    async (sentIdx: number) => {
      const text =
        pageSentences[sentIdx]?.text ||
        (sentIdx === activeSentIdx ? studioState?.sentenceText : "") ||
        "";
      if (!text.trim() || !book || !userId) {
        showToast("No active passage to save yet");
        return;
      }
      const key = `${activePage}:${sentIdx}`;
      setSavedKeys((prev) => new Set(prev).add(key));
      try {
        await createNote(userId, book.id, {
          type: "highlight",
          color: "#E8C766",
          quote: text.trim(),
          body: "",
          anchor: {
            ...emptyAnchor("pdf"),
            page: activePage,
            chapter_title: chapterTitle || null,
          },
        });
        showToast("✨ Quote saved to Notes & Highlights");
      } catch {
        showToast("Could not save quote right now");
      }
    },
    [pageSentences, activeSentIdx, studioState?.sentenceText, book, userId, activePage, chapterTitle, showToast],
  );

  const handleToggleFullscreen = useCallback(() => {
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        void document.exitFullscreen?.().catch(() => {});
      }
    } catch {}
  }, []);

  const handleCycleSpeed = useCallback(() => {
    if (!studioHandle || !studioState) return;
    const idx = (STUDIO_SPEEDS as readonly number[]).indexOf(studioState.speed);
    const next = STUDIO_SPEEDS[(idx + 1) % STUDIO_SPEEDS.length] ?? 1.0;
    studioHandle.setSpeed(next);
    showToast(`⚡ Voice speed: ${next}×`);
  }, [studioHandle, studioState, showToast]);

  // Keyboard shortcuts while Immersive Mode is open
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (sleepModalOpen) {
          setSleepModalOpen(false);
          return;
        }
        onClose();
      } else if (e.key === " ") {
        e.preventDefault();
        onTogglePlay();
      } else if (e.key === "[" || e.key === "ArrowLeft") {
        e.preventDefault();
        onStepSentence(-1);
      } else if (e.key === "]" || e.key === "ArrowRight") {
        e.preventDefault();
        onStepSentence(1);
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        cycleCaption();
      } else if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        handleTogglePin();
      } else if (e.key.toLowerCase() === "q") {
        e.preventDefault();
        void handleSaveQuote(activeSentIdx);
      } else if (["1", "2", "3", "4", "5"].includes(e.key)) {
        const st = STYLES[Number(e.key) - 1];
        if (st) chooseStyle(st.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, sleepModalOpen, onClose, onTogglePlay, onStepSentence, cycleCaption, handleTogglePin, handleSaveQuote, activeSentIdx, chooseStyle]);

  // 60fps Audio-Reactive Canvas Renderer
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const particles = Array.from({ length: 44 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.7 + Math.random() * 1.9,
      vx: (Math.random() - 0.5) * 0.00024,
      vy: -0.0001 - Math.random() * 0.00034,
      a: 0.16 + Math.random() * 0.45,
    }));

    const resize = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(r.width * dpr));
      canvas.height = Math.max(1, Math.floor(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    const draw = (now: number) => {
      const r = host.getBoundingClientRect();
      const W = r.width;
      const H = r.height;
      const t = now * 0.001;
      const eng = getStudioAmbienceEngine();
      const ambLevel = eng.getAudioLevel();
      const sinceWord = (now - lastWordPulseRef.current) * 0.001;
      const wordBurst = effectivePlaying ? Math.exp(-sinceWord * 4.2) * 0.55 : 0;
      const cadence = effectivePlaying
        ? Math.max(0, Math.sin(t * 7.2) * 0.35 + Math.sin(t * 12.6) * 0.25 + Math.cos(t * 3.4) * 0.2)
        : 0;
      const targetSpeech = effectivePlaying
        ? Math.min(1, 0.22 + cadence * 0.52 + wordBurst + ambLevel * 0.35)
        : Math.max(0.06, ambLevel * 0.5);
      const targetMusic = Math.min(
        1,
        Math.max(0.08, ambLevel * 1.15 + (effectivePlaying ? 0.18 + 0.1 * Math.sin(t * 1.1) : 0.04)),
      );
      speechEnergyRef.current += (targetSpeech - speechEnergyRef.current) * 0.18;
      musicEnergyRef.current += (targetMusic - musicEnergyRef.current) * 0.12;
      const E = speechEnergyRef.current;
      const M = musicEnergyRef.current;

      ctx.fillStyle = style === "cinema" || style === "zen" ? "#000000" : style === "vinyl" ? "#0b0908" : "#060914";
      ctx.fillRect(0, 0, W, H);

      if (style === "split") {
        if (eqBarsRef.current) {
          const fft = eng.getFrequencyBars(28);
          const children = eqBarsRef.current.children;
          for (let i = 0; i < children.length; i++) {
            const synth = Math.abs(Math.sin(t * 4.4 + i * 0.42)) * 0.55 + Math.abs(Math.cos(t * 2.5 - i * 0.26)) * 0.45;
            const v = Math.min(1, (fft[i] ?? 0) * 0.72 + synth * E * 0.78);
            (children[i] as HTMLElement).style.height = `${Math.max(10, Math.round(v * 94))}%`;
          }
        }
        ctx.beginPath();
        for (let x = 0; x <= W; x += 6) {
          const y = H * 0.86 + Math.sin(x * 0.008 + t * 1.4) * (16 + E * 28);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = palette.primary;
        ctx.globalAlpha = 0.16;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (style === "aura") {
        const cx = W * 0.5;
        const cy = captionMode === "hidden" ? H * 0.46 : H * 0.34;
        const baseR = Math.min(W, H) * (captionMode === "hidden" ? 0.18 : 0.135);

        const grad = ctx.createRadialGradient(cx, cy, baseR * 0.15, cx, cy, baseR * (2.3 + E * 0.65));
        grad.addColorStop(0, palette.primary + "66");
        grad.addColorStop(0.5, palette.secondary + "24");
        grad.addColorStop(1, "transparent");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * 2.6, 0, Math.PI * 2);
        ctx.fill();

        for (let ring = 0; ring < 3; ring++) {
          ctx.beginPath();
          const steps = 100;
          const rScale = 1 + ring * 0.19 + E * (0.17 + ring * 0.06);
          for (let i = 0; i <= steps; i++) {
            const ang = (i / steps) * Math.PI * 2;
            const wobble =
              Math.sin(ang * 3 + t * (1.8 + ring * 0.5)) * (7 + E * 19) +
              Math.cos(ang * 5 - t * (2.2 + ring * 0.4)) * (4 + M * 12);
            const rad = baseR * rScale + wobble;
            const x = cx + Math.cos(ang) * rad;
            const y = cy + Math.sin(ang) * rad;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = ring === 0 ? palette.primary : ring === 1 ? palette.secondary : palette.accent;
          ctx.globalAlpha = ring === 0 ? 0.85 : ring === 1 ? 0.5 : 0.32;
          ctx.lineWidth = ring === 0 ? 2.5 : 1.5;
          ctx.stroke();
          if (ring === 0) {
            ctx.fillStyle = palette.primary + "22";
            ctx.fill();
          }
        }
        ctx.globalAlpha = 1;

        const core = ctx.createRadialGradient(cx - baseR * 0.2, cy - baseR * 0.2, 4, cx, cy, baseR * (0.86 + E * 0.15));
        core.addColorStop(0, "#ffffffcc");
        core.addColorStop(0.38, palette.primary + "cc");
        core.addColorStop(0.85, palette.secondary + "44");
        core.addColorStop(1, "transparent");
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * (0.9 + E * 0.16), 0, Math.PI * 2);
        ctx.fill();
      } else if (style === "cinema") {
        const cy = H * 0.48;
        particles.forEach((p) => {
          p.x = (p.x + p.vx + 1) % 1;
          p.y = (p.y + p.vy * (0.6 + E) + 1) % 1;
          ctx.fillStyle = "#ffffff";
          ctx.globalAlpha = p.a * (0.3 + E * 0.5);
          ctx.beginPath();
          ctx.arc(p.x * W, p.y * H, p.r, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.globalAlpha = 1;

        const cols = [palette.primary, palette.secondary, palette.accent, "#ffffff", palette.primary];
        for (let layer = 0; layer < 5; layer++) {
          ctx.beginPath();
          const amp = (20 + layer * 10) * (0.3 + E * 1.2);
          const freq = 0.008 + layer * 0.003;
          const spd = (1.5 + layer * 0.45) * (layer % 2 === 0 ? 1 : -1);
          for (let x = 0; x <= W; x += 4) {
            const env = Math.sin((x / W) * Math.PI);
            const y =
              cy +
              (Math.sin(x * freq + t * spd) * amp + Math.sin(x * freq * 2.1 - t * spd * 1.4) * amp * 0.42) * env * env;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = cols[layer];
          ctx.globalAlpha = layer === 3 ? 0.72 : 0.42 - layer * 0.04;
          ctx.lineWidth = layer === 3 ? 2.2 : 2.6;
          ctx.shadowColor = cols[layer];
          ctx.shadowBlur = layer === 3 ? 14 : 20;
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      } else if (style === "vinyl") {
        let cx = W * 0.3;
        let cy = H * 0.48;
        let radius = 110;
        if (vinylRef.current) {
          const dr = vinylRef.current.getBoundingClientRect();
          cx = dr.left - r.left + dr.width / 2;
          cy = dr.top - r.top + dr.height / 2;
          radius = dr.width / 2;
        }
        const wg = ctx.createRadialGradient(cx, cy, radius * 0.45, cx, cy, radius * 2.1);
        wg.addColorStop(0, palette.primary + "38");
        wg.addColorStop(0.6, "#f59e0b18");
        wg.addColorStop(1, "transparent");
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 2.1, 0, Math.PI * 2);
        ctx.fill();

        const fft = eng.getFrequencyBars(36);
        const bars = 72;
        for (let i = 0; i < bars; i++) {
          const ang = (i / bars) * Math.PI * 2 + t * 0.25;
          const pulse = Math.abs(Math.sin(i * 0.55 + t * 5.2)) * 0.6 + Math.abs(Math.cos(i * 0.9 - t * 3.1)) * 0.4;
          const len = 5 + (pulse * E * 0.8 + (fft[i % 36] ?? 0) * 0.75) * 28;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * (radius + 6), cy + Math.sin(ang) * (radius + 6));
          ctx.lineTo(cx + Math.cos(ang) * (radius + 6 + len), cy + Math.sin(ang) * (radius + 6 + len));
          ctx.strokeStyle = i % 2 === 0 ? palette.primary : "#fbbf24";
          ctx.globalAlpha = 0.35 + pulse * 0.55;
          ctx.lineWidth = 2.4;
          ctx.lineCap = "round";
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else {
        // Zen OLED Silk Horizon
        const cy = H * 0.44;
        for (let s = 0; s < 2; s++) {
          ctx.beginPath();
          for (let x = 0; x <= W; x += 4) {
            const env = Math.pow(Math.sin((x / W) * Math.PI), 1.7);
            const y =
              cy +
              Math.sin(x * (0.009 + s * 0.004) + t * (1.2 + s * 0.5)) * (16 + E * 36) * env +
              Math.cos(x * 0.017 - t * 1.9) * (6 + M * 15) * env;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = s === 0 ? "#ffffff" : palette.primary;
          ctx.globalAlpha = s === 0 ? 0.78 : 0.36;
          ctx.lineWidth = s === 0 ? 1.8 : 4.4;
          ctx.shadowColor = palette.primary;
          ctx.shadowBlur = s === 0 ? 14 : 28;
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [open, style, captionMode, effectivePlaying, palette]);

  if (!open) return null;

  const activeText =
    studioState?.sentenceText ||
    pageSentences[activeSentIdx]?.text ||
    "Press Play to start listening…";
  const prevText =
    activeSentIdx > 0 && pageSentences[activeSentIdx - 1]
      ? pageSentences[activeSentIdx - 1].text
      : chapterTitle;
  const nextText = pageSentences[activeSentIdx + 1]?.text ?? "";
  const activeVoiceId = duoConfig.enabled
    ? (studioState?.activeSpeakerVoice || (activeRole === "B" ? duoConfig.hostB : duoConfig.hostA))
    : (studioState?.voiceId ?? "Ava");
  const voiceInfo = STUDIO_VOICES.find((v) => v.id === activeVoiceId);
  const voiceShort = voiceInfo?.short ?? activeVoiceId ?? "Neural Voice";
  const bufferedLabel = formatBuffered(studioState?.bufferedAheadSec ?? 0);

  const renderKaraokeText = (text: string) => {
    const words = text.trim().split(/\s+/).filter(Boolean);
    return words.map((w, idx) => {
      const cls =
        activeWordIdx < 0
          ? "text-white/95"
          : idx < activeWordIdx
            ? "text-white/95"
            : idx === activeWordIdx
              ? "rounded-md bg-white/15 px-1.5 py-0.5 text-white shadow-[0_0_18px_rgba(129,140,248,0.65)]"
              : "text-white/40";
      return (
        <span key={idx} className={`transition-colors duration-150 ${cls}`}>
          {w}{" "}
        </span>
      );
    });
  };

  const capLabel = captionMode === "flowing" ? "Lyrics" : captionMode === "single" ? "Subtitle" : "Visual";

  return (
    <div
      ref={hostRef}
      role="dialog"
      aria-label="Immersive Listening Mode"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#050814] text-white select-none"
    >
      {/* 60fps Audio-Reactive Canvas */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {/* Breathing Mood Aura Blobs */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-700"
        style={{ opacity: style === "cinema" || style === "zen" ? 0.14 : 0.9 }}
      >
        <div
          className="absolute -left-24 -top-24 h-[460px] w-[460px] rounded-full opacity-35 blur-[120px]"
          style={{ background: `radial-gradient(circle, ${palette.primary}, transparent 68%)` }}
        />
        <div
          className="absolute -bottom-24 -right-20 h-[480px] w-[480px] rounded-full opacity-30 blur-[120px]"
          style={{ background: `radial-gradient(circle, ${palette.secondary}, transparent 68%)` }}
        />
      </div>

      {/* Floating Toast */}
      {toastMsg && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-40 -translate-x-1/2 rounded-full border border-white/15 bg-slate-900/85 px-4 py-2 text-xs font-semibold text-white shadow-2xl backdrop-blur-md">
          {toastMsg}
        </div>
      )}

      {/* Top Bar — Clean 2-row layout on phones, single sleek bar on desktop */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-3.5 pt-3.5 sm:px-6 sm:pt-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:max-w-xs sm:flex-initial">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold text-white shadow-lg"
            style={{ background: `linear-gradient(135deg, ${palette.primary}, ${palette.secondary})` }}
          >
            {bookInitials(book?.title ?? "Book")}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-white sm:text-sm">
              {book?.title ?? "Immersive Listening"}
            </div>
            <div className="truncate text-[11px] text-white/55">
              {chapterTitle ? `${chapterTitle} · ` : ""}Page {activePage} of {totalPages}
            </div>
          </div>
        </div>

        {/* 5-Style Switcher Pills + NotebookLM Podcast Toggle */}
        <nav
          aria-label="Immersive visual styles"
          className="order-3 flex w-full justify-center sm:order-none sm:w-auto"
        >
          <div className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-slate-900/60 p-1 backdrop-blur-xl">
            {STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  if (podcastStyle) {
                    setPodcastStyle(null);
                    onPodcastPlayingChange?.(false);
                  }
                  chooseStyle(st.id);
                }}
                title={st.title}
                className={
                  "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-all " +
                  (!podcastStyle && style === st.id
                    ? "bg-white/18 text-white shadow-sm"
                    : "text-white/60 hover:bg-white/10 hover:text-white")
                }
              >
                <span>{st.emoji}</span>
                <span className="hidden sm:inline">{st.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                if (podcastStyle) {
                  setPodcastStyle(null);
                  onPodcastPlayingChange?.(false);
                } else {
                  setPodcastStyle("deep_dive");
                }
              }}
              title="AI Chapter Podcast — Two co-hosts discuss this chapter (NotebookLM-style)"
              className={
                "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-all " +
                (podcastStyle
                  ? "bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-sm"
                  : "text-violet-300 hover:bg-violet-500/20 hover:text-white")
              }
            >
              <Radio size={11} />
              <span>Podcast</span>
            </button>
          </div>
        </nav>

        {/* Right Top Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={cycleCaption}
            title="Cycle Lyrics / Subtitle / Pure Visual (C)"
            className="inline-flex h-8 items-center gap-1 rounded-full border border-white/12 bg-white/8 px-2.5 text-xs font-semibold text-white/90 hover:bg-white/16 sm:px-3"
          >
            <span>💬</span>
            <span className="hidden xs:inline sm:inline">{capLabel}</span>
          </button>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title="Toggle Fullscreen"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/8 text-white/90 hover:bg-white/16"
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Return to Book PDF (Esc)"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-indigo-400/45 bg-indigo-500/25 px-2.5 text-xs font-semibold text-white hover:bg-indigo-500/40 sm:px-3"
          >
            <BookOpen size={13} />
            <span>Book</span>
          </button>
        </div>
      </header>

      {/* Main Center Stage per Active Style (or NotebookLM AI Chapter Podcast) */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-4 py-2.5 sm:px-8">
        {podcastStyle ? (
          <ChapterPodcastStage
            book={book}
            userId={userId}
            chapterTitle={chapterTitle}
            activePage={activePage}
            duoConfig={duoConfig}
            speed={studioState?.speed ?? 1.0}
            studioHandle={studioHandle}
            idTokenGetter={idTokenGetter}
            initialStyle={podcastStyle}
            onExitPodcast={() => {
              setPodcastStyle(null);
              onPodcastPlayingChange?.(false);
            }}
            onRuntimeChange={handlePodcastRuntimeChange}
            onToast={showToast}
          />
        ) : null}

        {!podcastStyle && style === "aura" && (
          <div className="flex w-full max-w-3xl flex-col items-center text-center">
            <div className={`flex flex-col items-center justify-end gap-1.5 pb-3 ${captionMode === "hidden" ? "h-72" : "h-44 sm:h-52"}`}>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <span
                  className={
                    "rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] backdrop-blur-md " +
                    (duoConfig.enabled
                      ? activeRole === "B"
                        ? "border-amber-400/45 bg-amber-500/20 text-amber-100"
                        : "border-sky-400/45 bg-sky-500/20 text-sky-100"
                      : "border-white/12 bg-black/30 text-white/70")
                  }
                >
                  {duoConfig.enabled ? `🎙️ ${voiceShort} · Host ${activeRole}` : voiceShort} ·{" "}
                  {studioState?.loading ? "Buffering…" : playing ? "Speaking" : "Paused"}
                </span>
                {bufferedLabel && (
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-200 backdrop-blur-md">
                    {bufferedLabel}
                  </span>
                )}
              </div>
              {ambSettings.preset === "auto" && (director?.scoring || director?.sceneAnalysis) && (
                <span className="max-w-md truncate text-[11px] text-white/55">
                  {director.scoring
                    ? `✨ AI Director reading page ${activePage}…`
                    : `${director.source === "ai" ? "✨ AI Live" : "🎵"} · ${director.sceneAnalysis}`}
                </span>
              )}
            </div>
            {captionMode !== "hidden" && (
              <div className="w-full space-y-3">
                {captionMode === "flowing" ? (
                  <>
                    <button
                      type="button"
                      disabled={!prevText || activeSentIdx <= 0}
                      onClick={() => onStepSentence(-1)}
                      className="block w-full truncate text-sm font-medium text-white/30 transition-colors hover:text-white/70 disabled:cursor-default sm:text-base"
                    >
                      {prevText}
                    </button>
                    <div className="text-xl font-semibold leading-snug tracking-tight text-white sm:text-3xl">
                      {renderKaraokeText(activeText)}
                    </div>
                    <button
                      type="button"
                      disabled={!nextText}
                      onClick={() => onStepSentence(1)}
                      className="block w-full truncate text-sm font-medium text-white/30 transition-colors hover:text-white/70 disabled:cursor-default sm:text-base"
                    >
                      {nextText}
                    </button>
                  </>
                ) : (
                  <div className="rounded-2xl border border-white/12 bg-slate-950/65 px-5 py-4 text-lg font-medium leading-relaxed backdrop-blur-md sm:text-2xl">
                    {renderKaraokeText(activeText)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!podcastStyle && style === "cinema" && (
          <div className="flex h-full w-full max-w-3xl flex-col items-center justify-between py-2 text-center">
            <div>
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-white/45">
                <span>Cinema OLED · Page {activePage}</span>
                {duoConfig.enabled && (
                  <span className={activeRole === "B" ? "text-amber-300" : "text-sky-300"}>
                    · 🎙️ {voiceShort}
                  </span>
                )}
                {bufferedLabel && (
                  <span className="font-mono text-[10px] tracking-normal text-emerald-300/80">
                    · {bufferedLabel}
                  </span>
                )}
              </div>
              <div className="mt-1 font-serif text-2xl text-white sm:text-3xl">
                {chapterTitle || book?.title}
              </div>
              {(director?.scoring || director?.sceneAnalysis || director?.reason) && (
                <div className="mx-auto mt-1.5 max-w-xl text-xs italic text-white/55">
                  {isPinned
                    ? `📌 Pinned on ${soundMeta.short}`
                    : director?.scoring
                      ? `✨ AI Sound Director analyzing page ${activePage}…`
                      : `${director?.source === "ai" ? "✨ AI Live: " : ""}${director?.sceneAnalysis || director?.reason}`}
                </div>
              )}
            </div>
            <div className="flex-1" />
            {captionMode !== "hidden" && (
              <div className="w-full rounded-2xl border border-white/10 bg-black/75 px-5 py-4 backdrop-blur-md">
                <div className="text-base font-medium leading-relaxed text-white sm:text-xl">
                  {renderKaraokeText(activeText)}
                </div>
                {captionMode === "flowing" && nextText && (
                  <button
                    type="button"
                    onClick={() => onStepSentence(1)}
                    className="mt-2 block w-full truncate text-xs text-white/38 hover:text-white/70"
                  >
                    {nextText}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!podcastStyle && style === "vinyl" && (
          <div className="flex w-full max-w-4xl flex-col items-center justify-center gap-6 md:flex-row md:gap-12">
            <div
              ref={vinylRef}
              className={`flex h-44 w-44 shrink-0 items-center justify-center rounded-full border-2 border-white/15 shadow-2xl md:h-56 md:w-56 ${
                playing ? "animate-[spin_22s_linear_infinite]" : ""
              }`}
              style={{
                background:
                  "repeating-radial-gradient(circle at center, #111520 0px, #111520 3px, #1c2233 4px, #111520 6px)",
              }}
            >
              <div
                className="flex h-24 w-24 flex-col items-center justify-center rounded-full border border-white/25 p-2 text-center shadow-inner md:h-28 md:w-28"
                style={{ background: `linear-gradient(145deg, ${palette.primary}, #1e1b4b)` }}
              >
                <span className="text-[9px] uppercase tracking-widest text-white/75">p.{activePage}</span>
                <strong className="mt-0.5 line-clamp-2 font-serif text-xs leading-tight text-white">
                  {chapterTitle || book?.title}
                </strong>
                <span className="mt-1.5 h-3 w-3 rounded-full border border-white/40 bg-slate-950" />
              </div>
            </div>

            {captionMode !== "hidden" && (
              <div className="w-full max-w-lg rounded-2xl border border-amber-200/15 bg-slate-950/60 p-5 backdrop-blur-xl">
                <div className="mb-2 flex items-center justify-between text-[11px] text-amber-200/80">
                  <span className="font-semibold uppercase tracking-wider">{voiceShort} · Page {activePage}</span>
                  <button
                    type="button"
                    onClick={() => void handleSaveQuote(activeSentIdx)}
                    className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-semibold text-white hover:bg-white/20"
                  >
                    ✨ Save Line
                  </button>
                </div>
                <div className="font-serif text-lg leading-relaxed text-white sm:text-xl">
                  {renderKaraokeText(activeText)}
                </div>
                {captionMode === "flowing" && nextText && (
                  <button
                    type="button"
                    onClick={() => onStepSentence(1)}
                    className="mt-3 block w-full truncate border-t border-white/10 pt-2.5 text-left text-xs text-white/40 hover:text-white/70"
                  >
                    {nextText}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {!podcastStyle && style === "split" && (
          <div className="grid h-full max-h-[540px] w-full max-w-5xl grid-cols-1 gap-4 md:grid-cols-12">
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/12 bg-slate-950/60 p-4 backdrop-blur-xl md:col-span-5">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={
                      "inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider " +
                      (duoConfig.enabled
                        ? activeRole === "B"
                          ? "border-amber-400/45 bg-amber-500/20 text-amber-200"
                          : "border-sky-400/45 bg-sky-500/20 text-sky-200"
                        : "border-indigo-400/35 bg-indigo-500/15 text-indigo-300")
                    }
                  >
                    {duoConfig.enabled ? `🎙️ ${voiceShort} · Host ${activeRole}` : voiceShort} · {playing ? "Live Sync" : "Paused"}
                  </span>
                  {bufferedLabel && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                      {bufferedLabel}
                    </span>
                  )}
                </div>
                <h2 className="mt-2 font-serif text-xl font-bold text-white">
                  {chapterTitle || book?.title}
                </h2>
                <p className="text-xs text-white/55">
                  {book?.title} · Page {activePage} of {totalPages}
                </p>
              </div>

              <div
                ref={eqBarsRef}
                className="flex h-20 items-end gap-1 rounded-xl border border-white/10 bg-black/35 p-2.5 md:h-32"
              >
                {Array.from({ length: 28 }, (_, i) => (
                  <div
                    key={i}
                    className="flex-1 rounded-full transition-[height] duration-75"
                    style={{
                      height: "18%",
                      background: `linear-gradient(180deg, ${palette.secondary}, ${palette.primary})`,
                    }}
                  />
                ))}
              </div>

              <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span>
                    {soundMeta.emoji} {soundMeta.short}
                  </span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/80">
                    {isPinned
                      ? "📌 Pinned"
                      : ambSettings.preset === "auto"
                        ? director?.scoring
                          ? "✨ AI Reading…"
                          : director?.source === "ai"
                            ? "✨ AI Live"
                            : "Auto Scene"
                        : "Manual"}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-white/60">
                  {isPinned
                    ? "Held steady until you release the pin."
                    : director?.sceneAnalysis || director?.reason || "AI Sound Director follows this chapter's mood."}
                </p>
              </div>
            </div>

            <div className="flex min-h-0 flex-col rounded-2xl border border-white/12 bg-slate-950/60 p-4 backdrop-blur-xl md:col-span-7">
              <div className="mb-2.5 flex items-center justify-between border-b border-white/10 pb-2">
                <div>
                  <div className="text-xs font-semibold text-white">Interactive Live Transcript</div>
                  <div className="text-[10px] text-white/50">Tap any sentence to jump speech · Tap ✨ to save quote</div>
                </div>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/75">
                  Page {activePage}
                </span>
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
                {pageSentences.length === 0 ? (
                  <div className="py-10 text-center text-xs text-white/45">Loading page transcript…</div>
                ) : (
                  pageSentences.map((s) => {
                    const isCur = s.index === activeSentIdx;
                    const isSaved = savedKeys.has(`${activePage}:${s.index}`);
                    const rowSpeaker = duoConfig.enabled
                      ? resolveDuoSpeaker(pageSentences, activePage, s.index, duoConfig, studioState?.voiceId ?? "Ava")
                      : null;
                    return (
                      <div
                        key={s.index}
                        ref={isCur ? activeRowRef : undefined}
                        onClick={() => void studioHandle?.seekToSentence(activePage, s.index)}
                        className={
                          "group flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-2.5 transition-all " +
                          (isCur
                            ? "border-white/25 bg-white/12"
                            : isSaved
                              ? "border-amber-400/35 bg-amber-400/10"
                              : "border-transparent bg-white/[0.02] hover:bg-white/[0.07]")
                        }
                      >
                        <div className="min-w-0 flex-1">
                          {rowSpeaker && (
                            <span
                              className={
                                "mb-1 inline-block rounded-full px-1.5 py-0.5 text-[9px] font-bold " +
                                (rowSpeaker.role === "B"
                                  ? "bg-amber-500/25 text-amber-200"
                                  : "bg-sky-500/25 text-sky-200")
                              }
                            >
                              {rowSpeaker.shortName}
                            </span>
                          )}
                          <p className={`text-xs leading-relaxed sm:text-sm ${isCur ? "font-medium text-white" : "text-white/60"}`}>
                            {isCur ? renderKaraokeText(s.text) : s.text}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleSaveQuote(s.index);
                          }}
                          title="Save quote to Notes & Highlights"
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
        )}

        {!podcastStyle && style === "zen" && (
          <div className="flex w-full max-w-2xl flex-col items-center text-center">
            <div className="h-44" />
            {captionMode !== "hidden" && (
              <div className="text-base font-light leading-relaxed text-white/85 sm:text-xl">
                {renderKaraokeText(activeText)}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Portaled Centered Sleep Timer Dialog (never trapped by backdrop-blur!) */}
      {sleepModalOpen && typeof document !== "undefined" && createPortal(
        <>
          <div
            aria-hidden="true"
            onClick={() => setSleepModalOpen(false)}
            className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-[3px]"
          />
          <div
            role="dialog"
            aria-label="Sleep Timer"
            className="fixed left-1/2 top-1/2 z-[130] w-[min(340px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/15 bg-slate-900/95 p-4 text-white shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Moon size={14} className="text-indigo-300" />
                Sleep Timer
              </span>
              <button
                type="button"
                onClick={() => setSleepModalOpen(false)}
                className="rounded-lg px-2 py-0.5 text-xs text-white/60 hover:bg-white/10 hover:text-white"
              >
                ✕
              </button>
            </div>
            {studioState?.sleepLabel && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-indigo-400/35 bg-indigo-500/20 px-3 py-2 text-xs">
                <span className="font-semibold text-indigo-100">Active: {studioState.sleepLabel}</span>
                <div className="flex items-center gap-1.5">
                  {studioState.sleepHasDeadline && (
                    <button
                      type="button"
                      onClick={() => studioHandle?.extendSleepMinutes(5)}
                      className="rounded-lg bg-white/15 px-2 py-0.5 font-semibold hover:bg-white/25"
                    >
                      +5m
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      studioHandle?.clearSleep();
                      showToast("🌙 Sleep timer turned off");
                    }}
                    className="rounded-lg bg-rose-500/80 px-2 py-0.5 font-semibold hover:bg-rose-500"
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
                  onClick={() => {
                    studioHandle?.setSleepMinutes(m);
                    setSleepModalOpen(false);
                    showToast(`🌙 Sleep timer set for ${m} min`);
                  }}
                  className="rounded-xl border border-white/12 bg-white/8 py-2 text-xs font-semibold hover:bg-white/18"
                >
                  {m} min
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                studioHandle?.toggleSleepEndChapter();
                setSleepModalOpen(false);
                showToast("📖 Will pause at end of chapter");
              }}
              className={
                "mt-2 w-full rounded-xl border py-2 text-xs font-semibold transition-colors " +
                (studioState?.sleepEndChapter
                  ? "border-indigo-400 bg-indigo-500 text-white"
                  : "border-white/12 bg-white/8 text-white/90 hover:bg-white/16")
              }
            >
              📖 Stop at End of Current Chapter
            </button>
          </div>
        </>,
        document.body,
      )}

      {/* Bottom Transport Dock (slim host/soundscape bar in Podcast Mode so zero overlap!) */}
      <footer className="relative z-20 mx-auto w-full max-w-3xl shrink-0 px-3.5 pb-3.5 sm:px-4 sm:pb-4">
        {!podcastStyle && (
          <div className="mb-2 flex items-center gap-2.5 px-1">
            <span className="font-mono text-[11px] text-white/55">p.{activePage}</span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progressPct}%`,
                  background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`,
                }}
              />
            </div>
            <span className="font-mono text-[11px] text-white/55">{progressPct}%</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/12 bg-slate-950/65 px-3 py-2 backdrop-blur-xl">
          {/* Left: Centered-Modal Soundscapes + Pin + AI Re-score + Duo Co-Host */}
          <div className="flex items-center gap-1.5">
            <AmbienceControl book={book} voicePlaying={effectivePlaying} modal immersive />
            <DuoControl
              duoConfig={duoConfig}
              activeSpeakerRole={activeRole}
              onChangeDuo={(patch) => {
                studioHandle?.setDuoConfig(patch);
                if (patch.enabled === true) {
                  showToast(`🎙️ Duo Co-Read on (${patch.hostA ?? duoConfig.hostA} & ${patch.hostB ?? duoConfig.hostB})`);
                } else if (patch.enabled === false) {
                  showToast("👤 Switched back to Solo Narrator");
                }
              }}
              onSampleVoice={(v) => void studioHandle?.sampleVoice(v)}
              onLaunchPodcast={(st) => setPodcastStyle(st)}
              modal
              immersive
            />
            <button
              type="button"
              onClick={handleTogglePin}
              title={isPinned ? "Release pin so AI resumes (P)" : "Pin current soundscape until released (P)"}
              className={
                "inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-all " +
                (isPinned
                  ? "border-amber-400/60 bg-amber-400/20 text-amber-200"
                  : "border-white/12 bg-white/8 text-white/90 hover:bg-white/16")
              }
            >
              {isPinned ? <PinOff size={12} /> : <Pin size={12} />}
              <span className="hidden sm:inline">{isPinned ? "Pinned" : "Pin"}</span>
            </button>
            {ambSettings.preset === "auto" && !isPinned && (
              <button
                type="button"
                onClick={() => {
                  triggerAmbienceRescore();
                  showToast("✨ Asking AI for a fresh soundscape…");
                }}
                title="Ask AI to pick a fresh soundscape"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/12 bg-white/8 text-white/90 hover:bg-white/16"
              >
                <RefreshCw size={12} className={director?.scoring ? "animate-spin" : ""} />
              </button>
            )}
          </div>

          {/* Center: Book Transport (hidden during Podcast Mode since Podcast has its own clean studio deck!) */}
          {!podcastStyle && (
            <div className="order-first flex w-full items-center justify-center gap-3 pb-1 sm:order-none sm:w-auto sm:gap-2 sm:pb-0">
              <button
                type="button"
                onClick={() => onStepSentence(-1)}
                aria-label="Previous sentence"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/8 text-white hover:bg-white/16"
              >
                <SkipBack size={14} />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={playing ? "Pause narration" : "Read aloud"}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-slate-950 shadow-xl transition-transform hover:scale-105"
              >
                {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => onStepSentence(1)}
                aria-label="Next sentence"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/8 text-white hover:bg-white/16"
              >
                <SkipForward size={14} />
              </button>
            </div>
          )}

          {/* Right: Speed + Save Quote + Inline Sleep */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCycleSpeed}
              title="Cycle voice speed"
              className="inline-flex h-8 items-center rounded-xl border border-white/12 bg-white/8 px-2.5 font-mono text-xs font-semibold text-white/90 hover:bg-white/16"
            >
              {(studioState?.speed ?? 1).toFixed(1)}×
            </button>
            {!podcastStyle && (
              <button
                type="button"
                onClick={() => void handleSaveQuote(activeSentIdx)}
                title="Save active sentence to Notes & Highlights (Q)"
                className="inline-flex h-8 items-center gap-1 rounded-xl border border-white/12 bg-white/8 px-2.5 text-xs font-semibold text-white/90 hover:bg-white/16"
              >
                <Sparkles size={12} className="text-amber-300" />
                <span className="hidden sm:inline">Quote</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => (studioHandle ? setSleepModalOpen(true) : onOpenSleep())}
              title="Sleep Timer"
              className={
                "inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors " +
                (studioState?.sleepLabel
                  ? "border-indigo-400/55 bg-indigo-500/25 text-indigo-100"
                  : "border-white/12 bg-white/8 text-white/90 hover:bg-white/16")
              }
            >
              <Moon size={12} />
              {studioState?.sleepLabel && <span className="hidden sm:inline">{studioState.sleepLabel}</span>}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
