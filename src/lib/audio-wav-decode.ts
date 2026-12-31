"use client";

/**
 * Hardware-Rate PCM WAV Audio Normalizer
 *
 * Microsoft Edge Neural TTS streams MPEG-2 Layer III at 24,000 Hz (`audio-24khz-48kbitrate-mono-mp3`).
 * When Chromium / Android Chrome / Bluetooth audio HAL plays raw 24 kHz MP3 blobs across a reused
 * HTMLAudioElement (especially alongside Web Audio AudioContext or after a 44.1 kHz unlock WAV),
 * the media pipeline can mis-clock the resampler (e.g. 24 kHz -> 22.05 kHz or 48 kHz -> 44.1 kHz),
 * dropping pitch across ALL voices (~1.5 semitones deeper) and running slower than WordBoundary timing!
 *
 * Decoding each active/standby MP3 chunk via OfflineAudioContext into a canonical 16-bit PCM WAV
 * at the device's exact hardware sample rate (48,000 Hz or 44,100 Hz) while still playing through the
 * single persistent <audio> element guarantees:
 *  1. Crystal-clear, pitch-accurate voice on every speaker & device (zero 24 kHz resampler bugs).
 *  2. Sample-accurate `audio.currentTime` alignment with WordBoundary karaoke highlights.
 *  3. Uninterrupted Android/iOS background & lock-screen MediaSession playback.
 *  4. Tiny IndexedDB storage (only the compact MP3 is cached; WAV is built ephemerally for active + standby).
 */

export interface DecodedWavResult {
  url: string;
  duration: number;
  sampleRate: number;
  isWav: boolean;
}

let cachedHardwareRate: number | null = null;
let cachedSilentUnlockUrl: string | null = null;

/** Detect the host audio output's native standard sample rate (48000 Hz or 44100 Hz). */
export function getHardwareSampleRate(): number {
  if (cachedHardwareRate) return cachedHardwareRate;
  if (typeof window === "undefined") return 48000;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (AC) {
    try {
      const probe = new AC();
      const sr = probe.sampleRate;
      void probe.close().catch(() => {});
      if (sr === 44100 || sr === 48000) {
        cachedHardwareRate = sr;
        return sr;
      }
      if (sr === 88200) {
        cachedHardwareRate = 44100;
        return 44100;
      }
      if (sr === 96000 || sr === 192000) {
        cachedHardwareRate = 48000;
        return 48000;
      }
    } catch {}
  }
  cachedHardwareRate = 48000;
  return 48000;
}

/** Encode mono Float32 samples into a canonical 44-byte RIFF 16-bit signed PCM WAV Blob. */
export function encodeMonoPcm16Wav(
  samples: Float32Array,
  sampleRate: number,
): Blob {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  // RIFF header
  view.setUint32(0, 0x52494646, false); // "RIFF"
  view.setUint32(4, 36 + dataBytes, true);
  view.setUint32(8, 0x57415645, false); // "WAVE"
  // Canonical 16-byte PCM fmt chunk
  view.setUint32(12, 0x666d7420, false); // "fmt "
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Format = PCM
  view.setUint16(22, 1, true); // Channels = 1 (mono)
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, sampleRate * 2, true); // ByteRate = SR * 1 * 2
  view.setUint16(32, 2, true); // BlockAlign = 1 * 2
  view.setUint16(34, 16, true); // BitsPerSample = 16
  // data chunk
  view.setUint32(36, 0x64617461, false); // "data"
  view.setUint32(40, dataBytes, true);

  let off = 44;
  for (let i = 0; i < numSamples; i++) {
    let s = samples[i];
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    view.setInt16(off, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
    off += 2;
  }

  return new Blob([buf], { type: "audio/wav" });
}

/** Build a canonical 16-bit PCM silent WAV Blob URL at the device's hardware sample rate. */
export function createStandardSilentWavUrl(
  durationSec = 0.08,
  overrideSampleRate?: number,
): string | null {
  if (typeof window === "undefined" || typeof Blob === "undefined") return null;
  const sr = overrideSampleRate || getHardwareSampleRate();
  const numSamples = Math.max(256, Math.round(sr * durationSec));
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  view.setUint32(0, 0x52494646, false); // "RIFF"
  view.setUint32(4, 36 + dataBytes, true);
  view.setUint32(8, 0x57415645, false); // "WAVE"
  view.setUint32(12, 0x666d7420, false); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461, false); // "data"
  view.setUint32(40, dataBytes, true);
  // 16-bit signed PCM silence is all 0x00 bytes (ArrayBuffer is zero-initialized!)

  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

/** Cached tiny silent WAV URL matching hardware sample rate for synchronous click-gesture unlock. */
export function getSilentUnlockWavUrl(): string | null {
  if (cachedSilentUnlockUrl) return cachedSilentUnlockUrl;
  cachedSilentUnlockUrl = createStandardSilentWavUrl(0.08);
  return cachedSilentUnlockUrl;
}

function getOfflineAudioContextCtor(): typeof OfflineAudioContext | null {
  if (typeof window === "undefined") return null;
  return (
    window.OfflineAudioContext ||
    (
      window as unknown as {
        webkitOfflineAudioContext?: typeof OfflineAudioContext;
      }
    ).webkitOfflineAudioContext ||
    null
  );
}

/**
 * Decode a compressed TTS Blob (e.g. 24 kHz MPEG-2 MP3) to a clean 16-bit PCM WAV Blob URL
 * at the host hardware's standard sample rate (48 kHz or 44.1 kHz).
 * Falls back transparently to the original Blob URL if Web Audio decoding is unavailable.
 */
export async function decodeAudioBlobToHardwareWav(
  audioBlob: Blob,
): Promise<DecodedWavResult> {
  const OfflineAC = getOfflineAudioContextCtor();
  if (!OfflineAC) {
    return {
      url: URL.createObjectURL(audioBlob),
      duration: 0,
      sampleRate: 24000,
      isWav: false,
    };
  }

  const targetRate = getHardwareSampleRate();
  try {
    const rawBuf = await audioBlob.arrayBuffer();
    if (rawBuf.byteLength < 64) {
      throw new Error("Audio blob too small");
    }

    // Use a tiny OfflineAudioContext (opens ZERO hardware audio streams & works even in background!)
    const decoderCtx = new OfflineAC(1, 1, targetRate);
    const decoded = await new Promise<AudioBuffer>((resolve, reject) => {
      let settled = false;
      const ok = (b: AudioBuffer) => {
        if (!settled) {
          settled = true;
          resolve(b);
        }
      };
      const fail = (e: unknown) => {
        if (!settled) {
          settled = true;
          reject(e ?? new Error("decodeAudioData failed"));
        }
      };
      try {
        const ret = decoderCtx.decodeAudioData(rawBuf.slice(0), ok, fail);
        if (ret && typeof ret.then === "function") {
          ret.then(ok, fail);
        }
      } catch (err) {
        fail(err);
      }
    });

    if (
      !decoded ||
      decoded.length <= 0 ||
      !Number.isFinite(decoded.duration) ||
      decoded.duration <= 0.05
    ) {
      throw new Error("Decoded empty AudioBuffer");
    }

    // On Chrome/Edge/Android, decodeAudioData already resamples to `targetRate`.
    // On WebKit/Firefox variants that keep the MP3's native 24 kHz rate, explicitly
    // render through OfflineAudioContext at `targetRate` so the WAV is ALWAYS 48k/44.1k!
    let finalBuffer = decoded;
    if (decoded.sampleRate !== targetRate) {
      const targetFrames = Math.max(1, Math.ceil(decoded.duration * targetRate));
      const resampleCtx = new OfflineAC(1, targetFrames, targetRate);
      const src = resampleCtx.createBufferSource();
      src.buffer = decoded;
      src.connect(resampleCtx.destination);
      src.start(0);
      finalBuffer = await resampleCtx.startRendering();
    }

    // Downmix to mono Float32Array if stereo
    let mono: Float32Array;
    if (finalBuffer.numberOfChannels <= 1) {
      mono = finalBuffer.getChannelData(0);
    } else {
      const c0 = finalBuffer.getChannelData(0);
      const c1 = finalBuffer.getChannelData(1);
      mono = new Float32Array(finalBuffer.length);
      for (let i = 0; i < finalBuffer.length; i++) {
        mono[i] = (c0[i] + c1[i]) * 0.5;
      }
    }

    const wavBlob = encodeMonoPcm16Wav(mono, finalBuffer.sampleRate);
    return {
      url: URL.createObjectURL(wavBlob),
      duration: finalBuffer.duration,
      sampleRate: finalBuffer.sampleRate,
      isWav: true,
    };
  } catch {
    return {
      url: URL.createObjectURL(audioBlob),
      duration: 0,
      sampleRate: 24000,
      isWav: false,
    };
  }
}

/**
 * Calibrate WordBoundary timestamps against the actual decoded PCM duration when
 * a fallback engine's estimated duration differs from the true audio duration.
 */
export function calibrateWordStarts(
  wordStarts: number[],
  reportedDuration: number,
  decodedDuration: number,
  engine?: string | null,
): number[] {
  if (
    !wordStarts.length ||
    !Number.isFinite(decodedDuration) ||
    decodedDuration <= 0.25 ||
    !Number.isFinite(reportedDuration) ||
    reportedDuration <= 0.25
  ) {
    return wordStarts;
  }
  const relDiff = Math.abs(decodedDuration - reportedDuration) / reportedDuration;
  const isFallbackEstimate = engine === "google" || engine === "polly";
  if (!isFallbackEstimate && relDiff <= 0.035) {
    return wordStarts;
  }
  const ratio = decodedDuration / reportedDuration;
  // Guard against extreme bogus ratios
  if (!Number.isFinite(ratio) || ratio < 0.5 || ratio > 2.0) {
    return wordStarts;
  }
  return wordStarts.map((t) => Number((t * ratio).toFixed(3)));
}
