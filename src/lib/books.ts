import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  Timestamp,
  QueryConstraint,
} from "firebase/firestore";
import { db } from "./firebase/client";
import type { Book, BookDoc, BookStatus } from "./types";
import type { LifeDomain, LifeStage, Room } from "./taxonomy";

const BOOKS = "books";
const PUBLISHED_CACHE_PREFIX = "ml.visibleBooks.v2";
const PUBLISHED_TTL_MS = 5 * 60 * 1000;

interface BooksViewerContext {
  uid: string | null;
  isAdmin: boolean;
  canSeeLibrary: boolean;
}

let viewerCtx: BooksViewerContext = {
  uid: null,
  isAdmin: false,
  canSeeLibrary: true,
};

let memPublishedBooks: Book[] | null = null;
let memPublishedFetchedAt = 0;
let memCacheKey = "";
let inFlightPublished: Promise<Book[]> | null = null;

function currentCacheKey(): string {
  return `${PUBLISHED_CACHE_PREFIX}.${viewerCtx.uid ?? "anon"}.${viewerCtx.isAdmin ? "a" : viewerCtx.canSeeLibrary ? "l" : "p"}`;
}

/** Synced automatically from AuthProvider whenever the signed-in user or their library visibility changes. */
export function setBooksViewerContext(next: BooksViewerContext): void {
  const changed =
    next.uid !== viewerCtx.uid ||
    next.isAdmin !== viewerCtx.isAdmin ||
    next.canSeeLibrary !== viewerCtx.canSeeLibrary;
  viewerCtx = next;
  if (changed) {
    memPublishedBooks = null;
    memPublishedFetchedAt = 0;
    memCacheKey = "";
    inFlightPublished = null;
  }
}

/** Instant synchronous lookup of cached visible books (memory -> user-scoped sessionStorage) for 0ms Today rendering. */
export function getCachedPublishedBooks(): Book[] {
  const key = currentCacheKey();
  if (memPublishedBooks && memCacheKey === key && memPublishedBooks.length > 0) {
    return memPublishedBooks;
  }
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Book[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      memPublishedBooks = parsed;
      memCacheKey = key;
      return parsed;
    }
  } catch {}
  return [];
}

function writePublishedCache(books: Book[]): void {
  const key = currentCacheKey();
  memPublishedBooks = books;
  memCacheKey = key;
  if (typeof window === "undefined") return;
  try {
    const slim = books.map((b) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      authors: b.authors,
      owner_uid: b.owner_uid,
      owner_name: b.owner_name,
      shared_with: b.shared_with,
      cover_url: b.cover_url,
      page_count: b.page_count,
      rooms: b.rooms,
      spiritual_pillars: b.spiritual_pillars,
      spiritual_subcategories: b.spiritual_subcategories,
      life_domains: b.life_domains,
      life_stages: b.life_stages,
      pdf_url: b.pdf_url,
      epub_url: b.epub_url,
      status: b.status,
      language: b.language,
      reader_level: b.reader_level,
      reading_modes: b.reading_modes,
      cultural_contexts: b.cultural_contexts,
      outcomes: b.outcomes,
      fields: b.fields,
      pairs_with: b.pairs_with,
      parent_books: b.parent_books,
      child_books: b.child_books,
    }));
    window.sessionStorage.setItem(key, JSON.stringify(slim));
  } catch {}
}

export function clearPublishedBooksCache(): void {
  memPublishedBooks = null;
  memPublishedFetchedAt = 0;
  memCacheKey = "";
  inFlightPublished = null;
  if (typeof window === "undefined") return;
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k && (k.startsWith(PUBLISHED_CACHE_PREFIX) || k === "ml.publishedBooks.v1")) {
        window.sessionStorage.removeItem(k);
      }
    }
  } catch {}
}

/** Generate a new book ID without writing anything — used to pre-allocate
 *  before file uploads on the new-book form. */
export function newBookId(): string {
  return doc(collection(db, BOOKS)).id;
}

/** Default values for fields that must always be arrays. */
function withDefaults(input: Partial<BookDoc>): Partial<BookDoc> {
  return {
    authors: [],
    life_domains: [],
    life_stages: [],
    rooms: [],
    reading_modes: [],
    cultural_contexts: [],
    outcomes: [],
    fields: [],
    pairs_with: [],
    parent_books: [],
    child_books: [],
    language: "en",
    ...input,
  };
}

export async function createBook(
  data: Partial<BookDoc>,
  adminUid: string,
): Promise<string> {
  const ref = await addDoc(collection(db, BOOKS), {
    ...withDefaults(data),
    added_by: adminUid,
    added_at: serverTimestamp(),
    updated_at: serverTimestamp(),
    status: data.status ?? "draft",
  });
  clearPublishedBooksCache();
  return ref.id;
}

/** Variant: writes to an already-chosen ID (so file uploads can target it). */
export async function createBookWithId(
  id: string,
  data: Partial<BookDoc>,
  adminUid: string,
): Promise<void> {
  await setDoc(doc(db, BOOKS, id), {
    ...withDefaults(data),
    added_by: adminUid,
    added_at: serverTimestamp(),
    updated_at: serverTimestamp(),
    status: data.status ?? "draft",
  });
  clearPublishedBooksCache();
}

export async function updateBook(
  id: string,
  data: Partial<BookDoc>,
): Promise<void> {
  await updateDoc(doc(db, BOOKS, id), {
    ...data,
    updated_at: serverTimestamp(),
  });
  clearPublishedBooksCache();
}

export async function archiveBook(id: string): Promise<void> {
  await updateBook(id, { status: "archived" });
  clearPublishedBooksCache();
}

export async function deleteBookForever(id: string): Promise<void> {
  await deleteDoc(doc(db, BOOKS, id));
  clearPublishedBooksCache();
}

/** Instant synchronous lookup of a single published book from cache (0ms render on /book/[id] & /read). */
export function getCachedBook(id: string): Book | null {
  const list = getCachedPublishedBooks();
  return list.find((b) => b.id === id) ?? null;
}

export async function getBook(id: string): Promise<Book | null> {
  const snap = await getDoc(doc(db, BOOKS, id));
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as BookDoc) };
}

export interface ListBooksOptions {
  status?: BookStatus;
  room?: Room;
  domain?: LifeDomain;
  stage?: LifeStage;
}

export async function listBooks(
  opts: ListBooksOptions & { forceRefresh?: boolean } = {},
): Promise<Book[]> {
  const isMemberCatalogFetch = opts.status === "published";
  const isAllVisible =
    isMemberCatalogFetch && !opts.room && !opts.domain && !opts.stage;
  const key = currentCacheKey();

  // Reuse fresh 5-minute in-memory catalog across route transitions (including room/domain/stage views!)
  if (
    isMemberCatalogFetch &&
    !opts.forceRefresh &&
    memPublishedBooks &&
    memCacheKey === key &&
    Date.now() - memPublishedFetchedAt < PUBLISHED_TTL_MS
  ) {
    let cached = memPublishedBooks;
    if (opts.room) cached = cached.filter((b) => (b.rooms ?? []).includes(opts.room!));
    if (opts.domain) cached = cached.filter((b) => (b.life_domains ?? []).includes(opts.domain!));
    if (opts.stage) cached = cached.filter((b) => (b.life_stages ?? []).includes(opts.stage!));
    return cached;
  }
  if (isAllVisible && !opts.forceRefresh && inFlightPublished) {
    return inFlightPublished;
  }

  const runFetch = async (): Promise<Book[]> => {
    let books: Book[];

    if (isMemberCatalogFetch) {
      // Viewer-scoped queries (100% Firestore-rule-provable):
      // 1. Shared published library (only if admin OR canSeeLibrary is ON)
      // 2. Member's own uploaded personal books (owner_uid == uid)
      // 3. Books explicitly shared with this user (shared_with array-contains uid)
      const uid = viewerCtx.uid;
      const includeSharedLibrary = viewerCtx.isAdmin || viewerCtx.canSeeLibrary;
      const queries: Array<Promise<Book[]>> = [];

      if (includeSharedLibrary) {
        queries.push(
          getDocs(query(collection(db, BOOKS), where("status", "==", "published")))
            .then((s) => s.docs.map((d) => ({ id: d.id, ...(d.data() as BookDoc) }) as Book))
            .catch(() => []),
        );
      }
      if (uid) {
        queries.push(
          getDocs(query(collection(db, BOOKS), where("owner_uid", "==", uid)))
            .then((s) => s.docs.map((d) => ({ id: d.id, ...(d.data() as BookDoc) }) as Book))
            .catch(() => []),
        );
        queries.push(
          getDocs(query(collection(db, BOOKS), where("shared_with", "array-contains", uid)))
            .then((s) => s.docs.map((d) => ({ id: d.id, ...(d.data() as BookDoc) }) as Book))
            .catch(() => []),
        );
      }

      const batches = await Promise.all(queries);
      const dedup = new Map<string, Book>();
      for (const batch of batches) {
        for (const b of batch) {
          if (b.status === "archived" && !viewerCtx.isAdmin) continue;
          dedup.set(b.id, b);
        }
      }
      books = Array.from(dedup.values());

      // Cache full visible list before applying any room/domain/stage slice
      books.sort((a, b) => {
        const at = (a.added_at as Timestamp | undefined)?.toMillis?.() ?? 0;
        const bt = (b.added_at as Timestamp | undefined)?.toMillis?.() ?? 0;
        return bt - at;
      });
      memPublishedFetchedAt = Date.now();
      writePublishedCache(books);

      if (opts.room) {
        books = books.filter((b) => (b.rooms ?? []).includes(opts.room!));
      }
      if (opts.domain) {
        books = books.filter((b) => (b.life_domains ?? []).includes(opts.domain!));
      }
      if (opts.stage) {
        books = books.filter((b) => (b.life_stages ?? []).includes(opts.stage!));
      }
      return books;
    }

    // Admin catalog listing (all statuses / drafts / archived)
    const constraints: QueryConstraint[] = [];
    if (opts.status) constraints.push(where("status", "==", opts.status));
    if (opts.room) constraints.push(where("rooms", "array-contains", opts.room));
    if (opts.domain)
      constraints.push(where("life_domains", "array-contains", opts.domain));
    if (opts.stage)
      constraints.push(where("life_stages", "array-contains", opts.stage));

    const q = query(collection(db, BOOKS), ...constraints);
    const snap = await getDocs(q);
    books = snap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as BookDoc) }) as Book,
    );

    books.sort((a, b) => {
      const at = (a.added_at as Timestamp | undefined)?.toMillis?.() ?? 0;
      const bt = (b.added_at as Timestamp | undefined)?.toMillis?.() ?? 0;
      return bt - at;
    });

    return books;
  };

  if (isAllVisible) {
    const p = runFetch().finally(() => {
      if (inFlightPublished === p) inFlightPublished = null;
    });
    inFlightPublished = p;
    return p;
  }

  return runFetch();
}

/** Count books grouped by room — used for the rooms grid badge. */
export async function countBooksByRoom(): Promise<Record<string, number>> {
  const books = await listBooks({ status: "published" });
  const counts: Record<string, number> = {};
  for (const b of books) {
    for (const r of b.rooms ?? []) {
      counts[r] = (counts[r] ?? 0) + 1;
    }
  }
  return counts;
}
