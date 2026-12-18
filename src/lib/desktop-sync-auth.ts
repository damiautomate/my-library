import "server-only";
import * as crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";

const SYNC_SETTINGS_DOC = "settings/desktop_sync";

export interface DesktopSyncConfig {
  token: string;
  ownerUid: string;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** Find the first admin UID as fallback owner when DESKTOP_SYNC_TOKEN env var is used. */
async function resolveFallbackOwnerUid(): Promise<string | null> {
  const snap = await adminDb
    .collection("users")
    .where("role", "==", "admin")
    .limit(1)
    .get();
  if (snap.empty) return null;
  return snap.docs[0].id;
}

export async function getDesktopSyncConfig(): Promise<DesktopSyncConfig | null> {
  try {
    const snap = await adminDb.doc(SYNC_SETTINGS_DOC).get();
    if (snap.exists) {
      const d = snap.data() ?? {};
      if (typeof d.token === "string" && d.token.trim() && typeof d.owner_uid === "string") {
        return { token: d.token.trim(), ownerUid: d.owner_uid };
      }
    }
  } catch (err) {
    console.warn("[desktop-sync] could not read settings/desktop_sync:", err);
  }

  const envToken = (process.env.DESKTOP_SYNC_TOKEN ?? "").trim();
  if (envToken) {
    const ownerUid = await resolveFallbackOwnerUid();
    if (ownerUid) return { token: envToken, ownerUid };
  }
  return null;
}

export async function rotateDesktopSyncToken(ownerUid: string): Promise<string> {
  const token = crypto.randomBytes(24).toString("base64url");
  await adminDb.doc(SYNC_SETTINGS_DOC).set(
    {
      token,
      owner_uid: ownerUid,
      updated_at: new Date(),
    },
    { merge: true },
  );
  return token;
}

export async function verifyDesktopSyncRequest(
  req: NextRequest,
): Promise<{ ownerUid: string } | NextResponse> {
  const headerToken = (
    req.headers.get("x-sync-token") ??
    req.nextUrl.searchParams.get("token") ??
    ""
  ).trim();

  if (!headerToken) {
    return NextResponse.json({ error: "Missing X-Sync-Token header" }, { status: 401 });
  }

  const cfg = await getDesktopSyncConfig();
  const envToken = (process.env.DESKTOP_SYNC_TOKEN ?? "").trim();

  if (cfg && safeEqual(headerToken, cfg.token)) {
    return { ownerUid: cfg.ownerUid };
  }

  if (envToken && safeEqual(headerToken, envToken)) {
    const ownerUid = cfg?.ownerUid ?? (await resolveFallbackOwnerUid());
    if (ownerUid) return { ownerUid };
  }

  return NextResponse.json(
    { error: "Invalid sync token. Generate or copy your token at /admin/sync." },
    { status: 401 },
  );
}
