import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import {
  runPrescriberTurn,
  type CatalogSummaryItem,
  type PrescriberTurnInput,
} from "@/lib/ai/prescriber";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  let body: {
    mode?: "prescriber" | "keeper";
    messages?: Array<{ role: "user" | "prescriber"; content: string }>;
    catalog?: CatalogSummaryItem[];
    userContext?: PrescriberTurnInput["userContext"];
    forcePrescribe?: boolean;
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

  try {
    // Enrich with the reader's actual written Book Reflections & Drafts so Prescriber knows what they're wrestling with!
    let recentReflections: string[] = [];
    try {
      const pSnap = await adminDb
        .collection("reading_progress")
        .where("user_id", "==", caller.uid)
        .limit(120)
        .get();
      const catMap = new Map(
        (Array.isArray(body.catalog) ? body.catalog : []).map((b) => [b.id, b.title]),
      );
      const rows: Array<{ ts: number; line: string }> = [];
      for (const d of pSnap.docs) {
        const pd = d.data() ?? {};
        const cr = (pd.completion_reflection ?? null) as Record<string, unknown> | null;
        if (!cr) continue;
        const lessons = String(cr.lessons_learned || "").trim();
        const thesis = String(cr.core_thesis || "").trim();
        const actions = String(cr.action_commitments || "").trim();
        if (!lessons && !thesis && !actions) continue;
        const title = catMap.get(String(pd.book_id || "")) || String(pd.book_id || "Book");
        const ts = Math.max(Number(cr.draft_updated_at || 0), Number(cr.completed_at || 0));
        const tag = cr.completed_at ? "Mastered" : "Draft";
        rows.push({
          ts,
          line: `"${title}" [${tag}]: ${(lessons || thesis).slice(0, 1800)}${actions ? ` | Commitments: ${actions.slice(0, 600)}` : ""}`,
        });
      }
      recentReflections = rows
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 5)
        .map((r) => r.line);
    } catch {}

    const out = await runPrescriberTurn({
      mode: body.mode === "keeper" ? "keeper" : "prescriber",
      messages: messages.slice(-24),
      catalog: Array.isArray(body.catalog) ? body.catalog : [],
      userContext: {
        ...(body.userContext ?? {}),
        ...(recentReflections.length ? { recentReflections } : {}),
      },
      forcePrescribe: Boolean(body.forcePrescribe),
    });
    return NextResponse.json(out);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[prescriber] turn failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
