import "server-only";
import { FieldPath, type DocumentSnapshot } from "firebase-admin/firestore";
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

function isFailedPreconditionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: number | string; message?: string; details?: string };
  if (e.code === 9) return true;
  const codeStr = String(e.code ?? "").toLowerCase();
  if (codeStr === "failed-precondition" || codeStr === "failed_precondition") return true;
  const msg = `${e.message ?? ""} ${e.details ?? ""}`;
  return /FAILED_PRECONDITION|requires an index|single-field index/i.test(msg);
}

function matchPageForPhone(
  docs: Array<{ id: string; data: () => Record<string, unknown> | undefined }>,
  digits: string,
  opts: FindUserByPhoneOptions,
): string | null {
  for (const uDoc of docs) {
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
  return null;
}

async function scanByDocumentId(
  digits: string,
  fields: readonly string[],
  pageSize: number,
  opts: FindUserByPhoneOptions,
): Promise<string | null> {
  let cursor: DocumentSnapshot | null = null;
  let lastCursorId: string | null = null;

  while (true) {
    let query = adminDb
      .collection("users")
      .orderBy(FieldPath.documentId())
      .select(...fields)
      .limit(pageSize);

    if (cursor) {
      query = query.startAfter(cursor);
    }

    const snap = await query.get();
    if (!snap.docs.length) return null;

    const hit = matchPageForPhone(snap.docs, digits, opts);
    if (hit) return hit;

    if (snap.docs.length < pageSize) return null;

    const nextCursor = snap.docs[snap.docs.length - 1];
    if (!nextCursor || nextCursor.id === lastCursorId) return null;
    cursor = nextCursor;
    lastCursorId = nextCursor.id;
  }
}

/**
 * Paginate through all `users` documents that have a non-empty
 * `life_profile.whatsapp_phone` string and return the first matching UID.
 *
 * Uses Firestore's automatic single-field index on `life_profile.whatsapp_phone`
 * with `.select(...)` field projection and `startAfter(lastDoc)` cursor pagination,
 * so lookups scale cleanly beyond 200+ users without composite indexes or heavy payloads.
 *
 * If Firestore reports `FAILED_PRECONDITION` (e.g. a Console-configured single-field
 * index exemption on `life_profile`), automatically falls back to paginated scan
 * ordered by `FieldPath.documentId()` (Firestore's immutable primary key index).
 */
export async function findUserIdByWhatsAppPhone(
  targetPhone: string | undefined | null,
  opts: FindUserByPhoneOptions = {},
): Promise<string | null> {
  const digits = normalizePhoneDigits(targetPhone);
  if (digits.length < 7) return null;

  const rawPageSize =
    typeof opts.pageSize === "number" && Number.isFinite(opts.pageSize)
      ? Math.floor(opts.pageSize)
      : 500;
  const pageSize = Math.max(1, Math.min(rawPageSize, 1000));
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

    let snap;
    try {
      snap = await query.get();
    } catch (err) {
      if (!cursor && isFailedPreconditionError(err)) {
        console.warn(
          "[whatsapp-users] Single-field index unavailable on life_profile.whatsapp_phone; falling back to __name__ cursor pagination:",
          err instanceof Error ? err.message : err,
        );
        return scanByDocumentId(digits, fields, pageSize, opts);
      }
      throw err;
    }

    if (!snap.docs.length) return null;

    const hit = matchPageForPhone(snap.docs, digits, opts);
    if (hit) return hit;

    if (snap.docs.length < pageSize) return null;

    const nextCursor = snap.docs[snap.docs.length - 1];
    if (!nextCursor || nextCursor.id === lastCursorId) return null;
    cursor = nextCursor;
    lastCursorId = nextCursor.id;
  }
}
