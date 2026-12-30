import "server-only";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { normalizePhoneDigits, phonesMatch } from "@/lib/whatsapp";

export interface FindUserByPhoneOptions {
  /** Skip this user ID (e.g., when checking whether ANOTHER member already owns the phone). */
  excludeUid?: string;
  /** Skip suspended/disabled accounts (used for inbound webhook lookup). */
  skipDisabled?: boolean;
  /** Firestore query page size for cursor pagination (default 500, max 1000). */
  pageSize?: number;
}

/**
 * Paginate through all `users` documents that have a non-empty
 * `life_profile.whatsapp_phone` string and return the first matching UID.
 *
 * Uses Firestore's automatic single-field index on `life_profile.whatsapp_phone`
 * with `.select(...)` field projection and `startAfter(lastDoc)` cursor pagination,
 * so lookups scale cleanly beyond 200+ users without composite indexes or heavy payloads.
 */
export async function findUserIdByWhatsAppPhone(
  targetPhone: string | undefined | null,
  opts: FindUserByPhoneOptions = {},
): Promise<string | null> {
  const digits = normalizePhoneDigits(targetPhone);
  if (digits.length < 7) return null;

  const pageSize = Math.max(1, Math.min(Math.floor(opts.pageSize ?? 500), 1000));
  const fields = opts.skipDisabled
    ? (["life_profile.whatsapp_phone", "disabled"] as const)
    : (["life_profile.whatsapp_phone"] as const);

  let cursor: DocumentSnapshot | null = null;
  let lastCursorId: string | null = null;

  while (true) {
    let query = adminDb
      .collection("users")
      .where("life_profile.whatsapp_phone", ">", "")
      .orderBy("life_profile.whatsapp_phone")
      .select(...fields)
      .limit(pageSize);

    if (cursor) {
      query = query.startAfter(cursor);
    }

    const snap = await query.get();
    if (!snap.docs.length) return null;

    for (const uDoc of snap.docs) {
      if (opts.excludeUid && uDoc.id === opts.excludeUid) continue;
      const data = uDoc.data() ?? {};
      if (opts.skipDisabled && data.disabled === true) continue;
      const savedPhone = (
        data.life_profile as { whatsapp_phone?: string } | undefined
      )?.whatsapp_phone;
      if (phonesMatch(savedPhone, digits)) {
        return uDoc.id;
      }
    }

    if (snap.docs.length < pageSize) return null;

    const nextCursor = snap.docs[snap.docs.length - 1];
    if (!nextCursor || nextCursor.id === lastCursorId) return null;
    cursor = nextCursor;
    lastCursorId = nextCursor.id;
  }
}
