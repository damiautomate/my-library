import * as crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  cleanCoachForSpeech,
  generateCapableCoachReply,
  loadFullCoachContext,
  persistCoachExchange,
} from "@/lib/ai/coach-brain";
import { synthesizeWithFallback } from "@/lib/studio-tts-server";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";
import {
  getWhatsAppConfig,
  isWhatsAppConfigured,
  normalizePhoneDigits,
  sendWhatsAppAudio,
  sendWhatsAppText,
} from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function safeSecretEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Trigger a live AI Accountability Check-In message (and optional Neural Voice Note!)
 * straight to the user's WhatsApp — callable from /library/coach ("Send Test / Check-In")
 * OR from a daily cron job using `x-cron-secret: WHATSAPP_VERIFY_TOKEN` (or CRON_SECRET).
 */
export async function POST(req: NextRequest) {
  let uid = "";
  let body: { sendVoice?: boolean; customPrompt?: string; phoneOverride?: string } = {};
  try {
    const raw = await req.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
      }
      body = parsed as typeof body;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const cronHeader =
    req.headers.get("x-cron-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    "";
  const cfg = getWhatsAppConfig();
  const cronSecret = (process.env.CRON_SECRET || cfg.verifyToken || "").trim();

  let isAdminCaller = false;
  try {
    if (req.headers.get("x-sync-token")) {
      const syncAuth = await verifyDesktopSyncRequest(req);
      if (syncAuth instanceof NextResponse) return syncAuth;
      uid = syncAuth.ownerUid;
      isAdminCaller = true;
    } else if (cronSecret && cronHeader && safeSecretEqual(cronHeader, cronSecret) && cfg.defaultUid) {
      uid = cfg.defaultUid;
      isAdminCaller = true;
    } else {
      const caller = await verifyRequestUser(req);
      if (caller instanceof NextResponse) return caller;
      uid = caller.uid;
      isAdminCaller = caller.isAdmin;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[whatsapp/checkin] auth resolution failed:", msg);
    return NextResponse.json(
      { error: `Authentication check failed: ${msg}` },
      { status: 503 },
    );
  }

  if (!isWhatsAppConfigured()) {
    return NextResponse.json(
      {
        error:
          "WhatsApp Cloud API credentials are not added to Vercel yet (WHATSAPP_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID).",
      },
      { status: 400 },
    );
  }

  try {
    const ctx = await loadFullCoachContext(uid);
    const targetPhone = normalizePhoneDigits(
      isAdminCaller && body.phoneOverride ? body.phoneOverride : ctx.whatsappPhone,
    );
    if (targetPhone.length < 7) {
      return NextResponse.json(
        { error: "Save your WhatsApp phone number first (with country code, e.g. +234...) and click Save WhatsApp Settings." },
        { status: 400 },
      );
    }

    const prompt =
      String(body.customPrompt || "").trim() ||
      "Send me a warm, sharp live check-in on WhatsApp referencing what I'm currently reading, my commitment, and one thoughtful question to kick off our conversation.";

    const { reply } = await generateCapableCoachReply({
      ctx,
      incomingText: prompt,
      channel: body.sendVoice ? "whatsapp_voice" : "whatsapp",
    });

    let voiceSent = false;
    if (body.sendVoice) {
      const synth = await synthesizeWithFallback({
        text: cleanCoachForSpeech(reply),
        voice: ctx.coachVoice || "Andrew",
        speed: 1.0,
        fastFailover: true,
      });
      const audioRes = await sendWhatsAppAudio(targetPhone, synth.mp3, "coach-checkin.mp3");
      if (!audioRes.ok) {
        return NextResponse.json({ error: audioRes.error || "Voice send failed" }, { status: 502 });
      }
      voiceSent = true;
    }

    const textRes = await sendWhatsAppText(targetPhone, reply);
    if (!textRes.ok) {
      return NextResponse.json({ error: textRes.error || "WhatsApp send failed" }, { status: 502 });
    }

    await persistCoachExchange({
      uid,
      prevMessages: ctx.messages,
      userText: body.sendVoice ? "🎙️ Requested live WhatsApp voice check-in" : "📱 Requested live WhatsApp check-in",
      coachReply: reply,
    });

    return NextResponse.json({ ok: true, voiceSent, reply });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[whatsapp/checkin] failed:", msg);
    return NextResponse.json(
      { error: `WhatsApp check-in failed: ${msg}` },
      { status: 502 },
    );
  }
}
