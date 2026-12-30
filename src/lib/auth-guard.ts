import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";

/**
 * Extract a normalized lowercase Firebase/Firestore error code from an unknown error.
 */
export function getFirestoreErrorCode(err: unknown): string {
  if (!err || typeof err !== "object" || !("code" in err)) return "";
  return String((err as { code?: unknown }).code ?? "").trim().toLowerCase();
}

/**
 * True ONLY for explicit Firestore security-rule permission denial errors
 * (never for offline/unavailable/network errors).
 */
export function isPermissionDeniedError(err: unknown): boolean {
  const code = getFirestoreErrorCode(err);
  return (
    code === "permission-denied" ||
    code === "firestore/permission-denied" ||
    code === "permission_denied"
  );
}

/**
 * Interpret a `users/{uid}` Firestore snapshot safely for offline/cache transitions.
 *
 * - If the document exists -> apply its data.
 * - If the document does NOT exist AND came only from the local cache (`fromCache: true`)
 *   -> do NOT overwrite state with `null` (wait for server confirmation so valid offline
 *   members are never kicked off screen or stuck in an unverified missing-doc state).
 * - If the server confirms `!snap.exists()` (`!fromCache`) -> apply `null`.
 */
export function resolveUserDocSnapshot<T>(snap: {
  exists: () => boolean;
  metadata?: { fromCache?: boolean };
  data: () => unknown;
}): { apply: true; value: T | null } | { apply: false } {
  if (snap.exists()) {
    return { apply: true, value: snap.data() as T };
  }
  if (snap.metadata?.fromCache) {
    return { apply: false };
  }
  return { apply: true, value: null };
}

/**
 * Confirm with a direct read whether an authenticated user is genuinely missing
 * their `users/{uid}` member document (or explicitly denied by security rules).
 *
 * Returns `true` (sign out & redirect to `/?invite_required=1`) ONLY when:
 *  - Firestore confirms `!snap.exists()` from the server (`!snap.metadata?.fromCache`), OR
 *  - Firestore rejects with an explicit `"permission-denied"` error.
 *
 * Transient / offline errors (`"unavailable"`, timeouts, network drops) and
 * unverified offline cache misses return `false` so valid members are never
 * falsely logged out while offline.
 */
export async function shouldSignOutForMissingUserDoc(uid: string): Promise<boolean> {
  if (!uid) return false;
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (snap.exists()) return false;
    if (snap.metadata?.fromCache) return false;
    return true;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return true;
    }
    console.warn("[auth] Transient error verifying users/{uid}; keeping session intact:", err);
    return false;
  }
}
