import { NextRequest, NextResponse } from "next/server";
import {
  applyCoachActionsAndPersist,
  generateCapableCoachReply,
  loadFullCoachContext,
} from "@/lib/ai/coach-brain";
import type { AiImageInput } from "@/lib/ai/provider";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  let body: {
    messages?: Array<{ role: "user" | "coach"; content: string }>;
    voiceMode?: boolean;
    images?: Array<{ mimeType?: string; base64?: string }>;
    context?: {
      displayName?: string;
      activeCommitment?: string;
      checkInTime?: string;
      todaySlots?: string[];
      activeSprints?: string[];
      recentCheckouts?: string[];
      openActionsCount?: number;
      currentlyReading?: string[];
      currentStreak?: number;
    };
  };

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  const images: AiImageInput[] = (Array.isArray(body.images) ? body.images : [])
    .slice(0, 3)
    .map((img) => ({
      mimeType: String(img?.mimeType || "image/jpeg").split(";")[0].trim(),
      base64: String(img?.base64 || "").replace(/^data:[^;]+;base64,/, "").trim(),
    }))
    .filter((img) => img.mimeType.startsWith("image/") && img.base64.length > 32 && img.base64.length < 9_000_000);

  if (messages.length === 0 && images.length === 0) {
    return NextResponse.json(
      { error: "At least one message or image is required" },
      { status: 400 },
    );
  }

  const lastUserMsg =
    [...messages].reverse().find((m) => m.role === "user")?.content?.trim() ||
    (images.length > 0 ? "[Attached an image for you to look at]" : "");

  try {
    const serverCtx = await loadFullCoachContext(caller.uid);
    const clientCtx = body.context ?? {};

    const mergedCtx = {
      ...serverCtx,
      activeCommitment: clientCtx.activeCommitment || serverCtx.activeCommitment,
      checkInTime: clientCtx.checkInTime || serverCtx.checkInTime,
      messages: messages.slice(0, -1).map((m, idx) => ({
        role: m.role,
        content: m.content,
        created_at_ms: Date.now() - (messages.length - idx) * 1000,
      })),
    };

    const structured = await generateCapableCoachReply({
      ctx: mergedCtx,
      incomingText: lastUserMsg,
      channel: body.voiceMode ? "whatsapp_voice" : "web",
      images: images.length > 0 ? images : undefined,
    });

    // Execute autonomous Coach actions (add/check-off Action Board, log reading session, save quote)
    // Client saves thread messages right after, so persistThread=false avoids double-writing thread.
    const { finalReplyText, confirmations } = await applyCoachActionsAndPersist({
      ctx: mergedCtx,
      userText: lastUserMsg,
      structured,
      sourceChannel: "web",
      persistThread: false,
    });

    return NextResponse.json({
      reply: finalReplyText,
      newActionItem: structured.newActionItem?.body ?? null,
      confirmations,
      coachVoice: mergedCtx.coachVoice || "Andrew",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[accountability] failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
