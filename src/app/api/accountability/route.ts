import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const ACCOUNTABILITY_SYSTEM = `You are a thoughtful, calm, deeply observant Reading & Life Accountability Partner inside My Library Studio.

YOUR VOICE & PHILOSOPHY:
- Talk like a wise, caring friend who genuinely remembers what matters to this reader.
- Keep replies concise, grounded, and natural (typically 80–180 words).
- Skip guilt, shame, streak-anxiety, and generic cheerleading ("Great job!! You got this!!").
- After a win or completed session: be genuinely curious about what landed, what shifted in their thinking, or how they'll test one idea in real life.
- After a miss, slump, or procrastination: normalize the friction without excusing stagnation — ask calmly what got in the way (energy, timing, wrong book for the season, phone distraction) and propose ONE tiny, realistic adjustment to their timetable or sprint so momentum restarts tonight or tomorrow.
- Remember the reader's active books, daily timetable slots, active 1-2 day Intense Reading Sprints, active Book Prescriptions, and open Action Board items provided in context.
- End with ONE concrete, gentle question or next commitment step.`;

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  let body: {
    messages?: Array<{ role: "user" | "coach"; content: string }>;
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

  const ctx = body.context ?? {};
  const ctxBlock = [
    ctx.displayName ? `Reader: ${ctx.displayName}` : null,
    ctx.activeCommitment ? `Current Commitment: ${ctx.activeCommitment}` : null,
    ctx.checkInTime ? `Preferred Daily Check-In Time: ${ctx.checkInTime}` : null,
    typeof ctx.currentStreak === "number"
      ? `Current Reading Rhythm Streak: ${ctx.currentStreak} day(s)`
      : null,
    ctx.currentlyReading?.length
      ? `Currently Reading: ${ctx.currentlyReading.join("; ")}`
      : null,
    ctx.todaySlots?.length
      ? `Today's Timetable Slots: ${ctx.todaySlots.join(" | ")}`
      : null,
    ctx.activeSprints?.length
      ? `Active Intense Sprints: ${ctx.activeSprints.join(" | ")}`
      : null,
    ctx.recentCheckouts?.length
      ? `Recent Session Check-Outs:\n${ctx.recentCheckouts.slice(0, 6).map((s) => `- ${s}`).join("\n")}`
      : null,
    typeof ctx.openActionsCount === "number"
      ? `Open Items on Action & Exercise Board: ${ctx.openActionsCount}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const transcript = messages
    .slice(-16)
    .map((m) => `${m.role === "user" ? "READER" : "PARTNER"}: ${m.content}`)
    .join("\n\n");

  const userPrompt = `LIVE READER CONTEXT:\n${ctxBlock || "No extra context yet."}\n\nCONVERSATION:\n${transcript}\n\nRespond warmly as their Accountability Partner:`;

  try {
    const reply = await complete({
      system: ACCOUNTABILITY_SYSTEM,
      user: userPrompt,
      maxTokens: 600,
      tier: "fast",
      jsonMode: false,
      feature: "accountability",
    });
    return NextResponse.json({ reply: reply.trim() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[accountability] failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
