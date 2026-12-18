/**
 * Studio Neural TTS Catalog & Text Preparation (Client + Server safe constants).
 * Mirrors Chapter Reader Studio's 13 neural voices (including Nigerian Ezinne & Abeo).
 */

export interface StudioVoiceInfo {
  id: string;
  label: string;
  short: string;
  accent: string;
  gender: "Female" | "Male";
  edgeVoice: string;
}

export const STUDIO_VOICES: StudioVoiceInfo[] = [
  {
    id: "Ava",
    label: "Ava · Warm Storyteller (US Female)",
    short: "Ava (US F)",
    accent: "American",
    gender: "Female",
    edgeVoice: "en-US-AvaNeural",
  },
  {
    id: "Andrew",
    label: "Andrew · Audiobook Narrator (US Male)",
    short: "Andrew (US M)",
    accent: "American",
    gender: "Male",
    edgeVoice: "en-US-AndrewNeural",
  },
  {
    id: "Ezinne",
    label: "Ezinne · Expressive Nigerian (NG Female)",
    short: "Ezinne (NG F)",
    accent: "Nigerian",
    gender: "Female",
    edgeVoice: "en-NG-EzinneNeural",
  },
  {
    id: "Abeo",
    label: "Abeo · Resonant Nigerian (NG Male)",
    short: "Abeo (NG M)",
    accent: "Nigerian",
    gender: "Male",
    edgeVoice: "en-NG-AbeoNeural",
  },
  {
    id: "Christopher",
    label: "Christopher · Deep Baritone (US Male)",
    short: "Christopher (US M)",
    accent: "American",
    gender: "Male",
    edgeVoice: "en-US-ChristopherNeural",
  },
  {
    id: "Aria",
    label: "Aria · Crisp Presenter (US Female)",
    short: "Aria (US F)",
    accent: "American",
    gender: "Female",
    edgeVoice: "en-US-AriaNeural",
  },
  {
    id: "Steffan",
    label: "Steffan · Calm Documentary (US Male)",
    short: "Steffan (US M)",
    accent: "American",
    gender: "Male",
    edgeVoice: "en-US-SteffanNeural",
  },
  {
    id: "Libby",
    label: "Libby · Bright British (UK Female)",
    short: "Libby (UK F)",
    accent: "British",
    gender: "Female",
    edgeVoice: "en-GB-LibbyNeural",
  },
  {
    id: "Ryan",
    label: "Ryan · Classic British (UK Male)",
    short: "Ryan (UK M)",
    accent: "British",
    gender: "Male",
    edgeVoice: "en-GB-RyanNeural",
  },
  {
    id: "Sonia",
    label: "Sonia · Warm British (UK Female)",
    short: "Sonia (UK F)",
    accent: "British",
    gender: "Female",
    edgeVoice: "en-GB-SoniaNeural",
  },
  {
    id: "Emily",
    label: "Emily · Soft Irish (IE Female)",
    short: "Emily (IE F)",
    accent: "Irish",
    gender: "Female",
    edgeVoice: "en-IE-EmilyNeural",
  },
  {
    id: "Connor",
    label: "Connor · Smooth Irish (IE Male)",
    short: "Connor (IE M)",
    accent: "Irish",
    gender: "Male",
    edgeVoice: "en-IE-ConnorNeural",
  },
  {
    id: "Natasha",
    label: "Natasha · Clear Australian (AU Female)",
    short: "Natasha (AU F)",
    accent: "Australian",
    gender: "Female",
    edgeVoice: "en-AU-NatashaNeural",
  },
];

export const STUDIO_SPEEDS = [
  0.75, 0.9, 1.0, 1.1, 1.25, 1.4, 1.6, 1.8, 2.0,
] as const;

const VOICE_ALIASES: Record<string, string> = {
  Guy: "Andrew",
  JennyNeural: "Ava",
  Cori: "Sonia",
  Alba: "Libby",
  Jenny: "Emily",
  Alan: "Ryan",
  Northern: "Christopher",
  Zira: "Aria",
  David: "Steffan",
};

export function normalizeStudioVoice(voiceId?: string | null): StudioVoiceInfo {
  const raw = String(voiceId ?? "").trim();
  const resolved = VOICE_ALIASES[raw] ?? raw;
  return (
    STUDIO_VOICES.find((v) => v.id === resolved || v.edgeVoice === resolved) ??
    STUDIO_VOICES[0]
  );
}

const GLUED_SCRIPTURE_SUFFIX =
  /^(.+[.?!,;:])([1-3]?[A-Za-z]{2,9}\.?\d+:\d+(?:-\d+)?)$/;
const STANDALONE_COMPACT_REF =
  /^[1-3]?[A-Za-z]{2,9}\.?\d+:\d+(?:-\d+)?[,;.]?$/;

/**
 * Clean glued scripture references (e.g. "him.Rom.5:9") and footnote numbers
 * ("fact.12") while keeping strict 1-to-1 token alignment with `rawText.split(/\s+/)`.
 */
export function cleanSpokenTokens(rawText: string): {
  displayWords: string[];
  spokenWords: string[];
  spokenText: string;
} {
  const sanitized = rawText
    .replace(/[\x00-\x1f\x7f-\x9f\u00ad\ue000-\uf8ff]/g, " ")
    .replace(/ﬁ/g, "fi")
    .replace(/ﬂ/g, "fl")
    .replace(/ﬀ/g, "ff")
    .replace(/ﬃ/g, "ffi")
    .replace(/ﬄ/g, "ffl")
    .trim();

  if (!sanitized) {
    return { displayWords: [], spokenWords: [], spokenText: "" };
  }

  const displayWords = sanitized.split(/\s+/).filter(Boolean);
  const spokenWords = displayWords.map((tok) => {
    const m = GLUED_SCRIPTURE_SUFFIX.exec(tok);
    if (m) return m[1];
    if (STANDALONE_COMPACT_REF.test(tok)) return "...";
    return tok.replace(/([.?!,;:])\d{1,3}$/, "$1");
  });

  // Normalize ALL-CAPS headings so neural voices don't drop into robotic announcer pitch
  const alphaWords = spokenWords.filter((w) => /[A-Za-z]/.test(w));
  const upperCount = alphaWords.filter((w) => w === w.toUpperCase() && /[A-Z]/.test(w)).length;
  const normalizedWords =
    alphaWords.length >= 3 && upperCount / alphaWords.length > 0.75
      ? spokenWords.map((w, idx) => {
          if (w.length <= 3 && /\d/.test(w)) return w;
          const lower = w.toLowerCase();
          return idx === 0
            ? lower.charAt(0).toUpperCase() + lower.slice(1)
            : lower;
        })
      : spokenWords;

  return {
    displayWords,
    spokenWords: normalizedWords,
    spokenText: normalizedWords.join(" "),
  };
}

export function hasSpeakableWords(text: string): boolean {
  return /[A-Za-z]{2,}/.test(text);
}
