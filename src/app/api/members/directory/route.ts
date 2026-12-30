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

  try {
    const snap = await adminDb.collection("users").limit(200).get();
    const members: Array<{ uid: string; display_name: string; role: "admin" | "member" }> = [];
    for (const d of snap.docs) {
      if (d.id === caller.uid) continue;
      const data = d.data() ?? {};
      if (data.disabled === true) continue;
      const rawName = String(data.display_name || "Member").trim();
      const baseName = rawName.includes("@") ? rawName.split("@")[0] : rawName;
      const stripped = baseName.replace(/\.(biz|com|org|net|io|ng)$/i, "").trim();
      const cleanName = stripped
        ? stripped.charAt(0).toUpperCase() + stripped.slice(1)
        : "Member";
      members.push({
        uid: d.id,
        display_name: cleanName,
        role: data.role === "admin" ? "admin" : "member",
      });
    }

    members.sort((a, b) => a.display_name.localeCompare(b.display_name));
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
