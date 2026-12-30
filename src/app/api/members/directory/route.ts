import { NextRequest, NextResponse } from "next/server";
import { verifyRequestUser } from "@/lib/server-auth";
import { listActiveDirectoryMembers } from "@/lib/server-users";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/members/directory
 * Returns active members' public sharing identity (uid, display_name, role — NO emails or phones)
 * so members & admins can pick who to share a book with.
 */
export async function GET(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  try {
    const members = await listActiveDirectoryMembers(caller.uid);
    return NextResponse.json({ ok: true, members });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[members/directory] failed:", msg);
    return NextResponse.json(
      { error: "Could not load member directory" },
      { status: 500 },
    );
  }
}
