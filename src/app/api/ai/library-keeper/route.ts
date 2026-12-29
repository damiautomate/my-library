import { NextRequest, NextResponse } from "next/server";
import { verifyRequestUser } from "@/lib/server-auth";
import {
  getKeeperOnboardingSummary,
  runLibraryKeeperTurn,
} from "@/lib/ai/library-keeper";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 45;

/**
 * GET /api/ai/library-keeper
 * Returns live, zero-AI-cost personalized onboarding checklist & welcome state
 * strictly scoped to the authenticated user's real permissions and library.
 */
export async function GET(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  try {
    const summary = await getKeeperOnboardingSummary(caller.uid);
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[library-keeper] GET summary failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/**
 * POST /api/ai/library-keeper
 * Full-context conversational guidance from The Library Keeper (fast Claude Haiku 5.5 tier)
 * with validated clickable studio navigation links & follow-up chips.
 */
export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  let body: {
    messages?: Array<{ role?: string; content?: string }>;
    currentPath?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const cleanMessages = (Array.isArray(body.messages) ? body.messages : [])
    .map((m) => ({
      role: (m?.role === "user" ? "user" : "keeper") as "user" | "keeper",
      content: String(m?.content ?? "").trim().slice(0, 1800),
    }))
    .filter((m) => m.content.length > 0)
    .slice(-16);

  if (cleanMessages.length === 0) {
    return NextResponse.json(
      { error: "At least one message is required." },
      { status: 400 },
    );
  }

  try {
    const result = await runLibraryKeeperTurn({
      uid: caller.uid,
      messages: cleanMessages,
      currentPath: String(body.currentPath ?? "/library").slice(0, 200),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[library-keeper] POST chat failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
