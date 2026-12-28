import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyRequestUser } from "@/lib/server-auth";
import { getWhatsAppConfig, isWhatsAppConfigured } from "@/lib/whatsapp";
import type { WhatsAppVoiceMode } from "@/lib/ai/coach-brain";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  const cfg = getWhatsAppConfig();
  const [userSnap, threadSnap] = await Promise.all([
    adminDb.doc(`users/${caller.uid}`).get(),
    adminDb.doc(`accountability_threads/${caller.uid}_coach`).get(),
  ]);
  const u = (userSnap.data() ?? {}) as Record<string, unknown>;
  const lp = (u.life_profile ?? {}) as Record<string, unknown>;
  const th = (threadSnap.data() ?? {}) as Record<string, unknown>;

  const origin =
    req.headers.get("x-forwarded-proto") && req.headers.get("host")
      ? `${req.headers.get("x-forwarded-proto")}://${req.headers.get("host")}`
      : "https://my-library-gold.vercel.app";

  return NextResponse.json({
    ok: true,
    configured: isWhatsAppConfigured(),
    hasAccessToken: Boolean(cfg.accessToken),
    hasPhoneNumberId: Boolean(cfg.phoneNumberId),
    hasVerifyToken: Boolean(cfg.verifyToken),
    hasAppSecret: Boolean(cfg.appSecret),
    webhookUrl: `${origin}/api/whatsapp/webhook`,
    savedPhone: String(lp.whatsapp_phone || ""),
    coachVoice: String(th.coach_voice || lp.preferred_voice || "Andrew"),
    whatsappVoiceMode: (th.whatsapp_voice_mode as WhatsAppVoiceMode) || "on_voice",
  });
}

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  let body: {
    whatsappPhone?: string;
    coachVoice?: string;
    whatsappVoiceMode?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const phone = String(body.whatsappPhone ?? "").trim().slice(0, 32);
  const voice = String(body.coachVoice ?? "Andrew").trim().slice(0, 40) || "Andrew";
  const rawMode = String(body.whatsappVoiceMode ?? "on_voice");
  const mode: WhatsAppVoiceMode =
    rawMode === "always" || rawMode === "text_only" ? rawMode : "on_voice";

  await Promise.all([
    adminDb.doc(`users/${caller.uid}`).set(
      {
        life_profile: {
          whatsapp_phone: phone,
          updated_at_ms: Date.now(),
        },
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    ),
    adminDb.doc(`accountability_threads/${caller.uid}_coach`).set(
      {
        user_id: caller.uid,
        coach_voice: voice,
        whatsapp_voice_mode: mode,
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    ),
  ]);

  return NextResponse.json({
    ok: true,
    savedPhone: phone,
    coachVoice: voice,
    whatsappVoiceMode: mode,
  });
}
