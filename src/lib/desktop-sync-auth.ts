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

let cachedOwnerUid: { uid: string; at: number } | null = null;
const OWNER_CACHE_TTL_MS = 30 * 60 * 1000;

function isQuotaExhaustedError(err: unknown): boolean {
  const e = err as { code?: number | string; message?: string; details?: string } | null;
  const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
  return e?.code === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(msg);
}

/** Find the first admin UID as fallback owner when DESKTOP_SYNC_TOKEN env var is used. */
async function resolveFallbackOwnerUid(): Promise<string | null> {
  const envUid = (process.env.DESKTOP_SYNC_OWNER_UID ?? "").trim();
  if (envUid) return envUid;
  if (cachedOwnerUid && Date.now() - cachedOwnerUid.at < OWNER_CACHE_TTL_MS) {
    return cachedOwnerUid.uid;
  }
  const snap = await adminDb
    .collection("users")
    .where("role", "==", "admin")
    .limit(1)
    .get();
  if (snap.empty) return null;
  const uid = snap.docs[0].id;
  cachedOwnerUid = { uid, at: Date.now() };
  return uid;
}

export async function getDesktopSyncConfig(): Promise<DesktopSyncConfig | null> {
  try {
    const snap = await adminDb.doc(SYNC_SETTINGS_DOC).get();
    if (snap.exists) {
      const d = snap.data() ?? {};
      if (typeof d.token === "string" && d.token.trim() && typeof d.owner_uid === "string") {
        cachedOwnerUid = { uid: d.owner_uid, at: Date.now() };
        return { token: d.token.trim(), ownerUid: d.owner_uid };
      }
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) throw err;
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
  cachedOwnerUid = { uid: ownerUid, at: Date.now() };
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

  // Fast zero-Firestore-read path when DESKTOP_SYNC_TOKEN matches
  const envToken = (process.env.DESKTOP_SYNC_TOKEN ?? "").trim();
  if (envToken && safeEqual(headerToken, envToken)) {
    try {
      const ownerUid = await resolveFallbackOwnerUid();
      if (ownerUid) return { ownerUid };
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        return NextResponse.json(
          { error: "Firebase daily free-tier read quota reached; resets automatically at midnight Pacific Time (9:00 AM WAT in winter / 8:00 AM WAT in summer)." },
          { status: 429 },
        );
      }
      throw err;
    }
  }

  try {
    const cfg = await getDesktopSyncConfig();
    if (cfg && safeEqual(headerToken, cfg.token)) {
      return { ownerUid: cfg.ownerUid };
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      return NextResponse.json(
        { error: "Firebase daily free-tier read quota reached; resets automatically at midnight PT (8:00 AM WAT)." },
        { status: 429 },
      );
    }
    throw err;
  }

  return NextResponse.json(
    { error: "Invalid sync token. Generate or copy your token at /admin/sync." },
    { status: 401 },
  );
}
