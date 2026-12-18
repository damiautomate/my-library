import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import {
  getDesktopSyncConfig,
  rotateDesktopSyncToken,
} from "@/lib/desktop-sync-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function requireAdmin(
  req: NextRequest,
): Promise<{ uid: string } | NextResponse> {
  const authHeader = req.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : null;
  if (!idToken) {
    return NextResponse.json({ error: "Missing auth token" }, { status: 401 });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const u = await adminDb.collection("users").doc(decoded.uid).get();
    if (!u.exists || u.data()?.role !== "admin") {
      return NextResponse.json({ error: "Admin only" }, { status: 403 });
    }
    return { uid: decoded.uid };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Invalid auth token: ${msg}` }, { status: 401 });
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth instanceof NextResponse) return auth;

  const cfg = await getDesktopSyncConfig();
  return NextResponse.json({
    configured: Boolean(cfg),
    token: cfg?.token ?? "",
    ownerUid: cfg?.ownerUid ?? auth.uid,
    envOverride: Boolean(process.env.DESKTOP_SYNC_TOKEN),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth instanceof NextResponse) return auth;

  const token = await rotateDesktopSyncToken(auth.uid);
  return NextResponse.json({
    configured: true,
    token,
    ownerUid: auth.uid,
  });
}
