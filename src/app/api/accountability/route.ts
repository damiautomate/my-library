import { NextRequest, NextResponse } from "next/server";
import {
  generateCapableCoachReply,
  loadFullCoachContext,
} from "@/lib/ai/coach-brain";
import { adminDb } from "@/lib/firebase/admin";
import { verifyRequestUser } from "@/lib/server-auth";
import { FieldValue } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  let body: {
    messages?: Array<{ role: "user" | "coach"; content: string }>;
    voiceMode?: boolean;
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
  if (messages.length === 0) {
    return NextResponse.json(
      { error: "At least one message is required" },
      { status: 400 },
    );
  }

  const lastUserMsg =
    [...messages].reverse().find((m) => m.role === "user")?.content?.trim() ||
    messages[messages.length - 1]?.content?.trim() ||
    "";

  try {
    // Load rich live Firestore context (recent highlights, books, open actions, schedule)
    const serverCtx = await loadFullCoachContext(caller.uid);
    const clientCtx = body.context ?? {};

    const mergedCtx = {
      ...serverCtx,
      displayName: clientCtx.displayName || serverCtx.displayName,
      activeCommitment: clientCtx.activeCommitment || serverCtx.activeCommitment,
      checkInTime: clientCtx.checkInTime || serverCtx.checkInTime,
      todaySlots: clientCtx.todaySlots?.length ? clientCtx.todaySlots : serverCtx.todaySlots,
      activeSprints: clientCtx.activeSprints?.length ? clientCtx.activeSprints : serverCtx.activeSprints,
      recentCheckouts: clientCtx.recentCheckouts?.length ? clientCtx.recentCheckouts : serverCtx.recentCheckouts,
      currentlyReading: clientCtx.currentlyReading?.length ? clientCtx.currentlyReading : serverCtx.currentlyReading,
      currentStreak:
        typeof clientCtx.currentStreak === "number"
          ? clientCtx.currentStreak
          : serverCtx.currentStreak,
      openActionsCount:
        typeof clientCtx.openActionsCount === "number"
          ? clientCtx.openActionsCount
          : serverCtx.openActionsCount,
      messages: messages.slice(0, -1).map((m, idx) => ({
        role: m.role,
        content: m.content,
        created_at_ms: Date.now() - (messages.length - idx) * 1000,
      })),
    };

    const { reply, newActionItem } = await generateCapableCoachReply({
      ctx: mergedCtx,
      incomingText: lastUserMsg,
      channel: body.voiceMode ? "whatsapp_voice" : "web",
      tier: "smart",
    });

    // If user asked Coach to capture an Action Item, save it directly to their Action Board!
    if (newActionItem) {
      try {
        await adminDb.collection("book_notes").add({
          user_id: caller.uid,
          book_id: "general",
          user_book: `${caller.uid}_general`,
          type: "action",
          body: newActionItem,
          done: false,
          starred: false,
          order: Date.now(),
          anchor: { source: "coach", page: null, chapter_title: null },
          created_at: FieldValue.serverTimestamp(),
          updated_at: FieldValue.serverTimestamp(),
        });
      } catch {}
    }

    const finalReply = newActionItem
      ? `${reply}\n\n✅ Added to your Action Board: "${newActionItem}"`
      : reply;

    return NextResponse.json({
      reply: finalReply,
      newActionItem,
      coachVoice: mergedCtx.coachVoice || "Andrew",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[accountability] failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
