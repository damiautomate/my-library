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
import { onIdTokenChanged } from "firebase/auth";
import { auth, db } from "./firebase/client";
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
  if (!userId || !bookId || userId === GUEST_USER_ID) return null;
  const snap = await getDoc(doc(db, COL, progressId(userId, bookId)));
  return snap.exists() ? (snap.data() as ReadingProgressDoc) : null;
}

export function watchProgress(
  userId: string,
  bookId: string,
  cb: (p: ReadingProgressDoc | null) => void,
): Unsubscribe {
  if (!userId || !bookId || userId === GUEST_USER_ID) {
    cb(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, COL, progressId(userId, bookId)),
    (snap) => {
      cb(snap.exists() ? (snap.data() as ReadingProgressDoc) : null);
    },
    (err) => {
      console.warn("[progress] watchProgress error:", err);
    },
  );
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

  const { minutes_delta, ...rawRest } = payload;
  const restPayload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawRest)) {
    if (v === undefined) continue;
    if (typeof v === "number" && !Number.isFinite(v)) continue;
    restPayload[k] = v;
  }
  if (typeof restPayload.current_page === "number") {
    restPayload.current_page = Math.max(1, Math.min(100000, Math.round(restPayload.current_page)));
  }
  if (typeof restPayload.current_percent === "number") {
    restPayload.current_percent = Math.max(0, Math.min(100, Math.round(restPayload.current_percent)));
  }
  if (typeof restPayload.current_sentence === "number") {
    restPayload.current_sentence = Math.max(0, Math.round(restPayload.current_sentence));
  }
  if (typeof restPayload.current_word === "number") {
    restPayload.current_word = Math.max(0, Math.round(restPayload.current_word));
  }
  if (typeof restPayload.current_voice_seconds === "number") {
    restPayload.current_voice_seconds = Math.max(0, Number(restPayload.current_voice_seconds.toFixed(2)));
  }

  // Enforce Mastery Gate: reading progress alone caps at 95% until the Book Completion Exercise is written!
  const reflectionCompleted =
    Boolean((restPayload.completion_reflection as CompletionReflection | undefined)?.completed_at) ||
    meta.hasCompletedReflection;
  if (
    typeof restPayload.current_percent === "number" &&
    !reflectionCompleted &&
    restPayload.current_percent > 95
  ) {
    restPayload.current_percent = 95;
  }

  if (!meta.exists) {
    const initPage = typeof restPayload.current_page === "number" ? restPayload.current_page : 1;
    await setDoc(
      ref,
      {
        user_id: userId,
        book_id: bookId,
        status: "currently_reading" satisfies ReadingStatus,
        started_at: serverTimestamp(),
        last_read_at: serverTimestamp(),
        max_page_reached: initPage,
        total_minutes_spent: minutes_delta && minutes_delta > 0 ? minutes_delta : 0,
        ...restPayload,
      },
      { merge: true },
    );
    knownProgressMeta.set(docKey, {
      exists: true,
      maxPage: initPage,
      status: "currently_reading",
      hasStartedAt: true,
      hasCompletedReflection: Boolean(
        (restPayload.completion_reflection as CompletionReflection | undefined)?.completed_at,
      ),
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
    user_id: userId,
    book_id: bookId,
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
  if (meta.status === "want_to_read" || !meta.status) {
    next.status = "currently_reading";
    meta.status = "currently_reading";
  }
  if (!meta.hasStartedAt && touchesReadingLocation) {
    next.started_at = serverTimestamp();
    meta.hasStartedAt = true;
  }
  if ((restPayload.completion_reflection as CompletionReflection | undefined)?.completed_at) {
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
  if (reflection.favorite_quotes !== undefined) {
    cleanReflection.favorite_quotes = String(reflection.favorite_quotes).slice(0, 50000);
  }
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
  if (!userId || !bookId || userId === GUEST_USER_ID) return;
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
  if (!userId || !bookId || userId === GUEST_USER_ID) return;
  const docKey = progressId(userId, bookId);
  const ref = doc(db, COL, docKey);
  const patch: Partial<ReadingProgressDoc> = {
    user_id: userId,
    book_id: bookId,
    status,
    last_read_at: serverTimestamp() as unknown as ReadingProgressDoc["last_read_at"],
  };
  let hasStartedAt = knownProgressMeta.get(docKey)?.hasStartedAt ?? false;
  if (status === "finished") {
    patch.finished_at = serverTimestamp() as unknown as ReadingProgressDoc["finished_at"];
    patch.current_percent = 100;
  }
  if (status === "currently_reading") {
    const existing = await getDoc(ref);
    if (!existing.exists() || !existing.data()?.started_at) {
      patch.started_at = serverTimestamp() as unknown as ReadingProgressDoc["started_at"];
    }
    hasStartedAt = true;
  }
  await setDoc(ref, patch, { merge: true });
  const prev = knownProgressMeta.get(docKey);
  knownProgressMeta.set(docKey, {
    exists: true,
    maxPage: prev?.maxPage ?? 1,
    status,
    hasStartedAt,
    hasCompletedReflection: prev?.hasCompletedReflection ?? false,
  });
}

/** Remove a book completely from the user's personal shelf (deletes their reading_progress doc). */
export async function removeFromShelf(
  userId: string,
  bookId: string,
): Promise<void> {
  if (!userId || !bookId || userId === GUEST_USER_ID) return;
  const docKey = progressId(userId, bookId);
  const active = activePositions.get(docKey);
  if (active?.timer) clearTimeout(active.timer);
  activePositions.delete(docKey);
  knownProgressMeta.delete(docKey);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(posKey(userId, bookId));
      window.localStorage.removeItem(`ml.resume.${userId}.${bookId}`);
      window.localStorage.removeItem(`ml.voiceCursor.${userId}.${bookId}`);
    } catch {}
  }
  await deleteDoc(doc(db, COL, docKey));
}

export async function setRatingAndNotes(
  userId: string,
  bookId: string,
  rating: number | null,
  notes: string | null,
): Promise<void> {
  if (!userId || !bookId || userId === GUEST_USER_ID) return;
  const ref = doc(db, COL, progressId(userId, bookId));
  const patch: Record<string, unknown> = {
    user_id: userId,
    book_id: bookId,
    updated_at: serverTimestamp(),
  };
  if (rating !== null) patch.rating = Math.max(0, Math.min(5, rating));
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
  wait = 1000,
): {
  save: (p: SavePayload) => void;
  flush: () => Promise<void>;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: SavePayload | null = null;
  let retries = 0;

  async function commit(payload: SavePayload) {
    try {
      if (userId === GUEST_USER_ID) {
        saveGuestProgress(bookId, payload);
      } else {
        await saveProgress(userId, bookId, payload);
      }
      retries = 0;
    } catch (e) {
      console.error("[progress] save failed, retrying", e);
      // Never drop unsaved changes on transient failure: re-queue behind any newer edits
      pending = { ...payload, ...(pending ?? {}) };
      if (retries < 3) {
        retries += 1;
        schedule(retries * 2000);
      }
    }
  }

  function schedule(delay = wait) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      const payload = pending;
      pending = null;
      timer = null;
      if (payload) {
        await commit(payload);
      }
    }, delay);
  }

  return {
    save(p: SavePayload) {
      pending = { ...(pending ?? {}), ...p };
      schedule(wait);
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (pending) {
        const payload = pending;
        pending = null;
        await commit(payload);
      }
    },
  };
}

// ============================================================================
// UNIFIED SINGLE-SOURCE-OF-TRUTH READING POSITION STORE
// Eliminates dual-key races between PDFReader, LiquidReader & StudioNeuralPlayer,
// survives mobile pagehide/app-kill via `keepalive: true` POST /api/progress/save,
// and auto-retries offline/flaky writes until confirmed synced to Firestore.
// ============================================================================

export interface UnifiedReadingPosition {
  page: number;
  percent?: number;
  sentence: number;
  word: number | null;
  voiceSeconds: number;
  preferredVoice?: string;
  source: "manual" | "voice" | "jump";
  updatedAt: number;
  syncedAt?: number;
  /** Timestamp when a `keepalive: true` POST was dispatched on exit/background. */
  keepaliveDispatchedAt?: number;
  dirty: boolean;
}

export interface ProgressSyncStatus {
  bookId: string;
  state: "saving" | "saved" | "offline";
  page: number;
  updatedAt: number;
}

export const PROGRESS_SYNC_EVENT = "ml:progress-sync-status";

let cachedAuthToken: string | null = null;
let authListenerWired = false;
let onlineListenerWired = false;

function ensureAuthTokenCache(): void {
  if (typeof window === "undefined" || authListenerWired) return;
  authListenerWired = true;
  try {
    onIdTokenChanged(auth, (u) => {
      if (!u) {
        cachedAuthToken = null;
        return;
      }
      void u.getIdToken().then((tok) => {
        cachedAuthToken = tok;
      }).catch(() => {});
    });
    if (auth.currentUser) {
      void auth.currentUser.getIdToken().then((tok) => {
        cachedAuthToken = tok;
      }).catch(() => {});
    }
    // Proactively refresh the cached ID token every 45 min while visible so
    // `keepalive: true` saves on mobile tab-close after >1h idle never hit 401!
    window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (auth.currentUser) {
        void auth.currentUser.getIdToken(true).then((tok) => {
          cachedAuthToken = tok;
        }).catch(() => {});
      }
    }, 45 * 60 * 1000);
  } catch {}
}

function posKey(userId: string, bookId: string): string {
  return `ml.pos.${userId}.${bookId}`;
}

function emitSyncStatus(status: ProgressSyncStatus): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(PROGRESS_SYNC_EVENT, { detail: status }));
  } catch {}
}

/**
 * Reads the single authoritative local reading position for (userId, bookId).
 * Transparently migrates legacy `ml.resume.*` and `ml.voiceCursor.*` keys once.
 */
export function readLocalPosition(
  userId: string,
  bookId: string,
): UnifiedReadingPosition | null {
  if (typeof window === "undefined" || !userId || !bookId) return null;
  if (userId === GUEST_USER_ID) {
    const g = getGuestProgress(bookId);
    if (!g?.current_page) return null;
    return {
      page: Math.max(1, Math.round(g.current_page)),
      percent: g.current_percent,
      sentence: Math.max(0, Math.round(g.current_sentence ?? 0)),
      word: g.current_word ?? null,
      voiceSeconds: g.current_voice_seconds ?? 0,
      source: "manual",
      updatedAt: Date.now(),
      dirty: false,
    };
  }
  try {
    const raw = window.localStorage.getItem(posKey(userId, bookId));
    if (raw) {
      const p = JSON.parse(raw) as Partial<UnifiedReadingPosition>;
      if (typeof p.page === "number" && Number.isFinite(p.page) && p.page >= 1) {
        return {
          page: Math.round(p.page),
          percent: typeof p.percent === "number" ? p.percent : undefined,
          sentence: typeof p.sentence === "number" && p.sentence >= 0 ? Math.round(p.sentence) : 0,
          word: typeof p.word === "number" && p.word >= 0 ? Math.round(p.word) : null,
          voiceSeconds: typeof p.voiceSeconds === "number" && p.voiceSeconds >= 0 ? p.voiceSeconds : 0,
          preferredVoice: typeof p.preferredVoice === "string" ? p.preferredVoice : undefined,
          source: p.source === "voice" || p.source === "jump" ? p.source : "manual",
          updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : 0,
          syncedAt: typeof p.syncedAt === "number" ? p.syncedAt : undefined,
          keepaliveDispatchedAt:
            typeof p.keepaliveDispatchedAt === "number"
              ? p.keepaliveDispatchedAt
              : undefined,
          dirty: Boolean(p.dirty),
        };
      }
    }
    // Migrate legacy keys (ml.resume & ml.voiceCursor) if present
    let best: UnifiedReadingPosition | null = null;
    const rRaw = window.localStorage.getItem(`ml.resume.${userId}.${bookId}`);
    if (rRaw) {
      const r = JSON.parse(rRaw) as { page?: number; updatedAt?: number };
      if (typeof r.page === "number" && r.page >= 1) {
        best = {
          page: Math.round(r.page),
          sentence: 0,
          word: null,
          voiceSeconds: 0,
          source: "manual",
          updatedAt: r.updatedAt ?? 0,
          dirty: false,
        };
      }
    }
    const vRaw = window.localStorage.getItem(`ml.voiceCursor.${userId}.${bookId}`);
    if (vRaw) {
      const v = JSON.parse(vRaw) as {
        page?: number;
        sentence?: number;
        word?: number | null;
        seconds?: number;
        updatedAt?: number;
      };
      if (typeof v.page === "number" && v.page >= 1 && (v.updatedAt ?? 0) >= (best?.updatedAt ?? 0)) {
        best = {
          page: Math.round(v.page),
          sentence: Math.max(0, Math.round(v.sentence ?? 0)),
          word: typeof v.word === "number" ? Math.max(0, Math.round(v.word)) : null,
          voiceSeconds: Math.max(0, v.seconds ?? 0),
          source: "voice",
          updatedAt: v.updatedAt ?? 0,
          dirty: false,
        };
      }
    }
    return best;
  } catch {
    return null;
  }
}

function writeLocalPosition(
  userId: string,
  bookId: string,
  pos: UnifiedReadingPosition,
): void {
  if (typeof window === "undefined" || userId === GUEST_USER_ID) return;
  try {
    window.localStorage.setItem(posKey(userId, bookId), JSON.stringify(pos));
    // Remove legacy keys so they can NEVER resurrect stale positions!
    window.localStorage.removeItem(`ml.resume.${userId}.${bookId}`);
    window.localStorage.removeItem(`ml.voiceCursor.${userId}.${bookId}`);
  } catch {}
}

interface ActivePositionEntry {
  userId: string;
  bookId: string;
  pos: UnifiedReadingPosition;
  pendingMinutesDelta: number;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
  retryCount: number;
}

const activePositions = new Map<string, ActivePositionEntry>();

function ensureOnlineRetryHook(): void {
  if (typeof window === "undefined" || onlineListenerWired) return;
  onlineListenerWired = true;
  window.addEventListener("online", () => {
    activePositions.forEach((entry) => {
      if (entry.pos.dirty) {
        void commitPositionEntry(entry);
      }
    });
  });
}

async function sendViaKeepaliveApi(
  bookId: string,
  pos: UnifiedReadingPosition,
  minutesDelta: number,
  useKeepalive: boolean,
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  let token = cachedAuthToken;
  if (!token && !useKeepalive && auth.currentUser) {
    try {
      token = await auth.currentUser.getIdToken();
      cachedAuthToken = token;
    } catch {}
  }
  if (!token) return false;
  const body = JSON.stringify({
    bookId,
    current_page: pos.page,
    ...(pos.percent !== undefined ? { current_percent: pos.percent } : {}),
    current_sentence: pos.sentence,
    current_word: pos.word,
    current_voice_seconds: pos.voiceSeconds,
    ...(pos.preferredVoice ? { preferred_voice: pos.preferredVoice } : {}),
    ...(minutesDelta > 0 ? { minutes_delta: Number(minutesDelta.toFixed(2)) } : {}),
  });
  const doPost = (tok: string) =>
    fetch("/api/progress/save", {
      method: "POST",
      keepalive: useKeepalive,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tok}`,
      },
      body,
    });
  try {
    let res = await doPost(token);
    // If cached JWT expired after >1h idle on a non-keepalive request, force-refresh once and retry.
    if (res.status === 401 && !useKeepalive && auth.currentUser) {
      const fresh = await auth.currentUser.getIdToken(true).catch(() => null);
      if (fresh) {
        cachedAuthToken = fresh;
        res = await doPost(fresh);
      }
    }
    return res.ok;
  } catch {
    return false;
  }
}

async function commitPositionEntry(entry: ActivePositionEntry): Promise<void> {
  if (entry.inFlight || !entry.pos.dirty) return;
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  if (entry.userId === GUEST_USER_ID) {
    saveGuestProgress(entry.bookId, {
      current_page: entry.pos.page,
      current_percent: entry.pos.percent,
      current_sentence: entry.pos.sentence,
      current_word: entry.pos.word,
      current_voice_seconds: entry.pos.voiceSeconds,
    });
    entry.pos.dirty = false;
    return;
  }

  entry.inFlight = true;
  const snapshot = { ...entry.pos };
  const snapshotTs = snapshot.updatedAt;
  const minDelta = entry.pendingMinutesDelta;
  entry.pendingMinutesDelta = 0;

  emitSyncStatus({
    bookId: entry.bookId,
    state: "saving",
    page: snapshot.page,
    updatedAt: snapshotTs,
  });

  let ok = false;
  try {
    await saveProgress(entry.userId, entry.bookId, {
      current_page: snapshot.page,
      ...(snapshot.percent !== undefined ? { current_percent: snapshot.percent } : {}),
      current_sentence: snapshot.sentence,
      current_word: snapshot.word,
      current_voice_seconds: snapshot.voiceSeconds,
      ...(snapshot.preferredVoice ? { preferred_voice: snapshot.preferredVoice } : {}),
      ...(minDelta > 0 ? { minutes_delta: minDelta } : {}),
    });
    ok = true;
  } catch (err) {
    console.warn("[progress] direct Firestore write failed, falling back to /api/progress/save:", err);
    ok = await sendViaKeepaliveApi(entry.bookId, snapshot, minDelta, false);
  } finally {
    entry.inFlight = false;
  }

  if (ok) {
    entry.retryCount = 0;
    if (entry.pos.updatedAt === snapshotTs) {
      entry.pos.dirty = false;
      entry.pos.syncedAt = Date.now();
      delete entry.pos.keepaliveDispatchedAt;
      writeLocalPosition(entry.userId, entry.bookId, entry.pos);
      emitSyncStatus({
        bookId: entry.bookId,
        state: "saved",
        page: entry.pos.page,
        updatedAt: entry.pos.updatedAt,
      });
    } else {
      // Newer progress arrived while we were saving -> flush it immediately!
      void commitPositionEntry(entry);
    }
  } else {
    entry.pendingMinutesDelta += minDelta;
    entry.pos.dirty = true;
    writeLocalPosition(entry.userId, entry.bookId, entry.pos);
    emitSyncStatus({
      bookId: entry.bookId,
      state: "offline",
      page: entry.pos.page,
      updatedAt: entry.pos.updatedAt,
    });
    if (entry.retryCount < 4) {
      entry.retryCount += 1;
      const delay = [1500, 4000, 9000, 18000][entry.retryCount - 1] ?? 15000;
      entry.timer = setTimeout(() => {
        entry.timer = null;
        void commitPositionEntry(entry);
      }, delay);
    }
  }
}

/**
 * Record a real reading position change (manual scroll, explicit jump, or voice advance/pause).
 * Synchronously persists to localStorage (`dirty: true`), then syncs to Firestore within 400ms
 * (or immediately when `immediate: true`) with automatic server fallback & retry.
 */
export function recordReadingPosition(
  userId: string,
  bookId: string,
  update: {
    page: number;
    percent?: number;
    sentence?: number;
    word?: number | null;
    voiceSeconds?: number;
    preferredVoice?: string;
    minutesDelta?: number;
    source: "manual" | "voice" | "jump";
    immediate?: boolean;
  },
): UnifiedReadingPosition {
  ensureAuthTokenCache();
  ensureOnlineRetryHook();
  const key = progressId(userId, bookId);
  const existing = activePositions.get(key);
  const prevPos = existing?.pos ?? readLocalPosition(userId, bookId);

  const clampedPage = Math.max(1, Math.min(100000, Math.round(update.page)));
  const pageChanged = prevPos ? clampedPage !== prevPos.page : true;
  const nextSentence =
    update.sentence !== undefined
      ? Math.max(0, Math.round(update.sentence))
      : pageChanged
        ? 0
        : (prevPos?.sentence ?? 0);
  const nextWord =
    update.word !== undefined
      ? update.word === null
        ? null
        : Math.max(0, Math.round(update.word))
      : pageChanged
        ? null
        : (prevPos?.word ?? null);
  const nextVoiceSec =
    update.voiceSeconds !== undefined
      ? Math.max(0, Number(update.voiceSeconds.toFixed(2)))
      : pageChanged
        ? 0
        : (prevPos?.voiceSeconds ?? 0);

  const nextPos: UnifiedReadingPosition = {
    page: clampedPage,
    percent:
      typeof update.percent === "number" && Number.isFinite(update.percent)
        ? Math.max(0, Math.min(100, Math.round(update.percent)))
        : prevPos?.percent,
    sentence: nextSentence,
    word: nextWord,
    voiceSeconds: nextVoiceSec,
    preferredVoice: update.preferredVoice ?? prevPos?.preferredVoice,
    source: update.source,
    updatedAt: Date.now(),
    dirty: true,
  };

  const entry: ActivePositionEntry = existing ?? {
    userId,
    bookId,
    pos: nextPos,
    pendingMinutesDelta: 0,
    timer: null,
    inFlight: false,
    retryCount: 0,
  };
  entry.pos = nextPos;
  if (typeof update.minutesDelta === "number" && update.minutesDelta > 0) {
    entry.pendingMinutesDelta += update.minutesDelta;
  }
  activePositions.set(key, entry);
  writeLocalPosition(userId, bookId, nextPos);

  if (update.immediate) {
    void commitPositionEntry(entry);
  } else {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      void commitPositionEntry(entry);
    }, 400);
  }

  return nextPos;
}

/**
 * Mobile-safe exit/background flush.
 * CRITICAL: NEVER invents a page from stale component state — ONLY flushes if the
 * unified store has an unsynced (`dirty: true`) position, using `keepalive: true`
 * POST /api/progress/save so Android Chrome & iOS Safari deliver it even after tab close!
 */
export function flushReadingPositionKeepalive(
  userId: string,
  bookId: string,
): void {
  ensureAuthTokenCache();
  if (!userId || !bookId || userId === GUEST_USER_ID) return;
  const key = progressId(userId, bookId);
  const entry = activePositions.get(key);
  const local = entry?.pos ?? readLocalPosition(userId, bookId);
  if (!local || !local.dirty) return;

  if (entry?.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }

  // If we have a cached token, send ONE authoritative keepalive POST that claims
  // pendingMinutesDelta atomically — preventing double-counting & concurrent races.
  if (cachedAuthToken) {
    const minDelta = entry && !entry.inFlight ? entry.pendingMinutesDelta : 0;
    if (entry && minDelta > 0) {
      entry.pendingMinutesDelta = 0;
    }
    const dispatchedAt = Date.now();
    const snapshotTs = local.updatedAt;
    // Stamp keepaliveDispatchedAt synchronously BEFORE the tab dies so if the keepalive
    // succeeds on the server after JS teardown, reopening later after reading on another
    // device won't treat this old local entry as an unsynced override!
    local.keepaliveDispatchedAt = dispatchedAt;
    if (entry) entry.pos.keepaliveDispatchedAt = dispatchedAt;
    writeLocalPosition(userId, bookId, local);

    void sendViaKeepaliveApi(bookId, local, minDelta, true).then((ok) => {
      if (ok) {
        if (entry && entry.pos.updatedAt === snapshotTs) {
          entry.pos.dirty = false;
          entry.pos.syncedAt = Date.now();
          delete entry.pos.keepaliveDispatchedAt;
          writeLocalPosition(userId, bookId, entry.pos);
          emitSyncStatus({
            bookId,
            state: "saved",
            page: entry.pos.page,
            updatedAt: entry.pos.updatedAt,
          });
        }
      } else if (entry) {
        if (minDelta > 0) entry.pendingMinutesDelta += minDelta;
        if (entry.pos.updatedAt === snapshotTs) {
          delete entry.pos.keepaliveDispatchedAt;
          writeLocalPosition(userId, bookId, entry.pos);
        }
        if (!entry.inFlight && entry.pos.dirty) {
          void commitPositionEntry(entry);
        }
      }
    });
    return;
  }

  // No cached token yet -> fall back to standard Firestore/API commit path
  if (entry && !entry.inFlight) {
    void commitPositionEntry(entry);
  }
}

/**
 * Single deterministic resolver used by BOTH ReadPage and BookAudioProvider.
 * Picks the strictly freshest position between local (especially if dirty/offline)
 * and Firestore cloud, and immediately pushes any unsynced local position to cloud!
 */
export function resolveAuthoritativePosition(
  userId: string,
  bookId: string,
  cloudProgress: ReadingProgressDoc | null,
): {
  page: number;
  sentence: number;
  word: number | null;
  voiceSeconds: number;
  preferredVoice?: string;
} {
  ensureAuthTokenCache();
  const local = readLocalPosition(userId, bookId);
  const cloudMs =
    (
      cloudProgress?.last_read_at as { toMillis?: () => number } | undefined
    )?.toMillis?.() ?? 0;
  const cloudPage =
    typeof cloudProgress?.current_page === "number" && cloudProgress.current_page >= 1
      ? Math.round(cloudProgress.current_page)
      : null;

  // Only let a clean (!dirty) local entry override cloud during a short 10s write-echo grace window
  // so clock skew between devices can NEVER block newer progress read on another device!
  const cleanWithinEchoGrace = Boolean(
    local &&
      !local.dirty &&
      Date.now() - (local.syncedAt ?? local.updatedAt) < 10_000 &&
      local.updatedAt > cloudMs + 1500,
  );

  // If a keepalive POST was dispatched right before tab-kill and EITHER:
  //   (a) another device recorded a strictly newer session (>5s after dispatch), OR
  //   (b) cloud already reflects the exact same page within the dispatch window (keepalive landed!)
  // do NOT let the stale `dirty: true` marker regress newer cross-device cloud progress —
  // while still preserving an offline rapid-page-turn whose keepalive genuinely failed!
  const keepaliveAlreadySuperseded = Boolean(
    local &&
      local.dirty &&
      local.keepaliveDispatchedAt &&
      cloudPage !== null &&
      (cloudMs > local.keepaliveDispatchedAt + 5_000 ||
        (cloudPage === local.page && cloudMs >= local.keepaliveDispatchedAt - 5_000)),
  );

  // Even for an offline dirty save without keepalive, if another device recorded progress
  // >60s newer than this local save, cloud is clearly the fresher session.
  const dirtySupersededByNewerDevice = Boolean(
    local &&
      local.dirty &&
      !local.keepaliveDispatchedAt &&
      cloudPage !== null &&
      local.updatedAt > 0 &&
      cloudMs > local.updatedAt + 60_000,
  );

  const localDirtyWins = Boolean(
    local &&
      local.dirty &&
      !keepaliveAlreadySuperseded &&
      !dirtySupersededByNewerDevice,
  );

  // 1. If local has an unsynced dirty save that wasn't superseded, cloud has no page yet,
  //    or we're in our own write-echo window -> local wins!
  if (local && (localDirtyWins || cloudPage === null || cleanWithinEchoGrace)) {
    if (localDirtyWins && userId !== GUEST_USER_ID) {
      // Replay unsynced offline/killed-tab progress to Firestore immediately!
      const key = progressId(userId, bookId);
      const entry: ActivePositionEntry = activePositions.get(key) ?? {
        userId,
        bookId,
        pos: local,
        pendingMinutesDelta: 0,
        timer: null,
        inFlight: false,
        retryCount: 0,
      };
      entry.pos = local;
      activePositions.set(key, entry);
      void commitPositionEntry(entry);
    }
    return {
      page: local.page,
      sentence: local.sentence,
      word: local.word,
      voiceSeconds: local.voiceSeconds,
      preferredVoice: local.preferredVoice ?? cloudProgress?.preferred_voice,
    };
  }

  // 2. Otherwise cloud is fresher (e.g. read on another device!) -> adopt cloud & align local cleanly
  if (cloudPage !== null) {
    const adopted: UnifiedReadingPosition = {
      page: cloudPage,
      percent: cloudProgress?.current_percent,
      sentence: Math.max(0, Math.round(cloudProgress?.current_sentence ?? 0)),
      word:
        typeof cloudProgress?.current_word === "number"
          ? Math.max(0, Math.round(cloudProgress.current_word))
          : null,
      voiceSeconds: Math.max(0, cloudProgress?.current_voice_seconds ?? 0),
      preferredVoice: cloudProgress?.preferred_voice,
      source: "manual",
      updatedAt: cloudMs || Date.now(),
      dirty: false,
    };
    writeLocalPosition(userId, bookId, adopted);
    const key = progressId(userId, bookId);
    const existing = activePositions.get(key);
    if (!existing || !existing.pos.dirty) {
      activePositions.set(key, {
        userId,
        bookId,
        pos: adopted,
        pendingMinutesDelta: 0,
        timer: null,
        inFlight: false,
        retryCount: 0,
      });
    }
    return {
      page: adopted.page,
      sentence: adopted.sentence,
      word: adopted.word,
      voiceSeconds: adopted.voiceSeconds,
      preferredVoice: adopted.preferredVoice,
    };
  }

  return {
    page: 1,
    sentence: 0,
    word: null,
    voiceSeconds: 0,
    preferredVoice: cloudProgress?.preferred_voice,
  };
}

// ----------------------------------------------------------------------------
// List + highlights + notes
// ----------------------------------------------------------------------------

/** All progress docs for one user. Used by My Shelf. */
export async function listUserProgress(
  userId: string,
): Promise<ReadingProgressDoc[]> {
  if (!userId || userId === GUEST_USER_ID) return [];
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
  if (!userId || userId === GUEST_USER_ID) {
    cb([]);
    return () => {};
  }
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
      (err) => {
        console.warn("[progress] watchUserProgress error:", err);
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
  if (!userId || !bookId || userId === GUEST_USER_ID) return;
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
    text: h.text,
    color: h.color ?? "yellow",
    created_at: Timestamp.now(),
    ...(h.page !== undefined ? { page: h.page } : {}),
    ...(h.cfi !== undefined ? { cfi: h.cfi } : {}),
    ...(h.note !== undefined ? { note: h.note } : {}),
  };
  if (userId === GUEST_USER_ID) return newH;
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
  if (!userId || !bookId || userId === GUEST_USER_ID) return;
  await setDoc(
    doc(db, COL, `${userId}_${bookId}`),
    {
      highlights: arrayRemove(highlight),
    },
    { merge: true },
  );
}
