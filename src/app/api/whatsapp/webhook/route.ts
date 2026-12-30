import * as crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import {
  applyCoachActionsAndPersist,
  cleanCoachForSpeech,
  findUserByWhatsAppPhone,
  generateCapableCoachReply,
  loadFullCoachContext,
  transcribeIncomingAudio,
} from "@/lib/ai/coach-brain";
import type { PendingCoachFollowUp } from "@/lib/types";
import type { AiImageInput } from "@/lib/ai/provider";
import { synthesizeWithFallback } from "@/lib/studio-tts-server";
import {
  downloadWhatsAppMedia,
  getWhatsAppConfig,
  markWhatsAppMessageRead,
  sendWhatsAppAudio,
  sendWhatsAppText,
  verifyMetaSignature,
} from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// In-memory + cross-instance Firestore deduplication so Meta webhook retries
// hitting cold Vercel serverless instances never generate duplicate AI replies.
const SEEN_MSG_IDS = new Map<string, number>();

function markSeenLocal(id: string): boolean {
  const now = Date.now();
  for (const [k, ts] of SEEN_MSG_IDS) {
    if (now - ts > 10 * 60 * 1000) SEEN_MSG_IDS.delete(k);
  }
  if (SEEN_MSG_IDS.has(id)) return false;
  SEEN_MSG_IDS.set(id, now);
  return true;
}

async function claimMessageIdOnce(id: string): Promise<boolean> {
  if (!id) return true;
  if (!markSeenLocal(id)) return false;
  try {
    const ref = adminDb.doc("settings/whatsapp_debug");
    return await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? (snap.data() ?? {}) : {};
      const recent = Array.isArray(data.recent_msg_ids)
        ? (data.recent_msg_ids as unknown[]).filter((x): x is string => typeof x === "string")
        : [];
      if (recent.includes(id)) return false;
      const next = [...recent, id].slice(-50);
      tx.set(ref, { recent_msg_ids: next }, { merge: true });
      return true;
    });
  } catch {
    // Never drop a real message if Firestore quota/transaction transiently fails
    return true;
  }
}

async function recordWebhookDebug(patch: Record<string, unknown>): Promise<void> {
  try {
    await adminDb.doc("settings/whatsapp_debug").set(
      {
        ...patch,
        updatedAtIso: new Date().toISOString(),
      },
      { merge: true },
    );
  } catch {}
}

function safeTokenEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** Meta WhatsApp Cloud API Webhook Verification (GET). */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token") ?? "";
  const challenge = req.nextUrl.searchParams.get("hub.challenge");
  const { verifyToken } = getWhatsAppConfig();

  if (mode === "subscribe" && verifyToken && safeTokenEqual(token, verifyToken) && challenge) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return NextResponse.json(
    { error: "Webhook verification failed" },
    { status: 403 },
  );
}

interface MetaIncomingMessage {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  image?: { id?: string; mime_type?: string; caption?: string };
  sticker?: { id?: string; mime_type?: string };
  document?: { id?: string; mime_type?: string; filename?: string; caption?: string };
  button?: { text?: string };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
}

/** Incoming WhatsApp Messages, Photos & Voice Notes (POST). */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const sig = req.headers.get("x-hub-signature-256");
  if (!verifyMetaSignature(rawBody, sig)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: {
    entry?: Array<{
      changes?: Array<{
        value?: {
          messages?: MetaIncomingMessage[];
        };
      }>;
    }>;
  };
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    payload = parsed as typeof payload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const messages: MetaIncomingMessage[] = [];
  for (const entry of payload.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      for (const m of ch.value?.messages ?? []) {
        messages.push(m);
      }
    }
  }

  // Acknowledge status updates (read/delivered receipts) immediately with 200 OK
  if (messages.length === 0) {
    const firstField = payload.entry?.[0]?.changes?.[0] as
      | { field?: string; value?: { statuses?: Array<{ status?: string; errors?: unknown[] }> } }
      | undefined;
    const st = firstField?.value?.statuses?.[0];
    await recordWebhookDebug({
      lastEventAtIso: new Date().toISOString(),
      lastEventKind: st ? `status:${st.status || "unknown"}` : `field:${firstField?.field || "empty"}`,
      ...(st?.errors ? { lastStatusError: JSON.stringify(st.errors).slice(0, 300) } : {}),
    });
    return NextResponse.json({ ok: true, ignored: true });
  }

  for (const msg of messages) {
    const msgId = String(msg.id || "");
    const sender = String(msg.from || "").trim();
    if (!sender || (msgId && !(await claimMessageIdOnce(msgId)))) continue;

    if (msgId) void markWhatsAppMessageRead(msgId);

    let uid: string | null = null;
    try {
      uid = await findUserByWhatsAppPhone(sender);
    } catch (lookupErr) {
      const errMsg = lookupErr instanceof Error ? lookupErr.message : String(lookupErr);
      console.error("[whatsapp/webhook] user phone lookup failed:", errMsg);
      await recordWebhookDebug({
        lastEventAtIso: new Date().toISOString(),
        lastEventKind: `message:${msg.type || "unknown"}`,
        lastFromLast4: sender.slice(-4),
        lastLookupError: errMsg.slice(0, 300),
      });
      await sendWhatsAppText(
        sender,
        "I hit a brief hiccup looking up your library profile just now — give me a moment and try sending that again!",
      );
      continue;
    }
    console.log("[whatsapp/webhook] incoming", {
      fromLast4: sender.slice(-4),
      type: msg.type,
      uidFound: Boolean(uid),
    });
    await recordWebhookDebug({
      lastEventAtIso: new Date().toISOString(),
      lastEventKind: `message:${msg.type || "unknown"}`,
      lastFromLast4: sender.slice(-4),
      lastUidFound: Boolean(uid),
    });
    if (!uid) {
      await sendWhatsAppText(
        sender,
        "Hi! Please save this WhatsApp phone number inside My Library Studio → Coach → Connect WhatsApp AI so I can link to your books, highlights, and reading plan.",
      );
      continue;
    }

    // Track Meta's 24-hour customer-service window & immediately clear unanswered nudge backoff!
    const inboundNowMs = Date.now();
    await adminDb
      .doc(`accountability_threads/${uid}_coach`)
      .set(
        {
          user_id: uid,
          last_user_whatsapp_at_ms: inboundNowMs,
          unanswered_nudges: 0,
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      )
      .catch(() => {});

    let incomingText = "";
    let isVoiceInput = false;
    let isImageInput = false;
    let isQuickReplyButton = false;
    const images: AiImageInput[] = [];

    if (msg.type === "text" && msg.text?.body) {
      incomingText = msg.text.body.trim();
    } else if (msg.type === "audio" && msg.audio?.id) {
      isVoiceInput = true;
      let audioErr: string | null = null;
      const media = await downloadWhatsAppMedia(msg.audio.id);
      if (media) {
        const tr = await transcribeIncomingAudio(
          media.buffer,
          media.mimeType,
        );
        if (tr.text) {
          incomingText = tr.text;
        } else {
          audioErr = tr.error;
        }
      } else {
        audioErr = "Meta media download returned empty";
      }
      if (!incomingText) {
        await recordWebhookDebug({
          lastReplyAtIso: new Date().toISOString(),
          lastAudioError: audioErr || "Transcription failed",
        });
        const needsBalance = Boolean(audioErr && /0\.50|402|credits/i.test(audioErr));
        await sendWhatsAppText(
          sender,
          needsBalance
            ? "I received your voice note, but voice transcription is temporarily paused while AI credits are being topped up. Please type your message for now and I'll reply right away!"
            : "I received your voice note, but hit a quick glitch transcribing the audio just now — mind sending it again or typing a quick line?",
        );
        continue;
      }
    } else if (msg.type === "image" && msg.image?.id) {
      isImageInput = true;
      const media = await downloadWhatsAppMedia(msg.image.id);
      if (!media || media.buffer.length === 0) {
        await sendWhatsAppText(
          sender,
          "I saw you sent a picture, but Meta didn't let me download the image just now — try sending it again!",
        );
        continue;
      }
      if (media.buffer.length > 8 * 1024 * 1024) {
        await sendWhatsAppText(
          sender,
          "That image is a bit large (>8 MB) — try sending it as a regular WhatsApp photo instead of HD/file and I'll read it right away!",
        );
        continue;
      }
      const cleanMime = (media.mimeType || msg.image.mime_type || "image/jpeg").split(";")[0].trim();
      images.push({
        mimeType: cleanMime.startsWith("image/") ? cleanMime : "image/jpeg",
        base64: media.buffer.toString("base64"),
      });
      const caption = (msg.image.caption || "").trim();
      incomingText = caption
        ? `[Sent a photo with caption]: ${caption}`
        : "[Sent a photo/screenshot with no caption — look closely at every detail and text in the image and respond thoughtfully as their Coach!]";
    } else if (
      msg.type === "document" &&
      msg.document?.id &&
      String(msg.document.mime_type || "").startsWith("image/")
    ) {
      isImageInput = true;
      const media = await downloadWhatsAppMedia(msg.document.id);
      if (media && media.buffer.length > 0 && media.buffer.length <= 8 * 1024 * 1024) {
        const cleanMime = (media.mimeType || msg.document.mime_type || "image/jpeg").split(";")[0].trim();
        images.push({ mimeType: cleanMime, base64: media.buffer.toString("base64") });
        const caption = (msg.document.caption || msg.document.filename || "").trim();
        incomingText = caption
          ? `[Sent an image file "${caption}"]`
          : "[Sent an image file — examine everything in it and respond thoughtfully!]";
      } else {
        await sendWhatsAppText(
          sender,
          "I couldn't open that image file — try sending it as a standard WhatsApp photo!",
        );
        continue;
      }
    } else if (msg.type === "button" && msg.button?.text) {
      isQuickReplyButton = true;
      incomingText = msg.button.text.trim();
    } else if (msg.type === "interactive") {
      isQuickReplyButton = true;
      incomingText = (
        msg.interactive?.button_reply?.title ||
        msg.interactive?.list_reply?.title ||
        ""
      ).trim();
    } else {
      await sendWhatsAppText(
        sender,
        "I can read your text messages, look at photos/screenshots/book pages, and listen to your WhatsApp voice notes! Send me anything you want us to work through.",
      );
      continue;
    }

    if (!incomingText) continue;

    // Handle Quick-Reply buttons from our Utility Template ("Yes, let's talk" / "Later today")
    if (isQuickReplyButton) {
      const btnLow = incomingText.toLowerCase();
      if (btnLow.includes("later today") || btnLow.includes("later")) {
        await adminDb
          .doc(`accountability_threads/${uid}_coach`)
          .set(
            {
              user_id: uid,
              nudge_muted_until_ms: Date.now() + 6 * 3_600_000,
              pending_nudge_draft: null,
              updated_at: FieldValue.serverTimestamp(),
            },
            { merge: true },
          )
          .catch(() => {});
        const laterRes = await sendWhatsAppText(
          sender,
          "No rush at all — I'll check back in with you later. Stay focused on what's in front of you!",
        );
        await recordWebhookDebug({
          lastReplyAtIso: new Date().toISOString(),
          lastIncomingPreview: `🔘 [Quick Reply] ${incomingText}`,
          lastSendOk: laterRes.ok,
          lastSendError: laterRes.error ?? null,
        });
        continue;
      }

      if (btnLow.includes("yes") || btnLow.includes("talk") || btnLow.includes("check in")) {
        const threadRef = adminDb.doc(`accountability_threads/${uid}_coach`);
        const thSnap = await threadRef.get().catch(() => null);
        const thData = (thSnap?.data() ?? {}) as Record<string, unknown>;
        const draft = (thData.pending_nudge_draft ?? null) as {
          message?: string;
          signal_kind?: string;
          signal_summary?: string;
          followup_id?: string | null;
          created_at_ms?: number;
        } | null;

        if (
          draft?.message &&
          Date.now() - Number(draft.created_at_ms || 0) < 48 * 3_600_000
        ) {
          const sendRes = await sendWhatsAppText(sender, draft.message);
          const existingMsgs = Array.isArray(thData.messages)
            ? (thData.messages as Array<{ role: "user" | "coach"; content: string; created_at_ms: number }>)
            : [];
          const rawFups = Array.isArray(thData.pending_followups)
            ? (thData.pending_followups as PendingCoachFollowUp[])
            : [];
          const nextFups = draft.followup_id
            ? rawFups.map((f) =>
                f.id === draft.followup_id ? { ...f, status: "sent" as const } : f,
              )
            : rawFups;

          await threadRef.set(
            {
              user_id: uid,
              messages: [
                ...existingMsgs,
                { role: "coach" as const, content: draft.message, created_at_ms: Date.now() },
              ].slice(-80),
              pending_followups: nextFups,
              pending_nudge_draft: null,
              updated_at: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );

          if (thData.nudge_voice || thData.whatsapp_voice_mode === "always") {
            try {
              const spoken = cleanCoachForSpeech(draft.message);
              const synth = await Promise.race([
                synthesizeWithFallback({
                  text: spoken,
                  voice: String(thData.coach_voice || "Andrew"),
                  speed: 1.0,
                  fastFailover: true,
                }),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error("Voice synth timeout")), 18_000),
                ),
              ]);
              await sendWhatsAppAudio(sender, synth.mp3, "coach-nudge.mp3");
            } catch {}
          }

          await recordWebhookDebug({
            lastReplyAtIso: new Date().toISOString(),
            lastIncomingPreview: `🔘 [Quick Reply] ${incomingText} -> delivered prepared nudge`,
            lastSendOk: sendRes.ok,
            lastSendError: sendRes.error ?? null,
          });
          continue;
        }

        // No fresh prepared draft -> let Coach give a fresh, sharp live check-in!
        incomingText =
          "I'm ready to talk — give me a sharp, concrete check-in on what matters most in my reading and Action Board right now.";
      }
    }

    try {
      const ctx = await loadFullCoachContext(uid);
      const structured = await generateCapableCoachReply({
        ctx,
        incomingText,
        channel: isVoiceInput
          ? "whatsapp_voice"
          : isImageInput
            ? "whatsapp_image"
            : "whatsapp",
        images: images.length > 0 ? images : undefined,
      });

      const userLogLabel = isVoiceInput
        ? `🎤 [WhatsApp Voice] ${incomingText}`
        : isImageInput
          ? `🖼️ [WhatsApp Photo] ${msg.image?.caption?.trim() || msg.document?.caption?.trim() || "(photo)"}`
          : `📱 [WhatsApp] ${incomingText}`;

      const { finalReplyText } = await applyCoachActionsAndPersist({
        ctx,
        userText: userLogLabel,
        structured,
        sourceChannel: "whatsapp",
        persistThread: true,
      });

      // Wake the Render 60-second heartbeat companion immediately whenever a check-in is scheduled!
      if (structured.scheduleFollowUp) {
        const renderUrl = (
          process.env.RENDER_HEARTBEAT_URL ||
          "https://chapter-reader-studio.onrender.com"
        ).replace(/\/+$/, "");
        void fetch(`${renderUrl}/health`, { cache: "no-store" }).catch(() => {});
      }

      // 1. Send the text reply IMMEDIATELY so a slow/hanging TTS socket can NEVER block or drop your reply!
      const sendRes = await sendWhatsAppText(sender, finalReplyText);
      if (!sendRes.ok) {
        console.error("[whatsapp/webhook] sendWhatsAppText failed:", sendRes.error);
      }

      const shouldSendVoice =
        ctx.whatsappVoiceMode !== "text_only" &&
        (ctx.whatsappVoiceMode === "always" || isVoiceInput || structured.wantsVoiceReply);

      // 2. Record text reply immediately before attempting optional voice-note TTS
      await recordWebhookDebug({
        lastReplyAtIso: new Date().toISOString(),
        lastIncomingPreview: userLogLabel.slice(0, 100),
        lastSendOk: sendRes.ok,
        lastSendError: sendRes.error ?? null,
        lastVoiceOk: shouldSendVoice ? null : null,
        lastVoiceError: null,
        lastAiError: null,
      });

      let voiceOk: boolean | null = null;
      let voiceError: string | null = null;
      if (shouldSendVoice) {
        try {
          const spoken = cleanCoachForSpeech(structured.reply);
          const synth = await Promise.race([
            synthesizeWithFallback({
              text: spoken,
              voice: ctx.coachVoice || "Andrew",
              speed: 1.0,
              fastFailover: true,
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("Voice synthesis timed out after 18s")), 18_000),
            ),
          ]);
          const aRes = await sendWhatsAppAudio(sender, synth.mp3, "coach-reply.mp3");
          voiceOk = aRes.ok;
          voiceError = aRes.error ?? null;
          if (!aRes.ok) {
            console.error("[whatsapp/webhook] sendWhatsAppAudio failed:", aRes.error);
          }
        } catch (ttsErr) {
          voiceOk = false;
          voiceError = ttsErr instanceof Error ? ttsErr.message : String(ttsErr);
          console.warn("[whatsapp/webhook] voice note synth/send failed:", voiceError);
        }
        await recordWebhookDebug({
          lastVoiceOk: voiceOk,
          lastVoiceError: voiceError,
        });
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp/webhook] failed:", errMsg);
      const isOutOfCredits = /402|insufficient credits|credit balance|quota|more credits/i.test(
        errMsg,
      );
      const fbRes = await sendWhatsAppText(
        sender,
        isOutOfCredits
          ? "I got your message, but your *OpenRouter AI credits just ran out ($0.00 remaining)*.\n\nTop up at https://openrouter.ai/credits (or switch to a free model) and I'll be right back!"
          : "I hit a brief hiccup reaching my AI brain — give me a second and try sending that again!",
      );
      await recordWebhookDebug({
        lastReplyAtIso: new Date().toISOString(),
        lastAiError: errMsg.slice(0, 300),
        lastSendOk: fbRes.ok,
        lastSendError: fbRes.error ?? null,
      });
    }
  }

  return NextResponse.json({ ok: true });
}
