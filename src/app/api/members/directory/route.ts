import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { verifyRequestUser } from "@/lib/server-auth";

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

  const snap = await adminDb.collection("users").limit(200).get();
  const members: Array<{ uid: string; display_name: string; role: "admin" | "member" }> = [];
  for (const d of snap.docs) {
    if (d.id === caller.uid) continue;
    const data = d.data() ?? {};
    if (data.disabled === true) continue;
    const rawName = String(data.display_name || "Member").trim();
    const cleanName = rawName.includes("@") ? rawName.split("@")[0] : rawName;
    members.push({
      uid: d.id,
      display_name: cleanName || "Member",
      role: data.role === "admin" ? "admin" : "member",
    });
  }

  members.sort((a, b) => a.display_name.localeCompare(b.display_name));
  return NextResponse.json({ ok: true, members });
}
