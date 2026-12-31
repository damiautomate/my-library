"use client";

/**
 * Client-side IndexedDB Offline Cache for:
 *  1. Studio Neural TTS audio + word-boundary timing (0ms replay & offline listening)
 *  2. Full Book PDF / EPUB files ("Save for Offline" on Mobile PWA & Laptop)
 */

const DB_NAME = "my-library-studio-offline-v1";
const DB_VERSION = 1;
const STORE_TTS = "tts_clips";
const STORE_BOOKS = "offline_books";
const MAX_TTS_CLIPS = 350;

export interface CachedTtsClip {
  key: string;
  audioBlob: Blob;
  duration: number;
  words: string[];
  wordStarts: number[];
  voiceId: string;
  speed: number;
  engine?: string;
  savedAt: number;
}

export interface CachedOfflineBook {
  bookId: string;
  kind: "pdf" | "epub";
  title: string;
  authors: string[];
  coverUrl?: string;
  blob: Blob;
  sizeBytes: number;
  savedAt: number;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TTS)) {
        const tts = db.createObjectStore(STORE_TTS, { keyPath: "key" });
        tts.createIndex("savedAt", "savedAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

async function hashClipKey(voice: string, speed: number, text: string): Promise<string> {
  const raw = `v1|${voice}|${speed.toFixed(2)}|${text.trim()}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(raw),
    );
    return Array.from(new Uint8Array(digest))
      .slice(0, 16)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}_${raw.length}`;
}

export async function getCachedTtsClip(
  voice: string,
  speed: number,
  text: string,
): Promise<CachedTtsClip | null> {
  try {
    const key = await hashClipKey(voice, speed, text);
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_TTS, "readonly");
      const req = tx.objectStore(STORE_TTS).get(key);
      req.onsuccess = () => resolve((req.result as CachedTtsClip) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function putCachedTtsClip(
  clip: Omit<CachedTtsClip, "key" | "savedAt">,
  rawText: string,
): Promise<void> {
  try {
    const key = await hashClipKey(clip.voiceId, clip.speed, rawText);
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_TTS, "readwrite");
      const store = tx.objectStore(STORE_TTS);
      store.put({ ...clip, key, savedAt: Date.now() });

      // Opportunistic LRU trim
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_TTS_CLIPS;
        if (excess > 25) {
          const idx = store.index("savedAt");
          let deleted = 0;
          const cursorReq = idx.openCursor();
          cursorReq.onsuccess = () => {
            const cur = cursorReq.result;
            if (cur && deleted < excess) {
              cur.delete();
              deleted++;
              cur.continue();
            }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal if browser blocks storage in private mode
  }
}

export function base64ToBlob(b64: string, mimeType = "audio/mpeg"): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export interface StudioTtsClipResult {
  audioBlob: Blob;
  duration: number;
  words: string[];
  wordStarts: number[];
  voiceId: string;
  speed: number;
  engine?: string;
}

// Hot in-memory LRU cache (0ms hit — skips IndexedDB roundtrip for rolling advance buffer!)
const MEMORY_TTS_CACHE = new Map<string, StudioTtsClipResult>();
const MAX_MEMORY_TTS_CLIPS = 140;
// Deduplicate concurrent network fetches so active playback joins an in-flight prefetch seamlessly!
const INFLIGHT_TTS_MAP = new Map<string, Promise<StudioTtsClipResult>>();

function memClipKey(voice: string, speed: number, text: string): string {
  return `v1|${voice}|${speed.toFixed(2)}|${text.trim()}`;
}

function setMemoryClip(key: string, clip: StudioTtsClipResult) {
  if (MEMORY_TTS_CACHE.has(key)) MEMORY_TTS_CACHE.delete(key);
  MEMORY_TTS_CACHE.set(key, clip);
  if (MEMORY_TTS_CACHE.size > MAX_MEMORY_TTS_CLIPS) {
    const oldest = MEMORY_TTS_CACHE.keys().next().value;
    if (oldest) MEMORY_TTS_CACHE.delete(oldest);
  }
}

export function peekMemoryTtsClip(
  voice: string,
  speed: number,
  text: string,
): StudioTtsClipResult | null {
  return MEMORY_TTS_CACHE.get(memClipKey(voice, speed, text)) ?? null;
}

export function isInflightTtsClip(
  voice: string,
  speed: number,
  text: string,
): boolean {
  return INFLIGHT_TTS_MAP.has(memClipKey(voice, speed, text));
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

export async function fetchOrCacheStudioTts(opts: {
  text: string;
  voice: string;
  speed: number;
  idToken?: string | null;
  bookId?: string;
  shareToken?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<StudioTtsClipResult> {
  const mKey = memClipKey(opts.voice, opts.speed, opts.text);

  // 1. Instant 0ms RAM hit (from rolling parallel lookahead buffer)
  const memHit = MEMORY_TTS_CACHE.get(mKey);
  if (memHit) return memHit;

  // 2. Join an already in-flight prefetch/fetch instead of firing a duplicate request!
  const inflight = INFLIGHT_TTS_MAP.get(mKey);
  if (inflight) {
    return raceWithSignal(inflight, opts.signal);
  }

  const workPromise = (async (): Promise<StudioTtsClipResult> => {
    // 3. Check persistent IndexedDB cache (survives page reloads & offline mode)
    const hit = await getCachedTtsClip(opts.voice, opts.speed, opts.text);
    if (hit) {
      const cachedOut: StudioTtsClipResult = {
        audioBlob: hit.audioBlob,
        duration: hit.duration,
        words: hit.words,
        wordStarts: hit.wordStarts,
        voiceId: hit.voiceId,
        speed: hit.speed,
        engine: hit.engine ?? "cache",
      };
      setMemoryClip(mKey, cachedOut);
      return cachedOut;
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (opts.idToken) {
      headers.Authorization = `Bearer ${opts.idToken}`;
    }

    // Enforce a hard network timeout so mobile cellular drops can NEVER hang voice loading forever.
    // Note: intentionally NOT tied to a single caller's AbortSignal so an in-flight prefetch can
    // complete and serve playCursor immediately instead of throwing away 90% completed work!
    const timeoutMs = opts.timeoutMs ?? 26_000;
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);

    let res: Response;
    try {
      res = await fetch("/api/studio-tts", {
        method: "POST",
        headers,
        body: JSON.stringify({
          text: opts.text,
          voice: opts.voice,
          speed: opts.speed,
          bookId: opts.bookId,
          shareToken: opts.shareToken,
        }),
        signal: ctrl.signal,
      });
    } catch (err) {
      if (timedOut) {
        const te = new Error("Voice request timed out on slow connection") as Error & {
          status?: number;
          timedOut?: boolean;
        };
        te.status = 504;
        te.timedOut = true;
        throw te;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    let data: {
      audioBase64?: string;
      mimeType?: string;
      duration?: number;
      words?: string[];
      wordStarts?: number[];
      voiceId?: string;
      speed?: number;
      engine?: string;
      error?: string;
    } = {};
    try {
      data = (await res.json()) as typeof data;
    } catch {
      data = {};
    }

    if (!res.ok || !data.audioBase64) {
      const err = new Error(
        data.error ?? `Studio TTS HTTP ${res.status}`,
      ) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const audioBlob = base64ToBlob(data.audioBase64, data.mimeType || "audio/mpeg");
    const out: StudioTtsClipResult = {
      audioBlob,
      duration: data.duration ?? 1,
      words: data.words ?? opts.text.split(/\s+/),
      wordStarts: data.wordStarts ?? [0],
      voiceId: data.voiceId ?? opts.voice,
      speed: data.speed ?? opts.speed,
      engine: data.engine,
    };

    setMemoryClip(mKey, out);
    void putCachedTtsClip(out, opts.text);
    return out;
  })();

  INFLIGHT_TTS_MAP.set(mKey, workPromise);
  workPromise.finally(() => {
    if (INFLIGHT_TTS_MAP.get(mKey) === workPromise) {
      INFLIGHT_TTS_MAP.delete(mKey);
    }
  });

  return raceWithSignal(workPromise, opts.signal);
}

// ---------------------------------------------------------------------------
// Offline Book Binary Caching (PDF / EPUB)
// ---------------------------------------------------------------------------

export async function saveBookForOffline(opts: {
  bookId: string;
  kind: "pdf" | "epub";
  url: string;
  title: string;
  authors: string[];
  coverUrl?: string;
}): Promise<CachedOfflineBook> {
  const res = await fetch(opts.url);
  if (!res.ok) {
    throw new Error(`Failed to download ${opts.kind.toUpperCase()} (${res.status})`);
  }
  const blob = await res.blob();
  const record = {
    id: `${opts.bookId}_${opts.kind}`,
    bookId: opts.bookId,
    kind: opts.kind,
    title: opts.title,
    authors: opts.authors,
    coverUrl: opts.coverUrl,
    blob,
    sizeBytes: blob.size,
    savedAt: Date.now(),
  };
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, "readwrite");
    tx.objectStore(STORE_BOOKS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to store offline book"));
  });
  return record;
}

export async function getOfflineBookBlobUrl(
  bookId: string,
  kind: "pdf" | "epub",
): Promise<string | null> {
  try {
    const db = await openOfflineDb();
    const rec = await new Promise<(CachedOfflineBook & { id: string }) | null>(
      (resolve) => {
        const tx = db.transaction(STORE_BOOKS, "readonly");
        const req = tx.objectStore(STORE_BOOKS).get(`${bookId}_${kind}`);
        req.onsuccess = () =>
          resolve((req.result as CachedOfflineBook & { id: string }) ?? null);
        req.onerror = () => resolve(null);
      },
    );
    if (!rec?.blob) return null;
    return URL.createObjectURL(rec.blob);
  } catch {
    return null;
  }
}

export async function isBookSavedOffline(
  bookId: string,
  kind: "pdf" | "epub",
): Promise<boolean> {
  try {
    const db = await openOfflineDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_BOOKS, "readonly");
      const req = tx.objectStore(STORE_BOOKS).count(`${bookId}_${kind}`);
      req.onsuccess = () => resolve(req.result > 0);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function removeOfflineBook(
  bookId: string,
  kind: "pdf" | "epub",
): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_BOOKS, "readwrite");
      tx.objectStore(STORE_BOOKS).delete(`${bookId}_${kind}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

export async function listOfflineBooks(): Promise<CachedOfflineBook[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<CachedOfflineBook[]>((resolve) => {
      const tx = db.transaction(STORE_BOOKS, "readonly");
      const req = tx.objectStore(STORE_BOOKS).getAll();
      req.onsuccess = () =>
        resolve(
          ((req.result as CachedOfflineBook[]) ?? []).sort(
            (a, b) => b.savedAt - a.savedAt,
          ),
        );
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}
