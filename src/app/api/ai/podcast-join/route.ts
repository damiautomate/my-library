import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";
import type { PodcastTurn } from "@/app/api/ai/chapter-podcast/route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

function parseAiJson(raw: string): Record<string, unknown> {
  const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  const cleaned = match ? match[0] : stripped;
  return JSON.parse(cleaned) as Record<string, unknown>;
}

/**
 * NotebookLM-style LIVE Interactive Mode ("Jump In / Ask the Hosts"):
 * Mid-podcast, the listener interrupts with a question, objection, or thought.
 * The two co-hosts pause warmly, greet the listener's point, discuss it deeply in
 * 3-4 vivid back-and-forth turns, and cleanly hand back into the ongoing episode!
 */
export async function POST(req: NextRequest) {
  if (req.headers.get("x-sync-token")) {
    const verified = await verifyDesktopSyncRequest(req);
    if (verified instanceof NextResponse) return verified;
  } else {
    const caller = await verifyRequestUser(req);
    if (caller instanceof NextResponse) return caller;
  }

  let body: {
    bookTitle?: string;
    scopeLabel?: string;
    hostAName?: string;
    hostBName?: string;
    listenerQuestion?: string;
    recentTurns?: Array<{ speaker?: string; text?: string }>;
    nextTurnHint?: string;
    takeaways?: string[];
  };

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const question = String(body.listenerQuestion ?? "").trim().slice(0, 600);
  if (question.length < 2) {
    return NextResponse.json(
      { error: "Type or speak a question or thought to jump in." },
      { status: 400 },
    );
  }

  const bookTitle = String(body.bookTitle ?? "this book").trim().slice(0, 180);
  const scopeLabel = String(body.scopeLabel ?? "").trim().slice(0, 180);
  const hostAName = String(body.hostAName ?? "Andrew").trim().slice(0, 32) || "Andrew";
  const hostBName = String(body.hostBName ?? "Ava").trim().slice(0, 32) || "Ava";

  const recent = (Array.isArray(body.recentTurns) ? body.recentTurns : [])
    .slice(-5)
    .map((t) => {
      const sp = String(t?.speaker ?? "A").toUpperCase() === "B" ? hostBName : hostAName;
      return `${sp}: ${String(t?.text ?? "").trim().slice(0, 450)}`;
    })
    .filter(Boolean)
    .join("\n");

  const nextHint = String(body.nextTurnHint ?? "").trim().slice(0, 350);
  const takeaways = (Array.isArray(body.takeaways) ? body.takeaways : [])
    .map((x) => String(x ?? "").trim())
    .filter(Boolean)
    .slice(0, 4);

  const system = `You are producing a LIVE "Listener Jump-In" moment during a NotebookLM-style interactive book podcast!
A live listener just hit "Jump In" right in the middle of the show to ask a question, push back, or share a thought.

CO-HOSTS:
- Speaker "A": ${hostAName} (grounded, insightful deep-unpacker)
- Speaker "B": ${hostBName} (quick-witted, candid, warm co-host & challenger)

HOW TO HANDLE THE JUMP-IN (FOLLOW STRICTLY):
1. Turn 1: One host warmly welcomes the listener into the studio mid-thought (*"Oh, hey — jump right in, I'm so glad you stopped us there..."* or *"Wait, hold everything — that's actually the sharpest question we could possibly ask right now..."*) and engages their exact point immediately.
2. Turns 2–4: Both hosts riff interactively back and forth (3 to 4 turns total, ~180–320 words combined, mixing punchy 12–30 word reactions with grounded 45–80 word insights) to give the listener a genuinely illuminating, honest, life-applicable answer rooted in "${bookTitle}".
3. Final Turn: Naturally bridge right back into where the show was heading (if a next turn hint is provided) so playback continues seamlessly without feeling robotic!
4. STRICT TTS HYGIENE: Natural spoken contractions, dashes, and cadence — ZERO brackets ([laughs]), ZERO asterisks, ZERO emojis, ZERO speaker labels inside "text", ZERO hollow AI filler ("That's a great question!").

Respond ONLY with strict JSON:
{
  "turns": [
    { "speaker": "B", "text": "..." },
    { "speaker": "A", "text": "..." },
    { "speaker": "B", "text": "..." }
  ]
}`;

  const user = [
    `Book: "${bookTitle}"${scopeLabel ? ` (${scopeLabel})` : ""}`,
    takeaways.length ? `Episode Key Ideas:\n- ${takeaways.join("\n- ")}` : "",
    recent ? `WHAT THE HOSTS WERE JUST SAYING:\n${recent}` : "",
    `\nLISTENER JUST JUMPED IN AND SAID:\n"${question}"`,
    nextHint ? `\nNEXT LINE COMING UP IN THE SHOW (bridge smoothly back toward this if natural):\n"${nextHint}"` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const raw = await complete({
      system,
      user,
      maxTokens: 900,
      tier: "fast",
      jsonMode: true,
      temperature: 0.88,
      feature: "podcast-join",
    });
    const parsed = parseAiJson(raw);
    const rawTurns = Array.isArray(parsed.turns) ? parsed.turns : [];
    const turns: PodcastTurn[] = [];
    for (let i = 0; i < rawTurns.length; i++) {
      const item = rawTurns[i] as { speaker?: string; text?: string };
      const txt = String(item?.text ?? "")
        .replace(/\*+/g, "")
        .replace(/\[[^\]]{1,40}\]/g, "")
        .replace(/^(?:Host\s*[AB]|Speaker\s*[AB]|[A-Z][a-z]+):\s*/i, "")
        .replace(/\s+/g, " ")
        .trim();
      if (txt.length < 6) continue;
      const sp: "A" | "B" =
        String(item?.speaker ?? "").trim().toUpperCase() === "B" ? "B" : "A";
      turns.push({
        speaker: sp,
        text: txt,
        highlight: i === 1,
        kind: "live_reply",
        ...(i === 0 ? { listenerPrompt: question } : {}),
      });
    }

    if (turns.length === 0) {
      throw new Error("Hosts could not formulate a live reply");
    }

    return NextResponse.json({ ok: true, turns });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[podcast-join] failed:", msg);
    return NextResponse.json(
      { error: `Could not connect live to the hosts (${msg.slice(0, 120)})` },
      { status: 502 },
    );
  }
}
