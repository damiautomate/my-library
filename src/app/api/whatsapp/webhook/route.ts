import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import {
  applyCoachActionsAndPersist,
  cleanCoachForSpeech,
  findUserByWhatsAppPhone,
  generateCapableCoachReply,
  loadFullCoachContext,
  transcribeIncomingAudio,
} from "@/lib/ai/coach-brain";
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

// In-memory deduplication so Meta webhook retries never generate duplicate replies
const SEEN_MSG_IDS = new Map<string, number>();

function markSeen(id: string): boolean {
  const now = Date.now();
  for (const [k, ts] of SEEN_MSG_IDS) {
    if (now - ts > 10 * 60 * 1000) SEEN_MSG_IDS.delete(k);
  }
  if (SEEN_MSG_IDS.has(id)) return false;
  SEEN_MSG_IDS.set(id, now);
  return true;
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

/** Meta WhatsApp Cloud API Webhook Verification (GET). */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");
  const { verifyToken } = getWhatsAppConfig();

  if (mode === "subscribe" && verifyToken && token === verifyToken && challenge) {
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
    payload = JSON.parse(rawBody) as typeof payload;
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
    if (!sender || (msgId && !markSeen(msgId))) continue;

    if (msgId) void markWhatsAppMessageRead(msgId);

    const uid = await findUserByWhatsAppPhone(sender);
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

    let incomingText = "";
    let isVoiceInput = false;
    let isImageInput = false;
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
            ? "I received your voice note, Damilare, but *OpenRouter requires at least $0.50 in credits* before it allows audio transcription (your balance is currently below $0.50).\n\nTop up OpenRouter (or add a free `GROQ_API_KEY` in Vercel) and voice notes will work cleanly right away!"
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
      incomingText = msg.button.text.trim();
    } else if (msg.type === "interactive") {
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
