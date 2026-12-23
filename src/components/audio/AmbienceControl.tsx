"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Music2, Trash2, Upload, Volume2, X as XIcon } from "lucide-react";
import {
  AMBIENCE_PRESETS,
  deleteCustomAmbienceTrack,
  getStudioAmbienceEngine,
  loadAmbienceSettings,
  loadCustomAmbienceTrack,
  matchSoundscapeForBook,
  saveAmbienceSettings,
  saveCustomAmbienceTrack,
  type AmbiencePresetId,
  type AmbienceSettings,
  type CustomTrackInfo,
} from "@/lib/studio-ambience";
import type { Book } from "@/lib/types";

export function AmbienceControl({
  book,
  voicePlaying,
}: {
  book: Book | null;
  voicePlaying: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<AmbienceSettings>(() =>
    loadAmbienceSettings(),
  );
  const [customTrack, setCustomTrack] = useState<CustomTrackInfo | null>(null);
  const [customBlob, setCustomBlob] = useState<Blob | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const autoMatch = useMemo(
    () =>
      matchSoundscapeForBook(
        book
          ? {
              title: book.title,
              room: (book.rooms ?? []).join(" "),
              category: (book.life_domains ?? []).join(" "),
              tags: book.fields ?? [],
              authors: book.authors ?? [],
            }
          : null,
      ),
    [book],
  );

  const autoMeta = useMemo(
    () => AMBIENCE_PRESETS.find((p) => p.id === autoMatch.id) ?? AMBIENCE_PRESETS[2],
    [autoMatch.id],
  );

  // Load any saved custom MP3 track from IndexedDB
  useEffect(() => {
    let cancelled = false;
    void loadCustomAmbienceTrack().then((res) => {
      if (!cancelled && res) {
        setCustomTrack(res.info);
        setCustomBlob(res.blob);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Close popover on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Synchronize engine state smoothly with voice playback, settings, and live audition while popover is open
  useEffect(() => {
    const engine = getStudioAmbienceEngine();
    engine.setVolume(settings.volume);
    engine.setVoiceSpeaking(voicePlaying);

    if (settings.preset === "off") {
      engine.stop(650);
      return;
    }

    const shouldPlay = voicePlaying || !settings.syncWithVoice || open;
    if (!shouldPlay) {
      engine.stop(850);
      return;
    }

    if (settings.preset === "custom") {
      if (customBlob || customTrack) {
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
    open,
    autoMatch.id,
    customBlob,
    customTrack,
  ]);

  // Stop ambience gently when leaving the book workspace
  useEffect(() => {
    return () => {
      getStudioAmbienceEngine().stop(500);
    };
  }, []);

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
      setCustomBlob(file);
      updateSettings({ preset: "custom" });
    } catch {
      setUploadError("Could not save custom audio track in this browser.");
    }
  };

  const handleClearCustom = async () => {
    await deleteCustomAmbienceTrack();
    setCustomTrack(null);
    setCustomBlob(null);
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

  return (
    <div ref={popoverRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Background Music & Soundscapes (auto-ducks softly beneath narration)"
        className={
          "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors " +
          (open || isActive
            ? "border-oxblood-600/40 bg-oxblood-50 text-oxblood-700"
            : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
        }
      >
        <Music2 size={12} className={isActive && voicePlaying ? "animate-pulse" : ""} />
        <span className="hidden sm:inline">
          {isActive ? activeMeta.short : "Ambience"}
        </span>
      </button>

      {open && (
        <div className="absolute bottom-10 right-0 z-50 w-80 max-w-[92vw] rounded-2xl border ml-hairline bg-surface p-4 shadow-paper-lg">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-900">
              <Music2 size={14} className="text-oxblood-600" />
              Background Soundscape
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 text-ink-500 hover:bg-parchment-100"
              aria-label="Close ambience menu"
            >
              <XIcon size={14} />
            </button>
          </div>

          <p className="mt-1 text-[11px] text-ink-500">
            Auto-matched for this book:{" "}
            <strong className="text-ink-800">
              {autoMeta.emoji} {autoMeta.label}
            </strong>{" "}
            ({autoMatch.reason})
          </p>

          {/* Preset Grid */}
          <div className="mt-3 grid grid-cols-2 gap-1.5">
            {AMBIENCE_PRESETS.map((p) => {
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
                      "text-[10px] leading-tight " +
                      (selected ? "text-white/80" : "text-ink-500")
                    }
                  >
                    {p.id === "auto" ? `${autoMeta.short} · ${autoMatch.reason}` : p.vibe}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom MP3 Track */}
          <div className="mt-3 rounded-xl border ml-hairline bg-parchment-50/70 p-2.5">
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
          <div className="mt-3">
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
          <label className="mt-2.5 flex cursor-pointer items-center justify-between gap-2 border-t ml-hairline pt-2.5 text-xs text-ink-700">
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
