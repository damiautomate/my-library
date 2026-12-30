"use client";

/**
 * Studio Ambient Soundscape Engine
 * 43 lush, structured Web Audio generative soundscapes across 8 categories:
 * Epic Cinema & Drama, Lively & Energetic, Dramatic Story Scenes,
 * Keys & Piano, Worship & Strings, Chill & Lo-Fi, Acoustic & Cozy, Nature & Focus
 * + Anti-Clustering AI Dynamic Score Director + AI Mix Bias + Smooth Crossfades
 * + Stereo Hall Reverb & Tape Delay + Custom MP3 persisted in IndexedDB.
 */

export type AmbienceVibeBias = "balanced" | "lively" | "cinematic" | "calm";

export type AmbienceCategoryId =
  | "all"
  | "cinema"
  | "lively"
  | "scene"
  | "keys"
  | "worship"
  | "chill"
  | "acoustic"
  | "nature";

export type ConcreteSoundscapeId =
  | "cinema_pulse"
  | "heroic_strings"
  | "mystery_thriller"
  | "royal_fanfare"
  | "scifi_odyssey"
  | "cinema_piano_strings"
  | "tribal_drums"
  | "celtic_horizon"
  | "afro_marimba"
  | "indie_strums"
  | "funky_rhodes"
  | "bright_piano_arp"
  | "adventure_quest"
  | "gospel_organ"
  | "whimsical_pizz"
  | "sunset_bossa"
  | "synthwave_drive"
  | "storm_drama"
  | "epiphany_swell"
  | "noir_detective"
  | "heartbeat_tension"
  | "jazz_hop"
  | "grand_keys"
  | "midnight_rhodes"
  | "soaking_keys"
  | "rain_piano"
  | "velvet_celesta"
  | "sanctuary"
  | "cathedral_strings"
  | "golden_cello"
  | "celestial_shimmer"
  | "dawn_choir"
  | "lofi_groove"
  | "lofi"
  | "cafe_jazz"
  | "synth_horizon"
  | "nylon_guitar"
  | "harp_kalimba"
  | "hearth_keys"
  | "rain"
  | "night_storm"
  | "ocean"
  | "focus";

export type AmbiencePresetId = "off" | "auto" | ConcreteSoundscapeId | "custom";

export interface AmbienceCategoryMeta {
  id: AmbienceCategoryId;
  label: string;
  full?: string;
  emoji: string;
}

export interface AmbiencePresetMeta {
  id: Exclude<AmbiencePresetId, "custom">;
  cat: "mode" | Exclude<AmbienceCategoryId, "all">;
  label: string;
  short: string;
  emoji: string;
  vibe: string;
}

export const AMBIENCE_CATEGORIES: AmbienceCategoryMeta[] = [
  { id: "all", label: "All", emoji: "✨" },
  { id: "cinema", label: "Cinema", full: "Epic Cinema & Drama", emoji: "🎬" },
  { id: "lively", label: "Lively", full: "Lively & Energetic", emoji: "⚡" },
  { id: "scene", label: "Scenes", full: "Dramatic Story Scenes", emoji: "🎭" },
  { id: "keys", label: "Keys", full: "Keys & Piano", emoji: "🎹" },
  { id: "worship", label: "Worship", full: "Worship & Strings", emoji: "🕊️" },
  { id: "chill", label: "Chill", full: "Chill & Lo-Fi", emoji: "☕" },
  { id: "acoustic", label: "Acoustic", full: "Acoustic & Cozy", emoji: "🎸" },
  { id: "nature", label: "Nature", full: "Nature & Focus", emoji: "🌧️" },
];

export const AMBIENCE_PRESETS: AmbiencePresetMeta[] = [
  // Quick modes (pinned at top)
  { id: "off", cat: "mode", label: "Off", short: "Off", emoji: "🔇", vibe: "Pure voice only" },
  { id: "auto", cat: "mode", label: "AI Dynamic Score", short: "AI Score", emoji: "✨", vibe: "Auto-changes mood per chapter & scene" },

  // 1. Epic Cinema & Drama
  { id: "cinema_pulse", cat: "cinema", label: "Epic Trailer Pulse", short: "Epic Pulse", emoji: "🎬", vibe: "Hans-style brass & 16th ostinato" },
  { id: "heroic_strings", cat: "cinema", label: "Hero's Rising Orchestra", short: "Heroic", emoji: "🎻", vibe: "Sweeping strings & French horn" },
  { id: "mystery_thriller", cat: "cinema", label: "Suspense & Mystery", short: "Thriller", emoji: "🕵️", vibe: "Pizzicato & clockwork tension" },
  { id: "royal_fanfare", cat: "cinema", label: "Royal Triumph Fanfare", short: "Fanfare", emoji: "👑", vibe: "Majestic brass & march pulse" },
  { id: "scifi_odyssey", cat: "cinema", label: "Sci-Fi Odyssey", short: "Odyssey", emoji: "🚀", vibe: "Cosmic synth & shimmering arp" },
  { id: "cinema_piano_strings", cat: "cinema", label: "Tender Cinema Strings", short: "Cinema Piano", emoji: "🎞️", vibe: "Emotional film piano & swelling strings" },
  { id: "tribal_drums", cat: "cinema", label: "Epic War Drums & Horn", short: "War Drums", emoji: "🥁", vibe: "Rhythmic taiko/djembe & resonant horn" },
  { id: "celtic_horizon", cat: "cinema", label: "Celtic Horizon Strings", short: "Celtic", emoji: "🏔️", vibe: "Soaring modal strings & frame drum" },

  // 2. Lively & Energetic
  { id: "afro_marimba", cat: "lively", label: "Afro-Marimba Groove", short: "Marimba", emoji: "🌞", vibe: "Joyful woody groove & shaker" },
  { id: "indie_strums", cat: "lively", label: "Upbeat Indie Strums", short: "Indie Strums", emoji: "🎸", vibe: "Bright feel-good montage" },
  { id: "funky_rhodes", cat: "lively", label: "Funky Rhodes Groove", short: "Funky Rhodes", emoji: "🎹", vibe: "Playful neo-soul pocket" },
  { id: "bright_piano_arp", cat: "lively", label: "Bright Piano Arps", short: "Piano Arps", emoji: "⚡", vibe: "Fast sparkling motion" },
  { id: "adventure_quest", cat: "lively", label: "Adventure Quest Folk", short: "Quest Folk", emoji: "🧭", vibe: "Lute pluck & frame drum" },
  { id: "gospel_organ", cat: "lively", label: "Warm Soul Organ & Keys", short: "Soul Organ", emoji: "🔥", vibe: "Rich B3 organ swell & joyful gospel turns" },
  { id: "whimsical_pizz", cat: "lively", label: "Playful Story Pizzicato", short: "Whimsical", emoji: "🎭", vibe: "Bouncy plucked strings & marimba wink" },
  { id: "sunset_bossa", cat: "lively", label: "Sunset Bossa Nova", short: "Bossa Nova", emoji: "🌴", vibe: "Syncopated nylon guitar & warm bass" },
  { id: "synthwave_drive", cat: "lively", label: "Neon Synthwave Drive", short: "Synthwave", emoji: "⚡", vibe: "Pulsing retro bass & lush stereo pads" },

  // 3. Dramatic Story Scenes
  { id: "storm_drama", cat: "scene", label: "Storm Confrontation", short: "Storm Drama", emoji: "⛈️", vibe: "Rain & driving cello drama" },
  { id: "epiphany_swell", cat: "scene", label: "Breakthrough Epiphany", short: "Epiphany", emoji: "✨", vibe: "Piano blooming into choir" },
  { id: "noir_detective", cat: "scene", label: "Detective Noir Jazz", short: "Noir Jazz", emoji: "🎷", vibe: "Moody horn & walking bass" },
  { id: "heartbeat_tension", cat: "scene", label: "Heartbeat Countdown", short: "Heartbeat", emoji: "💓", vibe: "Deep pulse & precision ticks" },
  { id: "jazz_hop", cat: "scene", label: "Midnight Trumpet Jazz-Hop", short: "Jazz-Hop", emoji: "🎺", vibe: "Muted horn melody & warm brushed groove" },

  // 4. Keys & Piano
  { id: "grand_keys", cat: "keys", label: "Grand Sustain Keys", short: "Grand Keys", emoji: "🎹", vibe: "8-bar concert piano & melody" },
  { id: "midnight_rhodes", cat: "keys", label: "Midnight Rhodes", short: "Rhodes", emoji: "🌙", vibe: "Warm FM electric keys & tremolo" },
  { id: "soaking_keys", cat: "keys", label: "Soaking Worship Keys", short: "Soaking Keys", emoji: "🕊️", vibe: "Long devotional piano + pad" },
  { id: "rain_piano", cat: "keys", label: "Rainy Window Piano", short: "Rain Piano", emoji: "🌧️", vibe: "Cozy rainfall + felt keys" },
  { id: "velvet_celesta", cat: "keys", label: "Velvet Keys & Celesta", short: "Celesta", emoji: "✨", vibe: "Muted keys + glass bell echo" },

  // 5. Worship & Strings
  { id: "sanctuary", cat: "worship", label: "Sanctuary Pad", short: "Sanctuary", emoji: "⛪", vibe: "Warm contemplative pad" },
  { id: "cathedral_strings", cat: "worship", label: "Cathedral Strings", short: "Strings", emoji: "🎻", vibe: "Lush bowed strings & organ" },
  { id: "golden_cello", cat: "worship", label: "Golden Hour Cello", short: "Cello", emoji: "🌅", vibe: "Expressive low solo cello" },
  { id: "celestial_shimmer", cat: "worship", label: "Celestial Shimmer", short: "Shimmer", emoji: "🌌", vibe: "Airy octave-up ambient wash" },
  { id: "dawn_choir", cat: "worship", label: "Dawn Choir Hum", short: "Choir", emoji: "🌤️", vibe: "Soft breathing vocal pad" },

  // 6. Chill & Lo-Fi
  { id: "lofi_groove", cat: "chill", label: "Dusty Lo-Fi Groove", short: "Lo-Fi Beat", emoji: "🎧", vibe: "Rhodes, vinyl & soft brushed beat" },
  { id: "lofi", cat: "chill", label: "Lo-Fi Keys (No Beat)", short: "Lo-Fi Keys", emoji: "☕", vibe: "Warm electric chords & vinyl" },
  { id: "cafe_jazz", cat: "chill", label: "Late-Night Cafe Jazz", short: "Cafe Jazz", emoji: "🎷", vibe: "Jazz Rhodes, upright bass & brush" },
  { id: "synth_horizon", cat: "chill", label: "Analog Horizon", short: "Horizon", emoji: "🌆", vibe: "Warm Juno synth + gentle arp" },

  // 7. Acoustic & Cozy
  { id: "nylon_guitar", cat: "acoustic", label: "Warm Nylon Guitar", short: "Guitar", emoji: "🎸", vibe: "Fingerpicked 8-bar acoustic" },
  { id: "harp_kalimba", cat: "acoustic", label: "Harp & Kalimba", short: "Harp", emoji: "🪕", vibe: "Sweeping harp & wooden chimes" },
  { id: "hearth_keys", cat: "acoustic", label: "Fireplace & Keys", short: "Fireplace", emoji: "🔥", vibe: "Crackling hearth + upright piano" },

  // 8. Nature & Focus
  { id: "rain", cat: "nature", label: "Window Rain", short: "Rain", emoji: "💧", vibe: "Cozy soft rainfall on glass" },
  { id: "night_storm", cat: "nature", label: "Rain & Distant Thunder", short: "Thunder", emoji: "⛈️", vibe: "Night rain & far-off thunder" },
  { id: "ocean", cat: "nature", label: "Ocean Waves", short: "Ocean", emoji: "🌊", vibe: "Slow rolling shoreline tide" },
  { id: "focus", cat: "nature", label: "Brown Noise Focus", short: "Focus", emoji: "🧠", vibe: "Velvet deep focus rumble" },
];

export const CONCRETE_SOUNDSCAPE_IDS: ConcreteSoundscapeId[] = AMBIENCE_PRESETS
  .filter((p): p is AmbiencePresetMeta & { id: ConcreteSoundscapeId } => p.cat !== "mode")
  .map((p) => p.id);

export interface BookAmbienceContext {
  title?: string;
  room?: string;
  category?: string;
  tags?: string[];
  authors?: string[];
  chapterTitle?: string;
  excerpt?: string;
  page?: number;
  previousPreset?: string | null;
  recentPresets?: string[];
  recentCategories?: string[];
  vibeBias?: AmbienceVibeBias;
}

export interface DirectedSoundScore {
  id: ConcreteSoundscapeId;
  category?: string;
  mood: string;
  reason: string;
  sceneAnalysis?: string;
  energy: "calm" | "lively" | "dramatic";
  source: "ai" | "local";
  decision?: "stay" | "transition";
  scoring?: boolean;
  fallbackReason?: string;
  continuityCount?: number;
  page?: number;
}

export const AMBIENCE_DIRECTOR_EVENT = "ml:studio-ambience-director";

export interface CustomTrackInfo {
  name: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface AmbienceSettings {
  preset: AmbiencePresetId;
  volume: number; // 0..100
  syncWithVoice: boolean;
  vibeBias?: AmbienceVibeBias;
  pinned?: boolean;
  pinnedPreset?: ConcreteSoundscapeId | null;
}

const STORAGE_KEY = "ml.studio.ambience.v1";
const IDB_NAME = "studio-ambience-db";
const IDB_STORE = "tracks";
const CUSTOM_KEY = "custom-track";
export const AMBIENCE_SYNC_EVENT = "ml:studio-ambience-change";
export const AMBIENCE_PLAYSTATE_EVENT = "ml:studio-ambience-playstate";

function createSilentKeepaliveWavUrl(durationSec = 10): string | null {
  if (typeof window === "undefined" || typeof Blob === "undefined") return null;
  const sampleRate = 8000;
  const dataSize = sampleRate * durationSec;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  new Uint8Array(buf, 44).fill(0x80);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

function normalizeVibeBias(raw: unknown): AmbienceVibeBias {
  if (raw === "lively" || raw === "cinematic" || raw === "calm") return raw;
  return "balanced";
}

function normalizePresetId(raw: unknown): AmbiencePresetId {
  if (typeof raw !== "string") return "off";
  if (raw === "piano") return "grand_keys";
  if (raw === "custom" || AMBIENCE_PRESETS.some((p) => p.id === raw)) {
    return raw as AmbiencePresetId;
  }
  return "off";
}

export function loadAmbienceSettings(): AmbienceSettings {
  if (typeof window === "undefined") {
    return { preset: "off", volume: 50, syncWithVoice: true, vibeBias: "balanced", pinned: false, pinnedPreset: null };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AmbienceSettings>;
      const pinnedRaw = typeof p.pinnedPreset === "string" && CONCRETE_SOUNDSCAPE_IDS.includes(p.pinnedPreset as ConcreteSoundscapeId)
        ? (p.pinnedPreset as ConcreteSoundscapeId)
        : null;
      return {
        preset: normalizePresetId(p.preset),
        volume:
          typeof p.volume === "number" && Number.isFinite(p.volume)
            ? Math.max(0, Math.min(100, Math.round(p.volume)))
            : 50,
        syncWithVoice: p.syncWithVoice !== false,
        vibeBias: normalizeVibeBias(p.vibeBias),
        pinned: Boolean(p.pinned && pinnedRaw),
        pinnedPreset: pinnedRaw,
      };
    }
  } catch {}
  return { preset: "off", volume: 50, syncWithVoice: true, vibeBias: "balanced", pinned: false, pinnedPreset: null };
}

export function saveAmbienceSettings(next: AmbienceSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(AMBIENCE_SYNC_EVENT, { detail: next }));
  } catch {}
}

export function notifyAmbienceAudition(auditioning: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent(AMBIENCE_SYNC_EVENT, { detail: { auditioning } }),
    );
  } catch {}
}

interface SceneBucket {
  re: RegExp;
  mood: string;
  reason: string;
  energy: "calm" | "lively" | "dramatic";
  tracks: ConcreteSoundscapeId[];
}

const SCENE_BUCKETS: SceneBucket[] = [
  {
    re: /\b(warfare|battle|fight|combat|confront|enemy|enemies|satan|devil|sin|wicked|evil|storm|crisis|warning|danger|tempt|attack|fear|threat|darkness|destroy|rebel|prison|bondage|captive|trial|urgent|emergency)\b/g,
    mood: "High Drama",
    reason: "Tension & confrontation in this section",
    energy: "dramatic",
    tracks: ["cinema_pulse", "storm_drama", "heartbeat_tension"],
  },
  {
    re: /\b(victory|triumph|glory|kingdom|throne|champion|overcome|authority|reign|crown|conquer|mighty|power|ruler|dominion|win|winner|hero|majesty|exalt|sovereign|rise|rising)\b/g,
    mood: "Triumphant",
    reason: "Victory & rising momentum",
    energy: "dramatic",
    tracks: ["royal_fanfare", "heroic_strings", "epiphany_swell"],
  },
  {
    re: /\b(mystery|secret|hidden|shadow|crime|clue|investigate|detective|conspiracy|betray|trap|doubt|suspect|deception|lie|lying|mask|whisper|unknown|puzzle|riddle)\b/g,
    mood: "Suspenseful",
    reason: "Mystery & tension beneath the lines",
    energy: "dramatic",
    tracks: ["mystery_thriller", "noir_detective", "heartbeat_tension"],
  },
  {
    re: /\b(breakthrough|revelation|light|awaken|miracle|transform|vision|epiphany|destiny|calling|open|heaven|glorious|realize|discover|unlock|shift|rebirth|newness|born again)\b/g,
    mood: "Breakthrough",
    reason: "Revelation & uplifting bloom",
    energy: "dramatic",
    tracks: ["epiphany_swell", "heroic_strings", "bright_piano_arp"],
  },
  {
    re: /\b(joy|celebrat|laugh|laughter|energy|morning|abundance|harvest|gratitude|thank|smile|fun|praise|rejoice|sing|dance|delight|blessing|cheer|happy|bright)\b/g,
    mood: "Joyful Groove",
    reason: "Celebratory & uplifting energy",
    energy: "lively",
    tracks: ["afro_marimba", "indie_strums", "bright_piano_arp"],
  },
  {
    re: /\b(action|momentum|hustle|growth|habit|sprint|execute|execution|productiv|launch|discipline|focus|build|create|work|move|fast|speed|goal|plan|step|start|energy|drive)\b/g,
    mood: "Forward Drive",
    reason: "Active momentum & execution",
    energy: "lively",
    tracks: ["bright_piano_arp", "funky_rhodes", "cinema_pulse"],
  },
  {
    re: /\b(adventure|journey|quest|explore|travel|path|road|mountain|ocean|sea|island|legend|courage|bold|brave|eagle|fly|flight|wings|expedition|frontier)\b/g,
    mood: "Adventure",
    reason: "Journey & bold exploration",
    energy: "lively",
    tracks: ["adventure_quest", "heroic_strings", "indie_strums"],
  },
  {
    re: /\b(future|science|space|star|planet|tech|technology|digital|ai|robot|innovat|universe|cosmos|quantum|system|signal|design|network|cyber|data|code|software)\b/g,
    mood: "Futuristic",
    reason: "Sci-fi & big-idea horizon",
    energy: "lively",
    tracks: ["scifi_odyssey", "synth_horizon", "bright_piano_arp"],
  },
  {
    re: /\b(business|boardroom|finance|money|wealth|sales|marketing|startup|entrepreneur|million|offer|funnel|company|client|revenue|profit|leadership|negotiat|market|invest|hormozi|gerber|brunson|blount|rohn|hill|priestley)\b/g,
    mood: "Sharp Groove",
    reason: "Business strategy & playbooks",
    energy: "lively",
    tracks: ["funky_rhodes", "midnight_rhodes", "cafe_jazz"],
  },
  {
    re: /\b(warfare|battle|fight|combat|confront|enemy|enemies|satan|devil|sin|wicked|evil|storm|crisis|warning|danger|tempt|attack|fear|threat|darkness|destroy|rebel|prison|bondage|captive|trial|urgent|emergency)\b/g,
    mood: "High Drama",
    reason: "Tension & confrontation in this section",
    energy: "dramatic",
    tracks: ["tribal_drums", "cinema_pulse", "storm_drama", "heartbeat_tension"],
  },
  {
    re: /\b(victory|triumph|glory|kingdom|throne|champion|overcome|authority|reign|crown|conquer|mighty|power|ruler|dominion|win|winner|hero|majesty|exalt|sovereign|rise|rising)\b/g,
    mood: "Triumphant",
    reason: "Victory & rising momentum",
    energy: "dramatic",
    tracks: ["royal_fanfare", "heroic_strings", "gospel_organ", "tribal_drums", "celtic_horizon"],
  },
  {
    re: /\b(mystery|secret|hidden|shadow|crime|clue|investigate|detective|conspiracy|betray|trap|doubt|suspect|deception|lie|lying|mask|whisper|unknown|puzzle|riddle)\b/g,
    mood: "Suspenseful",
    reason: "Mystery & tension beneath the lines",
    energy: "dramatic",
    tracks: ["mystery_thriller", "noir_detective", "jazz_hop", "heartbeat_tension"],
  },
  {
    re: /\b(breakthrough|revelation|light|awaken|miracle|transform|vision|epiphany|destiny|calling|open|heaven|glorious|realize|discover|unlock|shift|rebirth|newness|born again)\b/g,
    mood: "Breakthrough",
    reason: "Revelation & uplifting bloom",
    energy: "dramatic",
    tracks: ["epiphany_swell", "cinema_piano_strings", "heroic_strings", "gospel_organ", "bright_piano_arp"],
  },
  {
    re: /\b(joy|celebrat|laugh|laughter|energy|morning|abundance|harvest|gratitude|thank|smile|fun|praise|rejoice|sing|dance|delight|blessing|cheer|happy|bright|humor|funny|joke|wit)\b/g,
    mood: "Joyful Groove",
    reason: "Celebratory & uplifting energy",
    energy: "lively",
    tracks: ["afro_marimba", "whimsical_pizz", "gospel_organ", "sunset_bossa", "indie_strums"],
  },
  {
    re: /\b(action|momentum|hustle|growth|habit|sprint|execute|execution|productiv|launch|discipline|focus|build|create|work|move|fast|speed|goal|plan|step|start|drive)\b/g,
    mood: "Forward Drive",
    reason: "Active momentum & execution",
    energy: "lively",
    tracks: ["synthwave_drive", "bright_piano_arp", "funky_rhodes", "tribal_drums", "cinema_pulse"],
  },
  {
    re: /\b(adventure|journey|quest|explore|travel|path|road|mountain|ocean|sea|island|legend|courage|bold|brave|eagle|fly|flight|wings|expedition|frontier)\b/g,
    mood: "Adventure",
    reason: "Journey & bold exploration",
    energy: "lively",
    tracks: ["celtic_horizon", "adventure_quest", "heroic_strings", "indie_strums", "tribal_drums"],
  },
  {
    re: /\b(future|science|space|star|planet|tech|technology|digital|ai|robot|innovat|universe|cosmos|quantum|system|signal|design|network|cyber|data|code|software)\b/g,
    mood: "Futuristic",
    reason: "Sci-fi & big-idea horizon",
    energy: "lively",
    tracks: ["synthwave_drive", "scifi_odyssey", "synth_horizon", "bright_piano_arp"],
  },
  {
    re: /\b(business|boardroom|finance|money|wealth|sales|marketing|startup|entrepreneur|million|offer|funnel|company|client|revenue|profit|leadership|negotiat|market|invest|hormozi|gerber|brunson|blount|rohn|hill|priestley)\b/g,
    mood: "Sharp Groove",
    reason: "Business strategy & playbooks",
    energy: "lively",
    tracks: ["funky_rhodes", "jazz_hop", "sunset_bossa", "midnight_rhodes", "cafe_jazz"],
  },
  {
    re: /\b(prayer|pray|worship|spirit|spiritual|faith|bible|god|jesus|christ|church|ministry|grace|anoint|mercy|holy|scripture|devotion|surrender|stillness|presence|altar|chapel|oyedepo|hagin|tozer|kenyon|munroe)\b/g,
    mood: "Devotional",
    reason: "Prayerful & spiritual atmosphere",
    energy: "calm",
    tracks: ["gospel_organ", "cinema_piano_strings", "soaking_keys", "dawn_choir", "cathedral_strings"],
  },
  {
    re: /\b(story|memoir|friend|friendship|family|home|childhood|mother|father|love|heart|warm|compassion|kindness|forgiveness|village|house|letters)\b/g,
    mood: "Warm Story",
    reason: "Heartfelt & cozy storytelling",
    energy: "calm",
    tracks: ["sunset_bossa", "cinema_piano_strings", "whimsical_pizz", "nylon_guitar", "hearth_keys"],
  },
  {
    re: /\b(laboratory|academic|engineering|math|calculus|complex|physics|chemistry|biology|algorithm|textbook|course|study|exam|lecture|proof|theorem|equation|medicine|research)\b/g,
    mood: "Deep Study",
    reason: "Focused analytical reading",
    energy: "calm",
    tracks: ["lofi_groove", "focus", "velvet_celesta", "rain_piano", "synth_horizon"],
  },
];

function sceneHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const BIAS_POOL_MAP: Record<AmbienceVibeBias, ConcreteSoundscapeId[]> = {
  balanced: ["heroic_strings", "afro_marimba", "cinema_piano_strings", "funky_rhodes", "celtic_horizon", "sunset_bossa", "jazz_hop", "gospel_organ", "whimsical_pizz", "bright_piano_arp"],
  lively: ["afro_marimba", "funky_rhodes", "gospel_organ", "whimsical_pizz", "sunset_bossa", "synthwave_drive", "indie_strums", "bright_piano_arp", "adventure_quest", "jazz_hop"],
  cinematic: ["cinema_pulse", "tribal_drums", "heroic_strings", "celtic_horizon", "cinema_piano_strings", "royal_fanfare", "epiphany_swell", "storm_drama", "scifi_odyssey", "mystery_thriller"],
  calm: ["cinema_piano_strings", "soaking_keys", "nylon_guitar", "velvet_celesta", "rain_piano", "hearth_keys", "dawn_choir", "golden_cello", "harp_kalimba", "ocean"],
};

function pickFreshTrack(pool: ConcreteSoundscapeId[], hash: number, cooldown: Set<string>, prev: string | null): ConcreteSoundscapeId {
  const ordered = pool.map((_, i) => pool[(hash + i) % pool.length]);
  const fresh = ordered.find((id) => !cooldown.has(id) && id !== prev);
  if (fresh) return fresh;
  const notPrev = ordered.find((id) => id !== prev);
  return notPrev ?? ordered[0];
}

export function matchSoundscapeForScene(
  ctx?: BookAmbienceContext | null,
): DirectedSoundScore {
  const chapText = (ctx?.chapterTitle ?? "").toLowerCase();
  const excerptText = (ctx?.excerpt ?? "").toLowerCase();
  const bookText = [
    ctx?.room ?? "",
    ctx?.category ?? "",
    ctx?.title ?? "",
    ...(ctx?.tags ?? []),
    ...(ctx?.authors ?? []),
  ]
    .join(" ")
    .toLowerCase();

  let bestBucket: SceneBucket | null = null;
  let bestScore = 0;

  for (const b of SCENE_BUCKETS) {
    const chapHits = (chapText.match(b.re) ?? []).length;
    const excHits = (excerptText.match(b.re) ?? []).length;
    const bookHits = (bookText.match(b.re) ?? []).length;
    const score = chapHits * 3 + excHits * 2 + bookHits;
    if (score > bestScore) {
      bestScore = score;
      bestBucket = b;
    }
  }

  const prev = ctx?.previousPreset ?? null;
  const cooldown = new Set<string>(ctx?.recentPresets ?? []);
  const bias = normalizeVibeBias(ctx?.vibeBias);
  const seed = `${ctx?.title ?? ""}|${ctx?.chapterTitle ?? ""}|${Math.floor((ctx?.page ?? 1) / 2)}|${bias}`;
  const h = sceneHash(seed);

  if (bestBucket && bestScore > 0) {
    const biasPool = BIAS_POOL_MAP[bias];
    const biasedBucketTracks =
      bias === "balanced"
        ? bestBucket.tracks
        : bestBucket.tracks.filter((id) => biasPool.includes(id));
    const pool = biasedBucketTracks.length >= 2 ? biasedBucketTracks : bestBucket.tracks;
    const pick = pickFreshTrack(pool, h, cooldown, prev);
    const meta = AMBIENCE_PRESETS.find((p) => p.id === pick);
    return {
      id: pick,
      category: meta?.cat,
      mood: bestBucket.mood,
      reason: bestBucket.reason,
      energy: bestBucket.energy,
      source: "local",
    };
  }

  const hour = new Date().getHours();
  const fallbackPool =
    bias !== "balanced"
      ? BIAS_POOL_MAP[bias]
      : hour >= 21 || hour < 5
        ? (["jazz_hop", "rain_piano", "noir_detective", "cinema_piano_strings", "midnight_rhodes"] as ConcreteSoundscapeId[])
        : BIAS_POOL_MAP.balanced;
  const pick = pickFreshTrack(fallbackPool, h, cooldown, prev);
  const meta = AMBIENCE_PRESETS.find((p) => p.id === pick);
  return {
    id: pick,
    category: meta?.cat,
    mood: bias === "cinematic" ? "Cinematic Flow" : bias === "lively" ? "Upbeat Flow" : bias === "calm" ? "Calm Flow" : "Dynamic Flow",
    reason: "Varied soundtrack matched to this chapter",
    energy: bias === "cinematic" ? "dramatic" : bias === "calm" ? "calm" : "lively",
    source: "local",
  };
}

export function matchSoundscapeForBook(
  ctx?: BookAmbienceContext | null,
): DirectedSoundScore {
  return matchSoundscapeForScene(ctx);
}

// --- IndexedDB Persistence for Custom MP3 Tracks ---

function openAmbienceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

export async function saveCustomAmbienceTrack(file: File): Promise<CustomTrackInfo> {
  const db = await openAmbienceDb();
  const record = {
    name: file.name,
    type: file.type || "audio/mpeg",
    blob: file,
    sizeBytes: file.size,
    updatedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(record, CUSTOM_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to save track"));
  });
  return { name: record.name, sizeBytes: record.sizeBytes, updatedAt: record.updatedAt };
}

export async function loadCustomAmbienceTrack(): Promise<{
  info: CustomTrackInfo;
  blob: Blob;
} | null> {
  try {
    const db = await openAmbienceDb();
    const rec = await new Promise<{
      name: string;
      blob: Blob;
      sizeBytes: number;
      updatedAt: number;
    } | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(CUSTOM_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    if (!rec || !rec.blob) return null;
    return {
      info: {
        name: rec.name,
        sizeBytes: rec.sizeBytes ?? rec.blob.size,
        updatedAt: rec.updatedAt ?? Date.now(),
      },
      blob: rec.blob,
    };
  } catch {
    return null;
  }
}

export async function deleteCustomAmbienceTrack(): Promise<void> {
  try {
    const db = await openAmbienceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(CUSTOM_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

// --- Acoustic Helpers ---

function createReverbImpulse(ctx: AudioContext, seconds = 2.2, decay = 2.3): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decay);
      const white = Math.random() * 2 - 1;
      lp = lp * 0.65 + white * 0.35;
      data[i] = lp * env * 0.48;
    }
  }
  return buf;
}

function createNoiseBuffer(ctx: AudioContext, kind: "pink" | "brown", seconds = 6): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    if (kind === "pink") {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.095;
        b6 = w * 0.115926;
      }
    } else {
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.022 * w) / 1.022;
        out[i] = Math.max(-1, Math.min(1, last * 3.1));
      }
    }
    const fade = Math.min(Math.floor(rate * 0.15), Math.floor(len / 4));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      out[len - fade + i] = out[len - fade + i] * (1 - t) + out[i] * t;
    }
  }
  return buf;
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function makePanner(ctx: AudioContext, val = 0): StereoPannerNode | GainNode {
  if (typeof ctx.createStereoPanner === "function") {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, val));
    return p;
  }
  return ctx.createGain();
}

// --- Main Studio Ambience Engine ---

export class StudioAmbienceEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBins: Uint8Array<ArrayBuffer> | null = null;
  private duckGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private pinkBuf: AudioBuffer | null = null;
  private brownBuf: AudioBuffer | null = null;
  private pianoWave: PeriodicWave | null = null;
  private rhodesWave: PeriodicWave | null = null;
  private brassWave: PeriodicWave | null = null;
  private organWave: PeriodicWave | null = null;
  private switchGen = 0;

  private activeMode: ConcreteSoundscapeId | "custom" | null = null;
  private cleanupSet = new Set<() => void>();
  private timers = new Set<number>();

  private customAudio: HTMLAudioElement | null = null;
  private customBlobUrl: string | null = null;
  private customFadeRaf = 0;
  private keepaliveAudio: HTMLAudioElement | null = null;
  private keepaliveUrl: string | null = null;
  private watchdogId: number | null = null;
  private boundWake: (() => void) | null = null;

  private isPlaying = false;
  private isVoiceSpeaking = false;
  private volumePct = 28;

  private attachWakeListeners(): void {
    if (this.boundWake || typeof document === "undefined") return;
    this.boundWake = () => {
      if (!this.isPlaying) return;
      if (this.activeMode === "custom") {
        if (this.customAudio && this.customAudio.paused) {
          void this.customAudio.play().catch(() => {});
        }
        return;
      }
      if (this.ctx) {
        const st = this.ctx.state as string;
        if (st === "suspended" || st === "interrupted") {
          void this.ctx.resume().catch(() => {});
        }
      }
      this.startKeepalive();
    };
    document.addEventListener("visibilitychange", this.boundWake);
    window.addEventListener("focus", this.boundWake);
    window.addEventListener("pageshow", this.boundWake);
  }

  private startWatchdog(): void {
    if (typeof window === "undefined" || this.watchdogId !== null) return;
    this.watchdogId = window.setInterval(() => {
      if (!this.isPlaying) {
        this.stopWatchdog();
        return;
      }
      if (this.activeMode === "custom") {
        if (this.customAudio && this.customAudio.paused) {
          void this.customAudio.play().catch(() => {});
        }
        return;
      }
      if (this.ctx) {
        const st = this.ctx.state as string;
        if (st === "suspended" || st === "interrupted") {
          void this.ctx.resume().catch(() => {});
        }
        if (this.masterGain && st === "running") {
          const want = Math.max(0.0002, this.targetGain());
          if (this.masterGain.gain.value < want * 0.15) {
            this.masterGain.gain.setTargetAtTime(want, this.ctx.currentTime, 0.25);
          }
        }
        if (
          this.timers.size === 0 &&
          this.cleanupSet.size === 0 &&
          this.activeMode
        ) {
          try {
            this.buildMode(this.ctx, this.activeMode);
          } catch {}
        }
      }
      if (this.keepaliveAudio && this.keepaliveAudio.paused) {
        this.startKeepalive();
      }
    }, 4000);
  }

  private stopWatchdog(): void {
    if (typeof window !== "undefined" && this.watchdogId !== null) {
      window.clearInterval(this.watchdogId);
      this.watchdogId = null;
    }
  }

  getPlaying(): boolean {
    return this.isPlaying;
  }

  private emitPlayState(): void {
    if (typeof window === "undefined") return;
    try {
      window.dispatchEvent(
        new CustomEvent(AMBIENCE_PLAYSTATE_EVENT, {
          detail: { playing: this.isPlaying, mode: this.activeMode },
        }),
      );
    } catch {}
  }

  private startKeepalive(): void {
    if (typeof window === "undefined" || typeof Audio === "undefined") return;
    try {
      if (!this.keepaliveAudio) {
        if (!this.keepaliveUrl) {
          this.keepaliveUrl = createSilentKeepaliveWavUrl(10);
        }
        if (!this.keepaliveUrl) return;
        const a = new Audio(this.keepaliveUrl);
        a.loop = true;
        a.preload = "auto";
        a.volume = 0.01;
        a.setAttribute("playsinline", "");
        this.keepaliveAudio = a;
      }
      if (this.keepaliveAudio.paused) {
        void this.keepaliveAudio.play().catch(() => {});
      }
    } catch {}
  }

  private stopKeepalive(): void {
    if (!this.keepaliveAudio) return;
    try {
      this.keepaliveAudio.pause();
    } catch {}
  }

  ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      let ctx: AudioContext;
      try {
        ctx = new AC({ latencyHint: "playback" });
      } catch {
        ctx = new AC();
      }

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 20;
      comp.ratio.value = 2.8;
      comp.attack.value = 0.015;
      comp.release.value = 0.25;

      const warmth = ctx.createBiquadFilter();
      warmth.type = "lowpass";
      warmth.frequency.value = 6400;
      warmth.Q.value = 0.5;

      const duck = ctx.createGain();
      duck.gain.value = 1.0;

      const master = ctx.createGain();
      master.gain.value = 0.0001;

      const dry = ctx.createGain();
      dry.gain.value = 0.88;

      const wet = ctx.createGain();
      wet.gain.value = 0.64;

      const reverb = ctx.createConvolver();
      reverb.buffer = createReverbImpulse(ctx, 2.2, 2.3);

      const delaySend = ctx.createGain();
      delaySend.gain.value = 0.3;
      const dL = ctx.createDelay(1.5);
      dL.delayTime.value = 0.38;
      const dR = ctx.createDelay(1.5);
      dR.delayTime.value = 0.56;
      const dFlt = ctx.createBiquadFilter();
      dFlt.type = "lowpass";
      dFlt.frequency.value = 1850;
      const dFb = ctx.createGain();
      dFb.gain.value = 0.25;
      const pL = makePanner(ctx, -0.45);
      const pR = makePanner(ctx, 0.45);

      delaySend.connect(dL);
      dL.connect(dFlt);
      dFlt.connect(pL);
      pL.connect(warmth);
      dFlt.connect(dR);
      dR.connect(pR);
      pR.connect(warmth);
      dR.connect(dFb);
      dFb.connect(dL);

      dry.connect(warmth);
      wet.connect(reverb);
      reverb.connect(warmth);
      warmth.connect(comp);
      comp.connect(duck);
      duck.connect(master);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      master.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.analyser = analyser;
      this.analyserBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.duckGain = duck;
      this.dryBus = dry;
      this.wetBus = wet;
      this.delaySend = delaySend;
      this.pinkBuf = createNoiseBuffer(ctx, "pink", 6);
      this.brownBuf = createNoiseBuffer(ctx, "brown", 6);
      if (typeof ctx.createPeriodicWave === "function") {
        const pReal = new Float32Array([0, 1.0, 0.34, 0.14, 0.06, 0.025]);
        const pImag = new Float32Array(pReal.length);
        this.pianoWave = ctx.createPeriodicWave(pReal, pImag);
        const rReal = new Float32Array([0, 1.0, 0.22, 0.08, 0.03, 0.01]);
        const rImag = new Float32Array(rReal.length);
        this.rhodesWave = ctx.createPeriodicWave(rReal, rImag);
        const bReal = new Float32Array(8);
        const bImag = new Float32Array([0, 1.0, 0.72, 0.48, 0.32, 0.2, 0.12, 0.06]);
        this.brassWave = ctx.createPeriodicWave(bReal, bImag);
        const oReal = new Float32Array([0, 0.9, 0.65, 0.45, 0.12, 0.28, 0.06, 0.16]);
        const oImag = new Float32Array(oReal.length);
        this.organWave = ctx.createPeriodicWave(oReal, oImag);
      }
      ctx.onstatechange = () => {
        const st = ctx.state as string;
        if (this.isPlaying && this.activeMode !== "custom" && (st === "suspended" || st === "interrupted")) {
          void ctx.resume().catch(() => {});
        }
      };
      this.attachWakeListeners();
    }
    const curSt = this.ctx.state as string;
    if (curSt === "suspended" || curSt === "interrupted") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private targetGain(): number {
    const norm = Math.max(0, Math.min(1, this.volumePct / 100));
    return Math.pow(norm, 1.15) * 1.15;
  }

  private targetDuck(): number {
    return this.isVoiceSpeaking ? 0.82 : 1.0;
  }

  setVolume(pct: number): void {
    this.volumePct = Math.max(0, Math.min(100, pct));
    if (this.ctx && this.masterGain && this.isPlaying && this.activeMode !== "custom") {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, this.targetGain()), now, 0.14);
    }
    if (this.customAudio && this.isPlaying && this.activeMode === "custom") {
      this.rampCustomVolume(this.customTargetVolume(), 180);
    }
  }

  setVoiceSpeaking(speaking: boolean): void {
    if (this.isVoiceSpeaking === speaking) return;
    this.isVoiceSpeaking = speaking;
    if (this.ctx && this.duckGain && this.isPlaying) {
      const now = this.ctx.currentTime;
      this.duckGain.gain.cancelScheduledValues(now);
      this.duckGain.gain.setTargetAtTime(this.targetDuck(), now, 0.32);
    }
    if (this.customAudio && this.isPlaying && this.activeMode === "custom") {
      this.rampCustomVolume(this.customTargetVolume(), 380);
    }
  }

  getAudioLevel(): number {
    if (!this.isPlaying || !this.analyser || !this.analyserBins) return 0;
    try {
      this.analyser.getByteFrequencyData(this.analyserBins);
      let sum = 0;
      const n = Math.min(32, this.analyserBins.length);
      for (let i = 0; i < n; i++) sum += this.analyserBins[i];
      return Math.min(1, (sum / (n * 255)) * 2.2);
    } catch {
      return 0;
    }
  }

  getFrequencyBars(count = 28): number[] {
    const out = new Array<number>(count).fill(0);
    if (!this.isPlaying || !this.analyser || !this.analyserBins) return out;
    try {
      this.analyser.getByteFrequencyData(this.analyserBins);
      const len = Math.min(44, this.analyserBins.length);
      for (let i = 0; i < count; i++) {
        const idx = Math.min(len - 1, Math.floor((i / count) * len));
        out[i] = Math.min(1, (this.analyserBins[idx] / 255) * 1.85);
      }
    } catch {}
    return out;
  }

  private customTargetVolume(): number {
    const norm = Math.max(0, Math.min(1, this.volumePct / 100));
    return Math.min(0.95, Math.pow(norm, 1.15) * 0.92 * this.targetDuck());
  }

  private rampCustomVolume(target: number, durationMs: number, onDone?: () => void): void {
    if (typeof window === "undefined") return;
    window.cancelAnimationFrame(this.customFadeRaf);
    const el = this.customAudio;
    if (!el) {
      onDone?.();
      return;
    }
    const startVal = el.volume;
    const startTs = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - startTs) / Math.max(16, durationMs));
      el.volume = Math.max(0, Math.min(1, startVal + (target - startVal) * p));
      if (p < 1) {
        this.customFadeRaf = window.requestAnimationFrame(step);
      } else {
        onDone?.();
      }
    };
    this.customFadeRaf = window.requestAnimationFrame(step);
  }

  private schedule(fn: () => void, ms: number): void {
    if (typeof window === "undefined") return;
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      try {
        fn();
      } catch {
        // Self-heal if a Web Audio scheduling error ever interrupts a bar loop
        if (this.isPlaying && this.activeMode && this.activeMode !== "custom" && this.ctx) {
          this.schedule(() => {
            if (
              this.isPlaying &&
              this.timers.size === 0 &&
              this.cleanupSet.size === 0 &&
              this.activeMode &&
              this.activeMode !== "custom" &&
              this.ctx
            ) {
              try {
                this.buildMode(this.ctx, this.activeMode);
              } catch {}
            }
          }, 600);
        }
      }
    }, ms);
    this.timers.add(id);
  }

  private trackCleanup(fn: () => void, autoReleaseMs = 0): void {
    this.cleanupSet.add(fn);
    if (autoReleaseMs > 0) {
      this.schedule(() => {
        this.cleanupSet.delete(fn);
      }, autoReleaseMs);
    }
  }

  private clearSynthNodes(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    for (const fn of this.cleanupSet) {
      try {
        fn();
      } catch {}
    }
    this.cleanupSet.clear();
  }

  async start(
    rawMode: ConcreteSoundscapeId | "custom" | "piano",
    customBlob?: Blob | null,
  ): Promise<void> {
    const mode = rawMode === "piano" ? "grand_keys" : rawMode;
    if (this.isPlaying && this.activeMode === mode) {
      this.ensureContext();
      this.setVolume(this.volumePct);
      return;
    }

    const wasPlayingWebAudio =
      this.isPlaying && this.activeMode !== null && this.activeMode !== "custom" && mode !== "custom" && Boolean(this.ctx && this.masterGain);
    const myGen = ++this.switchGen;
    if (wasPlayingWebAudio && this.ctx && this.masterGain) {
      const nowFade = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(nowFade);
      this.masterGain.gain.setTargetAtTime(0.0001, nowFade, 0.1);
      await new Promise((r) => window.setTimeout(r, 320));
      if (myGen !== this.switchGen) return;
    }

    this.stopImmediate(wasPlayingWebAudio);
    this.activeMode = mode;
    this.isPlaying = true;
    this.emitPlayState();

    if (mode === "custom") {
      this.stopKeepalive();
      let blob = customBlob ?? null;
      if (!blob) {
        const stored = await loadCustomAmbienceTrack();
        blob = stored?.blob ?? null;
      }
      if (!blob || !this.isPlaying || this.activeMode !== "custom") {
        this.isPlaying = false;
        this.activeMode = null;
        this.emitPlayState();
        return;
      }
      if (this.customBlobUrl) URL.revokeObjectURL(this.customBlobUrl);
      this.customBlobUrl = URL.createObjectURL(blob);
      const audio = new Audio(this.customBlobUrl);
      audio.loop = true;
      audio.volume = 0;
      this.customAudio = audio;
      try {
        await audio.play();
        this.rampCustomVolume(this.customTargetVolume(), 1100);
      } catch {}
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.duckGain) return;
    // Keep OS background / lock-screen MediaSession player alive while Web Audio soundscape plays!
    this.startKeepalive();
    this.startWatchdog();

    const now = ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setValueAtTime(this.targetDuck(), now);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(0.0001, now);
    this.masterGain.gain.linearRampToValueAtTime(
      Math.max(0.0002, this.targetGain()),
      now + 1.0,
    );

    this.buildMode(ctx, mode);
  }

  private buildMode(ctx: AudioContext, mode: ConcreteSoundscapeId): void {
    switch (mode) {
      case "cinema_pulse": this.buildCinemaPulse(ctx); break;
      case "heroic_strings": this.buildHeroicStrings(ctx); break;
      case "mystery_thriller": this.buildMysteryThriller(ctx); break;
      case "royal_fanfare": this.buildRoyalFanfare(ctx); break;
      case "scifi_odyssey": this.buildSciFiOdyssey(ctx); break;
      case "afro_marimba": this.buildAfroMarimba(ctx); break;
      case "indie_strums": this.buildIndieStrums(ctx); break;
      case "funky_rhodes": this.buildFunkyRhodes(ctx); break;
      case "bright_piano_arp": this.buildBrightPianoArp(ctx); break;
      case "adventure_quest": this.buildAdventureQuest(ctx); break;
      case "storm_drama": this.buildStormDrama(ctx); break;
      case "epiphany_swell": this.buildEpiphanySwell(ctx); break;
      case "noir_detective": this.buildNoirDetective(ctx); break;
      case "heartbeat_tension": this.buildHeartbeatTension(ctx); break;
      case "cinema_piano_strings": this.buildCinemaPianoStrings(ctx); break;
      case "tribal_drums": this.buildTribalDrums(ctx); break;
      case "celtic_horizon": this.buildCelticHorizon(ctx); break;
      case "gospel_organ": this.buildGospelOrgan(ctx); break;
      case "whimsical_pizz": this.buildWhimsicalPizz(ctx); break;
      case "sunset_bossa": this.buildSunsetBossa(ctx); break;
      case "synthwave_drive": this.buildSynthwaveDrive(ctx); break;
      case "jazz_hop": this.buildJazzHop(ctx); break;
      case "grand_keys": this.buildGrandKeys(ctx); break;
      case "midnight_rhodes": this.buildMidnightRhodes(ctx); break;
      case "soaking_keys": this.buildSoakingKeys(ctx); break;
      case "rain_piano": this.buildRainPiano(ctx); break;
      case "velvet_celesta": this.buildVelvetCelesta(ctx); break;
      case "sanctuary": this.buildSanctuaryPad(ctx); break;
      case "cathedral_strings": this.buildCathedralStrings(ctx); break;
      case "golden_cello": this.buildGoldenCello(ctx); break;
      case "celestial_shimmer": this.buildCelestialShimmer(ctx); break;
      case "dawn_choir": this.buildDawnChoir(ctx); break;
      case "lofi_groove": this.buildLoFiGroove(ctx); break;
      case "lofi": this.buildLoFiKeys(ctx); break;
      case "cafe_jazz": this.buildCafeJazz(ctx); break;
      case "synth_horizon": this.buildSynthHorizon(ctx); break;
      case "nylon_guitar": this.buildNylonGuitar(ctx); break;
      case "harp_kalimba": this.buildHarpKalimba(ctx); break;
      case "hearth_keys": this.buildHearthKeys(ctx); break;
      case "rain": this.buildWindowRain(ctx); break;
      case "night_storm": this.buildNightStorm(ctx); break;
      case "ocean": this.buildOceanWaves(ctx); break;
      case "focus": this.buildBrownFocus(ctx); break;
    }
  }

  stop(fadeMs = 850): void {
    ++this.switchGen;
    if (!this.isPlaying) {
      this.stopWatchdog();
      this.stopKeepalive();
      return;
    }
    this.isPlaying = false;
    this.stopWatchdog();
    const prevMode = this.activeMode;
    this.activeMode = null;
    this.emitPlayState();

    if (prevMode === "custom" && this.customAudio) {
      const el = this.customAudio;
      this.rampCustomVolume(0, fadeMs, () => {
        try {
          el.pause();
        } catch {}
      });
      return;
    }

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, Math.max(0.08, fadeMs / 3500));
    }
    this.schedule(() => {
      if (!this.isPlaying) {
        this.clearSynthNodes();
        this.stopKeepalive();
      }
    }, fadeMs + 150);
  }

  private stopImmediate(preserveKeepalive = false): void {
    this.clearSynthNodes();
    if (typeof window !== "undefined") {
      window.cancelAnimationFrame(this.customFadeRaf);
    }
    if (this.customAudio) {
      try {
        this.customAudio.pause();
        this.customAudio.src = "";
      } catch {}
      this.customAudio = null;
    }
    if (!preserveKeepalive) {
      this.stopKeepalive();
    }
    this.isPlaying = false;
    this.activeMode = null;
  }

  // ============ SHARED INSTRUMENT VOICES ============

  private playPianoNote(
    ctx: AudioContext,
    midi: number,
    delaySec: number,
    vel: number,
    opts: { sustain?: number; bright?: number; felt?: boolean; delay?: number } = {},
  ): void {
    if (!this.dryBus || !this.wetBus) return;
    const t0 = ctx.currentTime + Math.max(0, delaySec);
    const hz = midiToHz(midi);
    const sustain = opts.sustain ?? 6.8;
    const bright = opts.bright ?? 1.0;
    const sendDelay = opts.delay ?? 0.24;
    const pan = makePanner(ctx, Math.max(-0.55, Math.min(0.55, (midi - 60) / 36)));

    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(Math.min(4000, hz * 5.0 * bright), t0);
    flt.frequency.exponentialRampToValueAtTime(Math.max(260, hz * 1.45), t0 + sustain * 0.65);
    flt.Q.value = 0.6;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vel, t0 + (opts.felt ? 0.028 : 0.012));
    env.gain.exponentialRampToValueAtTime(vel * 0.42, t0 + 0.85);
    env.gain.exponentialRampToValueAtTime(vel * 0.16, t0 + sustain * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + sustain);

    const oscs: OscillatorNode[] = [];
    for (const det of [-1.8, 1.8]) {
      const o = ctx.createOscillator();
      if (this.pianoWave) o.setPeriodicWave(this.pianoWave);
      else o.type = "triangle";
      o.frequency.value = hz;
      o.detune.value = det;
      const pg = ctx.createGain();
      pg.gain.value = 0.48;
      o.connect(pg);
      pg.connect(flt);
      o.start(t0);
      o.stop(t0 + sustain + 0.08);
      oscs.push(o);
    }

    if (this.pinkBuf) {
      const thump = ctx.createBufferSource();
      thump.buffer = this.pinkBuf;
      const tbp = ctx.createBiquadFilter();
      tbp.type = "bandpass";
      tbp.frequency.value = opts.felt ? 380 : 680;
      tbp.Q.value = 1.2;
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(vel * (opts.felt ? 0.1 : 0.065), t0);
      tg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.032);
      thump.connect(tbp);
      tbp.connect(tg);
      tg.connect(pan);
      thump.start(t0, Math.random() * 2, 0.045);
    }

    flt.connect(env);
    env.connect(pan);
    pan.connect(this.dryBus);
    pan.connect(this.wetBus);
    if (sendDelay > 0 && this.delaySend) {
      const ds = ctx.createGain();
      ds.gain.value = sendDelay;
      pan.connect(ds);
      ds.connect(this.delaySend);
    }
    this.trackCleanup(() => {
      oscs.forEach((o) => { try { o.stop(); } catch {} });
    }, (delaySec + sustain + 0.35) * 1000);
  }

  private playRhodesNote(
    ctx: AudioContext,
    midi: number,
    delaySec: number,
    vel: number,
    dur = 6.2,
    wobble = 3.5,
  ): void {
    if (!this.dryBus || !this.wetBus) return;
    const t0 = ctx.currentTime + Math.max(0, delaySec);
    const hz = midiToHz(midi);

    const carrier = ctx.createOscillator();
    carrier.type = "sine";
    carrier.frequency.value = hz;

    const mod = ctx.createOscillator();
    mod.type = "sine";
    mod.frequency.value = hz * 7.0;
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(hz * 0.46, t0);
    modGain.gain.exponentialRampToValueAtTime(0.01, t0 + 0.28);
    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const body2 = ctx.createOscillator();
    body2.type = "triangle";
    body2.frequency.value = hz * 2.0;
    const body2G = ctx.createGain();
    body2G.gain.setValueAtTime(0.16, t0);
    body2G.gain.exponentialRampToValueAtTime(0.02, t0 + dur * 0.7);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.55;
    const lfoG = ctx.createGain();
    lfoG.gain.value = wobble;
    lfo.connect(lfoG);
    lfoG.connect(carrier.detune);

    const pan = makePanner(ctx, 0);
    let panLfo: OscillatorNode | null = null;
    if ("pan" in pan) {
      panLfo = ctx.createOscillator();
      panLfo.frequency.value = 2.4;
      const panAmt = ctx.createGain();
      panAmt.gain.value = 0.32;
      panLfo.connect(panAmt);
      panAmt.connect(pan.pan);
      panLfo.start(t0);
      panLfo.stop(t0 + dur + 0.1);
    }

    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(2150, t0);
    flt.frequency.exponentialRampToValueAtTime(660, t0 + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vel, t0 + 0.018);
    env.gain.exponentialRampToValueAtTime(vel * 0.55, t0 + 1.4);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    carrier.connect(flt);
    body2.connect(body2G);
    body2G.connect(flt);
    flt.connect(env);
    env.connect(pan);
    pan.connect(this.dryBus);
    pan.connect(this.wetBus);

    carrier.start(t0);
    mod.start(t0);
    body2.start(t0);
    lfo.start(t0);
    carrier.stop(t0 + dur + 0.1);
    mod.stop(t0 + 0.4);
    body2.stop(t0 + dur + 0.1);
    lfo.stop(t0 + dur + 0.1);

    this.trackCleanup(() => {
      [carrier, mod, body2, lfo, panLfo].forEach((o) => {
        if (o) { try { o.stop(); } catch {} }
      });
      
    }, (delaySec + dur + 0.3) * 1000);
  }

  private playWarmPad(
    ctx: AudioContext,
    notes: number[],
    dur: number,
    peakGain: number,
    opts: { lowF?: number; peakF?: number; wave?: OscillatorType } = {},
  ): void {
    if (!this.dryBus || !this.wetBus) return;
    const now = ctx.currentTime;
    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(opts.lowF ?? 480, now);
    flt.frequency.linearRampToValueAtTime(opts.peakF ?? 1250, now + dur * 0.42);
    flt.frequency.linearRampToValueAtTime(opts.lowF ?? 520, now + dur);
    flt.Q.value = 0.7;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + dur * 0.32);
    env.gain.setValueAtTime(peakGain, now + dur * 0.62);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    flt.connect(env);
    env.connect(this.dryBus);
    env.connect(this.wetBus);

    const oscs: OscillatorNode[] = [];
    for (const m of notes) {
      const hz = midiToHz(m);
      for (const det of [-6, 0, 6]) {
        const o = ctx.createOscillator();
        o.type = opts.wave ?? (m < 52 ? "sine" : "triangle");
        o.frequency.value = hz;
        o.detune.value = det;
        const g = ctx.createGain();
        g.gain.value = m < 52 ? 0.24 : 0.11;
        o.connect(g);
        g.connect(flt);
        o.start(now);
        o.stop(now + dur + 0.15);
        oscs.push(o);
      }
    }
    this.trackCleanup(() => {
      oscs.forEach((o) => { try { o.stop(); } catch {} });
      
    }, (dur + 0.3) * 1000);
  }

  private playPluck(
    ctx: AudioContext,
    midi: number,
    delaySec: number,
    vel: number,
    opts: { dur?: number; harp?: boolean; delay?: number } = {},
  ): void {
    if (!this.dryBus || !this.wetBus) return;
    const t0 = ctx.currentTime + Math.max(0, delaySec);
    const hz = midiToHz(midi);
    const dur = opts.dur ?? 3.8;
    const pan = makePanner(ctx, (midi - 58) / 28 + (Math.random() - 0.5) * 0.18);

    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(Math.min(3400, hz * (opts.harp ? 6.5 : 4.2)), t0);
    flt.frequency.exponentialRampToValueAtTime(Math.max(240, hz * 1.3), t0 + dur * 0.55);

    const body = ctx.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 220;
    body.gain.value = opts.harp ? 2.5 : 4.5;
    body.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vel, t0 + 0.008);
    env.gain.exponentialRampToValueAtTime(vel * 0.35, t0 + 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    const o1 = ctx.createOscillator();
    o1.type = "triangle";
    o1.frequency.value = hz;
    const o2 = ctx.createOscillator();
    o2.type = "sawtooth";
    o2.frequency.value = hz;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(opts.harp ? 0.14 : 0.22, t0);
    g2.gain.exponentialRampToValueAtTime(0.01, t0 + 0.6);

    o1.connect(flt);
    o2.connect(g2);
    g2.connect(flt);
    flt.connect(body);
    body.connect(env);
    env.connect(pan);
    pan.connect(this.dryBus);
    pan.connect(this.wetBus);
    if (opts.delay && this.delaySend) {
      const ds = ctx.createGain();
      ds.gain.value = opts.delay;
      pan.connect(ds);
      ds.connect(this.delaySend);
    }

    o1.start(t0);
    o2.start(t0);
    o1.stop(t0 + dur + 0.08);
    o2.stop(t0 + dur + 0.08);
    this.trackCleanup(() => {
      try { o1.stop(); o2.stop(); pan.disconnect(); } catch {}
    }, (delaySec + dur + 0.25) * 1000);
  }

  // ============ 21 SOUNDSCAPES ============

  private buildGrandKeys(ctx: AudioContext): void {
    const bars = [
      { bass: [39, 46, 51], mid: [55, 58, 62, 65], mel: [67, 70, 74, 70] },
      { bass: [36, 43, 48], mid: [51, 55, 58, 62], mel: [67, 65, 62, 63] },
      { bass: [32, 39, 44], mid: [48, 51, 55, 58], mel: [63, 67, 70, 67] },
      { bass: [34, 41, 46], mid: [50, 53, 55, 60], mel: [65, 62, 60, 62] },
      { bass: [43, 50, 55], mid: [58, 62, 65, 67], mel: [70, 74, 72, 70] },
      { bass: [36, 43, 48], mid: [55, 58, 62, 63], mel: [67, 70, 65, 63] },
      { bass: [41, 48, 53], mid: [56, 60, 63, 67], mel: [67, 65, 63, 60] },
      { bass: [34, 41, 46], mid: [51, 53, 56, 60], mel: [62, 65, 67, 65] },
    ];
    let step = 0;
    const playBar = () => {
      if (!this.isPlaying || this.activeMode !== "grand_keys") return;
      const bar = bars[step % bars.length];
      const pass = Math.floor(step / bars.length);
      step++;
      this.playPianoNote(ctx, bar.bass[0], 0.0, 0.22, { sustain: 7.4, bright: 0.85, delay: 0.15 });
      this.playPianoNote(ctx, bar.bass[1], 0.65, 0.15, { sustain: 6.6, bright: 0.85, delay: 0.15 });
      this.playPianoNote(ctx, bar.bass[2], 1.35, 0.14, { sustain: 6.2, bright: 0.9, delay: 0.2 });
      bar.mid.forEach((m, idx) => {
        this.playPianoNote(ctx, m, 2.05 + idx * 0.11, 0.105, { sustain: 5.8, bright: 0.9, delay: 0.25 });
      });
      const offsets = pass % 2 === 0 ? [1.0, 2.9, 4.15, 5.1] : [0.55, 2.35, 3.85, 4.95];
      bar.mel.forEach((m, idx) => {
        if (idx === 3 && Math.random() < 0.25) return;
        const note = pass % 3 === 2 && idx === 1 ? m + 12 : m;
        this.playPianoNote(ctx, note, offsets[idx] + Math.random() * 0.06, 0.115 + Math.random() * 0.025, {
          sustain: 5.4,
          bright: 1.05,
          delay: 0.35,
        });
      });
      this.schedule(playBar, 5800);
    };
    playBar();
  }

  private buildMidnightRhodes(ctx: AudioContext): void {
    const chords = [
      { root: 41, notes: [53, 57, 60, 64, 67], top: [72, 69] },
      { root: 40, notes: [52, 55, 59, 62, 66], top: [71, 67] },
      { root: 38, notes: [50, 53, 57, 60, 64, 67], top: [69, 65] },
      { root: 43, notes: [53, 59, 62, 64, 68], top: [71, 69] },
      { root: 36, notes: [48, 52, 55, 59, 62], top: [67, 64] },
      { root: 45, notes: [55, 57, 60, 64, 67], top: [71, 69] },
      { root: 38, notes: [50, 53, 57, 60, 64], top: [67, 64] },
      { root: 43, notes: [53, 57, 59, 62, 64], top: [67, 65] },
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "midnight_rhodes") return;
      const c = chords[step++ % chords.length];
      this.playRhodesNote(ctx, c.root, 0.0, 0.24, 6.8, 2.2);
      c.notes.forEach((m, i) => this.playRhodesNote(ctx, m, 0.06 + i * 0.065, 0.115, 6.4, 3.8));
      this.playRhodesNote(ctx, c.top[0], 2.1, 0.11, 4.2, 4.2);
      this.playRhodesNote(ctx, c.top[1], 3.7, 0.095, 3.8, 4.0);
      this.playRhodesNote(ctx, c.notes[2], 3.05, 0.07, 3.5, 3.5);
      this.playRhodesNote(ctx, c.notes[4] ?? c.notes[3], 3.12, 0.07, 3.5, 3.5);
      this.schedule(next, 5400);
    };
    next();
  }

  private buildSoakingKeys(ctx: AudioContext): void {
    const chords = [
      { pad: [50, 57, 62, 66], bass: 38, arp: [50, 57, 62, 64, 66, 69, 74] },
      { pad: [49, 57, 61, 64], bass: 37, arp: [49, 57, 61, 64, 69, 73] },
      { pad: [47, 54, 59, 62], bass: 35, arp: [47, 54, 59, 61, 62, 66, 71] },
      { pad: [43, 50, 55, 59], bass: 43, arp: [50, 55, 59, 62, 66, 69] },
      { pad: [40, 47, 55, 59], bass: 40, arp: [52, 55, 59, 62, 66, 67] },
      { pad: [42, 50, 57, 62], bass: 42, arp: [50, 57, 62, 66, 69] },
      { pad: [43, 50, 55, 62], bass: 43, arp: [50, 55, 57, 59, 62, 67] },
      { pad: [45, 52, 57, 62], bass: 45, arp: [52, 57, 62, 64, 69] },
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "soaking_keys") return;
      const c = chords[step++ % chords.length];
      this.playWarmPad(ctx, c.pad, 9.2, 0.16, { lowF: 440, peakF: 1050 });
      this.playPianoNote(ctx, c.bass, 0.0, 0.22, { sustain: 8.2, felt: true, bright: 0.85, delay: 0.35 });
      this.playPianoNote(ctx, c.arp[0], 0.22, 0.14, { sustain: 7.5, felt: true, bright: 0.9, delay: 0.35 });
      this.playPianoNote(ctx, c.arp[1], 1.15, 0.12, { sustain: 6.8, felt: true, bright: 0.9, delay: 0.4 });
      this.playPianoNote(ctx, c.arp[2], 2.25, 0.12, { sustain: 6.5, felt: true, bright: 0.95, delay: 0.45 });
      this.playPianoNote(ctx, c.arp[Math.min(c.arp.length - 1, 4)], 3.65, 0.11, { sustain: 6.2, felt: true, bright: 1.0, delay: 0.5 });
      if (c.arp[5]) this.playPianoNote(ctx, c.arp[5], 5.15, 0.095, { sustain: 5.5, felt: true, bright: 1.0, delay: 0.5 });
      this.schedule(next, 6800);
    };
    next();
  }

  private buildRainPiano(ctx: AudioContext): void {
    if (this.pinkBuf && this.dryBus && this.wetBus) {
      const s = ctx.createBufferSource();
      s.buffer = this.pinkBuf;
      s.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 240;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1600;
      const rg = ctx.createGain();
      rg.gain.value = 0.24;
      s.connect(hp);
      hp.connect(lp);
      lp.connect(rg);
      rg.connect(this.dryBus);
      rg.connect(this.wetBus);
      s.start();
      this.trackCleanup(() => { try { s.stop(); } catch {} });
    }
    const chords = [
      [45, 52, 57, 60, 64, 71], [41, 48, 53, 57, 60, 67], [48, 55, 60, 64, 67, 74], [43, 50, 55, 59, 64, 67],
      [38, 45, 50, 53, 57, 64], [45, 52, 57, 60, 64, 67], [41, 48, 53, 57, 60, 64], [40, 47, 52, 57, 59, 64],
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "rain_piano") return;
      const c = chords[step++ % chords.length];
      this.playPianoNote(ctx, c[0], 0.0, 0.23, { sustain: 7.6, felt: true, bright: 0.78, delay: 0.3 });
      this.playPianoNote(ctx, c[1], 0.45, 0.14, { sustain: 6.8, felt: true, bright: 0.8, delay: 0.3 });
      this.playPianoNote(ctx, c[3], 1.4, 0.13, { sustain: 6.2, felt: true, bright: 0.85, delay: 0.4 });
      this.playPianoNote(ctx, c[5], 2.85, 0.12, { sustain: 5.8, felt: true, bright: 0.9, delay: 0.45 });
      this.playPianoNote(ctx, c[4], 4.25, 0.105, { sustain: 5.4, felt: true, bright: 0.82, delay: 0.4 });
      this.schedule(next, 6000);
    };
    next();
  }

  private buildVelvetCelesta(ctx: AudioContext): void {
    const playCelesta = (midi: number, delay: number, vel: number) => {
      if (!this.wetBus) return;
      const t0 = ctx.currentTime + delay;
      const hz = midiToHz(midi);
      const pan = makePanner(ctx, (Math.random() - 0.5) * 0.7);
      const o1 = ctx.createOscillator();
      o1.type = "sine";
      o1.frequency.value = hz;
      const o2 = ctx.createOscillator();
      o2.type = "sine";
      o2.frequency.value = hz * 3.0;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.14, t0);
      g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.55);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(vel, t0 + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.8);
      o1.connect(env);
      o2.connect(g2);
      g2.connect(env);
      env.connect(pan);
      pan.connect(this.wetBus);
      if (this.delaySend) {
        const ds = ctx.createGain();
        ds.gain.value = 0.55;
        pan.connect(ds);
        ds.connect(this.delaySend);
      }
      o1.start(t0);
      o2.start(t0);
      o1.stop(t0 + 4.0);
      o2.stop(t0 + 0.7);
      this.trackCleanup(() => { try { o1.stop(); o2.stop(); pan.disconnect(); } catch {} }, (delay + 4.2) * 1000);
    };
    const chords = [
      [48, 55, 60, 64, 74, 79], [47, 55, 59, 62, 71, 79], [45, 52, 57, 60, 71, 76], [41, 48, 53, 57, 67, 72],
      [50, 57, 60, 64, 72, 76], [45, 52, 57, 60, 67, 72], [41, 48, 53, 55, 69, 74], [43, 50, 55, 60, 67, 74],
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "velvet_celesta") return;
      const c = chords[step++ % chords.length];
      this.playPianoNote(ctx, c[0], 0.0, 0.2, { sustain: 6.8, felt: true, bright: 0.8 });
      this.playPianoNote(ctx, c[1], 0.14, 0.13, { sustain: 6.4, felt: true, bright: 0.82 });
      this.playPianoNote(ctx, c[2], 0.3, 0.12, { sustain: 6.0, felt: true, bright: 0.85 });
      this.playPianoNote(ctx, c[3], 1.65, 0.11, { sustain: 5.5, felt: true, bright: 0.9 });
      playCelesta(c[4], 0.95, 0.065);
      playCelesta(c[5], 2.45, 0.055);
      playCelesta(c[4] + 2, 3.85, 0.045);
      this.schedule(next, 5400);
    };
    next();
  }

  private buildSanctuaryPad(ctx: AudioContext): void {
    const chords = [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 55, 59, 66], [45, 52, 57, 62, 64]];
    let step = 0;
    const trigger = () => {
      if (!this.isPlaying || this.activeMode !== "sanctuary" || !this.wetBus) return;
      const notes = chords[step++ % chords.length];
      this.playWarmPad(ctx, notes, 9.4, 0.24, { lowF: 580, peakF: 1180 });
      if (Math.random() < 0.65) {
        const now = ctx.currentTime;
        const b = ctx.createOscillator();
        const bg = ctx.createGain();
        b.type = "sine";
        b.frequency.value = midiToHz(notes[notes.length - 1] + 12);
        bg.gain.setValueAtTime(0.0001, now + 1.2);
        bg.gain.linearRampToValueAtTime(0.032, now + 1.8);
        bg.gain.exponentialRampToValueAtTime(0.0001, now + 5.8);
        b.connect(bg);
        bg.connect(this.wetBus);
        b.start(now + 1.2);
        b.stop(now + 6.0);
        this.trackCleanup(() => { try { b.stop(); } catch {} }, 6200);
      }
      this.schedule(trigger, 7200);
    };
    trigger();
  }

  private buildCathedralStrings(ctx: AudioContext): void {
    const chords = [
      [38, 50, 57, 62, 66, 69], [35, 47, 54, 59, 62, 66], [43, 50, 55, 59, 66, 67], [45, 52, 57, 62, 64, 69],
      [42, 49, 54, 57, 61, 64], [35, 47, 54, 57, 62, 66], [40, 47, 55, 59, 62, 66], [45, 52, 55, 62, 64, 69],
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "cathedral_strings" || !this.dryBus || !this.wetBus) return;
      const notes = chords[step++ % chords.length];
      const now = ctx.currentTime;
      const dur = 9.8;
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(420, now);
      flt.frequency.linearRampToValueAtTime(1650, now + 4.0);
      flt.frequency.linearRampToValueAtTime(520, now + dur);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.22, now + 3.2);
      env.gain.setValueAtTime(0.22, now + 6.2);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      const vib = ctx.createOscillator();
      vib.frequency.value = 4.9;
      const vibG = ctx.createGain();
      vibG.gain.value = 5.5;
      vib.connect(vibG);
      vib.start(now);
      vib.stop(now + dur + 0.1);
      flt.connect(env);
      env.connect(this.dryBus);
      env.connect(this.wetBus);
      const oscs: OscillatorNode[] = [vib];
      notes.forEach((m, idx) => {
        const hz = midiToHz(m);
        const isBass = idx === 0;
        for (const d of isBass ? [-3, 3] : [-8, 0, 8]) {
          const o = ctx.createOscillator();
          o.type = isBass ? "triangle" : "sawtooth";
          o.frequency.value = hz;
          o.detune.value = d;
          if (!isBass) vibG.connect(o.detune);
          const g = ctx.createGain();
          g.gain.value = isBass ? 0.24 : 0.055;
          o.connect(g);
          g.connect(flt);
          o.start(now);
          o.stop(now + dur + 0.1);
          oscs.push(o);
        }
      });
      const org = ctx.createOscillator();
      org.type = "sine";
      org.frequency.value = midiToHz(notes[0]);
      const orgG = ctx.createGain();
      orgG.gain.value = 0.14;
      org.connect(orgG);
      orgG.connect(env);
      org.start(now);
      org.stop(now + dur + 0.1);
      oscs.push(org);
      this.trackCleanup(() => {
        oscs.forEach((o) => { try { o.stop(); } catch {} });
        
      }, (dur + 0.3) * 1000);
      this.schedule(next, 7400);
    };
    next();
  }

  private buildGoldenCello(ctx: AudioContext): void {
    const phrases = [
      { halo: [48, 55, 60, 64], cello: [36, 43, 48] }, { halo: [47, 55, 59, 62], cello: [47, 50, 55] },
      { halo: [45, 52, 57, 60], cello: [45, 48, 52] }, { halo: [41, 48, 53, 57], cello: [41, 45, 48] },
      { halo: [50, 57, 60, 64], cello: [50, 48, 45] }, { halo: [45, 52, 57, 60], cello: [45, 52, 55] },
      { halo: [41, 48, 53, 57], cello: [41, 48, 52] }, { halo: [43, 50, 55, 59], cello: [43, 47, 50] },
    ];
    const playBow = (midi: number, delay: number, dur: number, vel: number) => {
      if (!this.dryBus || !this.wetBus) return;
      const t0 = ctx.currentTime + delay;
      const hz = midiToHz(midi);
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.Q.value = 1.6;
      flt.frequency.setValueAtTime(320, t0);
      flt.frequency.linearRampToValueAtTime(980, t0 + dur * 0.45);
      flt.frequency.linearRampToValueAtTime(400, t0 + dur);
      const wood = ctx.createBiquadFilter();
      wood.type = "peaking";
      wood.frequency.value = 250;
      wood.gain.value = 5.5;
      wood.Q.value = 1.5;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(vel, t0 + dur * 0.34);
      env.gain.setValueAtTime(vel * 0.85, t0 + dur * 0.68);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.2;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0.5, t0);
      vibG.gain.linearRampToValueAtTime(11, t0 + dur * 0.5);
      vib.connect(vibG);
      const o1 = ctx.createOscillator();
      o1.type = "sawtooth";
      o1.frequency.value = hz;
      const o2 = ctx.createOscillator();
      o2.type = "triangle";
      o2.frequency.value = hz;
      o2.detune.value = 4;
      vibG.connect(o1.detune);
      vibG.connect(o2.detune);
      o1.connect(flt);
      o2.connect(flt);
      flt.connect(wood);
      wood.connect(env);
      env.connect(this.dryBus);
      env.connect(this.wetBus);
      o1.start(t0);
      o2.start(t0);
      vib.start(t0);
      o1.stop(t0 + dur + 0.1);
      o2.stop(t0 + dur + 0.1);
      vib.stop(t0 + dur + 0.1);
      this.trackCleanup(() => {
        [o1, o2, vib].forEach((o) => { try { o.stop(); } catch {} });
        
      }, (delay + dur + 0.3) * 1000);
    };
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "golden_cello") return;
      const p = phrases[step++ % phrases.length];
      this.playWarmPad(ctx, p.halo, 9.0, 0.12, { lowF: 360, peakF: 820 });
      playBow(p.cello[0], 0.0, 3.8, 0.2);
      playBow(p.cello[1], 2.8, 3.6, 0.18);
      playBow(p.cello[2], 5.2, 3.5, 0.16);
      this.schedule(next, 7200);
    };
    next();
  }

  private buildCelestialShimmer(ctx: AudioContext): void {
    const chords = [[39, 51, 58, 63, 70, 79], [38, 50, 58, 62, 69, 77], [36, 48, 55, 62, 67, 75], [32, 44, 51, 58, 63, 74]];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "celestial_shimmer" || !this.wetBus) return;
      const c = chords[step++ % chords.length];
      this.playWarmPad(ctx, c.slice(0, 5), 11.5, 0.22, { lowF: 400, peakF: 1450 });
      const now = ctx.currentTime;
      const s1 = ctx.createOscillator();
      s1.type = "sine";
      s1.frequency.value = midiToHz(c[5]);
      const s2 = ctx.createOscillator();
      s2.type = "sine";
      s2.frequency.value = midiToHz(c[5] + 7);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now + 1.4);
      sg.gain.linearRampToValueAtTime(0.038, now + 4.8);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 10.8);
      s1.connect(sg);
      s2.connect(sg);
      sg.connect(this.wetBus);
      if (this.delaySend) sg.connect(this.delaySend);
      s1.start(now + 1.4);
      s2.start(now + 1.4);
      s1.stop(now + 11.0);
      s2.stop(now + 11.0);
      this.trackCleanup(() => { try { s1.stop(); s2.stop(); } catch {} }, 11200);
      this.schedule(next, 8400);
    };
    next();
  }

  private buildDawnChoir(ctx: AudioContext): void {
    const chords = [
      [41, 53, 57, 60, 64], [38, 50, 57, 60, 64], [46, 53, 58, 62, 65], [48, 55, 60, 65, 67],
      [45, 52, 57, 60, 64], [38, 50, 53, 57, 64], [43, 50, 55, 58, 62], [48, 55, 58, 62, 65],
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "dawn_choir" || !this.dryBus || !this.wetBus) return;
      const notes = chords[step++ % chords.length];
      const now = ctx.currentTime;
      const dur = 9.4;
      const f1 = ctx.createBiquadFilter();
      f1.type = "bandpass";
      f1.Q.value = 3.6;
      f1.frequency.setValueAtTime(320, now);
      f1.frequency.linearRampToValueAtTime(580, now + dur * 0.48);
      f1.frequency.linearRampToValueAtTime(340, now + dur);
      const f2 = ctx.createBiquadFilter();
      f2.type = "bandpass";
      f2.Q.value = 4.2;
      f2.frequency.setValueAtTime(760, now);
      f2.frequency.linearRampToValueAtTime(1120, now + dur * 0.48);
      f2.frequency.linearRampToValueAtTime(780, now + dur);
      const f3 = ctx.createBiquadFilter();
      f3.type = "bandpass";
      f3.Q.value = 5.0;
      f3.frequency.value = 2450;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.32, now + 3.0);
      env.gain.setValueAtTime(0.3, now + 6.0);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      const mix = ctx.createGain();
      mix.connect(f1);
      mix.connect(f2);
      mix.connect(f3);
      const g1 = ctx.createGain(); g1.gain.value = 0.85; f1.connect(g1); g1.connect(env);
      const g2 = ctx.createGain(); g2.gain.value = 0.42; f2.connect(g2); g2.connect(env);
      const g3 = ctx.createGain(); g3.gain.value = 0.14; f3.connect(g3); g3.connect(env);
      env.connect(this.dryBus);
      env.connect(this.wetBus);
      const oscs: OscillatorNode[] = [];
      for (const m of notes) {
        const hz = midiToHz(m);
        for (const d of [-7, 7]) {
          const o = ctx.createOscillator();
          o.type = "sawtooth";
          o.frequency.value = hz;
          o.detune.value = d;
          const g = ctx.createGain();
          g.gain.value = m < 48 ? 0.18 : 0.11;
          o.connect(g);
          g.connect(mix);
          o.start(now);
          o.stop(now + dur + 0.1);
          oscs.push(o);
        }
      }
      this.trackCleanup(() => {
        oscs.forEach((o) => { try { o.stop(); } catch {} });
        
      }, (dur + 0.3) * 1000);
      this.schedule(next, 7000);
    };
    next();
  }

  private buildLoFiGroove(ctx: AudioContext): void {
    if (this.pinkBuf && this.dryBus) {
      const v = ctx.createBufferSource();
      v.buffer = this.pinkBuf;
      v.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1550;
      bp.Q.value = 0.85;
      const vg = ctx.createGain();
      vg.gain.value = 0.028;
      v.connect(bp);
      bp.connect(vg);
      vg.connect(this.dryBus);
      v.start();
      this.trackCleanup(() => { try { v.stop(); } catch {} });
    }

    const chords = [
      { bass: 38, notes: [53, 57, 60, 64] }, { bass: 43, notes: [53, 59, 62, 64] },
      { bass: 36, notes: [52, 55, 59, 62] }, { bass: 45, notes: [55, 57, 61, 65] },
      { bass: 38, notes: [53, 57, 60, 64] }, { bass: 43, notes: [53, 57, 59, 64] },
      { bass: 40, notes: [55, 59, 62, 66] }, { bass: 45, notes: [55, 59, 61, 66] },
    ];
    const kick = (t: number) => {
      if (!this.dryBus) return;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(115, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(g);
      g.connect(this.dryBus);
      o.start(t);
      o.stop(t + 0.26);
    };
    const snare = (t: number) => {
      if (!this.pinkBuf || !this.dryBus || !this.wetBus) return;
      const s = ctx.createBufferSource();
      s.buffer = this.pinkBuf;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 1150;
      f.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.075, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      s.connect(f);
      f.connect(g);
      g.connect(this.dryBus);
      g.connect(this.wetBus);
      s.start(t, Math.random() * 3, 0.16);
    };
    const hat = (t: number, amp: number) => {
      if (!this.pinkBuf || !this.dryBus) return;
      const s = ctx.createBufferSource();
      s.buffer = this.pinkBuf;
      const f = ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = 4200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      s.connect(f);
      f.connect(g);
      g.connect(this.dryBus);
      s.start(t, Math.random() * 3, 0.05);
    };
    const beat = 0.78;
    let step = 0;
    const playBar = () => {
      if (!this.isPlaying || this.activeMode !== "lofi_groove") return;
      const c = chords[step++ % chords.length];
      const t0 = ctx.currentTime;
      kick(t0);
      snare(t0 + beat * 1.02);
      kick(t0 + beat * 2.48);
      snare(t0 + beat * 3.02);
      for (let i = 0; i < 8; i++) {
        hat(t0 + i * (beat / 2) + (i % 2 ? 0.04 : 0), i % 2 ? 0.014 : 0.024);
      }
      this.playRhodesNote(ctx, c.bass, 0.0, 0.24, beat * 3.9, 6.5);
      c.notes.forEach((m, i) => this.playRhodesNote(ctx, m, 0.04 + i * 0.04, 0.105, beat * 3.6, 8.5));
      this.playRhodesNote(ctx, c.notes[2], beat * 2.5, 0.072, beat * 1.5, 8.0);
      this.playRhodesNote(ctx, c.notes[3], beat * 2.54, 0.072, beat * 1.5, 8.0);
      this.schedule(playBar, beat * 4 * 1000);
    };
    playBar();
  }

  private buildLoFiKeys(ctx: AudioContext): void {
    if (this.pinkBuf && this.dryBus) {
      const n = ctx.createBufferSource();
      n.buffer = this.pinkBuf;
      n.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1600;
      bp.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.value = 0.032;
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.dryBus);
      n.start();
      this.trackCleanup(() => { try { n.stop(); } catch {} });
    }
    const chords = [[53, 57, 60, 64, 67], [52, 55, 59, 62, 67], [50, 53, 57, 60, 64], [48, 52, 55, 59, 62]];
    let step = 0;
    const trigger = () => {
      if (!this.isPlaying || this.activeMode !== "lofi") return;
      const notes = chords[step++ % chords.length];
      notes.forEach((m, idx) => this.playRhodesNote(ctx, m, idx * 0.05, idx === 0 ? 0.22 : 0.11, 5.2, 5.5));
      this.schedule(trigger, 4600);
    };
    trigger();
  }

  private buildCafeJazz(ctx: AudioContext): void {
    const chords = [
      { bass: [34, 38, 41, 43], notes: [53, 57, 60, 62] }, { bass: [43, 41, 38, 36], notes: [53, 57, 58, 62] },
      { bass: [36, 39, 43, 46], notes: [55, 58, 62, 63] }, { bass: [41, 40, 39, 38], notes: [53, 57, 62, 64] },
      { bass: [38, 41, 45, 48], notes: [53, 57, 60, 64] }, { bass: [43, 41, 39, 38], notes: [53, 59, 62, 64] },
      { bass: [36, 39, 43, 45], notes: [55, 58, 62, 63] }, { bass: [41, 39, 37, 36], notes: [51, 57, 61, 64] },
    ];
    const upright = (midi: number, delay: number) => {
      if (!this.dryBus) return;
      const t0 = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = midiToHz(midi);
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(520, t0);
      f.frequency.exponentialRampToValueAtTime(160, t0 + 0.75);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.26, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.05);
      o.connect(f);
      f.connect(g);
      g.connect(this.dryBus);
      o.start(t0);
      o.stop(t0 + 1.1);
      this.trackCleanup(() => { try { o.stop(); } catch {} }, (delay + 1.2) * 1000);
    };
    const brush = (delay: number, dur: number, amp: number) => {
      if (!this.pinkBuf || !this.dryBus || !this.wetBus) return;
      const t0 = ctx.currentTime + delay;
      const s = ctx.createBufferSource();
      s.buffer = this.pinkBuf;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 3100;
      f.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(amp, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      s.connect(f);
      f.connect(g);
      g.connect(this.dryBus);
      g.connect(this.wetBus);
      s.start(t0, Math.random() * 3, dur + 0.05);
    };
    const beat = 0.88;
    let step = 0;
    const playBar = () => {
      if (!this.isPlaying || this.activeMode !== "cafe_jazz") return;
      const c = chords[step++ % chords.length];
      c.bass.forEach((b, i) => upright(b, i * beat));
      brush(0, 0.35, 0.026);
      brush(beat, 0.22, 0.018);
      brush(beat * 1.68, 0.16, 0.015);
      brush(beat * 2, 0.35, 0.024);
      brush(beat * 3, 0.22, 0.018);
      brush(beat * 3.68, 0.16, 0.015);
      c.notes.forEach((m, i) => this.playRhodesNote(ctx, m, 0.05 + i * 0.05, 0.1, beat * 3.8, 3.2));
      if (Math.random() < 0.7) this.playRhodesNote(ctx, c.notes[3] + 5, beat * 2.35, 0.072, 2.2, 4.0);
      this.schedule(playBar, beat * 4 * 1000);
    };
    playBar();
  }

  private buildSynthHorizon(ctx: AudioContext): void {
    const chords = [
      { pad: [45, 52, 57, 60, 64], arp: [57, 60, 64, 67, 64, 60] }, { pad: [41, 48, 53, 57, 60], arp: [53, 57, 60, 64, 60, 57] },
      { pad: [48, 55, 60, 64, 67], arp: [55, 60, 64, 67, 64, 60] }, { pad: [43, 50, 55, 59, 62], arp: [55, 59, 62, 67, 62, 59] },
      { pad: [38, 45, 50, 53, 57], arp: [53, 57, 60, 64, 60, 57] }, { pad: [41, 48, 53, 57, 64], arp: [57, 60, 64, 67, 64, 60] },
      { pad: [45, 52, 57, 60, 64], arp: [57, 60, 64, 71, 64, 60] }, { pad: [40, 47, 52, 55, 59], arp: [55, 59, 62, 67, 62, 59] },
    ];
    const playArp = (midi: number, delay: number) => {
      if (!this.dryBus || !this.wetBus) return;
      const t0 = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = midiToHz(midi);
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(1450, t0);
      f.frequency.exponentialRampToValueAtTime(380, t0 + 0.55);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.065, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
      const p = makePanner(ctx, Math.sin(delay * 2.2) * 0.42);
      o.connect(f);
      f.connect(g);
      g.connect(p);
      p.connect(this.dryBus);
      p.connect(this.wetBus);
      if (this.delaySend) p.connect(this.delaySend);
      o.start(t0);
      o.stop(t0 + 0.7);
      this.trackCleanup(() => { try { o.stop(); } catch {} }, (delay + 0.85) * 1000);
    };
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "synth_horizon") return;
      const c = chords[step++ % chords.length];
      this.playWarmPad(ctx, c.pad, 7.2, 0.2, { lowF: 420, peakF: 1350, wave: "sawtooth" });
      for (let i = 0; i < 12; i++) playArp(c.arp[i % c.arp.length], i * 0.44);
      this.schedule(next, 5280);
    };
    next();
  }

  private buildNylonGuitar(ctx: AudioContext): void {
    const bars = [
      [43, 55, 59, 62, 66, 62, 59, 55], [42, 54, 57, 62, 66, 62, 57, 54],
      [40, 52, 55, 59, 66, 59, 55, 52], [48, 55, 60, 64, 67, 64, 60, 55],
      [45, 52, 57, 60, 64, 60, 57, 52], [47, 55, 59, 62, 67, 62, 59, 55],
      [48, 55, 59, 64, 67, 64, 59, 55], [50, 57, 62, 66, 69, 66, 62, 57],
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "nylon_guitar") return;
      const pat = bars[step++ % bars.length];
      const eighth = 0.56;
      pat.forEach((m, i) => {
        const human = (Math.random() - 0.5) * 0.022;
        const vel = i === 0 ? 0.22 : i === 4 ? 0.16 : 0.125;
        this.playPluck(ctx, m, i * eighth + human, vel, { dur: i === 0 ? 4.4 : 3.2, delay: 0.18 });
      });
      this.schedule(next, pat.length * eighth * 1000);
    };
    next();
  }

  private buildHarpKalimba(ctx: AudioContext): void {
    const playKalimba = (midi: number, delay: number, vel: number) => {
      if (!this.dryBus || !this.wetBus) return;
      const t0 = ctx.currentTime + delay;
      const hz = midiToHz(midi);
      const pan = makePanner(ctx, (Math.random() - 0.5) * 0.65);
      const o1 = ctx.createOscillator();
      o1.type = "sine";
      o1.frequency.value = hz;
      const o2 = ctx.createOscillator();
      o2.type = "sine";
      o2.frequency.value = hz * 2.92;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.16, t0);
      g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(vel, t0 + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
      o1.connect(env);
      o2.connect(g2);
      g2.connect(env);
      env.connect(pan);
      pan.connect(this.dryBus);
      pan.connect(this.wetBus);
      if (this.delaySend) {
        const ds = ctx.createGain();
        ds.gain.value = 0.4;
        pan.connect(ds);
        ds.connect(this.delaySend);
      }
      o1.start(t0);
      o2.start(t0);
      o1.stop(t0 + 2.8);
      o2.stop(t0 + 0.25);
      this.trackCleanup(() => { try { o1.stop(); o2.stop(); pan.disconnect(); } catch {} }, (delay + 3.0) * 1000);
    };
    const sections = [
      { harp: [48, 55, 60, 62, 64, 67, 72], kal: [64, 67, 72, 74, 76] },
      { harp: [41, 48, 53, 57, 60, 64, 67], kal: [60, 64, 67, 69, 72] },
      { harp: [45, 52, 57, 60, 64, 67, 72], kal: [64, 67, 69, 72, 76] },
      { harp: [43, 50, 55, 60, 62, 67, 74], kal: [62, 67, 69, 74, 76] },
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "harp_kalimba") return;
      const sec = sections[step++ % sections.length];
      sec.harp.forEach((m, i) => this.playPluck(ctx, m, i * 0.14, 0.12, { dur: 4.5, harp: true, delay: 0.35 }));
      [1.55, 2.35, 3.25, 4.1, 4.85].forEach((t, i) => {
        if (Math.random() < 0.2) return;
        playKalimba(sec.kal[(i + step) % sec.kal.length], t, 0.13);
      });
      this.schedule(next, 5600);
    };
    next();
  }

  private buildHearthKeys(ctx: AudioContext): void {
    if (this.brownBuf && this.dryBus) {
      const b = ctx.createBufferSource();
      b.buffer = this.brownBuf;
      b.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 195;
      const bg = ctx.createGain();
      bg.gain.value = 0.4;
      b.connect(lp);
      lp.connect(bg);
      bg.connect(this.dryBus);
      b.start();
      this.trackCleanup(() => { try { b.stop(); } catch {} });
    }
    const firePop = () => {
      if (!this.isPlaying || this.activeMode !== "hearth_keys" || !this.pinkBuf || !this.dryBus) return;
      const now = ctx.currentTime;
      const p = ctx.createBufferSource();
      p.buffer = this.pinkBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 900 + Math.random() * 2800;
      bp.Q.value = 2.4;
      const pan = makePanner(ctx, (Math.random() - 0.5) * 0.7);
      const g = ctx.createGain();
      const dur = 0.015 + Math.random() * 0.035;
      g.gain.setValueAtTime(0.055 + Math.random() * 0.11, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      p.connect(bp);
      bp.connect(g);
      g.connect(pan);
      pan.connect(this.dryBus);
      p.start(now, Math.random() * 4, dur + 0.02);
      this.schedule(firePop, 90 + Math.random() * 420);
    };
    firePop();

    const chords = [
      [41, 48, 53, 57, 60, 64], [38, 45, 50, 53, 57, 64], [46, 53, 58, 62, 65, 69], [48, 55, 60, 64, 69, 72],
      [45, 52, 57, 60, 64, 67], [38, 45, 50, 53, 60, 64], [43, 50, 55, 58, 62, 65], [48, 55, 58, 62, 65, 67],
    ];
    let step = 0;
    const next = () => {
      if (!this.isPlaying || this.activeMode !== "hearth_keys") return;
      const c = chords[step++ % chords.length];
      this.playPianoNote(ctx, c[0], 0.0, 0.21, { sustain: 7.4, felt: true, bright: 0.74, delay: 0.22 });
      this.playPianoNote(ctx, c[2], 0.18, 0.13, { sustain: 6.8, felt: true, bright: 0.76, delay: 0.22 });
      this.playPianoNote(ctx, c[3], 0.36, 0.12, { sustain: 6.4, felt: true, bright: 0.78, delay: 0.25 });
      this.playPianoNote(ctx, c[5], 2.15, 0.105, { sustain: 5.8, felt: true, bright: 0.85, delay: 0.35 });
      this.playPianoNote(ctx, c[4], 4.05, 0.09, { sustain: 5.2, felt: true, bright: 0.8, delay: 0.3 });
      this.schedule(next, 6400);
    };
    next();
  }

  private buildWindowRain(ctx: AudioContext): void {
    if (!this.pinkBuf || !this.brownBuf || !this.dryBus || !this.wetBus) return;
    const s = ctx.createBufferSource();
    s.buffer = this.pinkBuf;
    s.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 210;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1750;
    const g1 = ctx.createGain();
    g1.gain.value = 0.52;
    s.connect(hp);
    hp.connect(lp);
    lp.connect(g1);
    g1.connect(this.dryBus);
    g1.connect(this.wetBus);
    s.start();

    const b = ctx.createBufferSource();
    b.buffer = this.brownBuf;
    b.loop = true;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = "lowpass";
    lp2.frequency.value = 340;
    const g2 = ctx.createGain();
    g2.gain.value = 0.36;
    b.connect(lp2);
    lp2.connect(g2);
    g2.connect(this.dryBus);
    b.start();

    this.trackCleanup(() => { try { s.stop(); b.stop(); } catch {} });

    const drop = () => {
      if (!this.isPlaying || this.activeMode !== "rain" || !this.pinkBuf || !this.dryBus) return;
      const now = ctx.currentTime;
      const ds = ctx.createBufferSource();
      ds.buffer = this.pinkBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1200 + Math.random() * 1900;
      bp.Q.value = 3.5;
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.0001, now);
      dg.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.05, now + 0.012);
      dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      ds.connect(bp);
      bp.connect(dg);
      dg.connect(this.dryBus);
      ds.start(now, Math.random() * 3.5, 0.12);
      this.schedule(drop, 160 + Math.random() * 420);
    };
    drop();
  }

  private buildNightStorm(ctx: AudioContext): void {
    if (!this.pinkBuf || !this.brownBuf || !this.dryBus || !this.wetBus) return;
    const r = ctx.createBufferSource();
    r.buffer = this.pinkBuf;
    r.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 180;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1550;
    const rg = ctx.createGain();
    rg.gain.value = 0.44;
    r.connect(hp);
    hp.connect(lp);
    lp.connect(rg);
    rg.connect(this.dryBus);
    rg.connect(this.wetBus);
    r.start();

    const w = ctx.createBufferSource();
    w.buffer = this.brownBuf;
    w.loop = true;
    const wlp = ctx.createBiquadFilter();
    wlp.type = "lowpass";
    wlp.frequency.value = 280;
    const wlfo = ctx.createOscillator();
    wlfo.frequency.value = 0.08;
    const wlfg = ctx.createGain();
    wlfg.gain.value = 140;
    wlfo.connect(wlfg);
    wlfg.connect(wlp.frequency);
    const wg = ctx.createGain();
    wg.gain.value = 0.36;
    w.connect(wlp);
    wlp.connect(wg);
    wg.connect(this.dryBus);
    w.start();
    wlfo.start();

    const h1 = ctx.createOscillator();
    h1.type = "sine";
    h1.frequency.value = 110;
    const h2 = ctx.createOscillator();
    h2.type = "sine";
    h2.frequency.value = 164.81;
    const hg = ctx.createGain();
    hg.gain.value = 0.03;
    h1.connect(hg);
    h2.connect(hg);
    hg.connect(this.wetBus);
    h1.start();
    h2.start();

    this.trackCleanup(() => {
      [r, w, wlfo, h1, h2].forEach((n) => { try { n.stop(); } catch {} });
      
    });

    const thunder = () => {
      if (!this.isPlaying || this.activeMode !== "night_storm" || !this.brownBuf || !this.dryBus || !this.wetBus) return;
      const now = ctx.currentTime;
      const ts = ctx.createBufferSource();
      ts.buffer = this.brownBuf;
      ts.loop = true;
      const tlp = ctx.createBiquadFilter();
      tlp.type = "lowpass";
      tlp.frequency.setValueAtTime(145, now);
      tlp.frequency.exponentialRampToValueAtTime(62, now + 5.2);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, now);
      tg.gain.linearRampToValueAtTime(0.45, now + 0.9);
      tg.gain.linearRampToValueAtTime(0.28, now + 2.2);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 5.6);
      ts.connect(tlp);
      tlp.connect(tg);
      tg.connect(this.dryBus);
      tg.connect(this.wetBus);
      ts.start(now);
      ts.stop(now + 5.8);
      this.trackCleanup(() => { try { ts.stop(); } catch {} }, 6000);
      this.schedule(thunder, 9500 + Math.random() * 8500);
    };
    this.schedule(thunder, 2600);
  }

  private buildOceanWaves(ctx: AudioContext): void {
    if (!this.pinkBuf || !this.brownBuf || !this.dryBus || !this.wetBus) return;
    const wave = (buf: AudioBuffer, rate: number, baseF: number, swingF: number, amp: number) => {
      if (!this.dryBus || !this.wetBus) return;
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = baseF;
      const lf = ctx.createOscillator();
      lf.frequency.value = rate;
      const lfg = ctx.createGain();
      lfg.gain.value = swingF;
      lf.connect(lfg);
      lfg.connect(lp.frequency);
      const g = ctx.createGain();
      g.gain.value = amp;
      const la = ctx.createOscillator();
      la.frequency.value = rate;
      const lag = ctx.createGain();
      lag.gain.value = amp * 0.55;
      la.connect(lag);
      lag.connect(g.gain);
      s.connect(lp);
      lp.connect(g);
      g.connect(this.dryBus);
      g.connect(this.wetBus);
      s.start();
      lf.start();
      la.start();
      this.trackCleanup(() => { try { s.stop(); lf.stop(); la.stop(); } catch {} });
    };
    wave(this.brownBuf, 0.095, 360, 220, 0.52);
    wave(this.pinkBuf, 0.068, 680, 380, 0.22);
  }

  private buildBrownFocus(ctx: AudioContext): void {
    if (!this.brownBuf || !this.dryBus || !this.wetBus) return;
    const s = ctx.createBufferSource();
    s.buffer = this.brownBuf;
    s.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 340;
    lp.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.value = 0.68;
    s.connect(lp);
    lp.connect(g);
    g.connect(this.dryBus);
    s.start();
    const o1 = ctx.createOscillator();
    o1.type = "sine";
    o1.frequency.value = 110;
    const o2 = ctx.createOscillator();
    o2.type = "sine";
    o2.frequency.value = 164.81;
    const dg = ctx.createGain();
    dg.gain.value = 0.045;
    o1.connect(dg);
    o2.connect(dg);
    dg.connect(this.wetBus);
    o1.start();
    o2.start();
    this.trackCleanup(() => { try { s.stop(); o1.stop(); o2.stop(); } catch {} });
  }

  // --- Cinematic, Lively & Dramatic Scene Soundscapes (14 new tracks) ---

  private cineConnect(node: AudioNode, dryAmt: number, wetAmt: number, delayAmt = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (dryAmt > 0 && this.dryBus) {
      const g = ctx.createGain(); g.gain.value = dryAmt * 1.35; node.connect(g); g.connect(this.dryBus);
    }
    if (wetAmt > 0 && this.wetBus) {
      const g = ctx.createGain(); g.gain.value = wetAmt * 1.35; node.connect(g); g.connect(this.wetBus);
    }
    if (delayAmt > 0 && this.delaySend) {
      const g = ctx.createGain(); g.gain.value = delayAmt; node.connect(g); g.connect(this.delaySend);
    }
  }

  private cineTone(
    ctx: AudioContext,
    midi: number,
    dur: number,
    amp: number,
    opts: {
      when?: number;
      wave?: PeriodicWave | null;
      type?: OscillatorType;
      detune?: number;
      cutStart?: number;
      cutEnd?: number;
      q?: number;
      atk?: number;
      hold?: number;
      pan?: number;
      dry?: number;
      wet?: number;
      delay?: number;
    } = {},
  ): void {
    const now = opts.when ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    if (opts.wave) osc.setPeriodicWave(opts.wave);
    else osc.type = opts.type ?? "triangle";
    osc.frequency.setValueAtTime(midiToHz(midi), now);
    if (opts.detune) osc.detune.value = opts.detune;

    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(opts.cutStart ?? 2400, now);
    if (opts.cutEnd) flt.frequency.exponentialRampToValueAtTime(Math.max(80, opts.cutEnd), now + dur);
    flt.Q.value = opts.q ?? 0.7;

    const env = ctx.createGain();
    const atk = opts.atk ?? 0.015;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + atk);
    if (opts.hold) env.gain.setValueAtTime(amp * 0.92, now + Math.max(atk + 0.02, opts.hold));
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const pan = makePanner(ctx, opts.pan ?? 0);
    osc.connect(flt); flt.connect(env); env.connect(pan);
    this.cineConnect(pan, opts.dry ?? 0.65, opts.wet ?? 0.45, opts.delay ?? 0);
    osc.start(now);
    osc.stop(now + dur + 0.06);
  }

  private cineKick(ctx: AudioContext, amp = 0.42, freqStart = 128, freqEnd = 36, dur = 0.42, when?: number): void {
    const now = when ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, now + Math.min(0.18, dur * 0.5));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    this.cineConnect(g, 0.85, 0.25, 0);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  private cineNoiseHit(
    ctx: AudioContext,
    dur: number,
    amp: number,
    freq: number,
    q = 1.4,
    filterType: BiquadFilterType = "bandpass",
    panVal = 0,
  ): void {
    if (!this.pinkBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuf;
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freq, now);
    flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const pan = makePanner(ctx, panVal);
    src.connect(flt); flt.connect(g); g.connect(pan);
    this.cineConnect(pan, 0.72, 0.35, 0);
    src.start(now, Math.random() * 2.5);
    src.stop(now + dur + 0.05);
  }

  private cineNoiseBed(ctx: AudioContext, buf: AudioBuffer | null, freq: number, q: number, amp: number): void {
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.value = freq;
    flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(amp, ctx.currentTime + 1.0);
    src.connect(flt); flt.connect(g);
    this.cineConnect(g, 0.75, 0.35, 0);
    src.start();
    this.trackCleanup(() => { try { src.stop(); } catch {} });
  }

  private cinePad(ctx: AudioContext, midis: number[], dur: number, amp: number, wave: PeriodicWave | null, cut = 1100): void {
    midis.forEach((m, i) => {
      this.cineTone(ctx, m, dur, amp / midis.length, {
        wave,
        atk: Math.min(1.1, dur * 0.28),
        hold: dur * 0.58,
        cutStart: cut * 0.7,
        cutEnd: cut * 1.15,
        detune: i % 2 === 0 ? -4 : 4,
        pan: (i - (midis.length - 1) / 2) * 0.25,
        dry: 0.35,
        wet: 0.78,
      });
    });
  }

  private buildCinemaPulse(ctx: AudioContext): void {
    const chords = [
      [38, 50, 57, 62, 65], [34, 46, 53, 58, 62],
      [41, 53, 57, 60, 65], [36, 48, 55, 60, 64],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "cinema_pulse") return;
      const bar = Math.floor(step / 16) % chords.length;
      const pos = step % 16;
      const ch = chords[bar];
      if (pos === 0) {
        this.cinePad(ctx, [ch[0], ch[1], ch[2]], 2.6, 0.34, this.brassWave, 780);
        this.cineKick(ctx, 0.52, 92, 32, 0.65);
      }
      if (pos === 8) this.cineKick(ctx, 0.36, 84, 34, 0.45);
      if (pos === 12 || pos === 14) this.cineNoiseHit(ctx, 0.18, 0.15, 420, 1.2, "bandpass", pos === 12 ? -0.2 : 0.2);
      const ost = pos % 4 === 0 ? ch[1] : pos % 2 === 0 ? ch[2] : ch[3];
      this.cineTone(ctx, ost, 0.18, pos % 4 === 0 ? 0.14 : 0.08, {
        wave: this.brassWave, atk: 0.008, cutStart: pos % 4 === 0 ? 1500 : 1050, cutEnd: 420,
        pan: pos % 2 === 0 ? -0.28 : 0.28, dry: 0.72, wet: 0.4,
      });
      step++;
      this.schedule(run, 155);
    };
    run();
  }

  private buildHeroicStrings(ctx: AudioContext): void {
    const chords = [
      [50, 57, 62, 66, 69], [49, 57, 61, 64, 69],
      [47, 54, 59, 62, 66], [43, 50, 55, 59, 67],
    ];
    const melody = [74, 76, 78, 81, 78, 76, 74, 73];
    let bar = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "heroic_strings") return;
      const ch = chords[bar % chords.length];
      this.cinePad(ctx, ch, 3.6, 0.36, this.brassWave, 1300);
      this.cineTone(ctx, ch[0] - 12, 3.4, 0.18, { wave: this.brassWave, atk: 0.45, hold: 2.0, cutStart: 500, cutEnd: 700, dry: 0.5, wet: 0.65 });
      this.cineKick(ctx, 0.3, 72, 34, 0.6);
      this.cineTone(ctx, melody[(bar * 2) % melody.length], 1.8, 0.1, { wave: this.brassWave, atk: 0.28, hold: 0.9, cutStart: 1200, cutEnd: 850, pan: -0.15, wet: 0.7 });
      this.cineTone(ctx, melody[(bar * 2 + 1) % melody.length], 2.0, 0.1, { when: ctx.currentTime + 1.65, wave: this.brassWave, atk: 0.28, hold: 1.0, cutStart: 1350, cutEnd: 900, pan: 0.15, wet: 0.7 });
      bar++;
      this.schedule(run, 3200);
    };
    run();
  }

  private buildMysteryThriller(ctx: AudioContext): void {
    const patterns = [
      [48, 55, 60, 62], [44, 51, 56, 63],
      [41, 48, 53, 56], [43, 50, 55, 59],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "mystery_thriller") return;
      const bar = Math.floor(step / 8) % patterns.length;
      const pos = step % 8;
      const ch = patterns[bar];
      if (pos === 0) {
        this.cineTone(ctx, ch[0] - 12, 2.6, 0.17, { type: "sine", atk: 0.35, hold: 1.6, cutStart: 300, wet: 0.6 });
        this.cineTone(ctx, ch[3] + 12, 2.4, 0.045, { type: "triangle", atk: 0.6, detune: 9, pan: 0.35, wet: 0.85 });
      }
      this.cineTone(ctx, ch[pos % 3], 0.24, pos % 2 === 0 ? 0.18 : 0.11, {
        wave: this.pianoWave, atk: 0.004, cutStart: 1200, cutEnd: 320, pan: pos % 2 === 0 ? -0.22 : 0.22, delay: 0.12,
      });
      this.cineNoiseHit(ctx, 0.032, pos % 2 === 0 ? 0.075 : 0.045, 3400, 5.0, "bandpass", pos % 2 === 0 ? 0.3 : -0.3);
      step++;
      this.schedule(run, 310);
    };
    run();
  }

  private buildRoyalFanfare(ctx: AudioContext): void {
    const chords = [
      [51, 58, 63, 67], [46, 53, 58, 62],
      [48, 55, 60, 63], [44, 51, 56, 60],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "royal_fanfare") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0) {
        this.cinePad(ctx, ch, 2.4, 0.34, this.brassWave, 1550);
        this.cineKick(ctx, 0.36, 90, 36, 0.45);
        this.cineTone(ctx, ch[3] + 12, 1.4, 0.06, { type: "sine", atk: 0.01, delay: 0.3, wet: 0.8 });
      }
      if (pos === 4) {
        this.cineTone(ctx, ch[2] + 12, 0.85, 0.11, { wave: this.brassWave, atk: 0.08, hold: 0.35, cutStart: 1500, cutEnd: 900, wet: 0.65 });
        this.cineNoiseHit(ctx, 0.14, 0.08, 1800, 1.2, "bandpass", 0.1);
      }
      if (pos === 6 || pos === 7) this.cineNoiseHit(ctx, 0.08, pos === 6 ? 0.05 : 0.08, 1900, 1.4, "bandpass", -0.1);
      step++;
      this.schedule(run, 320);
    };
    run();
  }

  private buildSciFiOdyssey(ctx: AudioContext): void {
    const chords = [
      [45, 52, 59, 64, 67], [41, 48, 55, 60, 64],
      [48, 55, 59, 62, 67], [40, 47, 52, 55, 62],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "scifi_odyssey") return;
      const bar = Math.floor(step / 12) % chords.length;
      const pos = step % 12;
      const ch = chords[bar];
      if (pos === 0) {
        this.cinePad(ctx, ch, 3.6, 0.34, this.brassWave, 1050);
        this.cineKick(ctx, 0.32, 64, 28, 0.9);
      }
      const arpNote = ch[pos % ch.length] + (pos >= 6 ? 12 : 0);
      this.cineTone(ctx, arpNote, 0.45, 0.08, {
        wave: this.rhodesWave, atk: 0.015, cutStart: 2200, cutEnd: 700,
        pan: Math.sin(pos * 0.9) * 0.5, delay: 0.32, wet: 0.65,
      });
      step++;
      this.schedule(run, 260);
    };
    run();
  }

  private buildAfroMarimba(ctx: AudioContext): void {
    const chords = [
      { bass: 43, m: [67, 71, 74, 79, 81] }, { bass: 40, m: [64, 67, 71, 74, 79] },
      { bass: 48, m: [67, 72, 76, 79, 83] }, { bass: 50, m: [69, 74, 78, 81, 86] },
    ];
    const pat = [0, 2, 1, 3, 2, 4, 1, 0];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "afro_marimba") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0) this.cineKick(ctx, 0.4, 130, 42, 0.3);
      if (pos === 3 || pos === 6) this.cineKick(ctx, 0.26, 120, 44, 0.22);
      const note = ch.m[pat[pos] % ch.m.length];
      this.cineTone(ctx, note, 0.28, pos % 2 === 0 ? 0.2 : 0.14, { type: "sine", atk: 0.004, cutStart: 3200, pan: pos % 2 === 0 ? -0.35 : 0.35, delay: 0.22, wet: 0.38 });
      this.cineTone(ctx, note + 12, 0.11, 0.045, { type: "triangle", atk: 0.003, pan: pos % 2 === 0 ? -0.35 : 0.35 });
      if (pos === 0 || pos === 3 || pos === 5) this.cineTone(ctx, ch.bass, 0.28, 0.2, { wave: this.rhodesWave, atk: 0.008, cutStart: 620, cutEnd: 260 });
      this.cineNoiseHit(ctx, 0.05, pos % 2 === 0 ? 0.075 : 0.04, 5800, 1.4, "highpass", pos % 2 === 0 ? 0.35 : -0.35);
      step++;
      this.schedule(run, 195);
    };
    run();
  }

  private buildIndieStrums(ctx: AudioContext): void {
    const chords = [
      [48, 55, 60, 64, 67], [43, 50, 55, 59, 67],
      [45, 52, 57, 60, 64], [41, 48, 53, 57, 60],
    ];
    const pat = [1, 0, 1, 1, 0, 1, 1, 0];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "indie_strums") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0) this.cineKick(ctx, 0.3, 118, 42, 0.26);
      if (pos === 4) this.cineNoiseHit(ctx, 0.09, 0.085, 2100, 1.0, "bandpass", 0.05);
      if (pat[pos]) {
        ch.forEach((m, i) => {
          this.cineTone(ctx, m, 0.55, 0.08, {
            when: ctx.currentTime + i * 0.014, wave: this.pianoWave, atk: 0.006, cutStart: 2800, cutEnd: 780, pan: -0.25 + i * 0.12, wet: 0.34,
          });
        });
      }
      step++;
      this.schedule(run, 225);
    };
    run();
  }

  private buildFunkyRhodes(ctx: AudioContext): void {
    const chords = [
      { bass: 39, stab: [58, 62, 65, 70] }, { bass: 36, stab: [55, 58, 62, 67] },
      { bass: 41, stab: [56, 60, 63, 67] }, { bass: 46, stab: [56, 62, 67, 70] },
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "funky_rhodes") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0 || pos === 5) this.cineKick(ctx, 0.36, 120, 40, 0.26);
      if (pos === 2 || pos === 6) this.cineNoiseHit(ctx, 0.075, 0.09, 2200, 1.4, "bandpass");
      this.cineNoiseHit(ctx, 0.035, pos % 2 === 1 ? 0.055 : 0.028, 6800, 1.2, "highpass", pos % 2 ? 0.3 : -0.3);
      if (pos === 0 || pos === 3 || pos === 6) {
        ch.stab.forEach((m, i) => {
          this.cineTone(ctx, m, 0.42, 0.085, { wave: this.rhodesWave, atk: 0.008, cutStart: 2200, cutEnd: 900, pan: (i - 1.5) * 0.2, delay: 0.18, wet: 0.38 });
        });
      }
      if (pos === 0 || pos === 2 || pos === 4 || pos === 7) {
        this.cineTone(ctx, pos === 7 ? ch.bass + 7 : ch.bass, 0.26, 0.2, { wave: this.brassWave, atk: 0.006, cutStart: 780, cutEnd: 240 });
      }
      step++;
      this.schedule(run, 215);
    };
    run();
  }

  private buildBrightPianoArp(ctx: AudioContext): void {
    const chords = [
      [53, 60, 65, 69, 72, 76], [45, 52, 57, 60, 64, 72],
      [50, 57, 62, 65, 69, 74], [46, 53, 58, 62, 65, 70],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "bright_piano_arp") return;
      const bar = Math.floor(step / 12) % chords.length;
      const pos = step % 12;
      const ch = chords[bar];
      if (pos === 0) this.cineTone(ctx, ch[0] - 12, 1.8, 0.18, { wave: this.brassWave, atk: 0.08, cutStart: 620, wet: 0.55 });
      if (pos === 6) this.cineTone(ctx, ch[0], 0.9, 0.13, { wave: this.brassWave, atk: 0.04, cutStart: 680, wet: 0.5 });
      const idx = pos < 6 ? pos : 11 - pos;
      this.cineTone(ctx, ch[idx], 0.72, pos % 3 === 0 ? 0.15 : 0.1, {
        wave: this.pianoWave, atk: 0.008, cutStart: 2800, cutEnd: 950, pan: (idx - 2.5) * 0.18, delay: 0.25, wet: 0.52,
      });
      step++;
      this.schedule(run, 165);
    };
    run();
  }

  private buildAdventureQuest(ctx: AudioContext): void {
    const chords = [
      [50, 57, 62, 65, 69], [48, 55, 60, 64, 67],
      [46, 53, 58, 62, 65], [48, 55, 60, 67, 72],
    ];
    const flute = [74, 76, 77, 76, 74, 72, 74, 69];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "adventure_quest") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0) {
        this.cineKick(ctx, 0.3, 108, 48, 0.28);
        this.cineTone(ctx, flute[(bar * 2) % flute.length], 0.9, 0.06, { type: "sine", atk: 0.09, pan: 0.2, wet: 0.65 });
      }
      if (pos === 3 || pos === 6) this.cineNoiseHit(ctx, 0.11, 0.095, 320, 1.5, "bandpass", -0.15);
      if (pos === 4) this.cineTone(ctx, flute[(bar * 2 + 1) % flute.length], 0.9, 0.06, { type: "sine", atk: 0.09, pan: -0.2, wet: 0.65 });
      this.cineTone(ctx, ch[pos % ch.length] + (pos % 4 === 2 ? 12 : 0), 0.38, 0.13, {
        wave: this.pianoWave, atk: 0.005, cutStart: 2400, cutEnd: 650, pan: pos % 2 ? 0.3 : -0.3, delay: 0.22, wet: 0.48,
      });
      step++;
      this.schedule(run, 235);
    };
    run();
  }

  private buildStormDrama(ctx: AudioContext): void {
    this.cineNoiseBed(ctx, this.pinkBuf, 1450, 0.55, 0.2);
    const chords = [
      [40, 47, 52, 55], [36, 43, 48, 52],
      [33, 40, 45, 48], [35, 42, 47, 51],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "storm_drama") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0) {
        this.cinePad(ctx, ch, 2.5, 0.34, this.brassWave, 720);
        if (bar % 2 === 0) this.cineNoiseHit(ctx, 2.4, 0.22, 150, 0.7, "lowpass", Math.random() * 0.6 - 0.3);
      }
      this.cineTone(ctx, ch[pos % 2 === 0 ? 0 : 1], 0.24, pos % 4 === 0 ? 0.18 : 0.11, {
        wave: this.brassWave, atk: 0.012, cutStart: 920, cutEnd: 320, pan: pos % 2 ? -0.22 : 0.22,
      });
      step++;
      this.schedule(run, 260);
    };
    run();
  }

  private buildEpiphanySwell(ctx: AudioContext): void {
    const chords = [
      [55, 62, 67, 71, 74], [54, 62, 66, 69, 74],
      [52, 59, 64, 67, 74], [48, 55, 60, 64, 71],
    ];
    let bar = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "epiphany_swell") return;
      const ch = chords[bar % chords.length];
      this.cinePad(ctx, ch, 4.2, 0.32, this.brassWave, 1450);
      ch.forEach((m, i) => {
        this.cineTone(ctx, m + 12, 2.4, 0.09, {
          when: ctx.currentTime + i * 0.36, wave: this.pianoWave, atk: 0.012, cutStart: 3000, cutEnd: 850, pan: -0.4 + i * 0.2, delay: 0.36, wet: 0.72,
        });
      });
      this.cineTone(ctx, ch[4] + 12, 2.6, 0.055, { type: "sine", atk: 0.02, wet: 0.88, delay: 0.38 });
      bar++;
      this.schedule(run, 3800);
    };
    run();
  }

  private buildNoirDetective(ctx: AudioContext): void {
    this.cineNoiseBed(ctx, this.pinkBuf, 1100, 0.6, 0.14);
    const chords = [
      { bass: [38, 41, 43, 44], rh: [53, 57, 60, 64] },
      { bass: [43, 41, 38, 40], rh: [53, 58, 62, 65] },
      { bass: [40, 43, 46, 44], rh: [52, 55, 58, 62] },
      { bass: [45, 43, 41, 40], rh: [55, 58, 61, 67] },
    ];
    const lead = [69, 72, 70, 67, 65, 67, 64, 62];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "noir_detective") return;
      const bar = Math.floor(step / 4) % chords.length;
      const beat = step % 4;
      const ch = chords[bar];
      if (beat === 0) {
        ch.rh.forEach((m, i) => {
          this.cineTone(ctx, m, 2.4, 0.075, { wave: this.rhodesWave, atk: 0.04, cutStart: 1350, pan: (i - 1.5) * 0.2, wet: 0.68 });
        });
      }
      this.cineTone(ctx, ch.bass[beat], 0.65, 0.18, { type: "triangle", atk: 0.012, cutStart: 560, cutEnd: 220, wet: 0.35 });
      if (beat === 1 || beat === 3) {
        this.cineTone(ctx, lead[(bar * 2 + (beat === 3 ? 1 : 0)) % lead.length], 1.25, 0.075, {
          wave: this.brassWave, atk: 0.18, hold: 0.5, cutStart: 1050, cutEnd: 650, pan: 0.22, wet: 0.72,
        });
      }
      step++;
      this.schedule(run, 660);
    };
    run();
  }

  private buildHeartbeatTension(ctx: AudioContext): void {
    const chords = [
      [36, 48, 55, 63], [32, 44, 51, 56],
      [29, 41, 48, 53], [31, 43, 50, 55],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "heartbeat_tension") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0) this.cinePad(ctx, ch, 2.8, 0.28, this.brassWave, 640);
      if (pos === 0 || pos === 4) {
        this.cineKick(ctx, 0.4, 68, 30, 0.28);
        this.cineKick(ctx, 0.26, 60, 28, 0.24, ctx.currentTime + 0.19);
      }
      this.cineNoiseHit(ctx, 0.025, pos % 2 === 0 ? 0.068 : 0.038, 4200, 6.0, "bandpass", pos % 2 === 0 ? -0.25 : 0.25);
      step++;
      this.schedule(run, 360);
    };
    run();
  }

  // --- 8 High-Character Expressive Soundscapes (35 -> 43 Total) ---

  private buildCinemaPianoStrings(ctx: AudioContext): void {
    const chords = [
      [45, 52, 57, 60, 64], [41, 48, 53, 57, 60],
      [48, 55, 60, 64, 67], [43, 50, 55, 59, 62],
    ];
    const mel = [76, 72, 74, 71, 72, 69, 71, 67];
    let bar = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "cinema_piano_strings") return;
      const ch = chords[bar % chords.length];
      this.cinePad(ctx, [ch[0], ch[1], ch[2], ch[3]], 4.0, 0.24, this.brassWave, 980);
      ch.forEach((m, i) => {
        this.cineTone(ctx, m + (i >= 3 ? 12 : 0), 3.1, i === 0 ? 0.14 : 0.085, {
          when: ctx.currentTime + i * 0.28, wave: this.pianoWave, atk: 0.012, cutStart: 2200, cutEnd: 650, pan: -0.3 + i * 0.15, delay: 0.32, wet: 0.72,
        });
      });
      this.cineTone(ctx, mel[(bar * 2) % mel.length], 2.2, 0.09, { when: ctx.currentTime + 1.4, wave: this.pianoWave, atk: 0.015, cutStart: 2500, cutEnd: 780, pan: 0.2, wet: 0.75 });
      bar++;
      this.schedule(run, 3600);
    };
    run();
  }

  private buildTribalDrums(ctx: AudioContext): void {
    const drone = [38, 45, 50, 57];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "tribal_drums") return;
      const pos = step % 8;
      if (pos === 0 || pos === 6) this.cineKick(ctx, 0.52, 108, 34, 0.45);
      if (pos === 3) this.cineKick(ctx, 0.38, 152, 58, 0.26);
      if (pos === 2 || pos === 5 || pos === 7) {
        this.cineNoiseHit(ctx, 0.09, pos === 5 ? 0.14 : 0.09, pos === 7 ? 1650 : 920, 1.8, "bandpass", pos === 2 ? -0.35 : 0.35);
      }
      this.cineNoiseHit(ctx, 0.04, pos % 2 === 0 ? 0.065 : 0.035, 5200, 1.2, "highpass", pos % 2 ? 0.3 : -0.3);
      if (step % 16 === 0) {
        this.cinePad(ctx, drone, 3.2, 0.3, this.brassWave, 760);
      }
      if (step % 16 === 8) {
        this.cineTone(ctx, 50, 1.5, 0.12, { wave: this.brassWave, atk: 0.18, hold: 0.7, cutStart: 920, cutEnd: 520, wet: 0.72 });
      }
      step++;
      this.schedule(run, 195);
    };
    run();
  }

  private buildCelticHorizon(ctx: AudioContext): void {
    const chords = [
      [50, 57, 62, 69], [48, 55, 60, 67],
      [43, 50, 55, 62], [45, 52, 57, 64],
    ];
    const whistle = [74, 76, 79, 81, 79, 76, 74, 72];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "celtic_horizon") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const ch = chords[bar];
      if (pos === 0) {
        this.cinePad(ctx, ch, 2.3, 0.28, this.brassWave, 1180);
        this.cineKick(ctx, 0.34, 112, 46, 0.28);
      }
      if (pos === 3 || pos === 6) this.cineNoiseHit(ctx, 0.11, 0.09, 340, 1.5, "bandpass", -0.15);
      if (pos === 0 || pos === 4) {
        this.cineTone(ctx, whistle[(bar * 2 + (pos === 4 ? 1 : 0)) % whistle.length], 0.95, 0.07, {
          type: "sine", atk: 0.1, hold: 0.35, pan: pos === 0 ? -0.2 : 0.2, wet: 0.75, delay: 0.25,
        });
      }
      this.cineTone(ctx, ch[pos % ch.length] + 12, 0.34, 0.085, {
        wave: this.pianoWave, atk: 0.006, cutStart: 2300, cutEnd: 720, pan: pos % 2 ? 0.3 : -0.3, delay: 0.22,
      });
      step++;
      this.schedule(run, 235);
    };
    run();
  }

  private buildGospelOrgan(ctx: AudioContext): void {
    const chords = [
      [48, 55, 60, 64, 67, 74], [45, 52, 57, 60, 64, 71],
      [41, 48, 53, 57, 60, 67], [43, 50, 55, 59, 62, 69],
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "gospel_organ") return;
      const bar = Math.floor(step / 4) % chords.length;
      const beat = step % 4;
      const ch = chords[bar];
      if (beat === 0) {
        ch.slice(0, 4).forEach((m, i) => {
          this.cineTone(ctx, m, 2.2, 0.075, {
            wave: this.organWave ?? this.rhodesWave, atk: 0.04, hold: 1.5, cutStart: 1450, cutEnd: 920, detune: i % 2 ? 4 : -4, pan: (i - 1.5) * 0.2, wet: 0.58,
          });
        });
        this.cineKick(ctx, 0.32, 118, 42, 0.26);
      }
      if (beat === 2) {
        this.cineTone(ctx, ch[4], 0.85, 0.095, { wave: this.pianoWave, atk: 0.006, cutStart: 2400, cutEnd: 820, pan: -0.2, delay: 0.18 });
        this.cineTone(ctx, ch[5], 0.9, 0.085, { when: ctx.currentTime + 0.09, wave: this.pianoWave, atk: 0.006, cutStart: 2500, cutEnd: 880, pan: 0.25, delay: 0.22 });
      }
      if (beat === 3) {
        this.cineTone(ctx, ch[0] + 7, 0.55, 0.11, { wave: this.organWave ?? this.rhodesWave, atk: 0.02, cutStart: 1350, wet: 0.52 });
      }
      step++;
      this.schedule(run, 480);
    };
    run();
  }

  private buildWhimsicalPizz(ctx: AudioContext): void {
    const bass = [48, 55, 52, 57, 53, 50, 55, 59];
    const plucks = [72, 76, 79, 84, 79, 76, 74, 79, 77, 81, 84, 81, 79, 74, 71, 74];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "whimsical_pizz") return;
      const pos = step % 16;
      if (pos % 2 === 0) {
        this.cineTone(ctx, bass[(pos / 2) % bass.length], 0.22, 0.18, {
          wave: this.pianoWave, atk: 0.004, cutStart: 1100, cutEnd: 300, pan: -0.18,
        });
      }
      const p = plucks[pos];
      this.cineTone(ctx, p, 0.19, pos % 4 === 0 ? 0.15 : 0.1, {
        type: "triangle", atk: 0.003, cutStart: 3100, cutEnd: 900, pan: pos % 2 ? 0.35 : -0.35, delay: 0.16, wet: 0.35,
      });
      if (pos === 6 || pos === 14) {
        this.cineTone(ctx, p + 12, 0.14, 0.055, { type: "sine", atk: 0.002, pan: 0.4, wet: 0.5 });
      }
      step++;
      this.schedule(run, 185);
    };
    run();
  }

  private buildSunsetBossa(ctx: AudioContext): void {
    const chords = [
      { bass: 41, ch: [57, 60, 64, 67] }, { bass: 43, ch: [59, 62, 65, 69] },
      { bass: 45, ch: [60, 64, 67, 71] }, { bass: 38, ch: [57, 60, 64, 65] },
    ];
    const comp = [1, 0, 0, 1, 0, 1, 1, 0];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "sunset_bossa") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const cur = chords[bar];
      if (pos === 0 || pos === 4) {
        this.cineTone(ctx, pos === 0 ? cur.bass : cur.bass + 7, 0.48, 0.2, { type: "triangle", atk: 0.008, cutStart: 520, cutEnd: 200 });
      }
      if (comp[pos]) {
        cur.ch.forEach((m, i) => {
          this.cineTone(ctx, m, 0.58, 0.075, { when: ctx.currentTime + i * 0.012, wave: this.pianoWave, atk: 0.006, cutStart: 2200, cutEnd: 720, pan: -0.25 + i * 0.16, wet: 0.42 });
        });
      }
      if (pos === 0 || pos === 3 || pos === 6) {
        this.cineNoiseHit(ctx, 0.03, 0.06, 2600, 3.2, "bandpass", 0.2);
      }
      this.cineNoiseHit(ctx, 0.04, 0.032, 6200, 1.1, "highpass", pos % 2 ? -0.3 : 0.3);
      step++;
      this.schedule(run, 240);
    };
    run();
  }

  private buildSynthwaveDrive(ctx: AudioContext): void {
    const chords = [
      { bass: 33, pad: [57, 60, 64, 67] }, { bass: 29, pad: [53, 57, 60, 64] },
      { bass: 36, pad: [60, 64, 67, 71] }, { bass: 31, pad: [55, 59, 62, 67] },
    ];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "synthwave_drive") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const cur = chords[bar];
      if (pos === 0) this.cinePad(ctx, cur.pad, 2.2, 0.24, this.brassWave, 1450);
      if (pos === 0 || pos === 4) this.cineKick(ctx, 0.38, 128, 38, 0.26);
      if (pos === 2 || pos === 6) this.cineNoiseHit(ctx, 0.095, 0.09, 2400, 1.2, "bandpass");
      // Pulsing 8th-note retro bass
      this.cineTone(ctx, cur.bass + (pos % 2 === 1 ? 12 : 0), 0.19, 0.17, {
        wave: this.brassWave, atk: 0.005, cutStart: 1250, cutEnd: 320, pan: 0,
      });
      // Shimmering high synth lead sparkle
      if (pos === 3 || pos === 7) {
        this.cineTone(ctx, cur.pad[pos === 3 ? 2 : 3] + 12, 0.45, 0.065, {
          wave: this.rhodesWave, atk: 0.01, cutStart: 2800, pan: pos === 3 ? -0.35 : 0.35, delay: 0.28, wet: 0.65,
        });
      }
      step++;
      this.schedule(run, 210);
    };
    run();
  }

  private buildJazzHop(ctx: AudioContext): void {
    const chords = [
      { bass: 41, ch: [53, 57, 60, 64] }, { bass: 38, ch: [53, 57, 60, 62] },
      { bass: 43, ch: [55, 59, 62, 65] }, { bass: 36, ch: [52, 55, 59, 62] },
    ];
    const horn = [69, 72, 74, 72, 69, 67, 65, 67];
    let step = 0;
    const run = () => {
      if (!this.isPlaying || this.activeMode !== "jazz_hop") return;
      const bar = Math.floor(step / 8) % chords.length;
      const pos = step % 8;
      const cur = chords[bar];
      if (pos === 0 || pos === 5) this.cineKick(ctx, 0.38, 108, 38, 0.28);
      if (pos === 2 || pos === 6) this.cineNoiseHit(ctx, 0.08, 0.09, 1950, 1.3, "bandpass");
      this.cineNoiseHit(ctx, 0.035, pos % 2 ? 0.055 : 0.025, 6400, 1.2, "highpass", pos % 2 ? 0.28 : -0.28);
      if (pos === 0) {
        cur.ch.forEach((m, i) => {
          this.cineTone(ctx, m, 2.0, 0.075, { wave: this.rhodesWave, atk: 0.02, cutStart: 1500, pan: (i - 1.5) * 0.2, wet: 0.56 });
        });
        this.cineTone(ctx, cur.bass, 0.8, 0.2, { type: "triangle", atk: 0.01, cutStart: 480 });
      }
      if (pos === 1 || pos === 4) {
        this.cineTone(ctx, horn[(bar * 2 + (pos === 4 ? 1 : 0)) % horn.length], 0.95, 0.08, {
          wave: this.brassWave, atk: 0.14, hold: 0.42, cutStart: 1220, cutEnd: 680, pan: 0.2, wet: 0.68, delay: 0.26,
        });
      }
      step++;
      this.schedule(run, 255);
    };
    run();
  }
}

let sharedEngine: StudioAmbienceEngine | null = null;

export function getStudioAmbienceEngine(): StudioAmbienceEngine {
  if (!sharedEngine) {
    sharedEngine = new StudioAmbienceEngine();
  }
  return sharedEngine;
}
