import * as crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";
import {
  ensureCoachUtilityTemplate,
  getWhatsAppConfig,
  inspectWabaSubscription,
  isWhatsAppConfigured,
  normalizePhoneDigits,
  probeWhatsAppNumber,
  registerWhatsAppNumber,
} from "@/lib/whatsapp";
import { findUserIdByWhatsAppPhone } from "@/lib/whatsapp-users";
import { lagosNowInfo, type WhatsAppVoiceMode } from "@/lib/ai/coach-brain";
import type {
  CoachNudgeMode,
  CoachNudgeStyle,
  PendingCoachFollowUp,
} from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

let cachedCoachPhone: { at: number; displayPhone: string; digits: string } | null = null;
const COACH_PHONE_TTL_MS = 15 * 60 * 1000;

/** Validate and normalize a 24-hour `HH:MM` string (00:00..23:59), or null if invalid. */
function normalizeQuietTime(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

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
  try {
    if (req.headers.get("x-sync-token")) {
      const syncAuth = await verifyDesktopSyncRequest(req);
      if (syncAuth instanceof NextResponse) return syncAuth;
      return { uid: syncAuth.ownerUid, isAdmin: true };
    }
    const caller = await verifyRequestUser(req);
    if (caller instanceof NextResponse) return caller;
    return { uid: caller.uid, isAdmin: caller.isAdmin };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[whatsapp/status] Caller resolution failed:", msg);
    return NextResponse.json(
      { error: `Authentication check failed: ${msg}` },
      { status: 503 },
    );
  }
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
  let nudgeMode: CoachNudgeMode = "off";
  let nudgeStyle: CoachNudgeStyle = "smart_mix";
  let nudgeVoice = false;
  let nudgeQuietStart = "22:30";
  let nudgeQuietEnd = "06:30";
  let nudgeMutedUntilMs = 0;
  let lastUserWhatsappAtMs = 0;
  let lastNudgeAtMs = 0;
  let nudgesTodayCount = 0;
  let unansweredNudges = 0;
  let pendingFollowUps: PendingCoachFollowUp[] = [];
  let lastWebhook: Record<string, unknown> | null = null;
  let recentMessages: Array<Record<string, unknown>> | undefined;
  const includeMessages = req.nextUrl.searchParams.get("includeMessages") === "1";
  const todayYmd = lagosNowInfo().ymd;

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
    if (th.nudge_mode === "gentle" || th.nudge_mode === "active") {
      nudgeMode = th.nudge_mode;
    }
    if (
      th.nudge_style === "followups_actions" ||
      th.nudge_style === "reflections_gifts"
    ) {
      nudgeStyle = th.nudge_style;
    }
    nudgeVoice = Boolean(th.nudge_voice);
    const validStart = normalizeQuietTime(th.nudge_quiet_start);
    if (validStart) nudgeQuietStart = validStart;
    const validEnd = normalizeQuietTime(th.nudge_quiet_end);
    if (validEnd) nudgeQuietEnd = validEnd;
    nudgeMutedUntilMs = Number(th.nudge_muted_until_ms || 0);
    lastUserWhatsappAtMs = Number(th.last_user_whatsapp_at_ms || 0);
    if (Array.isArray(th.messages)) {
      for (let i = th.messages.length - 1; i >= 0; i--) {
        const m = th.messages[i] as Record<string, unknown>;
        const c = String(m.content || "");
        if (
          m.role === "user" &&
          (c.startsWith("📱 [WhatsApp]") ||
            c.startsWith("🎤 [WhatsApp Voice]") ||
            c.startsWith("🖼️ [WhatsApp Photo]"))
        ) {
          const ts = Number(m.created_at_ms || 0);
          if (ts > lastUserWhatsappAtMs) lastUserWhatsappAtMs = ts;
          break;
        }
      }
    }
    lastNudgeAtMs = Number(th.last_nudge_at_ms || 0);
    nudgesTodayCount =
      String(th.nudges_today_ymd || "") === todayYmd
        ? Number(th.nudges_today_count || 0)
        : 0;
    unansweredNudges = Number(th.unanswered_nudges || 0);
    if (Array.isArray(th.pending_followups)) {
      pendingFollowUps = (th.pending_followups as PendingCoachFollowUp[])
        .filter((f) => f && f.status === "pending" && typeof f.topic === "string")
        .sort((a, b) => Number(a.due_at_ms || 0) - Number(b.due_at_ms || 0));
    }
    if (includeMessages && Array.isArray(th.messages)) {
      recentMessages = (th.messages as Array<Record<string, unknown>>).slice(-6);
    }
  } catch (err) {
    console.warn("[whatsapp/status] Firestore read skipped:", err instanceof Error ? err.message : err);
  }

  let probe = null;
  let waba = null;
  let utilityTemplate = null;
  let coachPhoneDisplay = "";
  let coachWaMeUrl = "";

  if (configured) {
    try {
      if (isAdmin) {
        const [p, w, tpl] = await Promise.all([
          probeWhatsAppNumber(),
          inspectWabaSubscription(true),
          ensureCoachUtilityTemplate(false, "4080371052176460"),
        ]);
        probe = p;
        waba = w;
        utilityTemplate = tpl;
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
    } catch (err) {
      console.warn(
        "[whatsapp/status] Meta probe skipped:",
        err instanceof Error ? err.message : err,
      );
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
            utilityTemplate,
            lastWebhook,
            webhookUrl: `${origin}/api/whatsapp/webhook`,
          }
        : {}),
      savedPhone,
      coachVoice,
      coachNickname,
      coachTier,
      whatsappVoiceMode,
      nudgeMode,
      nudgeStyle,
      nudgeVoice,
      nudgeQuietStart,
      nudgeQuietEnd,
      nudgeMutedUntilMs,
      lastUserWhatsappAtMs,
      lastNudgeAtMs,
      nudgesTodayCount,
      unansweredNudges,
      pendingFollowUps,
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
    relayToken?: string;
    whatsappPhone?: string;
    coachVoice?: string;
    coachNickname?: string;
    coachTier?: string;
    whatsappVoiceMode?: string;
    nudgeMode?: string;
    nudgeStyle?: string;
    nudgeVoice?: boolean;
    nudgeQuietStart?: string;
    nudgeQuietEnd?: string;
    clearMute?: boolean;
    dismissFollowUpId?: string;
  };
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    body = parsed as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.action === "register_phone") {
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
    try {
      const reg = await registerWhatsAppNumber(body.pin || "123456");
      return NextResponse.json(reg, { status: reg.ok ? 200 : 502 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp/status] register_phone failed:", msg);
      return NextResponse.json({ ok: false, error: msg }, { status: 502 });
    }
  }
  if (body.action === "subscribe_waba") {
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
    try {
      const sub = await inspectWabaSubscription(true, body.businessId);
      return NextResponse.json(sub, { status: sub.isSubscribed ? 200 : 502 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp/status] subscribe_waba failed:", msg);
      return NextResponse.json({ error: msg }, { status: 502 });
    }
  }
  if (body.action === "setup_template") {
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
    try {
      const tpl = await ensureCoachUtilityTemplate(
        true,
        body.businessId || "4080371052176460",
      );
      return NextResponse.json(tpl, { status: tpl.ok ? 200 : 502 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp/status] setup_template failed:", msg);
      return NextResponse.json({ ok: false, error: msg }, { status: 502 });
    }
  }
  if (body.action === "register_relay_token") {
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
    const raw = String(body.relayToken || "").trim();
    if (raw.length < 8) {
      return NextResponse.json({ error: "Invalid relay token" }, { status: 400 });
    }
    try {
      const hash = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
      await adminDb.doc("settings/desktop_sync").set(
        {
          nudge_relay_token_hash: hash,
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      return NextResponse.json({ ok: true, registered: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp/status] register_relay_token failed:", msg);
      return NextResponse.json(
        { error: `Could not register relay token: ${msg}` },
        { status: 500 },
      );
    }
  }
  if (body.action === "dedupe_thread") {
    if (!isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });
    try {
      const ref = adminDb.doc(`accountability_threads/${uid}_coach`);
      const snap = await ref.get();
      const msgs = Array.isArray(snap.data()?.messages)
        ? (snap.data()?.messages as Array<{ role?: string; content?: string; created_at_ms?: number }>)
        : [];
      const cleaned: typeof msgs = [];
      for (let i = 0; i < msgs.length; i++) {
        const cur = msgs[i];
        const curText = String(cur?.content || "").trim();
        const nextSame =
          cur?.role === "user" &&
          curText.length > 0 &&
          i + 2 < msgs.length &&
          msgs[i + 1]?.role !== "user" &&
          msgs[i + 2]?.role === "user" &&
          curText === String(msgs[i + 2]?.content || "").trim();
        if (nextSame) {
          // Skip duplicate undelivered user+coach pair
          i += 1;
          continue;
        }
        cleaned.push(cur);
      }
      await ref.set({ messages: cleaned, updated_at: FieldValue.serverTimestamp() }, { merge: true });
      return NextResponse.json({ ok: true, before: msgs.length, after: cleaned.length });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp/status] dedupe_thread failed:", msg);
      return NextResponse.json(
        { error: `Could not deduplicate thread: ${msg}` },
        { status: 500 },
      );
    }
  }
  if (body.action !== undefined) {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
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
  let savedNudgeMode: CoachNudgeMode | undefined;
  let savedNudgeStyle: CoachNudgeStyle | undefined;
  let savedNudgeVoice: boolean | undefined;

  if (body.coachVoice !== undefined) {
    if (body.coachVoice !== null && typeof body.coachVoice !== "string") {
      return NextResponse.json({ error: "Invalid coachVoice" }, { status: 400 });
    }
    savedVoice = (body.coachVoice ?? "").trim().slice(0, 40) || "Andrew";
    threadPatch.coach_voice = savedVoice;
  }
  if (body.coachNickname !== undefined) {
    if (body.coachNickname !== null && typeof body.coachNickname !== "string") {
      return NextResponse.json({ error: "Invalid coachNickname" }, { status: 400 });
    }
    savedNickname = (body.coachNickname ?? "").trim().slice(0, 40);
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
  if (body.nudgeMode !== undefined) {
    const m = String(body.nudgeMode);
    savedNudgeMode = m === "active" || m === "gentle" ? m : "off";
    threadPatch.nudge_mode = savedNudgeMode;
    // Turning nudges on clears any stale unanswered backoff so user gets fresh momentum
    if (savedNudgeMode !== "off") {
      threadPatch.unanswered_nudges = 0;
    }
  }
  if (body.nudgeStyle !== undefined) {
    const st = String(body.nudgeStyle);
    savedNudgeStyle =
      st === "followups_actions" || st === "reflections_gifts"
        ? st
        : "smart_mix";
    threadPatch.nudge_style = savedNudgeStyle;
  }
  if (body.nudgeVoice !== undefined) {
    savedNudgeVoice = Boolean(body.nudgeVoice);
    threadPatch.nudge_voice = savedNudgeVoice;
  }
  const normalizedQuietStart = normalizeQuietTime(body.nudgeQuietStart);
  if (normalizedQuietStart) {
    threadPatch.nudge_quiet_start = normalizedQuietStart;
  }
  const normalizedQuietEnd = normalizeQuietTime(body.nudgeQuietEnd);
  if (normalizedQuietEnd) {
    threadPatch.nudge_quiet_end = normalizedQuietEnd;
  }
  if (body.clearMute) {
    threadPatch.nudge_muted_until_ms = 0;
    threadPatch.unanswered_nudges = 0;
  }
  const dismissFollowUpId =
    typeof body.dismissFollowUpId === "string" ? body.dismissFollowUpId.trim() : "";

  if (body.whatsappPhone !== undefined) {
    if (body.whatsappPhone !== null && typeof body.whatsappPhone !== "string") {
      return NextResponse.json({ error: "Invalid whatsappPhone" }, { status: 400 });
    }
    savedPhone = (body.whatsappPhone ?? "").trim().slice(0, 32);
  }

  try {
    if (savedPhone !== undefined) {
      // Validate uniqueness across all linked accounts (paginated) BEFORE firing any
      // Firestore writes so 409 never partially mutates state or misses users > 200.
      const existingOwnerUid = await findUserIdByWhatsAppPhone(savedPhone, {
        excludeUid: uid,
      });
      if (existingOwnerUid) {
        return NextResponse.json(
          { error: "This WhatsApp number is already linked to another member's account." },
          { status: 409 },
        );
      }
    }

    if (dismissFollowUpId) {
      const snap = await adminDb.doc(`accountability_threads/${uid}_coach`).get();
      const cur = Array.isArray(snap.data()?.pending_followups)
        ? (snap.data()?.pending_followups as PendingCoachFollowUp[])
        : [];
      threadPatch.pending_followups = cur.map((f) =>
        f && f.id === dismissFollowUpId ? { ...f, status: "dismissed" as const } : f,
      );
    }

    const writes: Promise<unknown>[] = [
      adminDb
        .doc(`accountability_threads/${uid}_coach`)
        .set(threadPatch, { merge: true }),
    ];

    if (savedPhone !== undefined) {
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
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[whatsapp/status] POST save failed:", msg);
    return NextResponse.json(
      { error: `Could not save WhatsApp settings: ${msg}` },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    ...(savedPhone !== undefined ? { savedPhone } : {}),
    ...(savedVoice !== undefined ? { coachVoice: savedVoice } : {}),
    ...(savedNickname !== undefined ? { coachNickname: savedNickname } : {}),
    ...(savedTier !== undefined ? { coachTier: savedTier } : {}),
    ...(savedMode !== undefined ? { whatsappVoiceMode: savedMode } : {}),
    ...(savedNudgeMode !== undefined ? { nudgeMode: savedNudgeMode } : {}),
    ...(savedNudgeStyle !== undefined ? { nudgeStyle: savedNudgeStyle } : {}),
    ...(savedNudgeVoice !== undefined ? { nudgeVoice: savedNudgeVoice } : {}),
  });
}
