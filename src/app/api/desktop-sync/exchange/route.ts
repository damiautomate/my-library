import { NextRequest, NextResponse } from "next/server";
import {
  FieldValue,
  Timestamp,
  type DocumentReference,
} from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import type { NoteRect, StudioBookmark, StudioPageAnnotation } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

// Short-lived in-memory catalog cache inside warm serverless instances to cut Firestore reads by ~60%
let cachedBooksCatalog: {
  at: number;
  docs: Array<{ id: string; data: Record<string, unknown> }>;
} | null = null;
const BOOKS_CACHE_TTL_MS = 30 * 60 * 1000;
const USER_SYNC_CACHE = new Map<
  string,
  {
    at: number;
    progDocs: Array<{ id: string; data: Record<string, unknown> }>;
    noteDocs: Array<{ id: string; data: Record<string, unknown> }>;
  }
>();
const USER_SYNC_TTL_MS = 3 * 60 * 1000;

function isFirestoreQuotaErr(err: unknown): boolean {
  const e = err as { code?: number | string; message?: string; details?: string } | null;
  const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
  return e?.code === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(msg);
}

interface DesktopBookPayload {
  docId: string;
  title?: string;
  fileName?: string;
  course?: string;
  sizeMB?: number;
  fileSig?: string;
  pageCount?: number;
  isOnline?: boolean;
  place?: {
    page?: number; // 0-indexed on Desktop Chapter Reader
    sentence?: number;
    word?: number | null;
    updatedAt?: number;
  };
  voice?: string;
  voiceUpdatedAt?: number;
  studied?: string[];
  studiedUpdatedAt?: number;
  bookmarks?: Array<{ page?: number; title?: string; label?: string; createdAt?: number }>;
  bookmarksUpdatedAt?: number;
  notes?: Record<string, string>;
  notesUpdatedAt?: number;
  annotations?: Record<string, StudioPageAnnotation[]>;
  annotationsUpdatedAt?: number;
  reflection?: {
    coreThesis?: string;
    lessonsLearned?: string;
    actionCommitments?: string;
    actions?: string;
    favoriteQuotes?: string;
    rating?: number;
    updatedAt?: number;
    completedAt?: number;
  } | null;
}

const SWATCH_TO_HEX: Record<string, string> = {
  yellow: "#E8C766",
  gold: "#E8C766",
  blue: "#6E97B8",
  green: "#6FA07A",
  pink: "#C98BA0",
  rose: "#C98BA0",
  violet: "#9B83B0",
  plum: "#9B83B0",
};

function hexToSwatch(hex?: string | null): StudioPageAnnotation["color"] {
  const h = (hex || "").toLowerCase();
  if (h.includes("6e97") || h.includes("3b82")) return "blue";
  if (h.includes("6fa0") || h.includes("10b9")) return "green";
  if (h.includes("c98b") || h.includes("f43f")) return "pink";
  if (h.includes("9b83") || h.includes("8b5c")) return "violet";
  return "yellow";
}

function normTitle(s: string): string {
  return s
    .replace(/^_?oceanofpdf\.com[_-]?/i, "")
    .replace(/\b(z-lib\.org|libgen|pdfdrive)\b/gi, "")
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/['’`]/g, "")
    .replace(/[_]+/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const AUTHOR_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "into",
  "your",
  "pdf",
  "book",
  "edition",
  "revised",
  "updated",
  "complete",
  "vol",
  "volume",
  "part",
  "pastor",
  "bishop",
  "dr",
  "rev",
  "prof",
  "author",
  "oceanofpdf",
  "com",
]);

function extractAuthorTokens(raw?: string | string[] | null): string[] {
  const joined = Array.isArray(raw) ? raw.join(" ") : String(raw ?? "");
  const norm = normTitle(joined);
  if (!norm) return [];
  return Array.from(
    new Set(
      norm
        .split(" ")
        .filter((w) => w.length >= 3 && !AUTHOR_STOP_WORDS.has(w)),
    ),
  );
}

interface DesktopTitleInfo {
  coreKeys: string[];
  allKeys: string[];
  authorTokens: string[];
}

function extractDesktopTitleInfo(
  rawTitle?: string,
  rawFileName?: string,
): DesktopTitleInfo {
  const coreKeys = new Set<string>();
  const allKeys = new Set<string>();
  const authorParts: string[] = [];

  const inspect = (raw?: string) => {
    if (!raw) return;
    const cleaned = raw
      .replace(/^_?oceanofpdf\.com[_-]?/i, "")
      .replace(/\.[a-z0-9]{2,4}$/i, "")
      .replace(/[_]+/g, " ")
      .trim();
    const full = normTitle(cleaned);
    if (full) allKeys.add(full);

    let extractedCore = false;
    // Split on " - " / " – " / " — " to separate "Book Title - Author Name"
    const dashParts = cleaned.split(/\s+[-–—]\s+/);
    if (dashParts.length >= 2) {
      const left = normTitle(dashParts[0]);
      const right = dashParts.slice(1).join(" ").trim();
      if (left.length >= 3) {
        coreKeys.add(left);
        allKeys.add(left);
        extractedCore = true;
      }
      if (right) authorParts.push(right);
    }

    // Split on " by " to separate "Book Title by Author Name"
    const byParts = cleaned.split(/\s+by\s+/i);
    if (byParts.length >= 2) {
      const left = normTitle(byParts[0]);
      const right = byParts.slice(1).join(" ").trim();
      if (left.length >= 3) {
        coreKeys.add(left);
        allKeys.add(left);
        extractedCore = true;
      }
      if (right) authorParts.push(right);
    }

    // If no explicit author delimiter was found, the full normalized string is a core title key
    if (!extractedCore && full) {
      coreKeys.add(full);
    }

    // Also add title-before-colon subtitle variant (only if >= 2 words or >= 6 chars)
    const primaryStr = dashParts[0] || cleaned;
    const colonParts = primaryStr.split(/\s*:\s*/);
    if (colonParts.length >= 2) {
      const beforeColon = normTitle(colonParts[0]);
      if (beforeColon.length >= 6 || beforeColon.split(" ").length >= 2) {
        coreKeys.add(beforeColon);
        allKeys.add(beforeColon);
      }
    }
  };

  inspect(rawTitle);
  inspect(rawFileName);

  return {
    coreKeys: Array.from(coreKeys),
    allKeys: Array.from(allKeys),
    authorTokens: extractAuthorTokens(authorParts),
  };
}

function authorsConflict(
  desktopAuthorTokens: string[],
  rowAuthorTokens: string[],
): boolean {
  if (desktopAuthorTokens.length === 0 || rowAuthorTokens.length === 0) {
    return false;
  }
  for (const a of desktopAuthorTokens) {
    for (const b of rowAuthorTokens) {
      if (a === b) return false;
      if (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a))) {
        return false;
      }
    }
  }
  return true;
}

function pagesCompatible(dPages: number, rPages: number, minRatio = 0.5): boolean {
  if (dPages <= 0 || rPages <= 0) return true;
  const lo = Math.min(dPages, rPages);
  const hi = Math.max(dPages, rPages);
  return lo / hi >= minRatio;
}

function tokenJaccard(a: string, b: string): number {
  const sa = new Set(a.split(" ").filter((w) => w.length >= 2));
  const sb = new Set(b.split(" ").filter((w) => w.length >= 2));
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const w of sa) {
    if (sb.has(w)) inter += 1;
  }
  return inter / (sa.size + sb.size - inter);
}

function safeDocIdPart(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

function desktopRectsToNoteRects(
  rects?: Array<[number, number, number, number]>,
): NoteRect[] | null {
  if (!Array.isArray(rects) || rects.length === 0) return null;
  const out: NoteRect[] = [];
  for (const r of rects) {
    if (!Array.isArray(r) || r.length < 4) continue;
    const x0 = Math.max(0, Math.min(1, Number(r[0]) || 0));
    const y0 = Math.max(0, Math.min(1, Number(r[1]) || 0));
    const x1 = Math.max(x0, Math.min(1, Number(r[2]) || x0));
    const y1 = Math.max(y0, Math.min(1, Number(r[3]) || y0));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w > 0.002 && h > 0.002) {
      out.push({ x: x0, y: y0, w, h });
    }
  }
  return out.length > 0 ? out.slice(0, 80) : null;
}

function noteRectsToDesktopRects(
  rects?: NoteRect[] | null,
): Array<[number, number, number, number]> | undefined {
  if (!Array.isArray(rects) || rects.length === 0) return undefined;
  return rects.map((r) => [
    Number(r.x.toFixed(4)),
    Number(r.y.toFixed(4)),
    Number(Math.min(1, r.x + r.w).toFixed(4)),
    Number(Math.min(1, r.y + r.h).toFixed(4)),
  ]);
}

export async function POST(req: NextRequest) {
  const verified = await verifyDesktopSyncRequest(req);
  if (verified instanceof NextResponse) return verified;
  const { ownerUid } = verified;

  let body: {
    onlineDocIds?: string[];
    books?: Record<string, DesktopBookPayload>;
    preferences?: {
      speed?: string;
      continuous?: boolean;
      updatedAt?: number;
    };
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const onlineIds = Array.isArray(body.onlineDocIds) ? body.onlineDocIds : [];
  const onlineIdSet = new Set(onlineIds);
  const desktopBooks =
    body.books && typeof body.books === "object" ? body.books : {};

  // Fetch books (5-min warm cache), this owner's reading progress, and notes in parallel
  let bookDocs: Array<{ id: string; data: Record<string, unknown> }>;
  let progRows: Array<{ id: string; data: Record<string, unknown> }>;
  let noteRows: Array<{ id: string; data: Record<string, unknown> }>;
  try {
    const booksPromise =
      cachedBooksCatalog && Date.now() - cachedBooksCatalog.at < BOOKS_CACHE_TTL_MS
        ? Promise.resolve(cachedBooksCatalog.docs)
        : adminDb
            .collection("books")
            .get()
            .then((snap) => {
              const rows = snap.docs.map((d) => ({
                id: d.id,
                data: d.data() as Record<string, unknown>,
              }));
              cachedBooksCatalog = { at: Date.now(), docs: rows };
              return rows;
            });

    const userHit = USER_SYNC_CACHE.get(ownerUid);
    const useUserCache = Boolean(userHit && Date.now() - userHit.at < USER_SYNC_TTL_MS);

    const [booksRes, progRes, notesRes] = await Promise.all([
      booksPromise,
      useUserCache
        ? Promise.resolve(userHit!.progDocs)
        : adminDb
            .collection("reading_progress")
            .where("user_id", "==", ownerUid)
            .get()
            .then((snap) =>
              snap.docs.map((d) => ({
                id: d.id,
                data: d.data() as Record<string, unknown>,
              })),
            ),
      useUserCache
        ? Promise.resolve(userHit!.noteDocs)
        : adminDb
            .collection("book_notes")
            .where("user_id", "==", ownerUid)
            .get()
            .then((snap) =>
              snap.docs.map((d) => ({
                id: d.id,
                data: d.data() as Record<string, unknown>,
              })),
            ),
    ]);
    bookDocs = booksRes;
    progRows = progRes;
    noteRows = notesRes;
    if (!useUserCache) {
      USER_SYNC_CACHE.set(ownerUid, {
        at: Date.now(),
        progDocs: progRows,
        noteDocs: noteRows,
      });
    }
  } catch (err) {
    if (isFirestoreQuotaErr(err)) {
      return NextResponse.json(
        {
          error:
            "Firebase daily free-tier read quota reached; resets automatically at midnight Pacific Time (9:00 AM WAT in winter / 8:00 AM WAT in summer).",
        },
        { status: 429 },
      );
    }
    throw err;
  }

  const progByBookId = new Map<string, Record<string, unknown>>();
  for (const pd of progRows) {
    const pdata = pd.data;
    const bid =
      typeof pdata.book_id === "string" && pdata.book_id
        ? pdata.book_id
        : pd.id.startsWith(`${ownerUid}_`)
          ? pd.id.slice(ownerUid.length + 1)
          : "";
    if (bid) progByBookId.set(bid, pdata);
  }

  const notesByBookId = new Map<
    string,
    Array<{ id: string; data: Record<string, unknown> }>
  >();
  for (const nd of noteRows) {
    const ndata = nd.data;
    const bid = typeof ndata.book_id === "string" ? ndata.book_id : "";
    if (!bid) continue;
    const arr = notesByBookId.get(bid) ?? [];
    arr.push({ id: nd.id, data: ndata });
    notesByBookId.set(bid, arr);
  }

  const pendingWrites: Array<{
    ref: DocumentReference;
    data: Record<string, unknown>;
    mode: "setMerge" | "update";
  }> = [];
  const pendingDeletes: DocumentReference[] = [];
  let catalogMutated = false;

  type CatalogRow = {
    id: string;
    norm: string;
    normNoSubtitle: string;
    authorTokens: string[];
    pageCount: number;
    data: Record<string, unknown>;
  };
  const allRows: CatalogRow[] = [];
  const byDesktopId = new Map<string, CatalogRow>();
  const byNormTitle = new Map<string, CatalogRow[]>();

  const indexNorm = (k: string, row: CatalogRow) => {
    if (!k) return;
    const arr = byNormTitle.get(k) ?? [];
    if (!arr.some((x) => x.id === row.id)) {
      arr.push(row);
      byNormTitle.set(k, arr);
    }
  };

  for (const d of bookDocs) {
    const data = d.data;
    const rawTitle = typeof data.title === "string" ? data.title : "";
    const norm = rawTitle ? normTitle(rawTitle) : "";
    const beforeColon = rawTitle.includes(":") ? rawTitle.split(":")[0] : "";
    const normNoSubtitle = beforeColon ? normTitle(beforeColon) : "";
    const authorTokens = extractAuthorTokens(
      Array.isArray(data.authors) ? (data.authors as string[]) : [],
    );
    const pageCount = Number(data.page_count ?? 0) || 0;
    const row: CatalogRow = {
      id: d.id,
      norm,
      normNoSubtitle,
      authorTokens,
      pageCount,
      data,
    };
    allRows.push(row);
    if (typeof data.desktop_doc_id === "string" && data.desktop_doc_id) {
      byDesktopId.set(data.desktop_doc_id, row);
    }
    if (norm) indexNorm(norm, row);
    if (normNoSubtitle && normNoSubtitle !== norm) {
      indexNorm(normNoSubtitle, row);
    }
  }

  function isStrongTitleMatch(
    dInfo: DesktopTitleInfo,
    dBook: DesktopBookPayload,
    row: CatalogRow,
  ): boolean {
    if (!row.norm) return false;
    // Hard guard: never match books with explicitly conflicting authors (e.g. A.W. Tozer vs Amy Cuddy!)
    if (authorsConflict(dInfo.authorTokens, row.authorTokens)) return false;

    const dPages = Number(dBook.pageCount ?? 0) || 0;
    const rowNorms = Array.from(
      new Set([row.norm, row.normNoSubtitle].filter(Boolean)),
    );

    // Tier 1: Exact normalized title match
    for (const k of dInfo.coreKeys) {
      if (rowNorms.includes(k)) {
        const isShortSingleWord = k.split(" ").length === 1 && k.length <= 8;
        if (
          isShortSingleWord &&
          dInfo.authorTokens.length === 0 &&
          !pagesCompatible(dPages, row.pageCount, 0.45)
        ) {
          continue;
        }
        return true;
      }
    }

    // Tier 2: Safe prefix-on-word-boundary containment (NEVER blind middle/suffix `.includes()`!)
    // Requires BOTH titles to have >= 2 words and >= 10 chars so a 1-word title like "presence"
    // can NEVER falsely absorb a distinct book like "the fire of gods presence".
    for (const k of dInfo.allKeys) {
      if (k.length < 10 || k.split(" ").length < 2) continue;
      for (const rNorm of rowNorms) {
        if (rNorm.length < 10 || rNorm.split(" ").length < 2) continue;
        let shorter = "";
        let longer = "";
        if (k.startsWith(`${rNorm} `)) {
          shorter = rNorm;
          longer = k;
        } else if (rNorm.startsWith(`${k} `)) {
          shorter = k;
          longer = rNorm;
        } else {
          continue;
        }

        const tailTokens = extractAuthorTokens(longer.slice(shorter.length + 1));
        const knownAuthors = new Set([
          ...row.authorTokens,
          ...dInfo.authorTokens,
        ]);
        const tailIsAuthor =
          tailTokens.length > 0 &&
          knownAuthors.size > 0 &&
          tailTokens.every((t) => knownAuthors.has(t));

        if (tailIsAuthor) return true;

        if (
          shorter.length / longer.length >= 0.65 &&
          shorter.split(" ").length >= 3 &&
          pagesCompatible(dPages, row.pageCount, 0.55)
        ) {
          return true;
        }
      }
    }

    return false;
  }

  function isExistingBindingCorrupted(
    dInfo: DesktopTitleInfo,
    dBook: DesktopBookPayload,
    row: CatalogRow,
  ): boolean {
    if (isStrongTitleMatch(dInfo, dBook, row)) return false;
    // Case A: Explicit conflicting authors (e.g. "The Fire of God's Presence - A.W. Tozer" linked to "Presence" by Amy Cuddy)
    if (authorsConflict(dInfo.authorTokens, row.authorTokens)) return true;
    // Case B: Wildly different page counts + weak title word overlap
    const dPages = Number(dBook.pageCount ?? 0) || 0;
    const bestOverlap = Math.max(
      0,
      ...dInfo.coreKeys.map((k) => tokenJaccard(k, row.norm)),
    );
    if (
      dPages > 0 &&
      row.pageCount > 0 &&
      !pagesCompatible(dPages, row.pageCount, 0.55) &&
      bestOverlap < 0.5
    ) {
      return true;
    }
    return false;
  }

  const repairedBindings: Array<{
    desktopDocId: string;
    desktopTitle: string;
    unlinkedBookId: string;
    unlinkedTitle: string;
    cleanedNotes: number;
    removedWrongProgress: boolean;
  }> = [];

  function repairCorruptedBinding(
    did: string,
    dBook: DesktopBookPayload,
    wrongRow: CatalogRow,
  ) {
    const wrongBookId = wrongRow.id;
    const dPage1 = Math.max(1, Number(dBook.place?.page ?? 0) + 1);

    // 1. Detach desktop_doc_id & desktop_file_sig from the wrongly-linked book
    pendingWrites.push({
      ref: adminDb.collection("books").doc(wrongBookId),
      mode: "update",
      data: {
        desktop_doc_id: FieldValue.delete(),
        desktop_file_sig: FieldValue.delete(),
        updated_at: FieldValue.serverTimestamp(),
      },
    });
    byDesktopId.delete(did);
    catalogMutated = true;

    // 2. Remove Desktop-synced notes/highlights that were mistakenly written onto the wrong book
    const wrongBookNotes = notesByBookId.get(wrongBookId) ?? [];
    let cleanedNotes = 0;
    let nativeWebNotes = 0;
    for (const nd of wrongBookNotes) {
      if (
        nd.id.startsWith(`${ownerUid}_deskhl_${wrongBookId}_`) ||
        nd.id.startsWith(`${ownerUid}_desk_${wrongBookId}_`)
      ) {
        pendingDeletes.push(adminDb.collection("book_notes").doc(nd.id));
        cleanedNotes += 1;
      } else {
        nativeWebNotes += 1;
      }
    }

    // 3. Remove the wrongly-synced reading_progress doc if it solely mirrors the mismatched Desktop book
    const wrongProg = progByBookId.get(wrongBookId);
    let removedWrongProgress = false;
    if (
      wrongProg &&
      !wrongProg.completion_reflection &&
      nativeWebNotes === 0 &&
      (Number(wrongProg.current_page ?? 0) === dPage1 ||
        Number(wrongProg.max_page_reached ?? 0) === dPage1)
    ) {
      pendingDeletes.push(
        adminDb.collection("reading_progress").doc(`${ownerUid}_${wrongBookId}`),
      );
      progByBookId.delete(wrongBookId);
      removedWrongProgress = true;
    }

    repairedBindings.push({
      desktopDocId: did,
      desktopTitle: String(dBook.title ?? dBook.fileName ?? did),
      unlinkedBookId: wrongBookId,
      unlinkedTitle: String(wrongRow.data.title ?? wrongBookId),
      cleanedNotes,
      removedWrongProgress,
    });
  }

  function findMatch(did: string, dBook: DesktopBookPayload): CatalogRow | undefined {
    const dInfo = extractDesktopTitleInfo(dBook.title, dBook.fileName);

    const direct = byDesktopId.get(did);
    if (direct) {
      if (isExistingBindingCorrupted(dInfo, dBook, direct)) {
        // Self-heal historical false match (e.g. "The Fire of God's Presence" wrongly bound to "Presence")!
        repairCorruptedBinding(did, dBook, direct);
      } else {
        return direct;
      }
    }

    // Tier 1: Exact normalized title match (author-checked!)
    for (const k of dInfo.coreKeys) {
      const candidates = byNormTitle.get(k);
      if (!candidates) continue;
      for (const row of candidates) {
        if (isStrongTitleMatch(dInfo, dBook, row)) {
          return row;
        }
      }
    }

    // Tier 2: Safe prefix/author containment match (never blind single-word substring!)
    for (const row of allRows) {
      if (isStrongTitleMatch(dInfo, dBook, row)) {
        return row;
      }
    }

    return undefined;
  }

  const needUpload: string[] = [];
  const needCover: Array<{ docId: string; bookId: string }> = [];
  const mergedBooks: Record<string, Record<string, unknown>> = {};
  const matchedBooksSummary: Array<{
    desktopDocId: string;
    libraryBookId: string;
    title: string;
  }> = [];

  let syncedNotesCount = 0;
  let syncedHighlightsCount = 0;

  // Iterate ALL books in body.books (plus any onlineIds not yet present)
  const allDocIds = Array.from(
    new Set([...onlineIds, ...Object.keys(desktopBooks)]),
  );

  for (const did of allDocIds) {
    const dBook = desktopBooks[did];
    if (!dBook) continue;
    const isOnlineBook = onlineIdSet.has(did) || Boolean(dBook.isOnline);

    // 1. Find matching My Library book
    const match = findMatch(did, dBook);

    if (!match || !match.data.pdf_url) {
      if (isOnlineBook) {
        needUpload.push(did);
      }
      continue;
    }

    const bookId = match.id;
    const bookData = match.data;
    if (isOnlineBook && !bookData.cover_url) {
      needCover.push({ docId: did, bookId });
    }
    matchedBooksSummary.push({
      desktopDocId: did,
      libraryBookId: bookId,
      title: String(bookData.title ?? dBook.title ?? "Untitled"),
    });

    // Stamp desktop_doc_id onto the library book if matched by title
    if (bookData.desktop_doc_id !== did) {
      pendingWrites.push({
        ref: adminDb.collection("books").doc(bookId),
        mode: "update",
        data: {
          desktop_doc_id: did,
          ...(dBook.fileSig ? { desktop_file_sig: dBook.fileSig } : {}),
          ...(dBook.course && !bookData.course_tag
            ? { course_tag: dBook.course }
            : {}),
          updated_at: FieldValue.serverTimestamp(),
        },
      });
    }

    // 2. Two-way merge reading_progress/{ownerUid}_{bookId} (from preloaded map!)
    const progRef = adminDb
      .collection("reading_progress")
      .doc(`${ownerUid}_${bookId}`);
    const existingProg = progByBookId.get(bookId);
    const progExists = Boolean(existingProg);
    const prog = (existingProg ?? {}) as Record<string, unknown>;

    const cloudUpdatedMs =
      (
        prog.last_read_at as { toMillis?: () => number } | undefined
      )?.toMillis?.() ?? 0;
    const cloudUpdatedSec = Math.floor(cloudUpdatedMs / 1000);

    const dPlace = dBook.place ?? {};
    const dPlaceSec = Number(dPlace.updatedAt ?? 0);
    const dPage1 = Math.max(1, Number(dPlace.page ?? 0) + 1); // Desktop is 0-indexed, Web is 1-indexed
    const cPage1 = Math.max(1, Number(prog.current_page ?? 1));

    const writePatch: Record<string, unknown> = {
      user_id: ownerUid,
      book_id: bookId,
    };
    let shouldWriteCloud = false;

    // Reflection / Mastery Exercise two-way merge (latest completedAt / updatedAt wins)
    const cloudRefl =
      prog.completion_reflection && typeof prog.completion_reflection === "object"
        ? (prog.completion_reflection as Record<string, unknown>)
        : null;
    const cReflCompletedMs = Number(cloudRefl?.completed_at ?? 0);
    const cReflUpdatedMs = Math.max(
      Number(cloudRefl?.draft_updated_at ?? 0),
      cReflCompletedMs,
    );
    const dRefl =
      dBook.reflection && typeof dBook.reflection === "object"
        ? dBook.reflection
        : null;
    const dReflCompletedMs = Number(dRefl?.completedAt ?? 0) * (Number(dRefl?.completedAt ?? 0) > 0 && Number(dRefl?.completedAt ?? 0) < 10_000_000_000 ? 1000 : 1);
    const dReflUpdatedMs = Math.max(
      Number(dRefl?.updatedAt ?? 0) * (Number(dRefl?.updatedAt ?? 0) > 0 && Number(dRefl?.updatedAt ?? 0) < 10_000_000_000 ? 1000 : 1),
      dReflCompletedMs,
    );
    let mergedReflCompletedMs = cReflCompletedMs;
    let mergedDesktopRefl: DesktopBookPayload["reflection"] = dRefl;

    const desktopReflWins =
      Boolean(dRefl) &&
      ((dReflCompletedMs > 0 && cReflCompletedMs === 0) ||
        (dReflCompletedMs > cReflCompletedMs) ||
        (dReflCompletedMs === cReflCompletedMs && dReflUpdatedMs > cReflUpdatedMs));
    const cloudReflWins =
      Boolean(cloudRefl) &&
      ((cReflCompletedMs > 0 && dReflCompletedMs === 0) ||
        (cReflCompletedMs > dReflCompletedMs) ||
        (cReflCompletedMs === dReflCompletedMs && cReflUpdatedMs > dReflUpdatedMs));

    // Place merge: strictly newer real reading activity ALWAYS wins (forward OR intentional backward chapter jump!).
    // A 15-second skew window handles simultaneous sync jitter by preferring the further-ahead page;
    // a side with updatedAt === 0 (never actively read) never overrides a real reading timestamp.
    let cloudWinsPlace = false;
    if (progExists) {
      const SKEW_SEC = 15;
      if (cloudUpdatedSec > 0 && dPlaceSec === 0) {
        cloudWinsPlace = true;
      } else if (dPlaceSec > 0 && cloudUpdatedSec === 0) {
        cloudWinsPlace = false;
      } else if (cloudUpdatedSec > dPlaceSec + SKEW_SEC) {
        cloudWinsPlace = true;
      } else if (dPlaceSec > cloudUpdatedSec + SKEW_SEC) {
        cloudWinsPlace = false;
      } else if (cPage1 !== dPage1) {
        cloudWinsPlace = cPage1 > dPage1;
      } else {
        const dSent = Number(dPlace.sentence ?? 0);
        const cSent = Number(prog.current_sentence ?? 0);
        cloudWinsPlace = cSent >= dSent;
      }
    }

    if (desktopReflWins && dRefl) {
      const nextCompletedMs = dReflCompletedMs > 0 ? dReflCompletedMs : undefined;
      mergedReflCompletedMs = nextCompletedMs ?? cReflCompletedMs;
      writePatch.completion_reflection = {
        core_thesis: String(dRefl.coreThesis ?? "").slice(0, 20000),
        lessons_learned: String(dRefl.lessonsLearned ?? "").slice(0, 50000),
        action_commitments: String(dRefl.actionCommitments ?? dRefl.actions ?? "").slice(0, 50000),
        favorite_quotes: String(dRefl.favoriteQuotes ?? "").slice(0, 50000),
        ...(typeof dRefl.rating === "number" ? { rating: dRefl.rating } : {}),
        draft_updated_at: dReflUpdatedMs || Date.now(),
        ...(nextCompletedMs ? { completed_at: nextCompletedMs } : {}),
      };
      if (nextCompletedMs) {
        writePatch.status = "finished";
        writePatch.current_percent = 100;
        writePatch.finished_at = FieldValue.serverTimestamp();
      }
      shouldWriteCloud = true;
    } else if (cloudReflWins && cloudRefl) {
      mergedReflCompletedMs = cReflCompletedMs;
      const cloudActionsStr = String(cloudRefl.action_commitments ?? "");
      mergedDesktopRefl = {
        coreThesis: String(cloudRefl.core_thesis ?? ""),
        lessonsLearned: String(cloudRefl.lessons_learned ?? ""),
        actionCommitments: cloudActionsStr,
        actions: cloudActionsStr,
        favoriteQuotes: String(cloudRefl.favorite_quotes ?? ""),
        ...(typeof cloudRefl.rating === "number" ? { rating: cloudRefl.rating } : {}),
        updatedAt: Math.floor(cReflUpdatedMs / 1000),
        completedAt: cReflCompletedMs > 0 ? Math.floor(cReflCompletedMs / 1000) : 0,
      };
    }

    const reflectionCompleted = mergedReflCompletedMs > 0;
    const hasDesktopProgress = dPage1 > 1 || Number(dPlace.sentence ?? 0) > 0;
    if (
      !cloudWinsPlace &&
      (dPlaceSec > 0 || (!progExists && hasDesktopProgress))
    ) {
      const totalPages = Number(bookData.page_count ?? dBook.pageCount ?? 0);
      writePatch.current_page = dPage1;
      writePatch.max_page_reached = Math.max(
        Number(prog.max_page_reached ?? 0),
        dPage1,
      );
      if (totalPages > 0) {
        const rawPct = Math.min(100, Math.round((dPage1 / totalPages) * 100));
        writePatch.current_percent = reflectionCompleted
          ? rawPct
          : Math.min(95, rawPct);
      }
      if (typeof dPlace.sentence === "number") {
        writePatch.current_sentence = dPlace.sentence;
      }
      if (dPlace.word !== undefined) writePatch.current_word = dPlace.word;
      if (
        !prog.status ||
        prog.status === "want_to_read" ||
        (prog.status === "paused" && dPlaceSec > cloudUpdatedSec)
      ) {
        writePatch.status = "currently_reading";
      }
      if (!prog.started_at) {
        writePatch.started_at =
          dPlaceSec > 0
            ? Timestamp.fromMillis(Math.min(Date.now(), dPlaceSec * 1000))
            : FieldValue.serverTimestamp();
      }
      writePatch.last_read_at =
        dPlaceSec > 0
          ? Timestamp.fromMillis(
              Math.max(cloudUpdatedMs, Math.min(Date.now(), dPlaceSec * 1000)),
            )
          : FieldValue.serverTimestamp();
      shouldWriteCloud = true;
    }

    // Voice preference
    const dVoiceSec = Number(dBook.voiceUpdatedAt ?? 0);
    if (dBook.voice && (dVoiceSec >= cloudUpdatedSec || !prog.preferred_voice)) {
      writePatch.preferred_voice = dBook.voice;
      shouldWriteCloud = true;
    }

    // Studied chapters union (additive so no completion is ever lost)
    const cloudStudied = Array.isArray(prog.studied_chapters)
      ? (prog.studied_chapters as string[])
      : [];
    const desktopStudied = Array.isArray(dBook.studied) ? dBook.studied : [];
    const unionStudied = Array.from(
      new Set([...cloudStudied, ...desktopStudied]),
    ).slice(0, 1000);
    if (unionStudied.length !== cloudStudied.length) {
      writePatch.studied_chapters = unionStudied;
      shouldWriteCloud = true;
    }

    // Bookmarks merge (dedupe by 1-indexed page)
    const cloudBms = Array.isArray(prog.bookmarks)
      ? (prog.bookmarks as StudioBookmark[])
      : [];
    const desktopBms: StudioBookmark[] = Array.isArray(dBook.bookmarks)
      ? dBook.bookmarks.map((b) => ({
          page: Math.max(1, Number(b.page ?? 0) + 1),
          title: String(
            b.title || b.label || `Page ${Number(b.page ?? 0) + 1}`,
          ),
          created_at_ms: Number(b.createdAt ?? Date.now()),
        }))
      : [];
    const bmByPage = new Map<number, StudioBookmark>();
    for (const b of [...desktopBms, ...cloudBms]) {
      bmByPage.set(b.page, b);
    }
    const mergedBms = Array.from(bmByPage.values()).sort(
      (a, b) => a.page - b.page,
    );
    if (mergedBms.length !== cloudBms.length) {
      writePatch.bookmarks = mergedBms.slice(0, 500);
      shouldWriteCloud = true;
    }

    // 3. Read unified book_notes for this user+book from preloaded map (0 extra RPCs!)
    const bookNoteDocs = notesByBookId.get(bookId) ?? [];

    const existingNoteDocs = new Map<string, Record<string, unknown>>();
    const cloudPageNotes: Record<
      string,
      { text: string; updatedSec: number; docId: string }
    > = {};
    let maxCloudNoteSec = 0;

    for (const nd of bookNoteDocs) {
      const ndata = nd.data;
      existingNoteDocs.set(nd.id, ndata);
      const anchor = (ndata.anchor ?? {}) as Record<string, unknown>;
      const page1 = typeof anchor.page === "number" ? anchor.page : null;
      const bodyText = typeof ndata.body === "string" ? ndata.body.trim() : "";
      const noteType = String(ndata.type ?? "");
      const upMs =
        (
          ndata.updated_at as { toMillis?: () => number } | undefined
        )?.toMillis?.() ??
        (
          ndata.created_at as { toMillis?: () => number } | undefined
        )?.toMillis?.() ??
        0;
      const upSec = Math.floor(upMs / 1000);
      if (upSec > maxCloudNoteSec) maxCloudNoteSec = upSec;

      // Only map non-highlight page notes into Desktop's page-notes dict
      if (
        page1 !== null &&
        page1 >= 1 &&
        bodyText &&
        noteType !== "highlight" &&
        !nd.id.startsWith(`${ownerUid}_deskhl_`)
      ) {
        const page0Key = String(page1 - 1);
        const prev = cloudPageNotes[page0Key];
        if (
          !prev ||
          nd.id.startsWith(`${ownerUid}_desk_`) ||
          upSec >= prev.updatedSec
        ) {
          cloudPageNotes[page0Key] = {
            text: bodyText,
            updatedSec: upSec,
            docId: nd.id,
          };
        }
      }
    }

    // 4. Two-way merge Desktop Annotations (0-indexed pages) <-> Web ink_annotations (1-indexed) + book_notes!
    const cloudInk1 =
      prog.ink_annotations && typeof prog.ink_annotations === "object"
        ? (prog.ink_annotations as Record<string, StudioPageAnnotation[]>)
        : {};
    const desktopAnn0 =
      dBook.annotations && typeof dBook.annotations === "object"
        ? dBook.annotations
        : {};

    const nextCloudInk1: Record<string, StudioPageAnnotation[]> = {
      ...cloudInk1,
    };
    const mergedDesktopAnn0: Record<string, StudioPageAnnotation[]> = {};
    let inkChanged = false;

    const addToDesktopAnn0 = (page0Key: string, item: StudioPageAnnotation) => {
      const list = mergedDesktopAnn0[page0Key] ?? [];
      if (!list.some((x) => x.id === item.id)) {
        list.push(item);
        mergedDesktopAnn0[page0Key] = list;
      }
    };

    // Process incoming desktop annotations (0-indexed keys -> 1-indexed web pages)
    for (const [page0Key, list] of Object.entries(desktopAnn0)) {
      if (!Array.isArray(list)) continue;
      const page0 = Number(page0Key);
      if (!Number.isInteger(page0) || page0 < 0) continue;
      const page1 = page0 + 1;
      const page1Key = String(page1);

      for (const item of list) {
        if (!item || typeof item !== "object" || !item.id) continue;
        addToDesktopAnn0(page0Key, item);

        // Ink strokes & direct callouts go into reading_progress.ink_annotations (1-indexed!)
        if (item.type === "ink" || item.type === "text") {
          const curList = nextCloudInk1[page1Key] ?? [];
          if (!curList.some((x) => x.id === item.id)) {
            nextCloudInk1[page1Key] = [...curList, item];
            inkChanged = true;
          }
        }

        // Highlights, Underlines, and Text Callouts ALSO sync into `book_notes` so they
        // appear in Book Notebook, PDFReader highlights, AND Daily Recall!
        const quoteText = typeof item.quote === "string" ? item.quote.trim() : "";
        const rawNoteField = (item as unknown as Record<string, unknown>).note;
        const commentText =
          typeof item.comment === "string" && item.comment.trim()
            ? item.comment.trim()
            : typeof rawNoteField === "string" && rawNoteField.trim()
              ? rawNoteField.trim()
              : typeof item.text === "string"
                ? item.text.trim()
                : "";

        if (
          (item.type === "highlight" ||
            item.type === "underline" ||
            item.type === "box" ||
            item.type === "text") &&
          (quoteText || commentText || item.type === "box")
        ) {
          const hlDocId = `${ownerUid}_deskhl_${bookId}_${safeDocIdPart(item.id)}`;
          const prevNote = existingNoteDocs.get(hlDocId);
          const hexColor = SWATCH_TO_HEX[item.color] ?? "#E8C766";
          const noteRects = desktopRectsToNoteRects(item.rects);
          // Any highlight/underline carrying a personal comment is promoted to "insight"
          // so personal notes stand out clearly alongside highlights (while keeping rects on-page!).
          const noteType =
            item.type === "text"
              ? "reflection"
              : commentText
                ? "insight"
                : "highlight";

          const needsWrite =
            !prevNote ||
            String(prevNote.type ?? "") !== noteType ||
            String(prevNote.quote ?? "") !== quoteText ||
            String(prevNote.body ?? "") !== commentText;

          if (needsWrite) {
            pendingWrites.push({
              ref: adminDb.collection("book_notes").doc(hlDocId),
              mode: "setMerge",
              data: {
                user_id: ownerUid,
                book_id: bookId,
                user_book: `${ownerUid}_${bookId}`,
                type: noteType,
                color: hexColor,
                quote: quoteText.slice(0, 45000),
                body: commentText.slice(0, 90000),
                done: null,
                starred: Boolean(prevNote?.starred ?? false),
                underline: item.type === "underline",
                box: item.type === "box",
                anchor: {
                  medium: "pdf",
                  page: page1,
                  chapter_index: null,
                  chapter_title: null,
                  paragraph_index: null,
                  cfi: null,
                  cfi_range: null,
                  audio_seconds: null,
                  rects: noteRects,
                },
                order:
                  typeof prevNote?.order === "number"
                    ? prevNote.order
                    : page1 * 1000 + syncedHighlightsCount,
                updated_at: FieldValue.serverTimestamp(),
                ...(prevNote
                  ? {}
                  : { created_at: FieldValue.serverTimestamp() }),
              },
            });
            syncedHighlightsCount += 1;
          }
        }
      }
    }

    // Push Web ink_annotations (1-indexed) back into Desktop mergedDesktopAnn0 (0-indexed)
    for (const [page1Key, list] of Object.entries(nextCloudInk1)) {
      const page1 = Number(page1Key);
      if (!Number.isInteger(page1) || page1 < 1 || !Array.isArray(list)) continue;
      const page0Key = String(page1 - 1);
      for (const item of list) {
        if (item && typeof item === "object" && item.id) {
          addToDesktopAnn0(page0Key, item);
        }
      }
    }

    // Push Web book_notes PDF highlights back into Desktop mergedDesktopAnn0 (0-indexed)
    for (const [ndId, ndata] of existingNoteDocs.entries()) {
      if (ndId.startsWith(`${ownerUid}_deskhl_`)) continue;
      const anchor = (ndata.anchor ?? {}) as Record<string, unknown>;
      const page1 = typeof anchor.page === "number" ? anchor.page : null;
      const rects = anchor.rects as NoteRect[] | null | undefined;
      if (
        anchor.medium === "pdf" &&
        page1 &&
        page1 >= 1 &&
        Array.isArray(rects) &&
        rects.length > 0
      ) {
        const dRects = noteRectsToDesktopRects(rects);
        if (!dRects) continue;
        addToDesktopAnn0(String(page1 - 1), {
          id: `web_${ndId}`,
          type: ndata.box ? "box" : ndata.underline ? "underline" : "highlight",
          color: hexToSwatch(
            typeof ndata.color === "string" ? ndata.color : null,
          ),
          rects: dRects,
          quote: typeof ndata.quote === "string" ? ndata.quote : undefined,
          comment: typeof ndata.body === "string" ? ndata.body : undefined,
        });
      }
    }

    if (inkChanged) {
      writePatch.ink_annotations = nextCloudInk1;
      shouldWriteCloud = true;
    }

    if (shouldWriteCloud) {
      writePatch.updated_at = FieldValue.serverTimestamp();
      pendingWrites.push({
        ref: progRef,
        mode: "setMerge",
        data: writePatch,
      });
    }

    // 5. Two-way merge Desktop page notes <-> Web book_notes
    const desktopNotesRaw =
      dBook.notes && typeof dBook.notes === "object" ? dBook.notes : {};
    const dNotesSec = Number(dBook.notesUpdatedAt ?? 0);

    const mergedPageNotes: Record<string, string> = {};
    for (const [k, v] of Object.entries(cloudPageNotes)) {
      mergedPageNotes[k] = v.text;
    }

    for (const [page0Key, rawVal] of Object.entries(desktopNotesRaw)) {
      const page0 = Number(page0Key);
      if (!Number.isInteger(page0) || page0 < 0) continue;
      const text =
        typeof rawVal === "string"
          ? rawVal.trim()
          : rawVal &&
              typeof rawVal === "object" &&
              typeof (rawVal as { text?: unknown }).text === "string"
            ? String((rawVal as { text?: string }).text).trim()
            : "";
      const existingCloud = cloudPageNotes[page0Key];
      const noteDocId = `${ownerUid}_desk_${bookId}_p${page0 + 1}`;
      if (text) {
        if (
          !existingCloud ||
          dNotesSec === 0 ||
          dNotesSec >= existingCloud.updatedSec
        ) {
          mergedPageNotes[page0Key] = text;
          if (existingCloud?.text !== text) {
            pendingWrites.push({
              ref: adminDb.collection("book_notes").doc(noteDocId),
              mode: "setMerge",
              data: {
                user_id: ownerUid,
                book_id: bookId,
                user_book: `${ownerUid}_${bookId}`,
                type: "reflection",
                color: null,
                quote: "",
                body: text,
                done: null,
                starred: false,
                anchor: {
                  medium: "pdf",
                  page: page0 + 1,
                  chapter_index: null,
                  chapter_title: null,
                  paragraph_index: null,
                  cfi: null,
                  cfi_range: null,
                  audio_seconds: null,
                  rects: null,
                },
                order: (page0 + 1) * 1000,
                updated_at: FieldValue.serverTimestamp(),
                ...(existingCloud
                  ? {}
                  : { created_at: FieldValue.serverTimestamp() }),
              },
            });
            syncedNotesCount += 1;
          }
        }
      }
    }

    // 6. Return merged state to Desktop (1-indexed web -> 0-indexed desktop)
    const finalPage1 = cloudWinsPlace ? cPage1 : dPage1;
    mergedBooks[did] = {
      libraryBookId: bookId,
      place: {
        page: Math.max(0, finalPage1 - 1),
        sentence: Number(
          cloudWinsPlace
            ? (prog.current_sentence ?? 0)
            : (dPlace.sentence ?? 0),
        ),
        word: cloudWinsPlace
          ? (prog.current_word ?? null)
          : (dPlace.word ?? null),
        updatedAt: Math.max(cloudUpdatedSec, dPlaceSec),
      },
      voice: String(
        writePatch.preferred_voice ??
          prog.preferred_voice ??
          dBook.voice ??
          "Ava",
      ),
      voiceUpdatedAt: Math.max(cloudUpdatedSec, dVoiceSec),
      studied: unionStudied,
      studiedUpdatedAt: Math.max(
        cloudUpdatedSec,
        Number(dBook.studiedUpdatedAt ?? 0),
      ),
      bookmarks: mergedBms.map((b) => ({
        page: Math.max(0, b.page - 1),
        title: b.title,
        createdAt: b.created_at_ms,
      })),
      bookmarksUpdatedAt: Math.max(
        cloudUpdatedSec,
        Number(dBook.bookmarksUpdatedAt ?? 0),
      ),
      notes: mergedPageNotes,
      notesUpdatedAt: Math.max(maxCloudNoteSec, dNotesSec, cloudUpdatedSec),
      annotations: mergedDesktopAnn0,
      annotationsUpdatedAt: Math.max(
        maxCloudNoteSec,
        cloudUpdatedSec,
        Number(dBook.annotationsUpdatedAt ?? 0),
      ),
      ...(mergedDesktopRefl ? { reflection: mergedDesktopRefl } : {}),
    };
  }

  // Invalidate warm catalog cache whenever books are added/repaired/uploaded so the immediate follow-up exchange sees fresh data
  if (catalogMutated || needUpload.length > 0) {
    cachedBooksCatalog = null;
  }

  // Commit all accumulated Firestore writes & self-healing deletes in parallel batches of 400 (sub-second!)
  const totalOps = pendingWrites.length + pendingDeletes.length;
  if (totalOps > 0) {
    USER_SYNC_CACHE.delete(ownerUid);
    try {
      const CHUNK = 400;
      const allOps: Array<
        | { kind: "write"; ref: DocumentReference; data: Record<string, unknown>; mode: "setMerge" | "update" }
        | { kind: "delete"; ref: DocumentReference }
      > = [
        ...pendingWrites.map((w) => ({ kind: "write" as const, ...w })),
        ...pendingDeletes.map((ref) => ({ kind: "delete" as const, ref })),
      ];
      const commits: Promise<unknown>[] = [];
      for (let i = 0; i < allOps.length; i += CHUNK) {
        const batch = adminDb.batch();
        for (const op of allOps.slice(i, i + CHUNK)) {
          if (op.kind === "delete") batch.delete(op.ref);
          else if (op.mode === "update") batch.update(op.ref, op.data);
          else batch.set(op.ref, op.data, { merge: true });
        }
        commits.push(batch.commit());
      }
      await Promise.all(commits);
    } catch (err) {
      if (isFirestoreQuotaErr(err)) {
        return NextResponse.json(
          {
            error:
              "Firebase daily free-tier quota reached while saving sync updates; resets automatically at midnight PT (8:00 AM WAT).",
          },
          { status: 429 },
        );
      }
      throw err;
    }
  }

  return NextResponse.json({
    ok: true,
    platform: "my-library-studio",
    needUpload,
    needCover,
    matched: matchedBooksSummary,
    repairedBindings,
    stats: {
      matchedCount: matchedBooksSummary.length,
      syncedNotesCount,
      syncedHighlightsCount,
      needUploadCount: needUpload.length,
      repairedCount: repairedBindings.length,
    },
    merged: {
      books: mergedBooks,
    },
  });
}
