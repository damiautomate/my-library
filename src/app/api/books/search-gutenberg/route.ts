import { NextRequest, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/server-auth";
import { searchGutenberg } from "@/lib/gutenberg";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (auth instanceof NextResponse) return auth;

  let body: { query?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const query = (body.query ?? "").trim();
  if (!query) {
    return NextResponse.json({ results: [] });
  }

  try {
    const results = await searchGutenberg(query, { englishOnly: true });
    return NextResponse.json({ results });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Search failed: ${msg}` },
      { status: 502 },
    );
  }
}
