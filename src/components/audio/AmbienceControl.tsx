"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Music2, Pin, PinOff, RefreshCw, Sparkles, Trash2, Upload, Volume2, X as XIcon } from "lucide-react";
import {
  AMBIENCE_CATEGORIES,
  AMBIENCE_DIRECTOR_EVENT,
  AMBIENCE_PRESETS,
  AMBIENCE_SYNC_EVENT,
  CONCRETE_SOUNDSCAPE_IDS,
  deleteCustomAmbienceTrack,
  getStudioAmbienceEngine,
  loadAmbienceSettings,
  loadCustomAmbienceTrack,
  matchSoundscapeForScene,
  notifyAmbienceAudition,
  saveAmbienceSettings,
  saveCustomAmbienceTrack,
  type AmbienceCategoryId,
  type AmbiencePresetId,
  type AmbienceSettings,
  type AmbienceVibeBias,
  type ConcreteSoundscapeId,
  type CustomTrackInfo,
  type DirectedSoundScore,
} from "@/lib/studio-ambience";

const VIBE_BIAS_OPTIONS: Array<{ id: AmbienceVibeBias; label: string }> = [
  { id: "balanced", label: "Balanced" },
  { id: "lively", label: "⚡ Lively" },
  { id: "cinematic", label: "🎬 Cinema" },
  { id: "calm", label: "🌿 Calm" },
];

const PRESET_CAT_BY_ID = new Map<string, string>(
  AMBIENCE_PRESETS.filter((p) => p.cat !== "mode").map((p) => [p.id, p.cat]),
);
import type { Book } from "@/lib/types";
import type { PdfJsDocLike } from "@/lib/studio-pdf-model";

export const AMBIENCE_RESCORE_EVENT = "ml:studio-ambience-rescore";
const VALID_ID_SET = new Set<string>(CONCRETE_SOUNDSCAPE_IDS);
const AI_SCORE_MEM_CACHE = new Map<string, DirectedSoundScore>();
let latestDirectedScore: DirectedSoundScore | null = null;

export function getLatestDirectedScore(): DirectedSoundScore | null {
  return latestDirectedScore;
}

interface ContinuityLogItem {
  chapter: string;
  page: number;
  preset: string;
  category: string;
  mood: string;
  reason: string;
}

export function triggerAmbienceRescore(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AMBIENCE_RESCORE_EVENT));
}

export function toggleAmbiencePin(activeId?: ConcreteSoundscapeId | null): AmbienceSettings {
  const cur = loadAmbienceSettings();
  if (cur.pinned) {
    const next: AmbienceSettings = { ...cur, pinned: false, pinnedPreset: null };
    saveAmbienceSettings(next);
    return next;
  }
  const target: ConcreteSoundscapeId =
    activeId && VALID_ID_SET.has(activeId)
      ? activeId
      : cur.preset !== "off" && cur.preset !== "auto" && cur.preset !== "custom"
        ? cur.preset
        : "grand_keys";
  const next: AmbienceSettings = {
    ...cur,
    preset: cur.preset === "off" ? "auto" : cur.preset,
    pinned: true,
    pinnedPreset: target,
  };
  saveAmbienceSettings(next);
  return next;
}

function getBookCtx(book: Book | null) {
  return book
    ? {
        title: book.title,
        room: (book.rooms ?? []).join(" "),
        category: (book.life_domains ?? []).join(" "),
        tags: book.fields ?? [],
        authors: book.authors ?? [],
      }
    : null;
}

function broadcastDirectedScore(score: DirectedSoundScore | null) {
  latestDirectedScore = score;
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent(AMBIENCE_DIRECTOR_EVENT, { detail: score }),
    );
  } catch {}
}

function energyBadge(energy: DirectedSoundScore["energy"]): string {
  if (energy === "dramatic") return "🎭 Drama";
  if (energy === "lively") return "⚡ Lively";
  return "🌿 Calm";
}

/**
 * Always-mounted headless engine lifecycle host inside BookAudioProvider.
 * Includes the live AI Dynamic Score Director: extracts the current chapter &
 * page excerpt and smoothly crossfades to the AI-chosen dramatic, lively, or
 * contemplative soundscape automatically — zero manual picking required.
 */
export function AmbienceEngineHost({
  book,
  voicePlaying,
  activePage = 1,
  totalPages,
  chapterTitle = "",
  sentenceText = "",
  sharedPdfDoc = null,
  idTokenGetter,
}: {
  book: Book | null;
  voicePlaying: boolean;
  activePage?: number;
  totalPages?: number;
  chapterTitle?: string;
  sentenceText?: string;
  sharedPdfDoc?: PdfJsDocLike | null;
  idTokenGetter?: () => Promise<string | null>;
}) {
  const [settings, setSettings] = useState<AmbienceSettings>(() =>
    loadAmbienceSettings(),
  );
  const [auditioning, setAuditioning] = useState(false);
  const [customBlob, setCustomBlob] = useState<Blob | null>(null);
  const [hasCustom, setHasCustom] = useState(false);
  const [rescoreTick, setRescoreTick] = useState(0);

  const initialLocal = useMemo(
    () =>
      matchSoundscapeForScene({
        ...getBookCtx(book),
        chapterTitle,
        excerpt: sentenceText,
        page: activePage,
        vibeBias: settings.vibeBias ?? "balanced",
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [book?.id],
  );
  const [directed, setDirected] = useState<DirectedSoundScore>(initialLocal);
  const lastSwitchAtRef = useRef<number>(Date.now());
  const lastSwitchPageRef = useRef<number>(activePage);
  const lastChapRef = useRef<string>(chapterTitle || "");
  const trackStartChapRef = useRef<string>(chapterTitle || "");
  const lastBiasRef = useRef<AmbienceVibeBias>(settings.vibeBias ?? "balanced");
  const lastPresetRef = useRef<ConcreteSoundscapeId | null>(null);
  const lastMoodRef = useRef<string>("");
  const recentPresetsRef = useRef<string[]>([]);
  const recentCategoriesRef = useRef<string[]>([]);
  const continuityLogRef = useRef<ContinuityLogItem[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const vibeBias: AmbienceVibeBias = settings.vibeBias ?? "balanced";
  const isPinned = Boolean(settings.pinned && settings.pinnedPreset);
  const hasPdfDoc = Boolean(sharedPdfDoc);
  const hasLiveSentence = Boolean(sentenceText && sentenceText.trim().length >= 25);
  const sceneKey = `${book?.id ?? "none"}|${(chapterTitle || "").trim().toLowerCase()}|${Math.floor((Math.max(1, activePage) - 1) / 2)}|${vibeBias}`;
  const lastScoredWithRichTextRef = useRef<string>("");
  const directedRef = useRef<DirectedSoundScore>(directed);
  directedRef.current = directed;

  const applyScore = useCallback((next: DirectedSoundScore, force = false) => {
    const chapChanged = (chapterTitle || "") !== lastChapRef.current;
    const biasChanged = vibeBias !== lastBiasRef.current;
    const elapsed = Date.now() - lastSwitchAtRef.current;
    if (
      !force &&
      !chapChanged &&
      !biasChanged &&
      lastPresetRef.current &&
      next.id !== lastPresetRef.current &&
      elapsed < 90000 &&
      next.source === "local"
    ) {
      return;
    }
    const prevId = lastPresetRef.current;
    lastChapRef.current = chapterTitle || "";
    lastBiasRef.current = vibeBias;
    lastMoodRef.current = next.mood || "";
    if (next.id !== prevId) {
      lastPresetRef.current = next.id;
      lastSwitchAtRef.current = Date.now();
      lastSwitchPageRef.current = activePage;
      trackStartChapRef.current = chapterTitle || "";
      recentPresetsRef.current = [next.id, ...recentPresetsRef.current.filter((x) => x !== next.id)].slice(0, 6);
      const cat = next.category || PRESET_CAT_BY_ID.get(next.id) || "";
      if (cat) {
        recentCategoriesRef.current = [cat, ...recentCategoriesRef.current.filter((x) => x !== cat)].slice(0, 3);
      }
      continuityLogRef.current = [
        ...continuityLogRef.current,
        {
          chapter: chapterTitle || "",
          page: activePage,
          preset: next.id,
          category: cat,
          mood: next.mood || "",
          reason: next.reason || "",
        },
      ].slice(-6);
    }
    const enriched: DirectedSoundScore = {
      ...next,
      scoring: false,
      continuityCount: continuityLogRef.current.length,
      page: next.page ?? activePage,
    };
    setDirected(enriched);
    broadcastDirectedScore(enriched);
  }, [activePage, chapterTitle, vibeBias]);

  // Listen to settings/audition/manual-rescore updates from any AmbienceControl instance
  useEffect(() => {
    const refreshCustom = () => {
      void loadCustomAmbienceTrack().then((res) => {
        setCustomBlob(res?.blob ?? null);
        setHasCustom(Boolean(res));
      });
    };
    refreshCustom();

    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as
        | (Partial<AmbienceSettings> & { auditioning?: boolean; customChanged?: boolean })
        | undefined;
      if (detail && typeof detail.auditioning === "boolean") {
        setAuditioning(detail.auditioning);
        return;
      }
      if (detail && detail.customChanged) {
        refreshCustom();
      }
      setSettings(loadAmbienceSettings());
    };
    const onRescore = () => setRescoreTick((t) => t + 1);
    const onFs = () => getStudioAmbienceEngine().ensureContext();
    window.addEventListener(AMBIENCE_SYNC_EVENT, onSync);
    window.addEventListener(AMBIENCE_RESCORE_EVENT, onRescore);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener(AMBIENCE_SYNC_EVENT, onSync);
      window.removeEventListener(AMBIENCE_RESCORE_EVENT, onRescore);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

  // Live AI Dynamic Score Director: evaluates at chapter turns & every 2 pages with full continuity memory
  useEffect(() => {
    if (settings.preset !== "auto" || !book || isPinned) return;
    const isForced = rescoreTick > 0;
    const chapChanged = Boolean(lastChapRef.current) && (chapterTitle || "") !== lastChapRef.current;
    const playedSeconds = lastPresetRef.current
      ? Math.max(0, Math.round((Date.now() - lastSwitchAtRef.current) / 1000))
      : 0;
    const pagesHeld = lastPresetRef.current
      ? Math.max(0, Math.abs(activePage - lastSwitchPageRef.current))
      : 0;

    // Only use an instant local pick if nothing is playing yet (session start) — NEVER prematurely switch tracks while waiting for AI!
    if (!lastPresetRef.current) {
      const localPick = matchSoundscapeForScene({
        ...getBookCtx(book),
        chapterTitle,
        excerpt: sentenceText,
        page: activePage,
        previousPreset: lastPresetRef.current,
        recentPresets: recentPresetsRef.current,
        recentCategories: recentCategoriesRef.current,
        vibeBias,
      });
      applyScore(localPick, true);
    }

    const memKey = `${sceneKey}|${lastPresetRef.current || "init"}|${chapChanged ? "ch" : "same"}`;
    const alreadyRich = lastScoredWithRichTextRef.current === memKey;
    if (!isForced && alreadyRich) {
      const memHit = AI_SCORE_MEM_CACHE.get(memKey);
      if (memHit) {
        applyScore(memHit, true);
        return;
      }
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const timer = window.setTimeout(() => {
      void (async () => {
        let pageText = "";
        if (sharedPdfDoc && activePage >= 1) {
          try {
            const parts: string[] = [];
            for (const pgNo of [activePage, activePage + 1]) {
              if (parts.join(" ").length >= 2100) break;
              if (totalPages && pgNo > totalPages) break;
              const pg = await sharedPdfDoc.getPage(pgNo);
              const tc = await pg.getTextContent();
              const joined = (tc.items as Array<{ str?: string }>)
                .map((it) => it.str ?? "")
                .join(" ")
                .replace(/\s+/g, " ")
                .trim();
              if (joined) parts.push(joined);
            }
            pageText = parts.join(" ").trim();
          } catch {}
        }
        const liveLine = sentenceText?.trim() ? `Spoken right now: "${sentenceText.trim()}"\n` : "";
        const excerpt = `${liveLine}${pageText}`.trim().slice(0, 2400);
        const hasRichText = excerpt.length >= 60;
        if (ac.signal.aborted) return;

        // Broadcast active "AI Reading..." status so the UI visibly shows AI working
        broadcastDirectedScore({
          ...directedRef.current,
          scoring: true,
          page: activePage,
          continuityCount: continuityLogRef.current.length,
        });

        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (idTokenGetter) {
          try {
            const tok = await idTokenGetter();
            if (tok) headers.Authorization = `Bearer ${tok}`;
          } catch {}
        }
        const resp = await fetch("/api/ai/sound-director", {
          method: "POST",
          headers,
          signal: ac.signal,
          body: JSON.stringify({
            bookTitle: book.title,
            authors: book.authors ?? [],
            category: [...(book.rooms ?? []), ...(book.life_domains ?? [])].join(" "),
            chapterTitle,
            page: activePage,
            totalPages,
            excerpt,
            currentPreset: lastPresetRef.current,
            currentChapter: trackStartChapRef.current,
            playedSeconds,
            pagesHeld,
            chapterChanged: chapChanged,
            continuityLog: continuityLogRef.current,
            previousPreset: lastPresetRef.current,
            recentPresets: recentPresetsRef.current,
            recentCategories: recentCategoriesRef.current,
            previousMood: lastMoodRef.current,
            vibeBias,
            forceRefresh: isForced,
          }),
        });
        if (!resp.ok || ac.signal.aborted) {
          broadcastDirectedScore({
            ...directedRef.current,
            scoring: false,
            fallbackReason: !resp.ok ? `HTTP ${resp.status}` : undefined,
          });
          return;
        }
        const data = (await resp.json()) as {
          ok?: boolean;
          decision?: "stay" | "transition";
          preset?: string;
          category?: string;
          mood?: string;
          energy?: "calm" | "lively" | "dramatic";
          reason?: string;
          sceneAnalysis?: string;
          source?: "ai" | "local";
          fallbackReason?: string;
        };
        if (data?.ok && data.preset && VALID_ID_SET.has(data.preset)) {
          const picked: DirectedSoundScore = {
            id: data.preset as ConcreteSoundscapeId,
            decision: data.decision ?? (data.preset === lastPresetRef.current ? "stay" : "transition"),
            category: data.category || PRESET_CAT_BY_ID.get(data.preset),
            mood: data.mood || "Dynamic Scene",
            reason: data.reason || "Matched to this passage",
            sceneAnalysis: data.sceneAnalysis,
            energy: data.energy || "lively",
            source: data.source || "ai",
            fallbackReason: data.fallbackReason,
            scoring: false,
            page: activePage,
          };
          if (hasRichText && picked.source === "ai") {
            AI_SCORE_MEM_CACHE.set(memKey, picked);
            lastScoredWithRichTextRef.current = memKey;
          }
          applyScore(picked, true);
        }
      })().catch(() => {
        if (!ac.signal.aborted) {
          broadcastDirectedScore({ ...directedRef.current, scoring: false });
        }
      });
    }, isForced ? 50 : 500);

    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.preset, isPinned, book?.id, sceneKey, rescoreTick, hasPdfDoc, hasLiveSentence]);

  // Synchronize Web Audio engine smoothly
  useEffect(() => {
    const engine = getStudioAmbienceEngine();
    engine.setVolume(settings.volume);
    engine.setVoiceSpeaking(voicePlaying);

    if (settings.preset === "off") {
      engine.stop(650);
      return;
    }

    const shouldPlay = voicePlaying || !settings.syncWithVoice || auditioning;
    if (!shouldPlay) {
      engine.stop(850);
      return;
    }

    if (settings.preset === "custom") {
      if (customBlob || hasCustom) {
        void engine.start("custom", customBlob);
      } else {
        engine.stop(500);
      }
      return;
    }

    const resolvedMode =
      settings.preset === "auto"
        ? (settings.pinned && settings.pinnedPreset ? settings.pinnedPreset : directed.id)
        : settings.preset;
    void engine.start(resolvedMode);
  }, [
    settings.preset,
    settings.pinned,
    settings.pinnedPreset,
    settings.volume,
    settings.syncWithVoice,
    voicePlaying,
    auditioning,
    directed.id,
    customBlob,
    hasCustom,
  ]);

  // Stop ambience ONLY when leaving the book workspace entirely
  useEffect(() => {
    return () => {
      getStudioAmbienceEngine().stop(500);
    };
  }, []);

  return null;
}

export function AmbienceControl({
  book,
  voicePlaying,
  compact = false,
  modal = false,
  immersive = false,
}: {
  book: Book | null;
  voicePlaying: boolean;
  compact?: boolean;
  modal?: boolean;
  immersive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeCat, setActiveCat] = useState<AmbienceCategoryId>("all");
  const [settings, setSettings] = useState<AmbienceSettings>(() =>
    loadAmbienceSettings(),
  );
  const [customTrack, setCustomTrack] = useState<CustomTrackInfo | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const fallbackMatch = useMemo(() => matchSoundscapeForScene(getBookCtx(book)), [book]);
  const [directorScore, setDirectorScore] = useState<DirectedSoundScore>(
    () => latestDirectedScore ?? fallbackMatch,
  );
  const autoMatch = directorScore;
  const autoMeta = useMemo(
    () => AMBIENCE_PRESETS.find((p) => p.id === autoMatch.id) ?? AMBIENCE_PRESETS[2],
    [autoMatch.id],
  );

  // Keep local UI synced with persisted settings, live AI director & custom track
  useEffect(() => {
    let cancelled = false;
    void loadCustomAmbienceTrack().then((res) => {
      if (!cancelled) setCustomTrack(res?.info ?? null);
    });
    const onSync = () => setSettings(loadAmbienceSettings());
    const onDir = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as DirectedSoundScore | null;
      if (detail?.id) setDirectorScore(detail);
    };
    window.addEventListener(AMBIENCE_SYNC_EVENT, onSync);
    window.addEventListener(AMBIENCE_DIRECTOR_EVENT, onDir);
    return () => {
      cancelled = true;
      window.removeEventListener(AMBIENCE_SYNC_EVENT, onSync);
      window.removeEventListener(AMBIENCE_DIRECTOR_EVENT, onDir);
    };
  }, []);

  // Notify engine host while popover is open for live auditioning
  useEffect(() => {
    notifyAmbienceAudition(open);
    return () => {
      if (open) notifyAmbienceAudition(false);
    };
  }, [open]);

  // Close popover on outside click or Escape (portal-safe!)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popoverRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const updateSettings = (patch: Partial<AmbienceSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveAmbienceSettings(next);
      return next;
    });
  };

  const handleSelectPreset = (id: AmbiencePresetId) => {
    setUploadError(null);
    updateSettings({ preset: id, pinned: false, pinnedPreset: null });
  };

  const handleTogglePin = () => {
    const activeId: ConcreteSoundscapeId =
      settings.pinned && settings.pinnedPreset
        ? settings.pinnedPreset
        : settings.preset === "auto"
          ? autoMatch.id
          : settings.preset !== "off" && settings.preset !== "custom"
            ? settings.preset
            : autoMatch.id;
    const next = toggleAmbiencePin(activeId);
    setSettings(next);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) {
      setUploadError("Please choose an audio file under 40 MB.");
      return;
    }
    try {
      setUploadError(null);
      const info = await saveCustomAmbienceTrack(file);
      setCustomTrack(info);
      window.dispatchEvent(
        new CustomEvent(AMBIENCE_SYNC_EVENT, { detail: { customChanged: true } }),
      );
      updateSettings({ preset: "custom" });
    } catch {
      setUploadError("Could not save custom audio track in this browser.");
    }
  };

  const handleClearCustom = async () => {
    await deleteCustomAmbienceTrack();
    setCustomTrack(null);
    window.dispatchEvent(
      new CustomEvent(AMBIENCE_SYNC_EVENT, { detail: { customChanged: true } }),
    );
    if (settings.preset === "custom") {
      updateSettings({ preset: "off" });
    }
  };

  const isActive = settings.preset !== "off";
  const isPinned = Boolean(settings.pinned && settings.pinnedPreset);
  const pinnedMeta = useMemo(
    () => (settings.pinnedPreset ? AMBIENCE_PRESETS.find((p) => p.id === settings.pinnedPreset) : null) ?? autoMeta,
    [settings.pinnedPreset, autoMeta],
  );
  const activeMeta =
    settings.preset === "custom"
      ? { short: "Custom", emoji: "🎵" }
      : settings.preset === "auto"
        ? isPinned
          ? { short: `📌 ${pinnedMeta.short}`, emoji: "📌" }
          : { short: autoMeta.short, emoji: "✨" }
        : (AMBIENCE_PRESETS.find((p) => p.id === settings.preset) ?? {
            short: "Ambience",
            emoji: "🎵",
          });

  const modePresets = useMemo(
    () => AMBIENCE_PRESETS.filter((p) => p.cat === "mode"),
    [],
  );

  const visibleGroups = useMemo(() => {
    const cats =
      activeCat === "all"
        ? AMBIENCE_CATEGORIES.filter((c) => c.id !== "all")
        : AMBIENCE_CATEGORIES.filter((c) => c.id === activeCat);
    return cats.map((c) => ({
      ...c,
      items: AMBIENCE_PRESETS.filter((p) => p.cat === c.id),
    }));
  }, [activeCat]);

  return (
    <div ref={popoverRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Background Music & Soundscapes (auto-ducks softly beneath narration)"
        className={
          immersive
            ? "inline-flex h-8 max-w-[165px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-all " +
              (open || isActive
                ? "border-indigo-400/55 bg-indigo-500/22 text-white shadow-sm"
                : "border-white/12 bg-white/8 text-white/90 hover:bg-white/16")
            : compact
              ? "inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium transition-colors " +
                (open || isActive
                  ? "bg-oxblood-50 text-oxblood-700"
                  : "text-ink-700 hover:bg-parchment-100")
              : "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors " +
                (open || isActive
                  ? "border-oxblood-600/40 bg-oxblood-50 text-oxblood-700"
                  : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
        }
      >
        <Music2 size={12} className={"shrink-0 " + (isActive && voicePlaying ? "animate-pulse" : "")} />
        {immersive ? (
          <span className="truncate">
            {isActive ? activeMeta.short : "Soundscape"}
          </span>
        ) : !compact ? (
          <span className="hidden sm:inline">
            {isActive ? activeMeta.short : "Ambience"}
          </span>
        ) : null}
      </button>

      {open && (() => {
        const usePortalModal = modal || isNarrow;
        const menuContent = (
          <>
            {/* Click-outside backdrop when centered (Immersive Mode or Mobile) */}
            {usePortalModal && (
              <div
                aria-hidden="true"
                onClick={() => setOpen(false)}
                className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-[3px]"
              />
            )}
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Soundscapes"
              className={
                usePortalModal
                  ? "fixed left-1/2 top-1/2 z-[130] flex max-h-[min(86dvh,640px)] w-[min(460px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col gap-2.5 overflow-y-auto rounded-2xl border ml-hairline bg-surface p-3.5 text-ink-900 shadow-paper-lg"
                  : "absolute bottom-10 right-0 z-[90] flex max-h-[min(560px,calc(100dvh-96px))] w-[min(452px,92vw)] flex-col gap-2.5 overflow-y-auto rounded-2xl border ml-hairline bg-surface p-3.5 text-ink-900 shadow-paper-lg"
              }
            >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-900">
                <Music2 size={14} className="text-oxblood-600" />
                Soundscapes
              </span>
              <span
                className={
                  "truncate rounded-full px-2 py-0.5 text-[10px] font-semibold " +
                  (isPinned
                    ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                    : isActive
                      ? "bg-oxblood-50 text-oxblood-700"
                      : "bg-parchment-100 text-ink-500")
                }
              >
                {!isActive
                  ? "Off"
                  : isPinned
                    ? `📌 Pinned · ${pinnedMeta.short}`
                    : settings.preset === "auto"
                      ? `Auto · ${autoMeta.short}`
                      : activeMeta.short}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 text-ink-500 hover:bg-parchment-100"
              aria-label="Close ambience menu"
            >
              <XIcon size={14} />
            </button>
          </div>

          {/* Quick Modes: Off | AI Dynamic Score */}
          <div className="grid shrink-0 grid-cols-[0.68fr_1.32fr] gap-1.5">
            {modePresets.map((p) => {
              const selected = settings.preset === p.id;
              return (
                <div
                  key={p.id}
                  className={
                    "flex items-center justify-between gap-1 rounded-xl border px-2.5 py-1.5 text-left transition-colors " +
                    (selected
                      ? "border-transparent bg-oxblood-600 text-white shadow-sm"
                      : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                  }
                >
                  <button
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className="flex min-w-0 flex-1 flex-col items-start text-left"
                  >
                    <span className="truncate text-xs font-semibold">
                      {p.emoji} {p.label}
                    </span>
                    <span
                      className={
                        "line-clamp-1 text-[10px] leading-tight " +
                        (selected ? "text-white/85" : "text-ink-500")
                      }
                    >
                      {p.id === "auto"
                        ? isPinned
                          ? `📌 Pinned on ${pinnedMeta.emoji} ${pinnedMeta.short} — AI paused`
                          : `${autoMeta.emoji} ${autoMeta.short} · ${autoMatch.source === "ai" ? "AI: " : ""}${autoMatch.mood} (${energyBadge(autoMatch.energy)})`
                        : p.vibe}
                    </span>
                  </button>
                  {p.id === "auto" && selected && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTogglePin();
                        }}
                        title={isPinned ? "Release pin so AI resumes scoring" : "Pin this soundscape until you release it"}
                        className={
                          "inline-flex h-6 items-center gap-0.5 rounded-lg px-1.5 text-[10px] font-semibold transition-colors " +
                          (isPinned
                            ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                            : "bg-white/15 text-white hover:bg-white/25")
                        }
                      >
                        {isPinned ? <PinOff size={10} /> : <Pin size={10} />}
                        <span>{isPinned ? "Release" : "Pin"}</span>
                      </button>
                      {!isPinned && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            window.dispatchEvent(new CustomEvent(AMBIENCE_RESCORE_EVENT));
                          }}
                          title="Ask AI to pick a fresh soundscape for this scene"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
                        >
                          <RefreshCw size={11} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Live AI Director Status, Scene Analysis & Mix Energy Bias */}
          {settings.preset === "auto" && (
            <div className="flex shrink-0 flex-col gap-1.5 rounded-xl border ml-hairline bg-parchment-50/80 px-2.5 py-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span
                  className={
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold " +
                    (autoMatch.scoring
                      ? "animate-pulse bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                      : autoMatch.source === "ai"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-amber-500/15 text-amber-700 dark:text-amber-300")
                  }
                >
                  <Sparkles size={10} />
                  {autoMatch.scoring
                    ? `AI Reading Page ${autoMatch.page ?? ""}…`
                    : autoMatch.source === "ai"
                      ? autoMatch.decision === "stay"
                        ? "AI Live · Holding Continuity"
                        : "AI Live · Scored Scene"
                      : "Local Scene Matcher"}
                </span>
                <span className="text-[10px] font-medium text-ink-500">
                  {autoMatch.continuityCount ? `Memory: ${autoMatch.continuityCount} cue${autoMatch.continuityCount === 1 ? "" : "s"}` : "Listening to passage"}
                </span>
              </div>
              {(autoMatch.sceneAnalysis || autoMatch.reason) && (
                <p className="line-clamp-2 text-[11px] leading-snug text-ink-700">
                  {autoMatch.sceneAnalysis || autoMatch.reason}
                </p>
              )}
              {autoMatch.source === "local" && autoMatch.fallbackReason && (
                <p className="truncate text-[10px] text-amber-700 dark:text-amber-300">
                  AI fallback: {autoMatch.fallbackReason}
                </p>
              )}
              <div className="flex items-center gap-1 pt-0.5">
                <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-ink-500">
                  AI Mix
                </span>
                {VIBE_BIAS_OPTIONS.map((opt) => {
                  const active = (settings.vibeBias ?? "balanced") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        const next: AmbienceSettings = { ...settings, vibeBias: opt.id };
                        setSettings(next);
                        saveAmbienceSettings(next);
                        window.dispatchEvent(new CustomEvent(AMBIENCE_RESCORE_EVENT));
                      }}
                      className={
                        "flex-1 whitespace-nowrap rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors " +
                        (active
                          ? "bg-oxblood-600 text-white shadow-xs"
                          : "bg-surface text-ink-700 hover:bg-parchment-100")
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Category Filter Tabs */}
          <div
            role="tablist"
            aria-label="Soundscape categories"
            className="flex shrink-0 flex-wrap items-center gap-1.5 py-0.5"
          >
            {AMBIENCE_CATEGORIES.map((c) => {
              const count =
                c.id === "all"
                  ? AMBIENCE_PRESETS.filter((p) => p.cat !== "mode").length
                  : AMBIENCE_PRESETS.filter((p) => p.cat === c.id).length;
              const selected = activeCat === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveCat(c.id)}
                  className={
                    "whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors " +
                    (selected
                      ? "border-transparent bg-oxblood-600 text-white"
                      : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                  }
                >
                  {c.emoji} {c.label} ({count})
                </button>
              );
            })}
          </div>

          {/* Structured Scrollable Soundscape Library */}
          <div className="max-h-56 min-h-[108px] flex-1 space-y-2.5 overflow-y-auto rounded-xl border ml-hairline bg-parchment-50/40 p-2">
            {visibleGroups.map((group) => (
              <div key={group.id} className="space-y-1">
                <div className="flex items-center justify-between px-0.5 text-[10px] font-bold uppercase tracking-wider text-ink-500">
                  <span>
                    {group.emoji} {group.full ?? group.label}
                  </span>
                  <span className="opacity-70">{group.items.length}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {group.items.map((p) => {
                    const selected = settings.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPreset(p.id)}
                        title={`${p.label} — ${p.vibe}`}
                        className={
                          "flex min-w-0 flex-col items-start rounded-xl border px-2.5 py-1.5 text-left transition-colors " +
                          (selected
                            ? "border-transparent bg-oxblood-600 text-white shadow-sm"
                            : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                        }
                      >
                        <span className="flex w-full items-center justify-between gap-1 text-[11.5px] font-semibold">
                          <span className="truncate">
                            {p.emoji} {p.label}
                          </span>
                          {selected && (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-white"
                            />
                          )}
                        </span>
                        <span
                          className={
                            "line-clamp-1 text-[10px] leading-tight " +
                            (selected ? "text-white/85" : "text-ink-500")
                          }
                        >
                          {p.vibe}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Custom MP3 Track */}
          <div className="shrink-0 rounded-xl border ml-hairline bg-parchment-50/70 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-ink-800">
                🎵 Custom Audio Track
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-700 hover:bg-parchment-100"
                >
                  <Upload size={10} />
                  {customTrack ? "Change" : "Choose MP3"}
                </button>
                {customTrack && (
                  <button
                    type="button"
                    onClick={() => void handleClearCustom()}
                    title="Remove custom track"
                    className="rounded-lg p-1 text-ink-500 hover:bg-parchment-200 hover:text-oxblood-700"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            {customTrack ? (
              <button
                type="button"
                onClick={() => handleSelectPreset("custom")}
                className={
                  "mt-1.5 flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[11px] font-medium transition-colors " +
                  (settings.preset === "custom"
                    ? "bg-oxblood-600 text-white"
                    : "bg-surface text-ink-700 hover:bg-parchment-100")
                }
              >
                <span className="truncate">{customTrack.name}</span>
                <span className="ml-2 shrink-0 text-[10px] opacity-80">
                  {settings.preset === "custom" ? "Active" : "Use"}
                </span>
              </button>
            ) : (
              <p className="mt-1 text-[10px] text-ink-500">
                Pick any instrumental MP3/M4A/WAV — loops softly &amp; saves offline.
              </p>
            )}
            {uploadError && (
              <p className="mt-1 text-[10px] font-medium text-oxblood-700">
                {uploadError}
              </p>
            )}
          </div>

          {/* Volume Slider */}
          <div className="shrink-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 font-medium text-ink-700">
                <Volume2 size={11} />
                Ambience Volume
              </span>
              <span className="font-mono font-semibold text-ink-800">
                {settings.volume}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={settings.volume}
              onChange={(e) =>
                updateSettings({ volume: Number(e.target.value) })
              }
              aria-label="Ambience volume"
              className="mt-1 w-full accent-oxblood-600"
            />
          </div>

          {/* Sync Behavior Toggle */}
          <label className="flex shrink-0 cursor-pointer items-center justify-between gap-2 border-t ml-hairline pt-2 text-xs text-ink-700">
            <span>Only play while voice is speaking</span>
            <input
              type="checkbox"
              checked={settings.syncWithVoice}
              onChange={(e) =>
                updateSettings({ syncWithVoice: e.target.checked })
              }
              className="h-3.5 w-3.5 rounded accent-oxblood-600"
            />
          </label>
            </div>
          </>
        );
        return usePortalModal && typeof document !== "undefined"
          ? createPortal(menuContent, document.body)
          : menuContent;
      })()}
    </div>
  );
}
