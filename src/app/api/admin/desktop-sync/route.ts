import { NextRequest, NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/server-auth";
import {
  getDesktopSyncConfig,
  rotateDesktopSyncToken,
} from "@/lib/desktop-sync-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const auth = await requireAdminUser(req);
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
  const auth = await requireAdminUser(req);
  if (auth instanceof NextResponse) return auth;

  const token = await rotateDesktopSyncToken(auth.uid);
  return NextResponse.json({
    configured: true,
    token,
    ownerUid: auth.uid,
  });
}
