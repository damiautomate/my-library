"use client";

import { normalizeStudioVoice, STUDIO_VOICES } from "@/lib/studio-voices";

export type DuoCadence = "natural" | "paragraph" | "sentence";

export interface DuoConfig {
  enabled: boolean;
  hostA: string;
  hostB: string;
  cadence: DuoCadence;
}

export interface DuoPreset {
  id: string;
  label: string;
  hostA: string;
  hostB: string;
  tagline: string;
}

export const DUO_PRESETS: DuoPreset[] = [
  {
    id: "andrew_ava",
    label: "Andrew & Ava",
    hostA: "Andrew",
    hostB: "Ava",
    tagline: "Warm NotebookLM-style US duo",
  },
  {
    id: "steffan_aria",
    label: "Steffan & Aria",
    hostA: "Steffan",
    hostB: "Aria",
    tagline: "Crisp documentary & newsroom hosts",
  },
  {
    id: "ryan_libby",
    label: "Ryan & Libby",
    hostA: "Ryan",
    hostB: "Libby",
    tagline: "Refined British literary co-hosts",
  },
  {
    id: "abeo_ezinne",
    label: "Abeo & Ezinne",
    hostA: "Abeo",
    hostB: "Ezinne",
    tagline: "Expressive Nigerian studio duo",
  },
  {
    id: "brian_jenny",
    label: "Brian & Jenny",
    hostA: "Brian",
    hostB: "Jenny",
    tagline: "Calm late-night storytelling pair",
  },
];

export const DUO_SYNC_EVENT = "ml:studio-duo-change";
const DUO_STORAGE_KEY = "ml.studio.duo.v1";

export const DEFAULT_DUO_CONFIG: DuoConfig = {
  enabled: false,
  hostA: "Andrew",
  hostB: "Ava",
  cadence: "natural",
};

export function loadDuoConfig(): DuoConfig {
  if (typeof window === "undefined") return { ...DEFAULT_DUO_CONFIG };
  try {
    const raw = window.localStorage.getItem(DUO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DUO_CONFIG };
    const p = JSON.parse(raw) as Partial<DuoConfig>;
    const cadence: DuoCadence =
      p.cadence === "paragraph" || p.cadence === "sentence" ? p.cadence : "natural";
    return {
      enabled: Boolean(p.enabled),
      hostA: normalizeStudioVoice(p.hostA || DEFAULT_DUO_CONFIG.hostA).id,
      hostB: normalizeStudioVoice(p.hostB || DEFAULT_DUO_CONFIG.hostB).id,
      cadence,
    };
  } catch {
    return { ...DEFAULT_DUO_CONFIG };
  }
}

export function saveDuoConfig(cfg: DuoConfig): DuoConfig {
  const normalized: DuoConfig = {
    enabled: Boolean(cfg.enabled),
    hostA: normalizeStudioVoice(cfg.hostA).id,
    hostB: normalizeStudioVoice(cfg.hostB).id,
    cadence:
      cfg.cadence === "paragraph" || cfg.cadence === "sentence"
        ? cfg.cadence
        : "natural",
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(DUO_STORAGE_KEY, JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent(DUO_SYNC_EVENT, { detail: normalized }));
    } catch {}
  }
  return normalized;
}

export interface SentenceShapeForDuo {
  text: string;
  bbox?: [number, number, number, number] | null;
}

export interface ResolvedDuoSpeaker {
  role: "A" | "B";
  voiceId: string;
  shortName: string;
}

function isQuoteSentence(text: string): boolean {
  const t = text.trim();
  return /^["“‘'«]/.test(t) || /["”]/.test(t.slice(0, 60));
}

function isShortHeading(text: string): boolean {
  const t = text.trim();
  const words = t.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 9 && !/[.!?]$/.test(t);
}

/**
 * Deterministic co-host speaker assignment for a sentence on a given page.
 * Because it is pure and deterministic, BOTH active playback and parallel
 * advance lookahead buffering always pick the exact same host voice ahead of time.
 */
export function resolveDuoSpeaker(
  sentences: SentenceShapeForDuo[],
  page: number,
  sentenceIndex: number,
  config: DuoConfig,
  soloVoiceId: string,
): ResolvedDuoSpeaker {
  if (!config.enabled) {
    const v = normalizeStudioVoice(soloVoiceId);
    return { role: "A", voiceId: v.id, shortName: v.short };
  }

  const hostA = normalizeStudioVoice(config.hostA);
  const hostB = normalizeStudioVoice(config.hostB);
  const pick = (role: "A" | "B"): ResolvedDuoSpeaker =>
    role === "A"
      ? { role: "A", voiceId: hostA.id, shortName: hostA.short }
      : { role: "B", voiceId: hostB.id, shortName: hostB.short };

  const safeIdx = Math.max(0, Math.min(sentenceIndex, Math.max(0, sentences.length - 1)));
  if (sentences.length === 0) return pick("A");

  // Alternate starting role cleanly across page numbers so page flips feel seamless
  let role: "A" | "B" = page % 2 === 1 ? "A" : "B";
  if (config.cadence === "sentence") {
    return pick((safeIdx + (page % 2)) % 2 === 0 ? "A" : "B");
  }

  let wordsInTurn = 0;
  let sentsInTurn = 0;
  let prevWasQuote = false;

  for (let i = 0; i <= safeIdx; i++) {
    const cur = sentences[i];
    const prev = i > 0 ? sentences[i - 1] : null;
    const text = (cur?.text ?? "").trim();
    const wordCount = text ? text.split(/\s+/).length : 0;
    const curIsQuote = isQuoteSentence(text);

    // Detect visual paragraph gap via normalized PDF bbox (y0 vs prev.y1)
    let paraBreak = false;
    if (prev?.bbox && cur?.bbox) {
      const prevH = Math.max(0.012, prev.bbox[3] - prev.bbox[1]);
      const gap = cur.bbox[1] - prev.bbox[3];
      if (gap > Math.min(0.035, prevH * 0.65) || gap < -0.1) {
        paraBreak = true;
      }
    }

    if (i > 0) {
      let shouldSwap = false;
      if (config.cadence === "paragraph") {
        shouldSwap = paraBreak || sentsInTurn >= 3 || wordsInTurn >= 55;
      } else {
        // "natural" NotebookLM-inspired rhythm:
        // - Switch for direct quotes/scripture contrast
        // - Switch after short headings so the second host expands on the heading
        // - Switch on paragraph breaks once the current host had a real thought (>= 16 words)
        // - Switch after ~38 words or 2-3 sentences so both voices stay lively and conversational
        const prevHeading = prev ? isShortHeading(prev.text) : false;
        if (prevHeading) shouldSwap = true;
        else if (curIsQuote !== prevWasQuote && wordsInTurn >= 10) shouldSwap = true;
        else if (paraBreak && wordsInTurn >= 16) shouldSwap = true;
        else if (wordsInTurn >= 38 || sentsInTurn >= 3) shouldSwap = true;
      }
      if (shouldSwap) {
        role = role === "A" ? "B" : "A";
        wordsInTurn = 0;
        sentsInTurn = 0;
      }
    }

    wordsInTurn += wordCount;
    sentsInTurn += 1;
    prevWasQuote = curIsQuote;
  }

  return pick(role);
}

/** Pick a best-matching local Web Speech voice when genuinely offline (same gender!) */
export function pickMatchingDeviceVoice(targetVoiceId: string): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const target = STUDIO_VOICES.find((v) => v.id === targetVoiceId) ?? normalizeStudioVoice(targetVoiceId);
  const wantMale = target.gender === "Male";
  const enVoices = voices.filter((v) => /^en/i.test(v.lang));
  const pool = enVoices.length ? enVoices : voices;

  const maleHints = /(david|mark|andrew|guy|brian|steffan|ryan|daniel|george|james|male)/i;
  const femaleHints = /(zira|ava|aria|jenny|sonia|libby|samantha|victoria|female|natasha|hazel)/i;
  const byGender = pool.find((v) => (wantMale ? maleHints.test(v.name) : femaleHints.test(v.name)));
  return byGender ?? pool[0] ?? null;
}
