import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import {
  DEFAULT_AI_SETTINGS,
  complete,
  configuredProviders,
  getAiSettings,
  type AiProvider,
} from "@/lib/ai/provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function requireAdmin(req: NextRequest) {
  const authHeader = req.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : null;
  if (!idToken)
    return NextResponse.json({ error: "Missing auth token" }, { status: 401 });

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Invalid auth token: ${msg}` },
      { status: 401 },
    );
  }

  const u = await adminDb.collection("users").doc(decoded.uid).get();
  if (!u.exists || u.data()?.role !== "admin") {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  return { uid: decoded.uid };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth instanceof NextResponse) return auth;

  const settings = await getAiSettings();
  return NextResponse.json({
    settings,
    defaults: DEFAULT_AI_SETTINGS,
    configured: configuredProviders(),
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth instanceof NextResponse) return auth;

  const body = (await req.json().catch(() => ({}))) as {
    provider?: string;
    openrouter_smart_model?: string;
    openrouter_fast_model?: string;
    anthropic_smart_model?: string;
    anthropic_fast_model?: string;
    openai_smart_model?: string;
    openai_fast_model?: string;
  };

  const validProviders: AiProvider[] = ["openrouter", "anthropic", "openai"];
  if (!body.provider || !validProviders.includes(body.provider as AiProvider)) {
    return NextResponse.json(
      { error: "provider must be 'openrouter', 'anthropic', or 'openai'" },
      { status: 400 },
    );
  }
  const provider = body.provider as AiProvider;

  const configured = configuredProviders();
  if (!configured[provider]) {
    const envName =
      provider === "openrouter"
        ? "OPENROUTER_API_KEY"
        : provider === "openai"
          ? "OPENAI_API_KEY"
          : "ANTHROPIC_API_KEY";
    return NextResponse.json(
      {
        error: `Can't switch to ${provider}: ${envName} is not set on Vercel.`,
      },
      { status: 409 },
    );
  }

  const clean = (v: unknown, fallback: string) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : fallback;

  await adminDb.doc("settings/ai").set(
    {
      provider,
      openrouter_smart_model: clean(
        body.openrouter_smart_model,
        DEFAULT_AI_SETTINGS.openrouterSmartModel,
      ),
      openrouter_fast_model: clean(
        body.openrouter_fast_model,
        DEFAULT_AI_SETTINGS.openrouterFastModel,
      ),
      anthropic_smart_model: clean(
        body.anthropic_smart_model,
        DEFAULT_AI_SETTINGS.anthropicSmartModel,
      ),
      anthropic_fast_model: clean(
        body.anthropic_fast_model,
        DEFAULT_AI_SETTINGS.anthropicFastModel,
      ),
      openai_smart_model: clean(
        body.openai_smart_model,
        DEFAULT_AI_SETTINGS.openaiSmartModel,
      ),
      openai_fast_model: clean(
        body.openai_fast_model,
        DEFAULT_AI_SETTINGS.openaiFastModel,
      ),
      updated_at: new Date().toISOString(),
      updated_by: auth.uid,
    },
    { merge: true },
  );

  return NextResponse.json({ ok: true, settings: await getAiSettings() });
}

/** POST /api/admin/ai-settings — run a live connection test against the active AI provider. */
export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth instanceof NextResponse) return auth;

  const t0 = Date.now();
  try {
    const reply = await complete({
      system: "You are a health check.",
      user: "Reply with exactly: OK",
      maxTokens: 20,
      tier: "fast",
      jsonMode: false,
    });
    return NextResponse.json({
      ok: true,
      reply: reply.trim().slice(0, 60),
      ms: Date.now() - t0,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        ms: Date.now() - t0,
      },
      { status: 502 },
    );
  }
}
