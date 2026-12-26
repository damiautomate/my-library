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
const PUBLISHED_CACHE_KEY = "ml.publishedBooks.v1";
const PUBLISHED_TTL_MS = 5 * 60 * 1000;

let memPublishedBooks: Book[] | null = null;
let memPublishedFetchedAt = 0;
let inFlightPublished: Promise<Book[]> | null = null;

/** Instant synchronous lookup of cached published books (memory -> sessionStorage) for 0ms Today rendering. */
export function getCachedPublishedBooks(): Book[] {
  if (memPublishedBooks && memPublishedBooks.length > 0) {
    return memPublishedBooks;
  }
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(PUBLISHED_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Book[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      memPublishedBooks = parsed;
      return parsed;
    }
  } catch {}
  return [];
}

function writePublishedCache(books: Book[]): void {
  memPublishedBooks = books;
  if (typeof window === "undefined") return;
  try {
    // Store lightweight metadata fields (omit bulky voice_segments/smart_outline to keep sessionStorage snappy)
    const slim = books.map((b) => ({
      id: b.id,
      title: b.title,
      subtitle: b.subtitle,
      authors: b.authors,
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
    window.sessionStorage.setItem(PUBLISHED_CACHE_KEY, JSON.stringify(slim));
  } catch {}
}

export function clearPublishedBooksCache(): void {
  memPublishedBooks = null;
  memPublishedFetchedAt = 0;
  inFlightPublished = null;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PUBLISHED_CACHE_KEY);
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
  const isAllPublished =
    opts.status === "published" && !opts.room && !opts.domain && !opts.stage;

  // Reuse fresh 5-minute in-memory catalog across route transitions (saves ~55 Firestore reads per click!)
  if (
    isAllPublished &&
    !opts.forceRefresh &&
    memPublishedBooks &&
    Date.now() - memPublishedFetchedAt < PUBLISHED_TTL_MS
  ) {
    return memPublishedBooks;
  }
  if (isAllPublished && !opts.forceRefresh && inFlightPublished) {
    return inFlightPublished;
  }

  const runFetch = async (): Promise<Book[]> => {
    const constraints: QueryConstraint[] = [];
    if (opts.status) constraints.push(where("status", "==", opts.status));
    if (opts.room) constraints.push(where("rooms", "array-contains", opts.room));
    if (opts.domain)
      constraints.push(where("life_domains", "array-contains", opts.domain));
    if (opts.stage)
      constraints.push(where("life_stages", "array-contains", opts.stage));

    const q = query(collection(db, BOOKS), ...constraints);
    const snap = await getDocs(q);
    const books = snap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as BookDoc) }) as Book,
    );

    books.sort((a, b) => {
      const at = (a.added_at as Timestamp | undefined)?.toMillis?.() ?? 0;
      const bt = (b.added_at as Timestamp | undefined)?.toMillis?.() ?? 0;
      return bt - at;
    });

    if (isAllPublished) {
      memPublishedFetchedAt = Date.now();
      writePublishedCache(books);
    }

    return books;
  };

  if (isAllPublished) {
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
