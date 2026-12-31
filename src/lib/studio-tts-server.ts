import "server-only";
import { synthesizeStudioNeural } from "@/lib/edge-tts";
import {
  cleanSpokenTokens,
  normalizeStudioVoice,
  type StudioVoiceInfo,
} from "@/lib/studio-voices";
import { getProvider } from "@/lib/tts";

function fallbackGoogleVoice(v: StudioVoiceInfo): {
  voiceId: string;
  languageCode: string;
} {
  if (v.accent === "British") {
    return v.gender === "Male"
      ? { voiceId: "en-GB-Neural2-B", languageCode: "en-GB" }
      : { voiceId: "en-GB-Neural2-A", languageCode: "en-GB" };
  }
  if (v.accent === "Australian") {
    return { voiceId: "en-AU-Neural2-A", languageCode: "en-AU" };
  }
  return v.gender === "Male"
    ? { voiceId: "en-US-Neural2-D", languageCode: "en-US" }
    : { voiceId: "en-US-Neural2-F", languageCode: "en-US" };
}

function fallbackPollyVoice(v: StudioVoiceInfo): string {
  if (v.accent === "British") {
    return v.gender === "Male" ? "Brian-Neural" : "Amy-Neural";
  }
  if (v.accent === "Australian") return "Olivia-Neural";
  return v.gender === "Male" ? "Matthew-Neural" : "Ruth-Neural";
}

function linearWordStarts(words: string[], duration: number): number[] {
  if (words.length === 0) return [];
  const totalChars = Math.max(
    1,
    words.reduce((acc, w) => acc + Math.max(2, w.length), 0),
  );
  let elapsed = 0;
  return words.map((w) => {
    const start = Number(elapsed.toFixed(3));
    elapsed += (Math.max(2, w.length) / totalChars) * duration;
    return start;
  });
}

export async function synthesizeWithFallback(opts: {
  text: string;
  voice?: string | null;
  speed?: number;
  fastFailover?: boolean;
}): Promise<{
  mp3: Buffer;
  duration: number;
  words: string[];
  wordStarts: number[];
  voiceId: string;
  speed: number;
  engine: "edge" | "google" | "polly";
}> {
  const voiceInfo = normalizeStudioVoice(opts.voice);
  const speed = Math.max(0.5, Math.min(2.25, Number(opts.speed || 1.0)));

  // 1. Primary: Free Microsoft Edge Neural TTS (13 accents incl. Ezinne & Abeo + exact WordBoundary)
  // Activity-reset idle timeout ensures actively streaming deep chunks (28-36s audio) are NEVER
  // killed mid-stream, while hung/unreachable sockets fail fast in ~6s so Google/Polly failover runs cleanly.
  let edgeErrMsg = "";
  try {
    const res = await synthesizeStudioNeural({
      text: opts.text,
      voiceId: voiceInfo.id,
      speed,
      maxAttempts: opts.fastFailover ? 1 : 3,
      connectTimeoutMs: opts.fastFailover ? 5_000 : 6_000,
      idleTimeoutMs: opts.fastFailover ? 5_500 : 6_000,
      maxStreamMs: opts.fastFailover ? 10_000 : 18_000,
      totalBudgetMs: opts.fastFailover ? 10_500 : 21_000,
    });
    return { ...res, engine: "edge" };
  } catch (err) {
    edgeErrMsg = err instanceof Error ? err.message : String(err);
    console.warn("[studio-tts] Edge Neural failed, checking fallbacks:", edgeErrMsg);
  }

  const { displayWords, spokenText } = cleanSpokenTokens(opts.text);
  if (!spokenText || displayWords.length === 0) {
    throw new Error("No speakable text in passage");
  }

  // 2. Fallback 1: Google Cloud Neural2 TTS
  if (process.env.GOOGLE_TTS_API_KEY?.trim()) {
    try {
      const g = fallbackGoogleVoice(voiceInfo);
      const apiKey = process.env.GOOGLE_TTS_API_KEY.trim();
      const gRes = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            input: { text: spokenText },
            voice: { languageCode: g.languageCode, name: g.voiceId },
            audioConfig: {
              audioEncoding: "MP3",
              speakingRate: Math.max(0.5, Math.min(2.0, speed)),
            },
          }),
          signal: AbortSignal.timeout(8_000),
        },
      );
      const gData = (await gRes.json()) as {
        audioContent?: string;
        error?: { message?: string };
      };
      if (gRes.ok && gData.audioContent) {
        const mp3 = Buffer.from(gData.audioContent, "base64");
        const duration = Math.max(0.4, mp3.length / 4000);
        return {
          mp3,
          duration: Number(duration.toFixed(3)),
          words: displayWords,
          wordStarts: linearWordStarts(displayWords, duration),
          voiceId: voiceInfo.id,
          speed,
          engine: "google",
        };
      }
    } catch (gErr) {
      console.warn(
        "[studio-tts] Google TTS fallback failed:",
        gErr instanceof Error ? gErr.message : String(gErr),
      );
    }
  }

  // 3. Fallback 2: AWS Polly Neural
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    try {
      const polly = getProvider("aws");
      const pRes = await polly.synthesize({
        text: spokenText.slice(0, 1900),
        voiceId: fallbackPollyVoice(voiceInfo),
        requestTimepoints: false,
      });
      return {
        mp3: pRes.audio,
        duration: Number(pRes.duration.toFixed(3)),
        words: displayWords,
        wordStarts: linearWordStarts(displayWords, pRes.duration),
        voiceId: voiceInfo.id,
        speed: 1.0,
        engine: "polly",
      };
    } catch (pErr) {
      console.warn(
        "[studio-tts] Polly fallback failed:",
        pErr instanceof Error ? pErr.message : String(pErr),
      );
    }
  }

  throw new Error(`Studio Neural voice unavailable (${edgeErrMsg})`);
}
