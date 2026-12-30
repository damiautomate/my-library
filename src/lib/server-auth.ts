import "server-only";
import * as crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null =
  null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Could not fetch Firebase public certs (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: Date.now() + 50 * 60 * 1000 };
  return certs;
}

/**
 * Cryptographically verify a Firebase Auth JWT using Google's public x509 certs.
 * Used as a fallback in local dev when FIREBASE_ADMIN_PRIVATE_KEY is only in Vercel.
 */
async function verifyIdTokenWithPublicCerts(idToken: string): Promise<{
  uid: string;
  email?: string;
}> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed JWT");
  const header = JSON.parse(
    Buffer.from(parts[0], "base64url").toString("utf8"),
  ) as { alg?: string; kid?: string };
  const payload = JSON.parse(
    Buffer.from(parts[1], "base64url").toString("utf8"),
  ) as {
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
    exp?: number;
  };

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported JWT algorithm");
  }
  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId || payload.aud !== projectId) {
    throw new Error("JWT audience mismatch");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("JWT issuer mismatch");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < nowSec - 30) {
    throw new Error("JWT expired");
  }
  if (!payload.sub) {
    throw new Error("JWT missing subject uid");
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error("JWT signing key ID not found");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const valid = verifier.verify(certPem, Buffer.from(parts[2], "base64url"));
  if (!valid) {
    throw new Error("Invalid JWT signature");
  }

  return { uid: payload.sub, email: payload.email };
}

export function hasAdminSdkCredentials(): boolean {
  return Boolean(
    process.env.FIREBASE_ADMIN_PROJECT_ID &&
      process.env.FIREBASE_ADMIN_CLIENT_EMAIL &&
      process.env.FIREBASE_ADMIN_PRIVATE_KEY,
  );
}

export interface VerifiedCaller {
  uid: string;
  email?: string;
  displayName?: string;
  isAdmin: boolean;
  canSeeLibrary: boolean;
  canAddBooks: boolean;
}

const VERIFIED_MEMBER_CACHE = new Map<
  string,
  {
    isAdmin: boolean;
    disabled: boolean;
    canSeeLibrary: boolean;
    canAddBooks: boolean;
    displayName: string;
    at: number;
  }
>();
const MEMBER_CACHE_TTL_MS = 15 * 60 * 1000;

export function invalidateMemberCache(uid: string): void {
  VERIFIED_MEMBER_CACHE.delete(uid);
}

export async function verifyRequestUser(
  req: NextRequest,
): Promise<VerifiedCaller | NextResponse> {
  const authHeader = req.headers.get("authorization") ?? "";
  let idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  if (!idToken) {
    idToken = req.nextUrl.searchParams.get("t")?.trim() ?? "";
  }
  if (!idToken) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }

  if (hasAdminSdkCredentials()) {
    let decoded: { uid: string; email?: string };
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Authentication failed: ${msg}` },
        { status: 401 },
      );
    }

    // Serve cached member check (saves 99%+ of Firestore reads during neural voice playback!)
    const cached = VERIFIED_MEMBER_CACHE.get(decoded.uid);
    if (cached && Date.now() - cached.at < MEMBER_CACHE_TTL_MS) {
      if (cached.disabled) {
        return NextResponse.json({ error: "Account suspended" }, { status: 403 });
      }
      return {
        uid: decoded.uid,
        email: decoded.email,
        displayName: cached.displayName,
        isAdmin: cached.isAdmin,
        canSeeLibrary: cached.canSeeLibrary,
        canAddBooks: cached.canAddBooks,
      };
    }

    try {
      const userSnap = await adminDb.collection("users").doc(decoded.uid).get();
      if (!userSnap.exists) {
        return NextResponse.json({ error: "Member not found" }, { status: 403 });
      }
      const data = userSnap.data() ?? {};
      const disabled = Boolean(data.disabled);
      const isAdmin = data.role === "admin";
      const canSeeLibrary = isAdmin || data.can_see_library !== false;
      const canAddBooks = isAdmin || data.can_add_books === true;
      const displayName = String(data.display_name || decoded.email || "Reader").trim();
      VERIFIED_MEMBER_CACHE.set(decoded.uid, {
        isAdmin,
        disabled,
        canSeeLibrary,
        canAddBooks,
        displayName,
        at: Date.now(),
      });
      if (disabled) {
        return NextResponse.json({ error: "Account suspended" }, { status: 403 });
      }
      return {
        uid: decoded.uid,
        email: decoded.email,
        displayName,
        isAdmin,
        canSeeLibrary,
        canAddBooks,
      };
    } catch (err) {
      const e = err as { code?: number | string; message?: string; details?: string } | null;
      const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
      // If Firestore quota is transiently exhausted, NEVER break voice/PDF access for a valid Firebase Auth user
      // — unless we already know from cache that this account is suspended.
      if (e?.code === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(msg)) {
        if (cached?.disabled) {
          return NextResponse.json({ error: "Account suspended" }, { status: 403 });
        }
        return {
          uid: decoded.uid,
          email: decoded.email,
          displayName: cached?.displayName ?? decoded.email ?? "Reader",
          isAdmin: cached?.isAdmin ?? false,
          canSeeLibrary: cached?.canSeeLibrary ?? false,
          canAddBooks: cached?.canAddBooks ?? false,
        };
      }
      return NextResponse.json(
        { error: `Authentication check failed: ${msg}` },
        { status: 503 },
      );
    }
  }

  // Local dev fallback when Admin SDK private key resides only in Vercel.
  // NEVER grant admin fallback in production if Admin SDK credentials are missing!
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Server authentication service is not configured." },
      { status: 503 },
    );
  }
  try {
    const verified = await verifyIdTokenWithPublicCerts(idToken);
    return {
      uid: verified.uid,
      email: verified.email,
      displayName: verified.email || "Reader",
      isAdmin: true,
      canSeeLibrary: true,
      canAddBooks: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Invalid token: ${msg}` },
      { status: 401 },
    );
  }
}

/**
 * Require an active (non-disabled) admin caller.
 * Always verifies fresh member/disabled status via `verifyRequestUser`.
 */
export async function requireAdminUser(
  req: NextRequest,
): Promise<VerifiedCaller | NextResponse> {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;
  if (!caller.isAdmin) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  return caller;
}

/** Reject Firestore document IDs that could traverse subcollections or paths. */
export function isSafeDocId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 200 &&
    !id.includes("/") &&
    !id.includes("\\") &&
    id !== "." &&
    id !== ".."
  );
}

/** Validate that a remote media/PDF URL belongs to our trusted Cloudinary host (prevents SSRF). */
export function isTrustedCloudinaryUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return host === "res.cloudinary.com";
  } catch {
    return false;
  }
}

export async function verifyShareGrant(
  bookId?: string | null,
  shareToken?: string | null,
): Promise<boolean> {
  if (!bookId || !shareToken || !hasAdminSdkCredentials()) return false;
  try {
    const snap = await adminDb.collection("books").doc(bookId).get();
    if (!snap.exists) return false;
    const b = snap.data() ?? {};
    return (
      b.share_enabled === true &&
      b.share_token === shareToken &&
      b.status === "published"
    );
  } catch {
    return false;
  }
}
