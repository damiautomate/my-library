import "server-only";
import { FieldPath, type DocumentSnapshot } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { isSafeDocId } from "@/lib/server-auth";

export interface DirectoryMember {
  uid: string;
  display_name: string;
  role: "admin" | "member";
}

/**
 * Validate a list of candidate recipient UIDs directly via document reads
 * (no full-collection `.limit(250)` scan, so sharing scales to unlimited members
 * and only reads the exact target user docs).
 */
export async function filterActiveUserIds(uids: string[]): Promise<string[]> {
  const clean = Array.from(
    new Set(uids.map((u) => String(u || "").trim()).filter((u) => isSafeDocId(u))),
  );
  if (clean.length === 0) return [];

  const activeIds: string[] = [];
  const CHUNK_SIZE = 100;
  for (let i = 0; i < clean.length; i += CHUNK_SIZE) {
    const slice = clean.slice(i, i + CHUNK_SIZE);
    const refs = slice.map((uid) => adminDb.collection("users").doc(uid));
    const snaps =
      typeof adminDb.getAll === "function"
        ? await adminDb.getAll(...refs)
        : await Promise.all(refs.map((r) => r.get()));
    for (const snap of snaps) {
      if (snap.exists && snap.data()?.disabled !== true) {
        activeIds.push(snap.id);
      }
    }
  }
  return activeIds;
}

/**
 * Paginate through all active members in `users` using `FieldPath.documentId()`
 * with a lightweight `.select("display_name", "role", "disabled")` projection,
 * avoiding fixed `.limit(200)` truncation and heavy document payloads.
 */
export async function listActiveDirectoryMembers(
  excludeUid: string,
  opts: { pageSize?: number } = {},
): Promise<DirectoryMember[]> {
  const rawPageSize =
    typeof opts.pageSize === "number" && Number.isFinite(opts.pageSize)
      ? Math.floor(opts.pageSize)
      : 500;
  const pageSize = Math.max(1, Math.min(rawPageSize, 1000));

  const members: DirectoryMember[] = [];
  let cursor: DocumentSnapshot | null = null;
  let lastCursorId: string | null = null;

  while (true) {
    let query = adminDb
      .collection("users")
      .orderBy(FieldPath.documentId())
      .select("display_name", "role", "disabled")
      .limit(pageSize);

    if (cursor) {
      query = query.startAfter(cursor);
    }

    const snap = await query.get();
    if (!snap.docs.length) break;

    for (const d of snap.docs) {
      if (d.id === excludeUid) continue;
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

    if (snap.docs.length < pageSize) break;
    const nextCursor = snap.docs[snap.docs.length - 1];
    if (!nextCursor || nextCursor.id === lastCursorId) break;
    cursor = nextCursor;
    lastCursorId = nextCursor.id;
  }

  members.sort((a, b) => a.display_name.localeCompare(b.display_name));
  return members;
}
