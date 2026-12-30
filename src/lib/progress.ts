import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  where,
} from "firebase/firestore";
import { db } from "./firebase/client";
import type {
  CompletionReflection,
  Highlight,
  ReadingProgressDoc,
  ReadingStatus,
  StudioBookmark,
  StudioPageAnnotation,
} from "./types";

const COL = "reading_progress";

/**
 * Sentinel userId for anonymous share-page viewers (Phase 9t). They have no
 * account, so their reading position is persisted to localStorage instead of
 * Firestore. Passing this as the userId to makeDebouncedSaver / saveProgress
 * transparently routes saves to localStorage — the reader components don't
 * need to know whether they're in member or guest mode.
 */
export const GUEST_USER_ID = "__guest__";

function guestKey(bookId: string): string {
  return `ml.guestProgress.${bookId}`;
}

/** Read a guest viewer's locally-saved progress for a book. Returns null when
 * none exists or localStorage is unavailable (SSR / privacy mode). */
export function getGuestProgress(bookId: string): SavePayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(guestKey(bookId));
    return raw ? (JSON.parse(raw) as SavePayload) : null;
  } catch {
    return null;
  }
}

/** Merge-and-save a guest viewer's progress to localStorage. */
function saveGuestProgress(bookId: string, p: SavePayload): void {
  if (typeof window === "undefined") return;
  try {
    const prev = getGuestProgress(bookId) ?? {};
    window.localStorage.setItem(
      guestKey(bookId),
      JSON.stringify({ ...prev, ...p }),
    );
  } catch {
    // localStorage full / blocked — non-fatal, progress just won't persist.
  }
}

function progressId(userId: string, bookId: string): string {
  return `${userId}_${bookId}`;
}

export async function getProgress(
  userId: string,
  bookId: string,
): Promise<ReadingProgressDoc | null> {
  const snap = await getDoc(doc(db, COL, progressId(userId, bookId)));
  return snap.exists() ? (snap.data() as ReadingProgressDoc) : null;
}

export function watchProgress(
  userId: string,
  bookId: string,
  cb: (p: ReadingProgressDoc | null) => void,
): Unsubscribe {
  return onSnapshot(doc(db, COL, progressId(userId, bookId)), (snap) => {
    cb(snap.exists() ? (snap.data() as ReadingProgressDoc) : null);
  });
}

export interface SavePayload {
  current_page?: number;
  current_percent?: number;
  current_cfi?: string;
  current_audio_seconds?: number;
  /** Exact voice position — segment index + seconds within that segment. Used
   * to restore the audio element to the precise pause point on next mount. */
  current_voice_segment_index?: number;
  current_voice_seconds?: number;
  /** Unified Studio Neural cursor & study extensions */
  current_sentence?: number;
  current_word?: number | null;
  preferred_voice?: string;
  studied_chapters?: string[];
  bookmarks?: StudioBookmark[];
  ink_annotations?: Record<string, StudioPageAnnotation[]>;
  /** Book completion reflection / mastery exercise */
  completion_reflection?: CompletionReflection;
  /** Incremental minutes actively spent in this session delta. */
  minutes_delta?: number;
}

// Per-session caches that cut Firestore reads & user-doc writes during reading by ~98%
const stampedReadingDayByUser = new Map<string, string>();
const knownProgressMeta = new Map<
  string,
  { exists: boolean; maxPage: number; status: ReadingStatus; hasStartedAt: boolean; hasCompletedReflection: boolean }
>();

/** True only when the reader has actually submitted the Book Completion Exercise. */
export function hasCompletedBookReflection(
  progress: Pick<ReadingProgressDoc, "completion_reflection"> | null | undefined,
): boolean {
  return Boolean(progress?.completion_reflection?.completed_at);
}

/**
 * Display percentage enforcing the Mastery Gate: caps at 95% until the Book
 * Completion Exercise (what you learned) has been submitted.
 */
export function effectiveProgressPercent(
  progress: Pick<ReadingProgressDoc, "current_percent" | "completion_reflection"> | null | undefined,
): number {
  const raw = Math.max(0, Math.min(100, Math.round(progress?.current_percent ?? 0)));
  if (hasCompletedBookReflection(progress)) return 100;
  return Math.min(95, raw);
}

/** True when a book is at >=95% or marked finished, but still awaits the written reflection. */
export function needsCompletionReflection(
  progress: Pick<ReadingProgressDoc, "current_percent" | "status" | "completion_reflection"> | null | undefined,
): boolean {
  if (!progress || hasCompletedBookReflection(progress)) return false;
  return (progress.current_percent ?? 0) >= 95 || progress.status === "finished";
}

/**
 * Save reading progress. On first save for a book, marks the user as currently
 * reading and stamps started_at. Always touches last_read_at.
 */
export async function saveProgress(
  userId: string,
  bookId: string,
  payload: SavePayload,
): Promise<void> {
  if (userId === GUEST_USER_ID) {
    saveGuestProgress(bookId, payload);
    return;
  }

  const docKey = progressId(userId, bookId);
  const ref = doc(db, COL, docKey);

  // Stamp today's reading_days AT MOST ONCE per day per session (eliminates thousands of redundant user writes + snapshot fan-out!)
  const today = new Date().toISOString().slice(0, 10);
  if (stampedReadingDayByUser.get(userId) !== today) {
    stampedReadingDayByUser.set(userId, today);
    void setDoc(
      doc(db, "users", userId),
      { reading_days: arrayUnion(today) },
      { merge: true },
    ).catch((e) => console.warn("[progress] reading_days update failed", e));
  }

  let meta = knownProgressMeta.get(docKey);
  if (!meta) {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      meta = {
        exists: false,
        maxPage: 0,
        status: "currently_reading",
        hasStartedAt: false,
        hasCompletedReflection: false,
      };
    } else {
      const d = existing.data() as ReadingProgressDoc;
      meta = {
        exists: true,
        maxPage: d.max_page_reached ?? d.current_page ?? 0,
        status: d.status ?? "currently_reading",
        hasStartedAt: Boolean(d.started_at),
        hasCompletedReflection: Boolean(d.completion_reflection?.completed_at),
      };
    }
    knownProgressMeta.set(docKey, meta);
  }

  const { minutes_delta, ...restPayload } = payload;

  // Enforce Mastery Gate: reading progress alone caps at 95% until the Book Completion Exercise is written!
  const reflectionCompleted =
    Boolean(restPayload.completion_reflection?.completed_at) ||
    meta.hasCompletedReflection;
  if (
    typeof restPayload.current_percent === "number" &&
    !reflectionCompleted &&
    restPayload.current_percent > 95
  ) {
    restPayload.current_percent = 95;
  }

  if (!meta.exists) {
    const initPage = restPayload.current_page ?? 1;
    await setDoc(ref, {
      user_id: userId,
      book_id: bookId,
      status: "currently_reading" satisfies ReadingStatus,
      started_at: serverTimestamp(),
      last_read_at: serverTimestamp(),
      max_page_reached: initPage,
      total_minutes_spent: minutes_delta && minutes_delta > 0 ? minutes_delta : 0,
      ...restPayload,
    });
    knownProgressMeta.set(docKey, {
      exists: true,
      maxPage: initPage,
      status: "currently_reading",
      hasStartedAt: true,
      hasCompletedReflection: Boolean(restPayload.completion_reflection?.completed_at),
    });
    return;
  }

  const touchesReadingLocation =
    restPayload.current_page !== undefined ||
    restPayload.current_cfi !== undefined ||
    restPayload.current_sentence !== undefined ||
    restPayload.current_audio_seconds !== undefined ||
    restPayload.current_voice_segment_index !== undefined ||
    restPayload.completion_reflection !== undefined;
  const next: Record<string, unknown> = {
    ...restPayload,
    ...(touchesReadingLocation
      ? { last_read_at: serverTimestamp() }
      : { updated_at: serverTimestamp() }),
  };
  if (
    typeof restPayload.current_page === "number" &&
    restPayload.current_page > meta.maxPage
  ) {
    next.max_page_reached = restPayload.current_page;
    meta.maxPage = restPayload.current_page;
  }
  if (minutes_delta && minutes_delta > 0) {
    next.total_minutes_spent = increment(minutes_delta);
  }
  if (meta.status === "want_to_read") {
    next.status = "currently_reading";
    meta.status = "currently_reading";
    if (!meta.hasStartedAt) {
      next.started_at = serverTimestamp();
      meta.hasStartedAt = true;
    }
  }
  if (restPayload.completion_reflection?.completed_at) {
    meta.hasCompletedReflection = true;
  }
  await setDoc(ref, next, { merge: true });
}

/**
 * Fast, single-write atomic save for a Book Completion Reflection draft.
 * Avoids extra `getDoc` round-trips and never mutates reading position or status.
 */
export async function saveCompletionReflectionDraft(
  userId: string,
  bookId: string,
  reflection: CompletionReflection,
): Promise<void> {
  if (userId === GUEST_USER_ID) {
    saveGuestProgress(bookId, { completion_reflection: reflection });
    return;
  }
  const docKey = progressId(userId, bookId);
  const ref = doc(db, COL, docKey);
  const cleanReflection: Record<string, unknown> = {
    core_thesis: String(reflection.core_thesis ?? "").slice(0, 20000),
    lessons_learned: String(reflection.lessons_learned ?? "").slice(0, 50000),
    action_commitments: String(reflection.action_commitments ?? "").slice(0, 50000),
    draft_updated_at: reflection.draft_updated_at ?? Date.now(),
    rating:
      typeof reflection.rating === "number" &&
      reflection.rating >= 0 &&
      reflection.rating <= 5
        ? reflection.rating
        : null,
    completed_at:
      typeof reflection.completed_at === "number" && reflection.completed_at > 0
        ? reflection.completed_at
        : null,
  };
  await setDoc(
    ref,
    {
      user_id: userId,
      book_id: bookId,
      completion_reflection: cleanReflection,
      updated_at: serverTimestamp(),
    },
    { merge: true },
  );
}

/** Save final Book Completion Exercise & officially unlock 100% Finished status. */
export async function submitCompletionReflection(
  userId: string,
  bookId: string,
  reflection: CompletionReflection,
): Promise<void> {
  const nowMs = Date.now();
  const finalReflection: CompletionReflection = {
    ...reflection,
    draft_updated_at: nowMs,
    completed_at: nowMs,
  };
  const docKey = progressId(userId, bookId);
  const ref = doc(db, COL, docKey);
  const combinedNotes = [
    reflection.core_thesis?.trim() ? `Core Thesis: ${reflection.core_thesis.trim()}` : "",
    reflection.lessons_learned?.trim() ? `Key Lessons:\n${reflection.lessons_learned.trim()}` : "",
    reflection.action_commitments?.trim() ? `Action Commitments:\n${reflection.action_commitments.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const patch: Record<string, unknown> = {
    user_id: userId,
    book_id: bookId,
    status: "finished" satisfies ReadingStatus,
    current_percent: 100,
    finished_at: serverTimestamp(),
    last_read_at: serverTimestamp(),
    completion_reflection: finalReflection,
    ...(combinedNotes ? { notes: combinedNotes } : {}),
    ...(typeof reflection.rating === "number" ? { rating: reflection.rating } : {}),
  };
  await setDoc(ref, patch, { merge: true });
  const prev = knownProgressMeta.get(docKey);
  knownProgressMeta.set(docKey, {
    exists: true,
    maxPage: prev?.maxPage ?? 1,
    status: "finished",
    hasStartedAt: true,
    hasCompletedReflection: true,
  });
}

export async function setStatus(
  userId: string,
  bookId: string,
  status: ReadingStatus,
): Promise<void> {
  const ref = doc(db, COL, progressId(userId, bookId));
  const patch: Partial<ReadingProgressDoc> = {
    user_id: userId,
    book_id: bookId,
    status,
    last_read_at: serverTimestamp() as unknown as ReadingProgressDoc["last_read_at"],
  };
  if (status === "finished") {
    patch.finished_at = serverTimestamp() as unknown as ReadingProgressDoc["finished_at"];
    patch.current_percent = 100;
  }
  if (status === "currently_reading") {
    const existing = await getDoc(ref);
    if (!existing.exists() || !existing.data()?.started_at) {
      patch.started_at = serverTimestamp() as unknown as ReadingProgressDoc["started_at"];
    }
  }
  await setDoc(ref, patch, { merge: true });
}

/** Remove a book completely from the user's personal shelf (deletes their reading_progress doc). */
export async function removeFromShelf(
  userId: string,
  bookId: string,
): Promise<void> {
  await deleteDoc(doc(db, COL, progressId(userId, bookId)));
}

export async function setRatingAndNotes(
  userId: string,
  bookId: string,
  rating: number | null,
  notes: string | null,
): Promise<void> {
  const ref = doc(db, COL, progressId(userId, bookId));
  const patch: Partial<ReadingProgressDoc> = {};
  if (rating !== null) patch.rating = rating;
  if (notes !== null) patch.notes = notes;
  await setDoc(ref, patch, { merge: true });
}

/**
 * Returns a debounced save function. Calls collapse within `wait` ms; the
 * trailing call's payload is the one that gets persisted.
 */
export function makeDebouncedSaver(
  userId: string,
  bookId: string,
  wait = 1500,
): {
  save: (p: SavePayload) => void;
  flush: () => Promise<void>;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: SavePayload | null = null;

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      const payload = pending;
      pending = null;
      timer = null;
      if (payload) {
        try {
          if (userId === GUEST_USER_ID) {
            saveGuestProgress(bookId, payload);
          } else {
            await saveProgress(userId, bookId, payload);
          }
        } catch (e) {
          console.error("[progress] save failed", e);
        }
      }
    }, wait);
  }

  return {
    save(p: SavePayload) {
      pending = { ...(pending ?? {}), ...p };
      schedule();
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (pending) {
        const payload = pending;
        pending = null;
        if (userId === GUEST_USER_ID) {
          saveGuestProgress(bookId, payload);
        } else {
          await saveProgress(userId, bookId, payload);
        }
      }
    },
  };
}

// ----------------------------------------------------------------------------
// List + highlights + notes
// ----------------------------------------------------------------------------

/** All progress docs for one user. Used by My Shelf. */
export async function listUserProgress(
  userId: string,
): Promise<ReadingProgressDoc[]> {
  const snap = await getDocs(
    query(collection(db, COL), where("user_id", "==", userId)),
  );
  return snap.docs.map((d) => d.data() as ReadingProgressDoc);
}

// Shared per-user progress stream with 90s linger so navigating across tabs
// reuses ONE live Firestore listener with zero extra reads!
const sharedUserProgress = new Map<
  string,
  {
    unsub: Unsubscribe;
    listeners: Set<(docs: ReadingProgressDoc[]) => void>;
    latest: ReadingProgressDoc[] | null;
    lingerTimer: ReturnType<typeof setTimeout> | null;
  }
>();

/** Subscribe to all of a user's progress docs (live updates for the shelf). */
export function watchUserProgress(
  userId: string,
  cb: (docs: ReadingProgressDoc[]) => void,
): Unsubscribe {
  let entry = sharedUserProgress.get(userId);
  if (!entry) {
    const listeners = new Set<(docs: ReadingProgressDoc[]) => void>();
    const unsub = onSnapshot(
      query(collection(db, COL), where("user_id", "==", userId)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ReadingProgressDoc);
        const cur = sharedUserProgress.get(userId);
        if (cur) {
          cur.latest = list;
          cur.listeners.forEach((fn) => fn(list));
        }
      },
    );
    entry = { unsub, listeners, latest: null, lingerTimer: null };
    sharedUserProgress.set(userId, entry);
  }
  if (entry.lingerTimer) {
    clearTimeout(entry.lingerTimer);
    entry.lingerTimer = null;
  }
  entry.listeners.add(cb);
  if (entry.latest !== null) {
    cb(entry.latest);
  }
  return () => {
    const cur = sharedUserProgress.get(userId);
    if (!cur) return;
    cur.listeners.delete(cb);
    if (cur.listeners.size === 0) {
      cur.lingerTimer = setTimeout(() => {
        const still = sharedUserProgress.get(userId);
        if (still && still.listeners.size === 0) {
          still.unsub();
          sharedUserProgress.delete(userId);
        }
      }, 90_000);
    }
  };
}

/** Save the free-form notes field. Debounced caller recommended. */
export async function saveNotes(
  userId: string,
  bookId: string,
  notes: string,
): Promise<void> {
  await setDoc(
    doc(db, COL, `${userId}_${bookId}`),
    {
      user_id: userId,
      book_id: bookId,
      notes,
      last_read_at: serverTimestamp(),
    },
    { merge: true },
  );
}

/** A small id helper for highlights — short, sortable, no extra deps. */
function highlightId(): string {
  return `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export interface NewHighlight {
  page?: number;
  cfi?: string;
  text: string;
  note?: string;
  color?: Highlight["color"];
}

export async function addHighlight(
  userId: string,
  bookId: string,
  h: NewHighlight,
): Promise<Highlight> {
  const newH: Highlight = {
    id: highlightId(),
    page: h.page,
    cfi: h.cfi,
    text: h.text,
    note: h.note,
    color: h.color ?? "yellow",
    created_at: Timestamp.now(),
  };
  await setDoc(
    doc(db, COL, `${userId}_${bookId}`),
    {
      user_id: userId,
      book_id: bookId,
      highlights: arrayUnion(newH),
      last_read_at: serverTimestamp(),
    },
    { merge: true },
  );
  return newH;
}

export async function removeHighlight(
  userId: string,
  bookId: string,
  highlight: Highlight,
): Promise<void> {
  await setDoc(
    doc(db, COL, `${userId}_${bookId}`),
    {
      highlights: arrayRemove(highlight),
    },
    { merge: true },
  );
}
