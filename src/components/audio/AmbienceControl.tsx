"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Music2, Trash2, Upload, Volume2, X as XIcon } from "lucide-react";
import {
  AMBIENCE_CATEGORIES,
  AMBIENCE_PRESETS,
  AMBIENCE_SYNC_EVENT,
  deleteCustomAmbienceTrack,
  getStudioAmbienceEngine,
  loadAmbienceSettings,
  loadCustomAmbienceTrack,
  matchSoundscapeForBook,
  notifyAmbienceAudition,
  saveAmbienceSettings,
  saveCustomAmbienceTrack,
  type AmbienceCategoryId,
  type AmbiencePresetId,
  type AmbienceSettings,
  type CustomTrackInfo,
} from "@/lib/studio-ambience";
import type { Book } from "@/lib/types";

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

/**
 * Always-mounted headless engine lifecycle host inside BookAudioProvider.
 * Keeping this mounted at provider level guarantees entering Focus Mode,
 * minimizing the Voice Dock, or switching between /read and /notes NEVER stops
 * or interrupts the background soundscape.
 */
export function AmbienceEngineHost({
  book,
  voicePlaying,
}: {
  book: Book | null;
  voicePlaying: boolean;
}) {
  const [settings, setSettings] = useState<AmbienceSettings>(() =>
    loadAmbienceSettings(),
  );
  const [auditioning, setAuditioning] = useState(false);
  const [customBlob, setCustomBlob] = useState<Blob | null>(null);
  const [hasCustom, setHasCustom] = useState(false);

  const autoMatch = useMemo(() => matchSoundscapeForBook(getBookCtx(book)), [book]);

  // Listen to settings/audition updates from any AmbienceControl instance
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
    const onFs = () => {
      getStudioAmbienceEngine().ensureContext();
    };
    window.addEventListener(AMBIENCE_SYNC_EVENT, onSync);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener(AMBIENCE_SYNC_EVENT, onSync);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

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
      settings.preset === "auto" ? autoMatch.id : settings.preset;
    void engine.start(resolvedMode);
  }, [
    settings.preset,
    settings.volume,
    settings.syncWithVoice,
    voicePlaying,
    auditioning,
    autoMatch.id,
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
}: {
  book: Book | null;
  voicePlaying: boolean;
  compact?: boolean;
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

  const autoMatch = useMemo(() => matchSoundscapeForBook(getBookCtx(book)), [book]);
  const autoMeta = useMemo(
    () => AMBIENCE_PRESETS.find((p) => p.id === autoMatch.id) ?? AMBIENCE_PRESETS[2],
    [autoMatch.id],
  );

  // Keep local UI synced with persisted settings & custom track
  useEffect(() => {
    let cancelled = false;
    void loadCustomAmbienceTrack().then((res) => {
      if (!cancelled) setCustomTrack(res?.info ?? null);
    });
    const onSync = () => setSettings(loadAmbienceSettings());
    window.addEventListener(AMBIENCE_SYNC_EVENT, onSync);
    return () => {
      cancelled = true;
      window.removeEventListener(AMBIENCE_SYNC_EVENT, onSync);
    };
  }, []);

  // Notify engine host while popover is open for live auditioning
  useEffect(() => {
    notifyAmbienceAudition(open);
    return () => {
      if (open) notifyAmbienceAudition(false);
    };
  }, [open]);

  // Close popover on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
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
    updateSettings({ preset: id });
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
  const activeMeta =
    settings.preset === "custom"
      ? { short: "Custom", emoji: "🎵" }
      : settings.preset === "auto"
        ? { short: autoMeta.short, emoji: "✨" }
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
          compact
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
        <Music2 size={12} className={isActive && voicePlaying ? "animate-pulse" : ""} />
        {!compact && (
          <span className="hidden sm:inline">
            {isActive ? activeMeta.short : "Ambience"}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute bottom-10 right-0 z-50 flex max-h-[84vh] w-[min(448px,92vw)] flex-col gap-2.5 rounded-2xl border ml-hairline bg-surface p-3.5 shadow-paper-lg">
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
                  (isActive
                    ? "bg-oxblood-50 text-oxblood-700"
                    : "bg-parchment-100 text-ink-500")
                }
              >
                {!isActive
                  ? "Off"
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

          {/* Quick Modes: Off | Auto-Match */}
          <div className="grid shrink-0 grid-cols-[0.72fr_1.28fr] gap-1.5">
            {modePresets.map((p) => {
              const selected = settings.preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p.id)}
                  className={
                    "flex flex-col items-start rounded-xl border px-2.5 py-1.5 text-left transition-colors " +
                    (selected
                      ? "border-transparent bg-oxblood-600 text-white shadow-sm"
                      : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                  }
                >
                  <span className="text-xs font-semibold">
                    {p.emoji} {p.label}
                  </span>
                  <span
                    className={
                      "line-clamp-1 text-[10px] leading-tight " +
                      (selected ? "text-white/85" : "text-ink-500")
                    }
                  >
                    {p.id === "auto"
                      ? `${autoMeta.emoji} ${autoMeta.short} · ${autoMatch.reason}`
                      : p.vibe}
                  </span>
                </button>
              );
            })}
          </div>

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
          <div className="max-h-64 min-h-[140px] flex-1 space-y-2.5 overflow-y-auto rounded-xl border ml-hairline bg-parchment-50/40 p-2">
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
      )}
    </div>
  );
}
