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
    const code = getFirestoreErrorCode(err);
    if (code === "permission-denied" || code === "firestore/permission-denied") {
      return true;
    }
    console.warn("[auth] Transient error verifying users/{uid}; keeping session intact:", err);
    return false;
  }
}
