"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mic, Radio, Sparkles, User, Users, Volume2, X as XIcon } from "lucide-react";
import {
  DUO_PRESETS,
  type DuoCadence,
  type DuoConfig,
} from "@/lib/studio-duo";
import { STUDIO_VOICES } from "@/lib/studio-voices";
import type { PodcastStyle } from "@/app/api/ai/chapter-podcast/route";

const CADENCE_OPTIONS: Array<{ id: DuoCadence; label: string; desc: string }> = [
  { id: "natural", label: "✨ Natural", desc: "Paragraphs, quotes & headings" },
  { id: "paragraph", label: "¶ Paragraph", desc: "Trade every paragraph" },
  { id: "sentence", label: "⇄ Alternate", desc: "Swap every sentence" },
];

export function DuoControl({
  duoConfig,
  activeSpeakerRole,
  onChangeDuo,
  onSampleVoice,
  onLaunchPodcast,
  modal = false,
  immersive = false,
}: {
  duoConfig: DuoConfig;
  activeSpeakerRole?: "A" | "B";
  onChangeDuo: (patch: Partial<DuoConfig>) => void;
  onSampleVoice?: (voiceId: string) => void;
  onLaunchPodcast?: (style: PodcastStyle) => void;
  modal?: boolean;
  immersive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t)) return;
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

  const usePortal = modal || isNarrow;
  const isDuo = duoConfig.enabled;

  return (
    <div ref={anchorRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={
          isDuo
            ? `Duo Co-Host Mode active (${duoConfig.hostA} & ${duoConfig.hostB}) — tap to configure or launch AI Podcast`
            : "Switch between Solo Narrator, 2-Host Duo Co-Read, or AI Chapter Podcast (NotebookLM-style)"
        }
        className={
          immersive
            ? "inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-all " +
              (isDuo || open
                ? "border-violet-400/60 bg-violet-500/25 text-white shadow-sm"
                : "border-white/12 bg-white/8 text-white/90 hover:bg-white/16")
            : "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors " +
              (isDuo || open
                ? "border-violet-500/45 bg-violet-500/15 text-violet-700 dark:text-violet-300"
                : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
        }
      >
        <Users size={12} className="shrink-0" />
        <span className="truncate">
          {isDuo
            ? `${duoConfig.hostA} & ${duoConfig.hostB}`
            : "Duo"}
        </span>
        {isDuo && activeSpeakerRole && (
          <span
            className={
              "ml-0.5 h-1.5 w-1.5 shrink-0 rounded-full " +
              (activeSpeakerRole === "A" ? "bg-sky-400" : "bg-amber-400")
            }
          />
        )}
      </button>

      {open && (() => {
        const panel = (
          <>
            {usePortal && (
              <div
                aria-hidden="true"
                onClick={() => setOpen(false)}
                className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-[3px]"
              />
            )}
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Duo Co-Host & AI Chapter Podcast"
              className={
                usePortal
                  ? "fixed left-1/2 top-1/2 z-[130] flex max-h-[min(86dvh,640px)] w-[min(430px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-2xl border ml-hairline bg-surface p-4 text-ink-900 shadow-paper-lg"
                  : "absolute bottom-10 right-0 z-[95] flex max-h-[min(580px,calc(100dvh-96px))] w-[min(416px,92vw)] flex-col gap-3 overflow-y-auto rounded-2xl border ml-hairline bg-surface p-4 text-ink-900 shadow-paper-lg"
              }
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                    <Mic size={14} />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-ink-900">
                      Co-Host Duo &amp; AI Podcast
                    </h3>
                    <p className="text-[11px] text-ink-500">
                      2-voice book reading or NotebookLM-style chapter discussion
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Duo studio"
                  className="rounded-lg p-1 text-ink-500 hover:bg-parchment-100"
                >
                  <XIcon size={14} />
                </button>
              </div>

              {/* Solo vs Duo Mode Toggle */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border ml-hairline bg-parchment-50 p-1">
                <button
                  type="button"
                  onClick={() => onChangeDuo({ enabled: false })}
                  className={
                    "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all " +
                    (!isDuo
                      ? "bg-surface text-ink-900 shadow-sm"
                      : "text-ink-600 hover:text-ink-900")
                  }
                >
                  <User size={13} />
                  Solo Narrator
                </button>
                <button
                  type="button"
                  onClick={() => onChangeDuo({ enabled: true })}
                  className={
                    "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all " +
                    (isDuo
                      ? "bg-violet-600 text-white shadow-sm"
                      : "text-ink-600 hover:text-ink-900")
                  }
                >
                  <Users size={13} />
                  Duo Co-Read
                </button>
              </div>

              {/* Studio Host Pair Presets */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-ink-500">
                  Studio Co-Host Pairings
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {DUO_PRESETS.map((p) => {
                    const matched =
                      duoConfig.hostA === p.hostA && duoConfig.hostB === p.hostB;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          onChangeDuo({
                            enabled: true,
                            hostA: p.hostA,
                            hostB: p.hostB,
                          })
                        }
                        className={
                          "flex flex-col items-start rounded-xl border px-2.5 py-1.5 text-left transition-colors " +
                          (matched && isDuo
                            ? "border-violet-500/60 bg-violet-500/12 text-ink-900"
                            : "ml-hairline bg-parchment-50/70 text-ink-800 hover:bg-parchment-100")
                        }
                      >
                        <span className="text-xs font-semibold">{p.label}</span>
                        <span className="line-clamp-1 text-[10px] text-ink-500">
                          {p.tagline}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Host A & Host B Pickers */}
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                    <span>Host A</span>
                    {onSampleVoice && (
                      <button
                        type="button"
                        onClick={() => onSampleVoice(duoConfig.hostA)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold normal-case text-ink-500 hover:text-ink-900"
                      >
                        <Volume2 size={10} /> Test
                      </button>
                    )}
                  </label>
                  <select
                    aria-label="Host A Voice"
                    value={duoConfig.hostA}
                    onChange={(e) => onChangeDuo({ hostA: e.target.value })}
                    className="h-8 w-full rounded-xl border ml-hairline bg-parchment-50 px-2 text-xs font-medium text-ink-900 focus:border-violet-500 focus:outline-none"
                  >
                    {STUDIO_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.short} ({v.accent})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    <span>Host B</span>
                    {onSampleVoice && (
                      <button
                        type="button"
                        onClick={() => onSampleVoice(duoConfig.hostB)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold normal-case text-ink-500 hover:text-ink-900"
                      >
                        <Volume2 size={10} /> Test
                      </button>
                    )}
                  </label>
                  <select
                    aria-label="Host B Voice"
                    value={duoConfig.hostB}
                    onChange={(e) => onChangeDuo({ hostB: e.target.value })}
                    className="h-8 w-full rounded-xl border ml-hairline bg-parchment-50 px-2 text-xs font-medium text-ink-900 focus:border-violet-500 focus:outline-none"
                  >
                    {STUDIO_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.short} ({v.accent})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Turn-Taking Cadence (for Duo Co-Read) */}
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-ink-500">
                  Co-Read Turn Rhythm
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CADENCE_OPTIONS.map((c) => {
                    const active = duoConfig.cadence === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onChangeDuo({ enabled: true, cadence: c.id })}
                        title={c.desc}
                        className={
                          "rounded-xl border px-2 py-1.5 text-center text-[11px] font-semibold transition-colors " +
                          (active && isDuo
                            ? "border-transparent bg-violet-600 text-white"
                            : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                        }
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* NotebookLM-Style AI Chapter Podcast Launcher */}
              {onLaunchPodcast && (
                <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-500/12 via-violet-500/10 to-amber-500/10 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-ink-900">
                      <Radio size={13} className="text-indigo-600 dark:text-indigo-300" />
                      AI Chapter Podcast
                    </span>
                    <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                      NotebookLM-Style
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-ink-600">
                    Hear <strong>{duoConfig.hostA}</strong> &amp; <strong>{duoConfig.hostB}</strong> unpack this chapter in an unscripted two-host audio conversation.
                  </p>
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onLaunchPodcast("deep_dive");
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-2 py-2 text-[11px] font-semibold text-white shadow-sm hover:bg-indigo-700"
                    >
                      <Sparkles size={11} />
                      Deep Dive
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onLaunchPodcast("quick_recap");
                      }}
                      className="rounded-xl border border-indigo-500/30 bg-surface px-2 py-2 text-[11px] font-semibold text-ink-800 hover:bg-parchment-100"
                    >
                      ⚡ Recap
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onLaunchPodcast("debate");
                      }}
                      className="rounded-xl border border-indigo-500/30 bg-surface px-2 py-2 text-[11px] font-semibold text-ink-800 hover:bg-parchment-100"
                    >
                      ⚖️ Debate
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        );
        return usePortal && typeof document !== "undefined"
          ? createPortal(panel, document.body)
          : panel;
      })()}
    </div>
  );
}
