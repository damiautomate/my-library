import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";
import {
  getWhatsAppConfig,
  inspectWabaSubscription,
  isWhatsAppConfigured,
  probeWhatsAppNumber,
  registerWhatsAppNumber,
} from "@/lib/whatsapp";
import type { WhatsAppVoiceMode } from "@/lib/ai/coach-brain";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function resolveUid(req: NextRequest): Promise<string | NextResponse> {
  if (req.headers.get("x-sync-token")) {
    const syncAuth = await verifyDesktopSyncRequest(req);
    if (syncAuth instanceof NextResponse) return syncAuth;
    return syncAuth.ownerUid;
  }
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;
  return caller.uid;
}

export async function GET(req: NextRequest) {
  const uidOrErr = await resolveUid(req);
  if (uidOrErr instanceof NextResponse) return uidOrErr;
  const uid = uidOrErr;

  const cfg = getWhatsAppConfig();
  const configured = isWhatsAppConfigured();

  let savedPhone = "";
  let coachVoice = "Andrew";
  let coachNickname = "";
  let coachTier: "flagship" | "smart" | "fast" = "flagship";
  let whatsappVoiceMode: WhatsAppVoiceMode = "on_voice";
  let lastWebhook: Record<string, unknown> | null = null;
  let recentMessages: Array<Record<string, unknown>> | undefined;
  const includeMessages = req.nextUrl.searchParams.get("includeMessages") === "1";

  try {
    const [userSnap, threadSnap, debugSnap] = await Promise.all([
      adminDb.doc(`users/${uid}`).get(),
      adminDb.doc(`accountability_threads/${uid}_coach`).get(),
      adminDb.doc("settings/whatsapp_debug").get(),
    ]);
    const u = (userSnap.data() ?? {}) as Record<string, unknown>;
    const lp = (u.life_profile ?? {}) as Record<string, unknown>;
    const th = (threadSnap.data() ?? {}) as Record<string, unknown>;
    if (debugSnap.exists) {
      lastWebhook = (debugSnap.data() ?? null) as Record<string, unknown> | null;
    }
    savedPhone = String(lp.whatsapp_phone || "");
    coachVoice = String(th.coach_voice || lp.preferred_voice || "Andrew");
    coachNickname = String(th.coach_nickname || "");
    coachTier =
      th.coach_tier === "smart" || th.coach_tier === "fast"
        ? th.coach_tier
        : "flagship";
    if (
      th.whatsapp_voice_mode === "always" ||
      th.whatsapp_voice_mode === "text_only"
    ) {
      whatsappVoiceMode = th.whatsapp_voice_mode;
    }
    if (includeMessages && Array.isArray(th.messages)) {
      recentMessages = (th.messages as Array<Record<string, unknown>>).slice(-6);
    }
  } catch (err) {
    console.warn("[whatsapp/status] Firestore read skipped:", err instanceof Error ? err.message : err);
  }

  const [probe, waba] = configured
    ? await Promise.all([
        probeWhatsAppNumber(),
        inspectWabaSubscription(true),
      ])
    : [null, null];

  const origin =
    req.headers.get("x-forwarded-proto") && req.headers.get("host")
      ? `${req.headers.get("x-forwarded-proto")}://${req.headers.get("host")}`
      : "https://my-library-gold.vercel.app";

  return NextResponse.json(
    {
      ok: true,
      configured,
      hasAccessToken: Boolean(cfg.accessToken),
      hasPhoneNumberId: Boolean(cfg.phoneNumberId),
      hasVerifyToken: Boolean(cfg.verifyToken),
      hasAppSecret: Boolean(cfg.appSecret),
      metaProbe: probe,
      wabaSubscription: waba,
      lastWebhook,
      webhookUrl: `${origin}/api/whatsapp/webhook`,
      savedPhone,
      coachVoice,
      coachNickname,
      coachTier,
      whatsappVoiceMode,
      ...(recentMessages ? { recentMessages } : {}),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

export async function POST(req: NextRequest) {
  const uidOrErr = await resolveUid(req);
  if (uidOrErr instanceof NextResponse) return uidOrErr;
  const uid = uidOrErr;

  let body: {
    action?: string;
    pin?: string;
    businessId?: string;
    whatsappPhone?: string;
    coachVoice?: string;
    coachNickname?: string;
    coachTier?: string;
    whatsappVoiceMode?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.action === "register_phone") {
    const reg = await registerWhatsAppNumber(body.pin || "123456");
    return NextResponse.json(reg, { status: reg.ok ? 200 : 502 });
  }
  if (body.action === "subscribe_waba") {
    const sub = await inspectWabaSubscription(true, body.businessId);
    return NextResponse.json(sub, { status: sub.isSubscribed ? 200 : 502 });
  }
  if (body.action === "dedupe_thread") {
    const ref = adminDb.doc(`accountability_threads/${uid}_coach`);
    const snap = await ref.get();
    const msgs = Array.isArray(snap.data()?.messages)
      ? (snap.data()?.messages as Array<{ role?: string; content?: string; created_at_ms?: number }>)
      : [];
    const cleaned: typeof msgs = [];
    for (let i = 0; i < msgs.length; i++) {
      const cur = msgs[i];
      const nextSame =
        cur.role === "user" &&
        i + 2 < msgs.length &&
        msgs[i + 2]?.role === "user" &&
        String(cur.content || "").trim() === String(msgs[i + 2]?.content || "").trim();
      if (nextSame) {
        // Skip duplicate undelivered user+coach pair
        i += 1;
        continue;
      }
      cleaned.push(cur);
    }
    await ref.set({ messages: cleaned, updated_at: FieldValue.serverTimestamp() }, { merge: true });
    return NextResponse.json({ ok: true, before: msgs.length, after: cleaned.length });
  }

  const threadPatch: Record<string, unknown> = {
    user_id: uid,
    updated_at: FieldValue.serverTimestamp(),
  };
  let savedPhone: string | undefined;
  let savedVoice: string | undefined;
  let savedNickname: string | undefined;
  let savedTier: "flagship" | "smart" | "fast" | undefined;
  let savedMode: WhatsAppVoiceMode | undefined;

  if (body.coachVoice !== undefined) {
    savedVoice = String(body.coachVoice).trim().slice(0, 40) || "Andrew";
    threadPatch.coach_voice = savedVoice;
  }
  if (body.coachNickname !== undefined) {
    savedNickname = String(body.coachNickname).trim().slice(0, 40);
    threadPatch.coach_nickname = savedNickname;
  }
  if (body.coachTier !== undefined) {
    savedTier =
      body.coachTier === "smart" || body.coachTier === "fast"
        ? body.coachTier
        : "flagship";
    threadPatch.coach_tier = savedTier;
  }
  if (body.whatsappVoiceMode !== undefined) {
    const rawMode = String(body.whatsappVoiceMode);
    savedMode =
      rawMode === "always" || rawMode === "text_only" ? rawMode : "on_voice";
    threadPatch.whatsapp_voice_mode = savedMode;
  }

  const writes: Promise<unknown>[] = [
    adminDb
      .doc(`accountability_threads/${uid}_coach`)
      .set(threadPatch, { merge: true }),
  ];

  if (body.whatsappPhone !== undefined) {
    savedPhone = String(body.whatsappPhone).trim().slice(0, 32);
    writes.push(
      adminDb.doc(`users/${uid}`).set(
        {
          life_profile: {
            whatsapp_phone: savedPhone,
            updated_at_ms: Date.now(),
          },
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
    );
  }

  await Promise.all(writes);

  return NextResponse.json({
    ok: true,
    ...(savedPhone !== undefined ? { savedPhone } : {}),
    ...(savedVoice !== undefined ? { coachVoice: savedVoice } : {}),
    ...(savedNickname !== undefined ? { coachNickname: savedNickname } : {}),
    ...(savedTier !== undefined ? { coachTier: savedTier } : {}),
    ...(savedMode !== undefined ? { whatsappVoiceMode: savedMode } : {}),
  });
}
