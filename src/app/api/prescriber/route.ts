import { NextRequest, NextResponse } from "next/server";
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
    const out = await runPrescriberTurn({
      mode: body.mode === "keeper" ? "keeper" : "prescriber",
      messages: messages.slice(-24),
      catalog: Array.isArray(body.catalog) ? body.catalog : [],
      userContext: body.userContext,
      forcePrescribe: Boolean(body.forcePrescribe),
    });
    return NextResponse.json(out);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[prescriber] turn failed:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
