import { NextRequest, NextResponse } from "next/server";
import {
  cleanCoachForSpeech,
  findUserByWhatsAppPhone,
  generateCapableCoachReply,
  loadFullCoachContext,
  persistCoachExchange,
  transcribeIncomingAudio,
} from "@/lib/ai/coach-brain";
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
  button?: { text?: string };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
}

/** Incoming WhatsApp Messages & Voice Notes (POST). */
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
    return NextResponse.json({ ok: true, ignored: true });
  }

  for (const msg of messages) {
    const msgId = String(msg.id || "");
    const sender = String(msg.from || "").trim();
    if (!sender || (msgId && !markSeen(msgId))) continue;

    // Fire read receipt immediately so user sees blue ticks
    if (msgId) void markWhatsAppMessageRead(msgId);

    const uid = await findUserByWhatsAppPhone(sender);
    console.log("[whatsapp/webhook] incoming", {
      fromLast4: sender.slice(-4),
      type: msg.type,
      uidFound: Boolean(uid),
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

    if (msg.type === "text" && msg.text?.body) {
      incomingText = msg.text.body.trim();
    } else if (msg.type === "audio" && msg.audio?.id) {
      isVoiceInput = true;
      const media = await downloadWhatsAppMedia(msg.audio.id);
      if (media) {
        const transcript = await transcribeIncomingAudio(
          media.buffer,
          media.mimeType,
        );
        if (transcript) {
          incomingText = transcript;
        }
      }
      if (!incomingText) {
        await sendWhatsAppText(
          sender,
          "I received your voice note, but couldn't clearly make out the audio just now — mind sending it again or typing a quick line?",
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
        "I can chat with you via text or listen to your WhatsApp voice notes! Tell me what you're reading or how today's rhythm went.",
      );
      continue;
    }

    if (!incomingText) continue;

    try {
      const ctx = await loadFullCoachContext(uid);
      const { reply, newActionItem, wantsVoiceReply } =
        await generateCapableCoachReply({
          ctx,
          incomingText,
          channel: isVoiceInput ? "whatsapp_voice" : "whatsapp",
          tier: "smart",
        });

      const finalText = newActionItem
        ? `${reply}\n\n✅ Added to your Action Board: "${newActionItem}"`
        : reply;

      const shouldSendVoice =
        ctx.whatsappVoiceMode !== "text_only" &&
        (ctx.whatsappVoiceMode === "always" || isVoiceInput || wantsVoiceReply);

      // Send voice note reply + crisp text copy (so user can both listen AND scan!)
      if (shouldSendVoice) {
        try {
          const spoken = cleanCoachForSpeech(reply);
          const synth = await synthesizeWithFallback({
            text: spoken,
            voice: ctx.coachVoice || "Andrew",
            speed: 1.0,
          });
          await sendWhatsAppAudio(sender, synth.mp3, "coach-reply.mp3");
        } catch (ttsErr) {
          console.warn(
            "[whatsapp/webhook] voice note synth/send failed, sending text:",
            ttsErr instanceof Error ? ttsErr.message : ttsErr,
          );
        }
      }

      await sendWhatsAppText(sender, finalText);

      // Sync live into Firestore so /library/coach Web shows the exact same conversation!
      await persistCoachExchange({
        uid,
        prevMessages: ctx.messages,
        userText: isVoiceInput ? `🎤 [WhatsApp Voice] ${incomingText}` : `📱 [WhatsApp] ${incomingText}`,
        coachReply: finalText,
        newActionItem,
      });
    } catch (err) {
      console.error(
        "[whatsapp/webhook] failed:",
        err instanceof Error ? err.message : err,
      );
      await sendWhatsAppText(
        sender,
        "I hit a brief studio hiccup reaching my AI brain — give me a second and try sending that again!",
      );
    }
  }

  return NextResponse.json({ ok: true });
}
