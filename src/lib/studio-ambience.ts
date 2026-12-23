"use client";

/**
 * Studio Ambient Soundscape Engine
 * 21 lush, structured Web Audio generative soundscapes across 5 categories:
 * Keys & Piano, Worship & Strings, Chill & Lo-Fi, Acoustic & Cozy, Nature & Focus
 * + Stereo Hall Reverb & Ping-Pong Tape Delay + Auto-Match by book genre + Custom MP3
 * persisted in IndexedDB. Auto-ducks softly beneath speech and stays seamless across Focus Mode.
 */

export type AmbienceCategoryId =
  | "all"
  | "keys"
  | "worship"
  | "chill"
  | "acoustic"
  | "nature";

export type ConcreteSoundscapeId =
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
  { id: "keys", label: "Keys", full: "Keys & Piano", emoji: "🎹" },
  { id: "worship", label: "Worship", full: "Worship & Strings", emoji: "🕊️" },
  { id: "chill", label: "Chill", full: "Chill & Lo-Fi", emoji: "☕" },
  { id: "acoustic", label: "Acoustic", full: "Acoustic & Cozy", emoji: "🎸" },
  { id: "nature", label: "Nature", full: "Nature & Focus", emoji: "🌧️" },
];

export const AMBIENCE_PRESETS: AmbiencePresetMeta[] = [
  // Quick modes (pinned at top)
  { id: "off", cat: "mode", label: "Off", short: "Off", emoji: "🔇", vibe: "Pure voice only" },
  { id: "auto", cat: "mode", label: "Auto-Match", short: "Auto", emoji: "✨", vibe: "Fits this book automatically" },

  // 1. Keys & Piano
  { id: "grand_keys", cat: "keys", label: "Grand Sustain Keys", short: "Grand Keys", emoji: "🎹", vibe: "8-bar concert piano & melody" },
  { id: "midnight_rhodes", cat: "keys", label: "Midnight Rhodes", short: "Rhodes", emoji: "🌙", vibe: "Warm FM electric keys & tremolo" },
  { id: "soaking_keys", cat: "keys", label: "Soaking Worship Keys", short: "Soaking Keys", emoji: "🕊️", vibe: "Long devotional piano + pad" },
  { id: "rain_piano", cat: "keys", label: "Rainy Window Piano", short: "Rain Piano", emoji: "🌧️", vibe: "Cozy rainfall + felt keys" },
  { id: "velvet_celesta", cat: "keys", label: "Velvet Keys & Celesta", short: "Celesta", emoji: "✨", vibe: "Muted keys + glass bell echo" },

  // 2. Worship & Strings
  { id: "sanctuary", cat: "worship", label: "Sanctuary Pad", short: "Sanctuary", emoji: "⛪", vibe: "Warm contemplative pad" },
  { id: "cathedral_strings", cat: "worship", label: "Cathedral Strings", short: "Strings", emoji: "🎻", vibe: "Lush bowed strings & organ" },
  { id: "golden_cello", cat: "worship", label: "Golden Hour Cello", short: "Cello", emoji: "🌅", vibe: "Expressive low solo cello" },
  { id: "celestial_shimmer", cat: "worship", label: "Celestial Shimmer", short: "Shimmer", emoji: "🌌", vibe: "Airy octave-up ambient wash" },
  { id: "dawn_choir", cat: "worship", label: "Dawn Choir Hum", short: "Choir", emoji: "🌤️", vibe: "Soft breathing vocal pad" },

  // 3. Chill & Lo-Fi
  { id: "lofi_groove", cat: "chill", label: "Dusty Lo-Fi Groove", short: "Lo-Fi Beat", emoji: "🎧", vibe: "Rhodes, vinyl & soft brushed beat" },
  { id: "lofi", cat: "chill", label: "Lo-Fi Keys (No Beat)", short: "Lo-Fi Keys", emoji: "☕", vibe: "Warm electric chords & vinyl" },
  { id: "cafe_jazz", cat: "chill", label: "Late-Night Cafe Jazz", short: "Cafe Jazz", emoji: "🎷", vibe: "Jazz Rhodes, upright bass & brush" },
  { id: "synth_horizon", cat: "chill", label: "Analog Horizon", short: "Horizon", emoji: "🌆", vibe: "Warm Juno synth + gentle arp" },

  // 4. Acoustic & Cozy
  { id: "nylon_guitar", cat: "acoustic", label: "Warm Nylon Guitar", short: "Guitar", emoji: "🎸", vibe: "Fingerpicked 8-bar acoustic" },
  { id: "harp_kalimba", cat: "acoustic", label: "Harp & Kalimba", short: "Harp", emoji: "🪕", vibe: "Sweeping harp & wooden chimes" },
  { id: "hearth_keys", cat: "acoustic", label: "Fireplace & Keys", short: "Fireplace", emoji: "🔥", vibe: "Crackling hearth + upright piano" },

  // 5. Nature & Focus
  { id: "rain", cat: "nature", label: "Window Rain", short: "Rain", emoji: "💧", vibe: "Cozy soft rainfall on glass" },
  { id: "night_storm", cat: "nature", label: "Rain & Distant Thunder", short: "Thunder", emoji: "⛈️", vibe: "Night rain & far-off thunder" },
  { id: "ocean", cat: "nature", label: "Ocean Waves", short: "Ocean", emoji: "🌊", vibe: "Slow rolling shoreline tide" },
  { id: "focus", cat: "nature", label: "Brown Noise Focus", short: "Focus", emoji: "🧠", vibe: "Velvet deep focus rumble" },
];

export interface BookAmbienceContext {
  title?: string;
  room?: string;
  category?: string;
  tags?: string[];
  authors?: string[];
}

export interface CustomTrackInfo {
  name: string;
  sizeBytes: number;
  updatedAt: number;
}

export interface AmbienceSettings {
  preset: AmbiencePresetId;
  volume: number; // 0..100
  syncWithVoice: boolean;
}

const STORAGE_KEY = "ml.studio.ambience.v1";
const IDB_NAME = "studio-ambience-db";
const IDB_STORE = "tracks";
const CUSTOM_KEY = "custom-track";
export const AMBIENCE_SYNC_EVENT = "ml:studio-ambience-change";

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
    return { preset: "off", volume: 28, syncWithVoice: true };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AmbienceSettings>;
      return {
        preset: normalizePresetId(p.preset),
        volume:
          typeof p.volume === "number" && Number.isFinite(p.volume)
            ? Math.max(0, Math.min(100, Math.round(p.volume)))
            : 28,
        syncWithVoice: p.syncWithVoice !== false,
      };
    }
  } catch {}
  return { preset: "off", volume: 28, syncWithVoice: true };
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

export function matchSoundscapeForBook(
  ctx?: BookAmbienceContext | null,
): { id: ConcreteSoundscapeId; reason: string } {
  const hay = [
    ctx?.room ?? "",
    ctx?.category ?? "",
    ctx?.title ?? "",
    ...(ctx?.tags ?? []),
    ...(ctx?.authors ?? []),
  ]
    .join(" ")
    .toLowerCase();

  if (
    /\b(chapel|spirit|spiritual|faith|bible|god|jesus|christ|church|ministry|prayer|worship|grace|anoint|supernatural|sin|freedom|redemption|holy|scripture|devotion|oyedepo|hagin|tozer|kenyon|munroe)\b/.test(
      hay,
    )
  ) {
    return { id: "soaking_keys", reason: "Spiritual" };
  }
  if (
    /\b(boardroom|workshop|business|finance|money|wealth|sales|marketing|startup|entrepreneur|million|offer|funnel|company|client|revenue|profit|leadership|management|invest|hormozi|gerber|brunson|blount|rohn|hill|priestley)\b/.test(
      hay,
    )
  ) {
    return { id: "midnight_rhodes", reason: "Business & Strategy" };
  }
  if (
    /\b(laboratory|academic|engineering|math|calculus|complex|signals|communication|science|physics|chemistry|biology|computer|algorithm|textbook|course|study|exam|lecture|medicine|medical|research)\b/.test(
      hay,
    )
  ) {
    return { id: "focus", reason: "Deep Study" };
  }
  const hour = new Date().getHours();
  if (hour >= 21 || hour < 5) {
    return { id: "rain_piano", reason: "Evening Reading" };
  }
  if (
    /\b(health|sleep|calm|peace|mindful|habit|heal|life|biography|memoir|novel|story|fiction)\b/.test(
      hay,
    )
  ) {
    return { id: "grand_keys", reason: "Reflective" };
  }
  return { id: "grand_keys", reason: "Reading Flow" };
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

function createReverbImpulse(ctx: AudioContext, seconds = 4.0, decay = 2.4): AudioBuffer {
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
      data[i] = lp * env * 0.52;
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
  private duckGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private delaySend: GainNode | null = null;
  private pinkBuf: AudioBuffer | null = null;
  private brownBuf: AudioBuffer | null = null;

  private activeMode: ConcreteSoundscapeId | "custom" | null = null;
  private cleanupSet = new Set<() => void>();
  private timers = new Set<number>();

  private customAudio: HTMLAudioElement | null = null;
  private customBlobUrl: string | null = null;
  private customFadeRaf = 0;

  private isPlaying = false;
  private isVoiceSpeaking = false;
  private volumePct = 28;

  ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 3.0;
      comp.attack.value = 0.015;
      comp.release.value = 0.25;

      const warmth = ctx.createBiquadFilter();
      warmth.type = "lowpass";
      warmth.frequency.value = 4800;
      warmth.Q.value = 0.5;

      const duck = ctx.createGain();
      duck.gain.value = 1.0;

      const master = ctx.createGain();
      master.gain.value = 0.0001;

      const dry = ctx.createGain();
      dry.gain.value = 0.68;

      const wet = ctx.createGain();
      wet.gain.value = 0.56;

      const reverb = ctx.createConvolver();
      reverb.buffer = createReverbImpulse(ctx, 4.0, 2.4);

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
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.duckGain = duck;
      this.dryBus = dry;
      this.wetBus = wet;
      this.delaySend = delaySend;
      this.pinkBuf = createNoiseBuffer(ctx, "pink", 6);
      this.brownBuf = createNoiseBuffer(ctx, "brown", 6);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private targetGain(): number {
    const norm = Math.max(0, Math.min(1, this.volumePct / 100));
    return Math.pow(norm, 1.5) * 0.46;
  }

  private targetDuck(): number {
    return this.isVoiceSpeaking ? 0.76 : 1.0;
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

  private customTargetVolume(): number {
    const norm = Math.max(0, Math.min(1, this.volumePct / 100));
    return Math.min(0.65, Math.pow(norm, 1.4) * 0.55 * this.targetDuck());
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
      fn();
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

    this.stopImmediate();
    this.activeMode = mode;
    this.isPlaying = true;

    if (mode === "custom") {
      let blob = customBlob ?? null;
      if (!blob) {
        const stored = await loadCustomAmbienceTrack();
        blob = stored?.blob ?? null;
      }
      if (!blob || !this.isPlaying || this.activeMode !== "custom") {
        this.isPlaying = false;
        this.activeMode = null;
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

    const now = ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setValueAtTime(this.targetDuck(), now);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(0.0001, now);
    this.masterGain.gain.linearRampToValueAtTime(
      Math.max(0.0002, this.targetGain()),
      now + 1.0,
    );

    switch (mode) {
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
    if (!this.isPlaying) return;
    this.isPlaying = false;
    const prevMode = this.activeMode;
    this.activeMode = null;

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
      if (!this.isPlaying) this.clearSynthNodes();
    }, fadeMs + 150);
  }

  private stopImmediate(): void {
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

    const partials: Array<{ mult: number; type: OscillatorType; g: number; det: number; dur: number }> = [
      { mult: 1.0, type: "triangle", g: 0.62, det: -1.8, dur: sustain },
      { mult: 1.0, type: "sine", g: 0.48, det: 1.8, dur: sustain },
      { mult: 2.001, type: "sine", g: 0.22 * bright, det: 0, dur: sustain * 0.65 },
      { mult: 3.003, type: "sine", g: 0.08 * bright, det: 0, dur: sustain * 0.35 },
    ];
    const oscs: OscillatorNode[] = [];
    for (const p of partials) {
      const o = ctx.createOscillator();
      o.type = p.type;
      o.frequency.value = hz * p.mult;
      o.detune.value = p.det;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(p.g, t0);
      if (p.dur < sustain) pg.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);
      o.connect(pg);
      pg.connect(flt);
      o.start(t0);
      o.stop(t0 + p.dur + 0.08);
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
      tg.gain.setValueAtTime(vel * (opts.felt ? 0.12 : 0.08), t0);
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
      try { pan.disconnect(); } catch {}
    }, (delaySec + sustain + 0.3) * 1000);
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
      try { pan.disconnect(); } catch {}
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
      try { env.disconnect(); } catch {}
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
      this.trackCleanup(() => { try { s.stop(); rg.disconnect(); } catch {} });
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
        this.trackCleanup(() => { try { b.stop(); bg.disconnect(); } catch {} }, 6200);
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
        try { env.disconnect(); } catch {}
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
        try { env.disconnect(); } catch {}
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
      this.trackCleanup(() => { try { s1.stop(); s2.stop(); sg.disconnect(); } catch {} }, 11200);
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
        try { env.disconnect(); } catch {}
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
      bp.frequency.value = 1850;
      bp.Q.value = 0.9;
      const vg = ctx.createGain();
      vg.gain.value = 0.042;
      v.connect(bp);
      bp.connect(vg);
      vg.connect(this.dryBus);
      v.start();
      this.trackCleanup(() => { try { v.stop(); vg.disconnect(); } catch {} });
    }
    const crackle = () => {
      if (!this.isPlaying || this.activeMode !== "lofi_groove" || !this.pinkBuf || !this.dryBus) return;
      const now = ctx.currentTime;
      const cs = ctx.createBufferSource();
      cs.buffer = this.pinkBuf;
      const cf = ctx.createBiquadFilter();
      cf.type = "highpass";
      cf.frequency.value = 2600;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.028 + Math.random() * 0.032, now);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);
      cs.connect(cf);
      cf.connect(cg);
      cg.connect(this.dryBus);
      cs.start(now, Math.random() * 4, 0.018);
      this.schedule(crackle, 240 + Math.random() * 950);
    };
    crackle();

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
      this.trackCleanup(() => { try { n.stop(); ng.disconnect(); } catch {} });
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
      this.trackCleanup(() => { try { o.stop(); g.disconnect(); } catch {} }, (delay + 1.2) * 1000);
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
      this.trackCleanup(() => { try { o.stop(); p.disconnect(); } catch {} }, (delay + 0.85) * 1000);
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
      this.trackCleanup(() => { try { b.stop(); bg.disconnect(); } catch {} });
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

    this.trackCleanup(() => { try { s.stop(); b.stop(); g1.disconnect(); g2.disconnect(); } catch {} });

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
      [rg, wg, hg].forEach((n) => { try { n.disconnect(); } catch {} });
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
      this.trackCleanup(() => { try { ts.stop(); tg.disconnect(); } catch {} }, 6000);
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
      this.trackCleanup(() => { try { s.stop(); lf.stop(); la.stop(); g.disconnect(); } catch {} });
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
    this.trackCleanup(() => { try { s.stop(); o1.stop(); o2.stop(); g.disconnect(); dg.disconnect(); } catch {} });
  }
}

let sharedEngine: StudioAmbienceEngine | null = null;

export function getStudioAmbienceEngine(): StudioAmbienceEngine {
  if (!sharedEngine) {
    sharedEngine = new StudioAmbienceEngine();
  }
  return sharedEngine;
}
