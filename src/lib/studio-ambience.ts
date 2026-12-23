"use client";

/**
 * Studio Ambient Soundscape Engine
 * Lush Web Audio API generative soundscapes (Sanctuary Pad, Soft Felt Piano, Lo-Fi Study,
 * Window Rain, Slow Ocean Waves, Warm Brown Noise) + Auto-Match by book genre + Custom MP3
 * persisted in IndexedDB. Auto-ducks softly beneath speech and fades smoothly on Play/Pause.
 */

export type AmbiencePresetId =
  | "off"
  | "auto"
  | "sanctuary"
  | "piano"
  | "lofi"
  | "rain"
  | "ocean"
  | "focus"
  | "custom";

export type ConcreteSoundscapeId =
  | "sanctuary"
  | "piano"
  | "lofi"
  | "rain"
  | "ocean"
  | "focus";

export interface AmbiencePresetMeta {
  id: AmbiencePresetId;
  label: string;
  short: string;
  emoji: string;
  vibe: string;
}

export const AMBIENCE_PRESETS: AmbiencePresetMeta[] = [
  { id: "off", label: "Off", short: "Off", emoji: "🔇", vibe: "Pure voice only" },
  { id: "auto", label: "Auto-Match", short: "Auto", emoji: "✨", vibe: "Fits this book automatically" },
  { id: "sanctuary", label: "Sanctuary Pad", short: "Sanctuary", emoji: "🕊️", vibe: "Warm contemplative pad" },
  { id: "piano", label: "Soft Felt Piano", short: "Piano", emoji: "🎹", vibe: "Gentle unhurried keys" },
  { id: "lofi", label: "Lo-Fi Study", short: "Lo-Fi", emoji: "☕", vibe: "Warm electric chords" },
  { id: "rain", label: "Window Rain", short: "Rain", emoji: "🌧️", vibe: "Cozy soft rainfall" },
  { id: "ocean", label: "Ocean Waves", short: "Ocean", emoji: "🌊", vibe: "Slow rolling tide" },
  { id: "focus", label: "Brown Noise", short: "Focus", emoji: "🧠", vibe: "Velvet deep focus" },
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
  syncWithVoice: boolean; // true = only play while voice is playing; false = keep playing while reading silently
}

const STORAGE_KEY = "ml.studio.ambience.v1";
const IDB_NAME = "studio-ambience-db";
const IDB_STORE = "tracks";
const CUSTOM_KEY = "custom-track";

export function loadAmbienceSettings(): AmbienceSettings {
  if (typeof window === "undefined") {
    return { preset: "off", volume: 28, syncWithVoice: true };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AmbienceSettings>;
      return {
        preset: p.preset ?? "off",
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
    return { id: "sanctuary", reason: "Spiritual" };
  }
  if (
    /\b(boardroom|workshop|business|finance|money|wealth|sales|marketing|startup|entrepreneur|million|offer|funnel|company|client|revenue|profit|leadership|management|invest|hormozi|gerber|brunson|blount|rohn|hill|priestley)\b/.test(
      hay,
    )
  ) {
    return { id: "lofi", reason: "Business & Strategy" };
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
    return { id: "rain", reason: "Evening Reading" };
  }
  if (/\b(health|sleep|calm|peace|mindful|habit|heal|life|biography|memoir|novel|story|fiction)\b/.test(hay)) {
    return { id: "piano", reason: "Reflective" };
  }
  return { id: "piano", reason: "Reading Flow" };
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

function createReverbImpulse(ctx: AudioContext, seconds = 3.2, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decay);
      const white = Math.random() * 2 - 1;
      lp = lp * 0.62 + white * 0.38; // silky dark hall tail
      data[i] = lp * env * 0.55;
    }
  }
  return buf;
}

function createNoiseBuffer(ctx: AudioContext, kind: "pink" | "brown", seconds = 5): AudioBuffer {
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
    // Crossfade last 0.15s into start for click-free infinite looping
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

// --- Main Studio Ambience Engine ---

export class StudioAmbienceEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private pinkBuf: AudioBuffer | null = null;
  private brownBuf: AudioBuffer | null = null;

  private activeMode: ConcreteSoundscapeId | "custom" | null = null;
  private cleanupFns: Array<() => void> = [];
  private timers: number[] = [];

  private customAudio: HTMLAudioElement | null = null;
  private customBlobUrl: string | null = null;
  private customFadeRaf = 0;

  private isPlaying = false;
  private isVoiceSpeaking = false;
  private volumePct = 28;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = 0.0001;

      const duck = ctx.createGain();
      duck.gain.value = 1.0;

      // Gentle studio warmth filter so background soundscapes NEVER compete with voice clarity
      const warmth = ctx.createBiquadFilter();
      warmth.type = "lowpass";
      warmth.frequency.value = 4600;
      warmth.Q.value = 0.5;

      const dry = ctx.createGain();
      dry.gain.value = 0.65;

      const wet = ctx.createGain();
      wet.gain.value = 0.55;

      const reverb = ctx.createConvolver();
      reverb.buffer = createReverbImpulse(ctx, 3.3, 2.5);

      dry.connect(warmth);
      wet.connect(reverb);
      reverb.connect(warmth);
      warmth.connect(duck);
      duck.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.duckGain = duck;
      this.dryBus = dry;
      this.wetBus = wet;
      this.reverbNode = reverb;
      this.pinkBuf = createNoiseBuffer(ctx, "pink", 6);
      this.brownBuf = createNoiseBuffer(ctx, "brown", 6);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private targetGain(): number {
    // Tasteful exponential volume curve tuned to sit softly behind spoken voice
    const norm = Math.max(0, Math.min(1, this.volumePct / 100));
    return Math.pow(norm, 1.55) * 0.42;
  }

  private targetDuck(): number {
    return this.isVoiceSpeaking ? 0.78 : 1.0;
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

  private clearSynthNodes(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
    for (const fn of this.cleanupFns) {
      try {
        fn();
      } catch {}
    }
    this.cleanupFns = [];
  }

  async start(
    mode: ConcreteSoundscapeId | "custom",
    customBlob?: Blob | null,
  ): Promise<void> {
    if (this.isPlaying && this.activeMode === mode) {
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
      } catch {
        // Browser autoplay blocked until next gesture
      }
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
      now + 1.25,
    );

    switch (mode) {
      case "sanctuary":
        this.buildSanctuaryPad(ctx);
        break;
      case "piano":
        this.buildSoftFeltPiano(ctx);
        break;
      case "lofi":
        this.buildLoFiStudy(ctx);
        break;
      case "rain":
        this.buildWindowRain(ctx);
        break;
      case "ocean":
        this.buildOceanWaves(ctx);
        break;
      case "focus":
        this.buildBrownFocus(ctx);
        break;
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
    const timer = window.setTimeout(() => {
      if (!this.isPlaying) this.clearSynthNodes();
    }, fadeMs + 150);
    this.timers.push(timer);
  }

  private stopImmediate(): void {
    this.clearSynthNodes();
    window.cancelAnimationFrame(this.customFadeRaf);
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

  dispose(): void {
    this.stopImmediate();
    if (this.customBlobUrl) {
      URL.revokeObjectURL(this.customBlobUrl);
      this.customBlobUrl = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  // --- 1. Sanctuary Pad (Lush Warm Worship / Devotional Chords) ---
  private buildSanctuaryPad(ctx: AudioContext): void {
    const chords = [
      [50, 57, 62, 66, 69], // Dadd9 / Dmaj
      [47, 54, 59, 62, 66], // Bm7
      [43, 50, 55, 59, 66], // Gmaj9
      [45, 52, 57, 62, 64], // Asus4
    ];
    let step = 0;

    const triggerChord = () => {
      if (!this.isPlaying || this.activeMode !== "sanctuary" || !this.dryBus || !this.wetBus) return;
      const notes = chords[step % chords.length];
      step++;
      const now = ctx.currentTime;
      const dur = 9.4;

      const chordFilter = ctx.createBiquadFilter();
      chordFilter.type = "lowpass";
      chordFilter.frequency.setValueAtTime(580, now);
      chordFilter.frequency.linearRampToValueAtTime(1180, now + 3.6);
      chordFilter.frequency.linearRampToValueAtTime(640, now + dur);
      chordFilter.Q.value = 0.7;

      const chordGain = ctx.createGain();
      chordGain.gain.setValueAtTime(0.0001, now);
      chordGain.gain.linearRampToValueAtTime(0.24, now + 2.8);
      chordGain.gain.setValueAtTime(0.24, now + 5.6);
      chordGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      chordFilter.connect(chordGain);
      chordGain.connect(this.dryBus);
      chordGain.connect(this.wetBus);

      const oscs: OscillatorNode[] = [];
      for (const m of notes) {
        const hz = midiToHz(m);
        for (const det of [-4.5, 4.5]) {
          const osc = ctx.createOscillator();
          osc.type = m < 52 ? "sine" : "triangle";
          osc.frequency.value = hz;
          osc.detune.value = det;
          const g = ctx.createGain();
          g.gain.value = m < 52 ? 0.28 : 0.14;
          osc.connect(g);
          g.connect(chordFilter);
          osc.start(now);
          osc.stop(now + dur + 0.1);
          oscs.push(osc);
        }
      }

      // Occasional soft airy bell shimmer on top
      if (Math.random() < 0.65) {
        const bellOsc = ctx.createOscillator();
        const bellG = ctx.createGain();
        bellOsc.type = "sine";
        bellOsc.frequency.value = midiToHz(notes[notes.length - 1] + 12);
        bellG.gain.setValueAtTime(0.0001, now + 1.2);
        bellG.gain.linearRampToValueAtTime(0.032, now + 1.8);
        bellG.gain.exponentialRampToValueAtTime(0.0001, now + 5.8);
        bellOsc.connect(bellG);
        bellG.connect(this.wetBus);
        bellOsc.start(now + 1.2);
        bellOsc.stop(now + 6.0);
        oscs.push(bellOsc);
      }

      this.cleanupFns.push(() => {
        for (const o of oscs) {
          try { o.stop(); } catch {}
        }
        try { chordGain.disconnect(); } catch {}
      });

      const tid = window.setTimeout(triggerChord, 7200);
      this.timers.push(tid);
    };

    triggerChord();
  }

  // --- 2. Soft Felt Piano (Unhurried Contemplative Keys) ---
  private buildSoftFeltPiano(ctx: AudioContext): void {
    const voicings = [
      [48, 55, 60, 64, 67, 74], // Cmaj9
      [45, 52, 57, 60, 64, 71], // Am9
      [41, 48, 53, 57, 60, 64], // Fmaj7
      [43, 50, 55, 59, 64, 67], // G6
    ];
    let chordIdx = 0;

    const playFeltNote = (midi: number, delaySec: number, vel: number) => {
      if (!this.dryBus || !this.wetBus) return;
      const t0 = ctx.currentTime + delaySec;
      const hz = midiToHz(midi);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(Math.min(1800, hz * 3.2), t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(320, hz * 1.4), t0 + 2.8);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(vel, t0 + 0.035);
      env.gain.exponentialRampToValueAtTime(vel * 0.28, t0 + 1.2);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 4.4);

      const o1 = ctx.createOscillator();
      o1.type = "sine";
      o1.frequency.value = hz;

      const o2 = ctx.createOscillator();
      o2.type = "triangle";
      o2.frequency.value = hz * 2;
      const g2 = ctx.createGain();
      g2.gain.value = 0.14;

      o1.connect(filter);
      o2.connect(g2);
      g2.connect(filter);
      filter.connect(env);
      env.connect(this.dryBus);
      env.connect(this.wetBus);

      o1.start(t0);
      o2.start(t0);
      o1.stop(t0 + 4.6);
      o2.stop(t0 + 4.6);
    };

    const nextPhrase = () => {
      if (!this.isPlaying || this.activeMode !== "piano") return;
      const chord = voicings[chordIdx % voicings.length];
      chordIdx++;
      // Gentle bass root + unhurried warm arpeggio notes
      playFeltNote(chord[0], 0.0, 0.22);
      playFeltNote(chord[1], 0.18, 0.14);
      const upper = chord.slice(2);
      let offset = 1.0;
      const pickCount = 2 + (chordIdx % 2);
      for (let i = 0; i < pickCount; i++) {
        const note = upper[(i + chordIdx) % upper.length];
        playFeltNote(note, offset, 0.11 + Math.random() * 0.04);
        offset += 1.35 + Math.random() * 0.75;
      }
      const tid = window.setTimeout(nextPhrase, 6400);
      this.timers.push(tid);
    };

    nextPhrase();
  }

  // --- 3. Lo-Fi Study Chords (Warm Rhodes + Soft Vinyl Warmth) ---
  private buildLoFiStudy(ctx: AudioContext): void {
    // Whisper-soft warm vinyl/room bed
    if (this.pinkBuf && this.dryBus) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.pinkBuf;
      noise.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1600;
      bp.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.value = 0.032;
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(this.dryBus);
      noise.start();
      this.cleanupFns.push(() => {
        try { noise.stop(); ng.disconnect(); } catch {}
      });
    }

    const chords = [
      [53, 57, 60, 64, 67], // Fmaj9
      [52, 55, 59, 62, 67], // Em7
      [50, 53, 57, 60, 64], // Dm9
      [48, 52, 55, 59, 62], // Cmaj9
    ];
    let step = 0;

    const triggerRhodes = () => {
      if (!this.isPlaying || this.activeMode !== "lofi" || !this.dryBus || !this.wetBus) return;
      const notes = chords[step % chords.length];
      step++;
      const now = ctx.currentTime;
      const dur = 4.6;

      // Subtle tape wobble LFO
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.45;
      const lfoG = ctx.createGain();
      lfoG.gain.value = 4.5; // cents
      lfo.connect(lfoG);
      lfo.start(now);
      lfo.stop(now + dur + 0.1);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1150, now);
      filter.frequency.exponentialRampToValueAtTime(520, now + dur);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.21, now + 0.12);
      env.gain.exponentialRampToValueAtTime(0.09, now + 2.2);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      filter.connect(env);
      env.connect(this.dryBus);
      env.connect(this.wetBus);

      notes.forEach((m, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? "sine" : "triangle";
        osc.frequency.value = midiToHz(m);
        lfoG.connect(osc.detune);
        const g = ctx.createGain();
        g.gain.value = idx === 0 ? 0.34 : 0.16;
        osc.connect(g);
        g.connect(filter);
        const t = now + idx * 0.045; // gentle electric-piano strum
        osc.start(t);
        osc.stop(now + dur + 0.1);
      });

      const tid = window.setTimeout(triggerRhodes, 4200);
      this.timers.push(tid);
    };

    triggerRhodes();
  }

  // --- 4. Gentle Window Rain ---
  private buildWindowRain(ctx: AudioContext): void {
    if (!this.pinkBuf || !this.brownBuf || !this.dryBus || !this.wetBus) return;

    const steady = ctx.createBufferSource();
    steady.buffer = this.pinkBuf;
    steady.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 210;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1750;

    const g1 = ctx.createGain();
    g1.gain.value = 0.52;

    steady.connect(hp);
    hp.connect(lp);
    lp.connect(g1);
    g1.connect(this.dryBus);
    g1.connect(this.wetBus);
    steady.start();

    // Soft distant low rain rumble
    const lowBed = ctx.createBufferSource();
    lowBed.buffer = this.brownBuf;
    lowBed.loop = true;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = "lowpass";
    lp2.frequency.value = 340;
    const g2 = ctx.createGain();
    g2.gain.value = 0.36;
    lowBed.connect(lp2);
    lp2.connect(g2);
    g2.connect(this.dryBus);
    lowBed.start();

    this.cleanupFns.push(() => {
      try { steady.stop(); lowBed.stop(); g1.disconnect(); g2.disconnect(); } catch {}
    });

    // Subtle randomized raindrop texture
    const dropTick = () => {
      if (!this.isPlaying || this.activeMode !== "rain" || !this.dryBus) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.pinkBuf!;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1200 + Math.random() * 1900;
      bp.Q.value = 3.5;
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.0001, now);
      dg.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.05, now + 0.012);
      dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      src.connect(bp);
      bp.connect(dg);
      dg.connect(this.dryBus);
      src.start(now, Math.random() * 3.5, 0.12);

      const tid = window.setTimeout(dropTick, 160 + Math.random() * 420);
      this.timers.push(tid);
    };
    dropTick();
  }

  // --- 5. Slow Ocean Waves ---
  private buildOceanWaves(ctx: AudioContext): void {
    if (!this.brownBuf || !this.pinkBuf || !this.dryBus || !this.wetBus) return;

    const makeWave = (buf: AudioBuffer, rateHz: number, baseFreq: number, freqSwing: number, gainAmt: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = baseFreq;

      const lfoF = ctx.createOscillator();
      lfoF.frequency.value = rateHz;
      const lfoFG = ctx.createGain();
      lfoFG.gain.value = freqSwing;
      lfoF.connect(lfoFG);
      lfoFG.connect(lp.frequency);

      const g = ctx.createGain();
      g.gain.value = gainAmt;

      const lfoA = ctx.createOscillator();
      lfoA.frequency.value = rateHz;
      const lfoAG = ctx.createGain();
      lfoAG.gain.value = gainAmt * 0.55;
      lfoA.connect(lfoAG);
      lfoAG.connect(g.gain);

      src.connect(lp);
      lp.connect(g);
      g.connect(this.dryBus!);
      g.connect(this.wetBus!);

      src.start();
      lfoF.start();
      lfoA.start();

      this.cleanupFns.push(() => {
        try { src.stop(); lfoF.stop(); lfoA.stop(); g.disconnect(); } catch {}
      });
    };

    makeWave(this.brownBuf, 0.095, 360, 220, 0.52);
    makeWave(this.pinkBuf, 0.068, 680, 380, 0.22);
  }

  // --- 6. Warm Brown Focus Noise ---
  private buildBrownFocus(ctx: AudioContext): void {
    if (!this.brownBuf || !this.dryBus || !this.wetBus) return;

    const src = ctx.createBufferSource();
    src.buffer = this.brownBuf;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 340;
    lp.Q.value = 0.6;

    const g = ctx.createGain();
    g.gain.value = 0.68;

    src.connect(lp);
    lp.connect(g);
    g.connect(this.dryBus);
    src.start();

    // Barely audible warm harmonic focus hum (A2 + E3 soft fifth)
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

    this.cleanupFns.push(() => {
      try { src.stop(); o1.stop(); o2.stop(); g.disconnect(); dg.disconnect(); } catch {}
    });
  }
}

let singletonEngine: StudioAmbienceEngine | null = null;
export function getStudioAmbienceEngine(): StudioAmbienceEngine {
  if (!singletonEngine) {
    singletonEngine = new StudioAmbienceEngine();
  }
  return singletonEngine;
}
