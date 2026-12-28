import { NextResponse } from "next/server";
import { complete, configuredProviders, getAiSettings } from "@/lib/ai/provider";
import { synthesizeWithFallback } from "@/lib/studio-tts-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

interface HealthPayload {
  ok: boolean;
  checkedAt: string;
  ai: {
    ok: boolean;
    configured: Record<string, boolean>;
    selectedProvider: string;
    ms: number;
    reply?: string;
    error?: string;
  };
  tts: {
    ok: boolean;
    engine?: string;
    bytes?: number;
    duration?: number;
    ms: number;
    error?: string;
  };
}

let cachedHealth: { at: number; data: HealthPayload } | null = null;
const CACHE_TTL_MS = 3 * 60 * 1000;

/**
 * GET /api/system-health
 * Runs a tiny, strictly hardcoded, 3-minute-cached self-test of both AI completion
 * and Studio Neural TTS so deployments can be verified end-to-end with zero secret exposure.
 */
export async function GET() {
  if (cachedHealth && Date.now() - cachedHealth.at < CACHE_TTL_MS) {
    return NextResponse.json({ ...cachedHealth.data, cached: true });
  }

  const configured = configuredProviders();
  const settings = await getAiSettings();

  const [aiResult, ttsResult] = await Promise.all([
    (async () => {
      const t0 = Date.now();
      try {
        const reply = await complete({
          system: "Health probe.",
          user: "Reply with only: OK",
          maxTokens: 16,
          tier: "ultra",
          settings,
          jsonMode: false,
          feature: "health-probe",
        });
        return {
          ok: true,
          configured,
          selectedProvider: settings.provider,
          ms: Date.now() - t0,
          reply: reply.trim().slice(0, 24),
        };
      } catch (err) {
        return {
          ok: false,
          configured,
          selectedProvider: settings.provider,
          ms: Date.now() - t0,
          error: (err instanceof Error ? err.message : String(err)).slice(0, 240),
        };
      }
    })(),
    (async () => {
      const t0 = Date.now();
      try {
        const res = await synthesizeWithFallback({
          text: "Studio voice ready.",
          voice: "Ava",
          speed: 1.0,
        });
        return {
          ok: res.mp3.length > 500,
          engine: res.engine,
          bytes: res.mp3.length,
          duration: res.duration,
          ms: Date.now() - t0,
        };
      } catch (err) {
        return {
          ok: false,
          ms: Date.now() - t0,
          error: (err instanceof Error ? err.message : String(err)).slice(0, 240),
        };
      }
    })(),
  ]);

  const payload: HealthPayload = {
    ok: aiResult.ok && ttsResult.ok,
    checkedAt: new Date().toISOString(),
    ai: aiResult,
    tts: ttsResult,
  };
  cachedHealth = { at: Date.now(), data: payload };
  return NextResponse.json(payload, { status: payload.ok ? 200 : 503 });
}
