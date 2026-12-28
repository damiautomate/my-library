import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";
import {
  getWhatsAppConfig,
  inspectWabaSubscription,
  isWhatsAppConfigured,
  normalizePhoneDigits,
  probeWhatsAppNumber,
  registerWhatsAppNumber,
} from "@/lib/whatsapp";
import type { WhatsAppVoiceMode } from "@/lib/ai/coach-brain";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

let cachedCoachPhone: { at: number; displayPhone: string; digits: string } | null = null;
const COACH_PHONE_TTL_MS = 15 * 60 * 1000;

async function getCoachPublicPhone(): Promise<{ displayPhone: string; digits: string } | null> {
  if (cachedCoachPhone && Date.now() - cachedCoachPhone.at < COACH_PHONE_TTL_MS) {
    return { displayPhone: cachedCoachPhone.displayPhone, digits: cachedCoachPhone.digits };
  }
  const probe = await probeWhatsAppNumber();
  if (probe.ok && probe.displayPhone) {
    const digits = normalizePhoneDigits(probe.displayPhone);
    cachedCoachPhone = { at: Date.now(), displayPhone: probe.displayPhone, digits };
    return { displayPhone: probe.displayPhone, digits };
  }
  return null;
}

async function resolveCaller(
  req: NextRequest,
): Promise<{ uid: string; isAdmin: boolean } | NextResponse> {
  if (req.headers.get("x-sync-token")) {
    const syncAuth = await verifyDesktopSyncRequest(req);
    if (syncAuth instanceof NextResponse) return syncAuth;
    return { uid: syncAuth.ownerUid, isAdmin: true };
  }
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;
  return { uid: caller.uid, isAdmin: caller.isAdmin };
}

export async function GET(req: NextRequest) {
  const callerOrErr = await resolveCaller(req);
  if (callerOrErr instanceof NextResponse) return callerOrErr;
  const { uid, isAdmin } = callerOrErr;

  const cfg = getWhatsAppConfig();
  const configured = isWhatsAppConfigured();

  let savedPhone = "";
  let coachVoice = "Andrew";
  let coachNickname = "";
  let coachTier: "flagship" | "smart" | "fast" = isAdmin ? "flagship" : "fast";
  let whatsappVoiceMode: WhatsAppVoiceMode = "on_voice";
  let lastWebhook: Record<string, unknown> | null = null;
  let recentMessages: Array<Record<string, unknown>> | undefined;
  const includeMessages = req.nextUrl.searchParams.get("includeMessages") === "1";

  try {
    const [userSnap, threadSnap, debugSnap] = await Promise.all([
      adminDb.doc(`users/${uid}`).get(),
      adminDb.doc(`accountability_threads/${uid}_coach`).get(),
      isAdmin ? adminDb.doc("settings/whatsapp_debug").get() : Promise.resolve(null),
    ]);
    const u = (userSnap.data() ?? {}) as Record<string, unknown>;
    const lp = (u.life_profile ?? {}) as Record<string, unknown>;
    const th = (threadSnap.data() ?? {}) as Record<string, unknown>;
    if (isAdmin && debugSnap?.exists) {
      lastWebhook = (debugSnap.data() ?? null) as Record<string, unknown> | null;
    }
    savedPhone = String(lp.whatsapp_phone || "");
    coachVoice = String(th.coach_voice || lp.preferred_voice || "Andrew");
    coachNickname = String(th.coach_nickname || "");
    const rawTier = String(th.coach_tier || "");
    coachTier =
      rawTier === "flagship" || rawTier === "smart" || rawTier === "fast"
        ? rawTier
        : isAdmin
          ? "flagship"
          : "fast";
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

  let probe = null;
  let waba = null;
  let coachPhoneDisplay = "";
  let coachWaMeUrl = "";

  if (configured) {
    if (isAdmin) {
      const [p, w] = await Promise.all([
        probeWhatsAppNumber(),
        inspectWabaSubscription(true),
      ]);
      probe = p;
      waba = w;
      if (p.ok && p.displayPhone) {
        const digits = normalizePhoneDigits(p.displayPhone);
        coachPhoneDisplay = p.displayPhone;
        if (digits) coachWaMeUrl = `https://wa.me/${digits}?text=${encodeURIComponent("Hi Coach!")}`;
        cachedCoachPhone = { at: Date.now(), displayPhone: p.displayPhone, digits };
      }
    } else {
      const pub = await getCoachPublicPhone();
      if (pub) {
        coachPhoneDisplay = pub.displayPhone;
        if (pub.digits) {
          coachWaMeUrl = `https://wa.me/${pub.digits}?text=${encodeURIComponent("Hi Coach!")}`;
        }
      }
    }
  }

  const origin =
    req.headers.get("x-forwarded-proto") && req.headers.get("host")
      ? `${req.headers.get("x-forwarded-proto")}://${req.headers.get("host")}`
      : "https://my-library-gold.vercel.app";

  return NextResponse.json(
    {
      ok: true,
      configured,
      coachPhoneDisplay,
      coachWaMeUrl,
      ...(isAdmin
        ? {
            hasAccessToken: Boolean(cfg.accessToken),
            hasPhoneNumberId: Boolean(cfg.phoneNumberId),
            hasVerifyToken: Boolean(cfg.verifyToken),
            hasAppSecret: Boolean(cfg.appSecret),
            metaProbe: probe,
            wabaSubscription: waba,
            lastWebhook,
            webhookUrl: `${origin}/api/whatsapp/webhook`,
          }
        : {}),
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
  const callerOrErr = await resolveCaller(req);
  if (callerOrErr instanceof NextResponse) return callerOrErr;
  const { uid, isAdmin } = callerOrErr;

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
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
    const reg = await registerWhatsAppNumber(body.pin || "123456");
    return NextResponse.json(reg, { status: reg.ok ? 200 : 502 });
  }
  if (body.action === "subscribe_waba") {
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
    const sub = await inspectWabaSubscription(true, body.businessId);
    return NextResponse.json(sub, { status: sub.isSubscribed ? 200 : 502 });
  }
  if (body.action === "dedupe_thread") {
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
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
    const digits = normalizePhoneDigits(savedPhone);
    if (digits.length >= 7) {
      // Prevent one member from claiming another member's linked WhatsApp number!
      const usersSnap = await adminDb.collection("users").limit(200).get();
      for (const uDoc of usersSnap.docs) {
        if (uDoc.id === uid) continue;
        const otherDigits = normalizePhoneDigits(
          (uDoc.data()?.life_profile as { whatsapp_phone?: string } | undefined)?.whatsapp_phone,
        );
        if (
          otherDigits.length >= 7 &&
          (otherDigits === digits ||
            (otherDigits.length >= 9 && digits.length >= 9 && otherDigits.slice(-10) === digits.slice(-10)))
        ) {
          return NextResponse.json(
            { error: "This WhatsApp number is already linked to another member's account." },
            { status: 409 },
          );
        }
      }
    }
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
