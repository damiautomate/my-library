import { register } from "node:module";
import { pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// Register our lightweight TS/alias/Firebase-mock loader before importing src modules
register(pathToFileURL(path.resolve("tests/loader.mjs")).href);

// Minimal browser globals for testing client libs cleanly in Node
function createLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
    clear: () => { store.clear(); },
    get length() { return store.size; },
    key: (i) => Array.from(store.keys())[i] ?? null,
  };
}

const listeners = new Map();
const fakeWindow = {
  localStorage: createLocalStorage(),
  sessionStorage: createLocalStorage(),
  addEventListener: (ev, fn) => {
    if (!listeners.has(ev)) listeners.set(ev, new Set());
    listeners.get(ev).add(fn);
  },
  removeEventListener: (ev, fn) => {
    listeners.get(ev)?.delete(fn);
  },
  dispatchEvent: (ev) => {
    for (const fn of listeners.get(ev.type) ?? []) fn(ev);
    return true;
  },
};
globalThis.window = fakeWindow;

// Shared Firestore/Auth test spy state
const calls = {
  setDoc: [],
  updateDoc: [],
  deleteDoc: [],
  addDoc: [],
  onSnapshot: [],
  fetch: [],
};
let tokenCb = null;
const mockDocs = new Map();

function resetTestState() {
  fakeWindow.localStorage.clear();
  fakeWindow.sessionStorage.clear();
  calls.setDoc.length = 0;
  calls.updateDoc.length = 0;
  calls.deleteDoc.length = 0;
  calls.addDoc.length = 0;
  calls.onSnapshot.length = 0;
  calls.fetch.length = 0;
  mockDocs.clear();
}

function assertNoUndefinedDeep(val, pathLabel = "root") {
  if (val === undefined) {
    assert.fail(`Found forbidden undefined value at ${pathLabel}`);
  }
  if (Array.isArray(val)) {
    val.forEach((item, idx) => assertNoUndefinedDeep(item, `${pathLabel}[${idx}]`));
    return;
  }
  if (val && typeof val === "object") {
    for (const [k, v] of Object.entries(val)) {
      assertNoUndefinedDeep(v, `${pathLabel}.${k}`);
    }
  }
}

globalThis.__ML_TEST_MOCKS__ = {
  currentUser: {
    uid: "user_1",
    getIdToken: async () => "test-jwt-token",
  },
  registerIdTokenCb: (cb) => { tokenCb = cb; },
  firestore: {
    getDoc: async (ref) => {
      const hit = mockDocs.get(ref.path);
      return {
        exists: () => Boolean(hit),
        data: () => hit,
      };
    },
    setDoc: async (ref, data, opts) => {
      assertNoUndefinedDeep(data, `setDoc(${ref.path})`);
      calls.setDoc.push({ ref, data, opts });
      mockDocs.set(ref.path, { ...(mockDocs.get(ref.path) ?? {}), ...data });
    },
    updateDoc: async (ref, data) => {
      assertNoUndefinedDeep(data, `updateDoc(${ref.path})`);
      calls.updateDoc.push({ ref, data });
    },
    addDoc: async (col, data) => {
      assertNoUndefinedDeep(data, `addDoc(${col._col})`);
      calls.addDoc.push({ col, data });
      return { id: `doc_${calls.addDoc.length}` };
    },
    deleteDoc: async (ref) => {
      calls.deleteDoc.push({ ref });
      mockDocs.delete(ref.path);
    },
    onSnapshot: (target, onNext, onErr) => {
      calls.onSnapshot.push({ target, onNext, onErr });
    },
  },
  adminVerifyIdToken: async (tok) => {
    if (tok === "disabled-admin-token") return { uid: "admin_disabled", email: "d@example.com" };
    if (tok === "active-admin-token") return { uid: "admin_ok", email: "a@example.com" };
    if (tok === "member-token") return { uid: "member_1", email: "m@example.com" };
    throw new Error("bad token");
  },
  adminGetDoc: async (col, id) => {
    if (col === "users" && id === "admin_disabled") {
      return { exists: true, data: () => ({ role: "admin", disabled: true }) };
    }
    if (col === "users" && id === "admin_ok") {
      return { exists: true, data: () => ({ role: "admin", disabled: false }) };
    }
    if (col === "users" && id === "member_1") {
      return { exists: true, data: () => ({ role: "member", disabled: false, can_see_library: true, can_add_books: false }) };
    }
    return { exists: false, data: () => undefined };
  },
};

const origFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  calls.fetch.push({ url: String(url), init });
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

// Dynamically import the real TypeScript modules under test
const progressMod = await import("@/lib/progress");
const notesMod = await import("@/lib/notes");
const planningMod = await import("@/lib/planning");
const ambienceMod = await import("@/lib/studio-ambience");
const serverAuthMod = await import("@/lib/server-auth");
const chunkedMod = await import("@/lib/chunked-file");
const whatsappMod = await import("@/lib/whatsapp");
const whatsappUsersMod = await import("@/lib/whatsapp-users");
const serverUsersMod = await import("@/lib/server-users");
const whatsappStatusRoute = await import("@/app/api/whatsapp/status/route");
const whatsappWebhookRoute = await import("@/app/api/whatsapp/webhook/route");
const whatsappNudgeTickRoute = await import("@/app/api/whatsapp/nudge-tick/route");
const whatsappCheckinRoute = await import("@/app/api/whatsapp/checkin/route");
const authGuardMod = await import("@/lib/auth-guard");
const nudgeMod = await import("@/lib/ai/coach-nudge");
const growthMod = await import("@/lib/growth-assessments");
const audioWavMod = await import("@/lib/audio-wav-decode");

// ============================================================================
// 1. READING PROGRESS & CROSS-DEVICE SYNC
// ============================================================================

test("effectiveProgressPercent enforces 95% mastery cap until reflection completed", () => {
  assert.equal(progressMod.effectiveProgressPercent(null), 0);
  assert.equal(progressMod.effectiveProgressPercent({ current_percent: -5 }), 0);
  assert.equal(progressMod.effectiveProgressPercent({ current_percent: 42 }), 42);
  assert.equal(progressMod.effectiveProgressPercent({ current_percent: 99 }), 95);
  assert.equal(progressMod.effectiveProgressPercent({ current_percent: 100 }), 95);
  assert.equal(
    progressMod.effectiveProgressPercent({
      current_percent: 80,
      completion_reflection: { completed_at: Date.now() },
    }),
    100,
  );
  assert.equal(progressMod.needsCompletionReflection({ current_percent: 94, status: "currently_reading" }), false);
  assert.equal(progressMod.needsCompletionReflection({ current_percent: 95, status: "currently_reading" }), true);
  assert.equal(
    progressMod.needsCompletionReflection({
      current_percent: 100,
      status: "finished",
      completion_reflection: { completed_at: Date.now() },
    }),
    false,
  );
});

test("resolveAuthoritativePosition: clock-skewed clean local device NEVER overrides newer cross-device cloud progress", () => {
  resetTestState();
  const now = Date.now();
  // Simulate Device A synced 2 minutes ago, with its local clock 5 minutes FAST
  fakeWindow.localStorage.setItem(
    "ml.pos.u1.bookA",
    JSON.stringify({
      page: 40,
      sentence: 2,
      word: null,
      voiceSeconds: 0,
      source: "manual",
      updatedAt: now + 300_000, // 5 min ahead of server clock!
      syncedAt: now - 120_000,  // already synced 2 min ago
      dirty: false,
    }),
  );

  // Device B read up to page 55 on Firestore 10 seconds ago
  const cloud = {
    user_id: "u1",
    book_id: "bookA",
    status: "currently_reading",
    current_page: 55,
    current_sentence: 4,
    current_word: 7,
    current_voice_seconds: 3.5,
    last_read_at: { toMillis: () => now - 10_000 },
  };

  const resolved = progressMod.resolveAuthoritativePosition("u1", "bookA", cloud);
  assert.equal(resolved.page, 55, "Cloud progress from Device B must win over clean local cache despite clock skew");
  assert.equal(resolved.sentence, 4);
  assert.equal(resolved.word, 7);
});

test("resolveAuthoritativePosition: dirty local progress wins and replays to cloud", async () => {
  resetTestState();
  const now = Date.now();
  fakeWindow.localStorage.setItem(
    "ml.pos.u1.bookB",
    JSON.stringify({
      page: 72,
      sentence: 5,
      word: 3,
      voiceSeconds: 1.25,
      source: "voice",
      updatedAt: now - 5_000,
      dirty: true,
    }),
  );
  const cloud = {
    user_id: "u1",
    book_id: "bookB",
    status: "currently_reading",
    current_page: 60,
    last_read_at: { toMillis: () => now - 1_000 },
  };

  const resolved = progressMod.resolveAuthoritativePosition("u1", "bookB", cloud);
  assert.equal(resolved.page, 72);
  assert.equal(resolved.sentence, 5);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(calls.setDoc.length >= 1, "Dirty local progress should replay immediately to Firestore");
});

test("resolveAuthoritativePosition: clean local entry inside 10s write-echo grace window survives stale Firestore echo", () => {
  resetTestState();
  const now = Date.now();
  fakeWindow.localStorage.setItem(
    "ml.pos.u1.bookEcho",
    JSON.stringify({
      page: 48,
      sentence: 1,
      word: null,
      voiceSeconds: 0,
      source: "manual",
      updatedAt: now - 2_000,
      syncedAt: now - 2_000,
      dirty: false,
    }),
  );
  const staleCloud = {
    user_id: "u1",
    book_id: "bookEcho",
    status: "currently_reading",
    current_page: 40,
    last_read_at: { toMillis: () => now - 15_000 },
  };

  const resolved = progressMod.resolveAuthoritativePosition("u1", "bookEcho", staleCloud);
  assert.equal(resolved.page, 48);
});

test("resolveAuthoritativePosition: mobile keepalive tab-kill dirty entry NEVER regresses newer cross-device cloud progress, while failed keepalive still replays", async () => {
  resetTestState();
  const now = Date.now();

  // Case A: Device A closed tab with keepalive (page 40), JS died before .then() cleared dirty.
  // Later Device B read to page 78 on cloud. Device A reopens -> MUST adopt page 78!
  fakeWindow.localStorage.setItem(
    "ml.pos.u1.bookCross",
    JSON.stringify({
      page: 40,
      sentence: 1,
      word: null,
      voiceSeconds: 0,
      source: "manual",
      updatedAt: now - 300_000,
      keepaliveDispatchedAt: now - 300_000,
      dirty: true,
    }),
  );
  const newerCloud = {
    user_id: "u1",
    book_id: "bookCross",
    status: "currently_reading",
    current_page: 78,
    current_sentence: 3,
    last_read_at: { toMillis: () => now - 60_000 },
  };
  const resolvedA = progressMod.resolveAuthoritativePosition("u1", "bookCross", newerCloud);
  assert.equal(resolvedA.page, 78, "Newer Device B cloud progress must beat Device A's post-keepalive dirty marker");
  assert.equal(progressMod.readLocalPosition("u1", "bookCross")?.dirty, false);

  // Case B: Device A synced page 38 at T-2s, rapidly flipped to page 40 at T-1s, closed tab offline (keepalive failed!).
  // Cloud is still at page 38 (T-2s). Device A reopens -> MUST preserve page 40 and replay!
  resetTestState();
  fakeWindow.localStorage.setItem(
    "ml.pos.u1.bookRapid",
    JSON.stringify({
      page: 40,
      sentence: 0,
      word: null,
      voiceSeconds: 0,
      source: "manual",
      updatedAt: now - 1_000,
      keepaliveDispatchedAt: now - 1_000,
      dirty: true,
    }),
  );
  const olderCloud = {
    user_id: "u1",
    book_id: "bookRapid",
    status: "currently_reading",
    current_page: 38,
    last_read_at: { toMillis: () => now - 2_000 },
  };
  const resolvedB = progressMod.resolveAuthoritativePosition("u1", "bookRapid", olderCloud);
  assert.equal(resolvedB.page, 40, "Failed keepalive on rapid page turn must NOT be dropped");
  await new Promise((r) => setTimeout(r, 25));
  assert.ok(calls.setDoc.length >= 1, "Failed keepalive page must replay to Firestore");

  // Case C: Offline dirty save WITHOUT keepalive from 10 min ago, superseded by another device 2 min ago (>60s newer)
  resetTestState();
  fakeWindow.localStorage.setItem(
    "ml.pos.u1.bookOfflineOld",
    JSON.stringify({
      page: 15,
      sentence: 0,
      word: null,
      voiceSeconds: 0,
      source: "manual",
      updatedAt: now - 600_000,
      dirty: true,
    }),
  );
  const fresherCloud = {
    user_id: "u1",
    book_id: "bookOfflineOld",
    status: "currently_reading",
    current_page: 90,
    last_read_at: { toMillis: () => now - 120_000 },
  };
  const resolvedC = progressMod.resolveAuthoritativePosition("u1", "bookOfflineOld", fresherCloud);
  assert.equal(resolvedC.page, 90, "Offline dirty save superseded >60s later by another device must adopt cloud");
});

test("GUEST_USER_ID is safely guarded across all progress read/write/watch helpers (zero Firestore calls)", async () => {
  resetTestState();
  const G = progressMod.GUEST_USER_ID;

  assert.equal(await progressMod.getProgress(G, "b1"), null);
  assert.deepEqual(await progressMod.listUserProgress(G), []);
  let watchedList = null;
  const unsubList = progressMod.watchUserProgress(G, (docs) => { watchedList = docs; });
  assert.deepEqual(watchedList, []);
  unsubList();

  await progressMod.setStatus(G, "b1", "currently_reading");
  await progressMod.removeFromShelf(G, "b1");
  await progressMod.setRatingAndNotes(G, "b1", 5, "Nice");
  await progressMod.saveNotes(G, "b1", "Note");
  const guestHl = await progressMod.addHighlight(G, "b1", { text: "Quote" });
  assert.equal(guestHl.text, "Quote");
  await progressMod.removeHighlight(G, "b1", guestHl);
  await progressMod.submitCompletionReflection(G, "b1", {
    core_thesis: "Core",
    lessons_learned: "Lessons learned long enough",
    action_commitments: "Act",
    rating: 5,
    completed_at: Date.now(),
  });

  assert.equal(calls.setDoc.length, 0);
  assert.equal(calls.updateDoc.length, 0);
  assert.equal(calls.deleteDoc.length, 0);
  assert.equal(calls.onSnapshot.length, 0);
});

test("flushReadingPositionKeepalive sends ONE keepalive request without double-counting reading minutes", async () => {
  resetTestState();
  // Seed cached token via onIdTokenChanged callback
  progressMod.recordReadingPosition("u1", "bookKeep", {
    page: 12,
    percent: 20,
    minutesDelta: 5,
    source: "manual",
    immediate: false,
  });
  if (tokenCb) {
    tokenCb(globalThis.__ML_TEST_MOCKS__.currentUser);
    await new Promise((r) => setTimeout(r, 20));
  }

  progressMod.flushReadingPositionKeepalive("u1", "bookKeep");
  await new Promise((r) => setTimeout(r, 30));

  const apiPosts = calls.fetch.filter((c) => c.url === "/api/progress/save");
  assert.equal(apiPosts.length, 1, "Must send exactly one keepalive POST");
  assert.equal(apiPosts[0].init.keepalive, true);
  const body = JSON.parse(apiPosts[0].init.body);
  assert.equal(body.current_page, 12);
  assert.equal(body.minutes_delta, 5);
  assert.equal(
    calls.setDoc.filter((c) => c.ref.path === "reading_progress/u1_bookKeep").length,
    0,
    "Must NOT concurrently run direct Firestore write and double-count minutes_delta",
  );

  // Calling flush again while clean must be a complete no-op
  progressMod.flushReadingPositionKeepalive("u1", "bookKeep");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.fetch.filter((c) => c.url === "/api/progress/save").length, 1);
});

test("removeFromShelf clears localStorage position & legacy keys completely", async () => {
  resetTestState();
  progressMod.recordReadingPosition("u1", "bookDel", {
    page: 25,
    source: "manual",
    immediate: false,
  });
  fakeWindow.localStorage.setItem("ml.resume.u1.bookDel", JSON.stringify({ page: 25, updatedAt: Date.now() }));
  assert.equal(progressMod.readLocalPosition("u1", "bookDel")?.page, 25);

  await progressMod.removeFromShelf("u1", "bookDel");
  assert.equal(progressMod.readLocalPosition("u1", "bookDel"), null);
  assert.equal(fakeWindow.localStorage.getItem("ml.pos.u1.bookDel"), null);
  assert.equal(fakeWindow.localStorage.getItem("ml.resume.u1.bookDel"), null);
  assert.equal(calls.deleteDoc.length, 1);
});

test("addHighlight strips undefined fields before Firestore arrayUnion", async () => {
  resetTestState();
  const h = await progressMod.addHighlight("u1", "bookH", { text: "Pure truth" });
  assert.equal(h.text, "Pure truth");
  assert.equal("page" in h, false);
  assert.equal("cfi" in h, false);
  assert.equal("note" in h, false);
  assert.equal(calls.setDoc.length, 1);
  // setDoc spy already runs assertNoUndefinedDeep on all nested arrayUnion items!
});

test("setRatingAndNotes includes user_id, book_id, and clamps rating to 0..5", async () => {
  resetTestState();
  await progressMod.setRatingAndNotes("u1", "bookRate", 7, "Great book");
  assert.equal(calls.setDoc.length, 1);
  const { data } = calls.setDoc[0];
  assert.equal(data.user_id, "u1");
  assert.equal(data.book_id, "bookRate");
  assert.equal(data.rating, 5);
  assert.equal(data.notes, "Great book");
});

test("watchProgress returns no-op for GUEST_USER_ID and attaches error handler for members", () => {
  resetTestState();
  let guestVal = "unset";
  const unsubGuest = progressMod.watchProgress(progressMod.GUEST_USER_ID, "book1", (v) => { guestVal = v; });
  assert.equal(guestVal, null);
  assert.equal(calls.onSnapshot.length, 0);
  unsubGuest();

  const unsubMember = progressMod.watchProgress("u1", "book1", () => {});
  assert.equal(calls.onSnapshot.length, 1);
  assert.equal(typeof calls.onSnapshot[0].onErr, "function");
  unsubMember();
});

// ============================================================================
// 2. NOTES, HIGHLIGHTS & GROUPING
// ============================================================================

test("normalizeHighlightHex maps legacy named colors like 'gold' to valid hex", () => {
  assert.equal(notesMod.normalizeHighlightHex("gold"), "#E8C766");
  assert.equal(notesMod.normalizeHighlightHex("GOLD"), "#E8C766");
  assert.equal(notesMod.normalizeHighlightHex("#6E97B8"), "#6E97B8");
  assert.equal(notesMod.normalizeHighlightHex(null), "#E8C766");
  assert.equal(notesMod.normalizeHighlightHex("bogus"), "#E8C766");
});

test("groupNotesByChapter collapses null and undefined chapter_index into a single Unfiled group", () => {
  const sampleNotes = [
    {
      id: "n1",
      user_id: "u1",
      book_id: "b1",
      type: "action",
      quote: "",
      body: "Coach created without chapter_index",
      starred: false,
      order: 2,
      anchor: { medium: "manual", page: null, chapter_title: null }, // chapter_index is undefined!
    },
    {
      id: "n2",
      user_id: "u1",
      book_id: "b1",
      type: "highlight",
      quote: "Regular unfiled",
      body: "",
      starred: false,
      order: 1,
      anchor: { ...notesMod.emptyAnchor("pdf"), chapter_index: null },
    },
    {
      id: "n3",
      user_id: "u1",
      book_id: "b1",
      type: "insight",
      quote: "Ch 1",
      body: "",
      starred: false,
      order: 1,
      anchor: { ...notesMod.emptyAnchor("pdf"), chapter_index: 0, chapter_title: "Chapter 1" },
    },
  ];
  const groups = notesMod.groupNotesByChapter(sampleNotes, undefined);
  assert.equal(groups.length, 2, "Must produce exactly 1 numbered chapter + 1 single Unfiled group");
  assert.equal(groups[0].index, 0);
  assert.equal(groups[1].index, null);
  assert.equal(groups[1].title, "Unfiled");
  assert.equal(groups[1].notes.length, 2);
});

test("watchBookNotes & listBookNotes skip Firestore for GUEST_USER_ID", async () => {
  resetTestState();
  let cbVal = null;
  const unsub = notesMod.watchBookNotes(progressMod.GUEST_USER_ID, "b1", (v) => { cbVal = v; });
  assert.deepEqual(cbVal, []);
  assert.equal(calls.onSnapshot.length, 0);
  unsub();

  const listed = await notesMod.listBookNotes(progressMod.GUEST_USER_ID, "b1");
  assert.deepEqual(listed, []);
});

test("updateNote strips undefined fields cleanly", async () => {
  resetTestState();
  await notesMod.updateNote("note_1", { body: "Updated", color: undefined });
  assert.equal(calls.updateDoc.length, 1);
  assert.equal("color" in calls.updateDoc[0].data, false);
  assert.equal(calls.updateDoc[0].data.body, "Updated");
});

// ============================================================================
// 3. PLANNING & SPRINTS (NO UNDEFINED IN NESTED ARRAYS)
// ============================================================================

test("updateReadingSprint strips nested undefined fields (e.g. unchecked sprint block completed_at_ms)", async () => {
  resetTestState();
  await planningMod.updateReadingSprint("sprint_1", {
    blocks: [
      {
        id: "blk_1_1",
        day_date: "2026-12-30",
        start_time: "07:00",
        duration_minutes: 60,
        label: "Day 1",
        book_id: "b1",
        book_title: "Test Book",
        completed: false,
        completed_at_ms: undefined,
      },
    ],
  });
  assert.equal(calls.updateDoc.length, 1);
  assert.equal("completed_at_ms" in calls.updateDoc[0].data.blocks[0], false);
});

test("generateSprintBlocks handles boundary inputs (empty books, 1 day, 30 days, 2 books)", () => {
  const empty = planningMod.generateSprintBlocks({
    books: [],
    startDate: "2026-12-30",
    daysCount: 0,
    hoursPerDay: 2,
  });
  assert.ok(empty.blocks.length >= 1);
  assertNoUndefinedDeep(empty.blocks, "generateSprintBlocks(empty)");

  const multi = planningMod.generateSprintBlocks({
    books: [
      { book_id: "b1", title: "Book One", total_pages: 200 },
      { book_id: "b2", title: "Book Two", total_pages: 100 },
    ],
    startDate: "2026-12-30",
    daysCount: 30,
    hoursPerDay: 1,
  });
  assert.equal(multi.blocks.length, 30);
  assert.ok(multi.blocks.some((b) => b.book_id === "b1"));
  assert.ok(multi.blocks.some((b) => b.book_id === "b2"));
});

// ============================================================================
// 4. STUDIO AMBIENCE SOUNDSCAPE DEDUPLICATION
// ============================================================================

test("matchSoundscapeForScene reaches upgraded soundscapes after SCENE_BUCKETS deduplication", () => {
  const collectTracks = (ctx) => {
    const picked = new Set();
    for (let page = 1; page <= 40; page += 2) {
      const score = ambienceMod.matchSoundscapeForScene({ ...ctx, page });
      picked.add(score.id);
    }
    return picked;
  };

  const warfareTracks = collectTracks({
    title: "Spiritual Warfare",
    excerpt: "The battle and warfare against the enemy raged in the storm crisis of darkness",
    vibeBias: "balanced",
  });
  assert.ok(
    warfareTracks.has("tribal_drums"),
    `Warfare bucket must reach upgraded tribal_drums (got: ${Array.from(warfareTracks).join(", ")})`,
  );

  const driveTracks = collectTracks({
    title: "Execution",
    excerpt: "Execute the sprint goal with momentum, focus, discipline, and fast drive",
    vibeBias: "balanced",
  });
  assert.ok(
    driveTracks.has("synthwave_drive"),
    `Forward Drive bucket must reach upgraded synthwave_drive (got: ${Array.from(driveTracks).join(", ")})`,
  );

  const adventureTracks = collectTracks({
    title: "The Odyssey",
    excerpt: "A bold journey and adventure quest across the mountain frontier and ocean expedition",
    vibeBias: "balanced",
  });
  assert.ok(
    adventureTracks.has("celtic_horizon"),
    `Adventure bucket must reach upgraded celtic_horizon (got: ${Array.from(adventureTracks).join(", ")})`,
  );

  // Also ensure SCENE_BUCKETS source has no duplicate mood buckets
  const src = fs.readFileSync(path.resolve("src/lib/studio-ambience.ts"), "utf8");
  const bucketsBlock = src.slice(src.indexOf("const SCENE_BUCKETS"), src.indexOf("function sceneHash"));
  const moods = Array.from(bucketsBlock.matchAll(/mood:\s*"([^"]+)"/g)).map((m) => m[1]);
  assert.equal(new Set(moods).size, moods.length, `SCENE_BUCKETS has duplicate moods: ${moods.join(", ")}`);
});

// ============================================================================
// 5. SERVER AUTH & SECURITY VALIDATORS
// ============================================================================

test("isSafeDocId blocks path traversal, empty strings, and oversized IDs", () => {
  assert.equal(serverAuthMod.isSafeDocId("abc123_XYZ-9"), true);
  assert.equal(serverAuthMod.isSafeDocId(""), false);
  assert.equal(serverAuthMod.isSafeDocId("a/b"), false);
  assert.equal(serverAuthMod.isSafeDocId("a\\b"), false);
  assert.equal(serverAuthMod.isSafeDocId(".."), false);
  assert.equal(serverAuthMod.isSafeDocId("."), false);
  assert.equal(serverAuthMod.isSafeDocId("a".repeat(201)), false);
  assert.equal(serverAuthMod.isSafeDocId(null), false);
  assert.equal(serverAuthMod.isSafeDocId(123), false);
});

test("isTrustedCloudinaryUrl enforces HTTPS + exact res.cloudinary.com host (blocks SSRF)", () => {
  assert.equal(
    serverAuthMod.isTrustedCloudinaryUrl("https://res.cloudinary.com/demo/raw/upload/v1/book.pdf"),
    true,
  );
  assert.equal(
    serverAuthMod.isTrustedCloudinaryUrl("http://res.cloudinary.com/demo/raw/upload/v1/book.pdf"),
    false,
  );
  assert.equal(
    serverAuthMod.isTrustedCloudinaryUrl("https://res.cloudinary.com.evil.com/book.pdf"),
    false,
  );
  assert.equal(
    serverAuthMod.isTrustedCloudinaryUrl("http://169.254.169.254/latest/meta-data/"),
    false,
  );
  assert.equal(serverAuthMod.isTrustedCloudinaryUrl("not a url"), false);
});

test("requireAdminUser rejects disabled admins and non-admin members", async () => {
  const prevProj = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const prevEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const prevKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-proj";
  process.env.FIREBASE_ADMIN_CLIENT_EMAIL = "svc@demo.iam.gserviceaccount.com";
  process.env.FIREBASE_ADMIN_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----";

  const makeReq = (tok) => ({
    headers: new Headers(tok ? { authorization: `Bearer ${tok}` } : {}),
    nextUrl: new URL("https://example.com/api/admin/test"),
  });

  try {
    const noAuth = await serverAuthMod.requireAdminUser(makeReq(""));
    assert.equal(noAuth.status, 401);

    const disabledAdmin = await serverAuthMod.requireAdminUser(makeReq("disabled-admin-token"));
    assert.equal(disabledAdmin.status, 403, "Disabled admin MUST be rejected with 403");

    const member = await serverAuthMod.requireAdminUser(makeReq("member-token"));
    assert.equal(member.status, 403, "Non-admin member MUST be rejected with 403");

    const activeAdmin = await serverAuthMod.requireAdminUser(makeReq("active-admin-token"));
    assert.equal(activeAdmin.uid, "admin_ok");
    assert.equal(activeAdmin.isAdmin, true);
  } finally {
    if (prevProj === undefined) delete process.env.FIREBASE_ADMIN_PROJECT_ID; else process.env.FIREBASE_ADMIN_PROJECT_ID = prevProj;
    if (prevEmail === undefined) delete process.env.FIREBASE_ADMIN_CLIENT_EMAIL; else process.env.FIREBASE_ADMIN_CLIENT_EMAIL = prevEmail;
    if (prevKey === undefined) delete process.env.FIREBASE_ADMIN_PRIVATE_KEY; else process.env.FIREBASE_ADMIN_PRIVATE_KEY = prevKey;
  }
});

test("verifyRequestUser fails closed (503) in production when Admin SDK credentials are missing", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevProj = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const prevEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const prevKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;

  process.env.NODE_ENV = "production";
  delete process.env.FIREBASE_ADMIN_PROJECT_ID;
  delete process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  delete process.env.FIREBASE_ADMIN_PRIVATE_KEY;

  const makeReq = (tok) => ({
    headers: new Headers({ authorization: `Bearer ${tok}` }),
    nextUrl: new URL("https://example.com/api/admin/test"),
  });

  try {
    const res = await serverAuthMod.verifyRequestUser(makeReq("any-token"));
    assert.equal(res.status, 503, "Must fail closed with 503 in production instead of granting isAdmin: true");
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevNodeEnv;
    if (prevProj === undefined) delete process.env.FIREBASE_ADMIN_PROJECT_ID; else process.env.FIREBASE_ADMIN_PROJECT_ID = prevProj;
    if (prevEmail === undefined) delete process.env.FIREBASE_ADMIN_CLIENT_EMAIL; else process.env.FIREBASE_ADMIN_CLIENT_EMAIL = prevEmail;
    if (prevKey === undefined) delete process.env.FIREBASE_ADMIN_PRIVATE_KEY; else process.env.FIREBASE_ADMIN_PRIVATE_KEY = prevKey;
  }
});

// ============================================================================
// 6. CHUNKED FILE LIMITS, WHATSAPP & PROACTIVE NUDGE UTILITIES
// ============================================================================

test("fetchBookBytes enforces maxBytes on non-chunked files", async () => {
  assert.equal(chunkedMod.isChunkedManifestUrl("https://res.cloudinary.com/x/book.mlchunk.json"), true);
  assert.equal(chunkedMod.isChunkedManifestUrl("https://res.cloudinary.com/x/book.pdf"), false);
  assert.equal(chunkedMod.isChunkedManifestUrl(null), false);

  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(new Uint8Array(2048), {
        status: 200,
        headers: { "Content-Length": "2048" },
      });
    await assert.rejects(
      () => chunkedMod.fetchBookBytes("https://res.cloudinary.com/x/big.pdf", 1024),
      /exceeds server extraction ceiling/,
    );
    const okBytes = await chunkedMod.fetchBookBytes("https://res.cloudinary.com/x/small.pdf", 4096);
    assert.equal(okBytes.byteLength, 2048);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("fetchChunkedManifest & fetchBookBytes block SSRF chunk URLs and lying totalSize OOM payloads", async () => {
  const prevFetch = globalThis.fetch;
  try {
    // 1. Untrusted manifest host rejected before fetch
    await assert.rejects(
      () => chunkedMod.fetchChunkedManifest("https://evil.example.com/book.mlchunk.json"),
      /Untrusted chunked file manifest URL/,
    );

    // 1b. Untrusted non-chunked URL rejected by fetchBookBytes
    await assert.rejects(
      () => chunkedMod.fetchBookBytes("http://169.254.169.254/latest/meta-data/"),
      /Untrusted book file URL/,
    );

    // 2. Trusted manifest pointing to internal AWS metadata chunk URL -> rejected!
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          type: "ml-chunked-v1",
          totalSize: 512,
          chunks: [
            { url: "http://169.254.169.254/latest/meta-data/", size: 512 },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    await assert.rejects(
      () => chunkedMod.fetchChunkedManifest("https://res.cloudinary.com/demo/raw/upload/v1/evil.mlchunk.json"),
      /Invalid or untrusted chunk part/,
    );

    // 3. Manifest with lying small totalSize (100) whose actual chunks exceed maxBytes (1024) -> rejected!
    globalThis.fetch = async (url) => {
      if (String(url).endsWith(".mlchunk.json")) {
        return new Response(
          JSON.stringify({
            type: "ml-chunked-v1",
            totalSize: 100,
            chunks: [
              { url: "https://res.cloudinary.com/demo/raw/upload/v1/p1.bin", size: 50 },
              { url: "https://res.cloudinary.com/demo/raw/upload/v1/p2.bin", size: 50 },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(new Uint8Array(800), { status: 200 });
    };
    await assert.rejects(
      () => chunkedMod.fetchBookBytes("https://res.cloudinary.com/demo/raw/upload/v1/liar.mlchunk.json", 1024),
      /exceeds server extraction ceiling/,
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("persistGrowthAssessment strips nested undefined without corrupting Date / non-plain Timestamp objects", async () => {
  resetTestState();
  const sampleDate = new Date("2026-12-30T12:00:00.000Z");
  await growthMod.persistGrowthAssessment("u1", {
    user_id: "u1",
    growth_targets: [
      {
        id: "t1",
        pillar: "prayer",
        label: "Daily Prayer",
        current_score: 60,
        target_score: 90,
        note: undefined,
      },
    ],
    // Non-plain object instance (like Date or Firestore Timestamp)
    custom_ts: sampleDate,
  });
  assert.equal(calls.setDoc.length, 1);
  const written = calls.setDoc[0].data;
  assert.equal("note" in written.growth_targets[0], false);
  assert.ok(written.custom_ts instanceof Date, "Date/Timestamp instances must remain intact instead of becoming {}");
  assert.equal(written.custom_ts.getTime(), sampleDate.getTime());
});

test("WhatsApp phone normalization, formatting, and HMAC signature verification", () => {
  assert.equal(whatsappMod.normalizePhoneDigits("+234 801-234-5678"), "2348012345678");
  assert.equal(whatsappMod.normalizePhoneDigits(""), "");
  assert.equal(whatsappMod.formatForWhatsApp("**Hello** world").includes("*Hello*"), true);

  const prevSecret = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = "super_secret_test_key";
  try {
    const body = '{"entry":[]}';
    const validSig =
      "sha256=" +
      crypto.createHmac("sha256", "super_secret_test_key").update(body, "utf8").digest("hex");
    assert.equal(whatsappMod.verifyMetaSignature(body, validSig), true);
    assert.equal(whatsappMod.verifyMetaSignature(body + "x", validSig), false);
    assert.equal(whatsappMod.verifyMetaSignature(body, "sha256=deadbeef"), false);
    assert.equal(whatsappMod.verifyMetaSignature(body, null), false);
  } finally {
    if (prevSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevSecret;
  }
});

test("isWithinQuietHours handles overnight wrap and daytime ranges accurately", () => {
  // Overnight 22:30 (1350) -> 06:30 (390)
  assert.equal(nudgeMod.isWithinQuietHours(23 * 60, "22:30", "06:30"), true);
  assert.equal(nudgeMod.isWithinQuietHours(2 * 60, "22:30", "06:30"), true);
  assert.equal(nudgeMod.isWithinQuietHours(6 * 60 + 29, "22:30", "06:30"), true);
  assert.equal(nudgeMod.isWithinQuietHours(6 * 60 + 30, "22:30", "06:30"), false);
  assert.equal(nudgeMod.isWithinQuietHours(12 * 60, "22:30", "06:30"), false);
  // Daytime 13:00 -> 15:00
  assert.equal(nudgeMod.isWithinQuietHours(14 * 60, "13:00", "15:00"), true);
  assert.equal(nudgeMod.isWithinQuietHours(15 * 60, "13:00", "15:00"), false);
  // Disabled when start === end
  assert.equal(nudgeMod.isWithinQuietHours(14 * 60, "12:00", "12:00"), false);
});

// ============================================================================
// 7. REPO-WIDE STATIC REGRESSION GUARDS
// ============================================================================

function walkSrc(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSrc(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("Static security & robustness invariants across src/", () => {
  const files = walkSrc(path.resolve("src"));
  assert.ok(files.length > 50);

  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    const rel = path.relative(process.cwd(), f).replace(/\\/g, "/");

    // 1. No duplicated local requireAdmin in API routes
    if (rel.startsWith("src/app/api/")) {
      assert.equal(
        /function\s+requireAdmin\s*\(/.test(text),
        false,
        `${rel} must use shared requireAdminUser from @/lib/server-auth instead of local requireAdmin`,
      );
    }

    // 2. No invalid named note color "gold" written to book_notes
    assert.equal(
      /color:\s*"gold"/.test(text),
      false,
      `${rel} must use hex "#E8C766" instead of named color "gold"`,
    );
  }

  // 3. Key security fixes remain present in critical routes
  const memberUpload = fs.readFileSync(path.resolve("src/app/api/books/member-upload/route.ts"), "utf8");
  assert.match(memberUpload, /existingSnap\.exists/, "member-upload must guard against overwriting existing books");
  assert.match(memberUpload, /isTrustedCloudinaryUrl/, "member-upload must validate pdfUrl/epubUrl against SSRF");

  const progressSave = fs.readFileSync(path.resolve("src/app/api/progress/save/route.ts"), "utf8");
  assert.match(progressSave, /verifyRequestUser/, "progress/save must enforce member + !disabled via verifyRequestUser");

  const podcastRoute = fs.readFileSync(path.resolve("src/app/api/ai/chapter-podcast/route.ts"), "utf8");
  assert.match(podcastRoute, /user:\$\{callerUid\}/, "chapter-podcast cache key must isolate highlights per user");
  assert.match(podcastRoute, /excerptHash/, "chapter-podcast cache key must hash excerpt");

  // Additional SSRF, doc-ID, auth, audio, and UI regression invariants
  const aiFill = fs.readFileSync(path.resolve("src/app/api/books/ai-fill/route.ts"), "utf8");
  assert.match(aiFill, /isTrustedCloudinaryUrl/, "books/ai-fill must validate pdfUrl against SSRF");

  const desktopUpload = fs.readFileSync(path.resolve("src/lib/desktop-sync-upload.ts"), "utf8");
  assert.match(desktopUpload, /isTrustedCloudinaryUrl/, "desktop-sync-upload must validate preUploadedUrl against SSRF");

  const fileProxy = fs.readFileSync(path.resolve("src/app/api/file/[bookId]/[kind]/route.ts"), "utf8");
  assert.match(fileProxy, /isSafeDocId/, "file proxy must validate bookId");

  const memberShare = fs.readFileSync(path.resolve("src/app/api/books/[bookId]/member-share/route.ts"), "utf8");
  assert.match(memberShare, /isSafeDocId/, "member-share must validate bookId");

  const desktopCover = fs.readFileSync(path.resolve("src/app/api/desktop-sync/cover/route.ts"), "utf8");
  assert.match(desktopCover, /isSafeDocId/, "desktop-sync/cover must validate bookId");

  const waStatus = fs.readFileSync(path.resolve("src/app/api/whatsapp/status/route.ts"), "utf8");
  const waPost = waStatus.slice(waStatus.indexOf("export async function POST"));
  const dupIdx = waPost.indexOf("status: 409");
  const writesIdx = waPost.indexOf("const writes:");
  assert.ok(dupIdx > 0 && writesIdx > 0 && dupIdx < writesIdx, "whatsapp/status POST must verify phone uniqueness before constructing Firestore writes");
  assert.equal(/\.collection\("users"\)\.limit\(200\)/.test(waStatus), false, "whatsapp/status must not cap duplicate phone lookup at 200 users");
  assert.match(waStatus, /findUserIdByWhatsAppPhone/, "whatsapp/status must use paginated findUserIdByWhatsAppPhone helper");

  const authGuardSrc = fs.readFileSync(path.resolve("src/components/library/AuthGuard.tsx"), "utf8");
  assert.match(authGuardSrc, /shouldSignOutForMissingUserDoc/, "AuthGuard must verify missing user doc via offline-safe helper");
  assert.match(authGuardSrc, /addEventListener\("online"/, "AuthGuard must re-verify on browser online reconnect when userDoc is null");
  assert.equal(/\.catch\(\(\)\s*=>\s*\{[\s\S]*signOutUser/.test(authGuardSrc), false, "AuthGuard must never unconditionally sign out in a catch block");

  const authCtxSrc = fs.readFileSync(path.resolve("src/contexts/AuthContext.tsx"), "utf8");
  assert.match(authCtxSrc, /resolveUserDocSnapshot/, "AuthContext must ignore offline cache-only missing user docs");
  assert.match(authCtxSrc, /isPermissionDeniedError/, "AuthContext must surface permission-denied instead of freezing loading forever");
  assert.match(authCtxSrc, /addEventListener\("online"/, "AuthContext must recover errored onSnapshot listeners when back online");

  const planPageSrc = fs.readFileSync(path.resolve("src/app/library/plan/page.tsx"), "utf8");
  assert.match(planPageSrc, /\/api\/whatsapp\/status/, "Plan page must route WhatsApp phone edits through /api/whatsapp/status for uniqueness enforcement");

  const membersDirSrc = fs.readFileSync(path.resolve("src/app/api/members/directory/route.ts"), "utf8");
  assert.equal(/\.collection\("users"\)\.limit\(200\)/.test(membersDirSrc), false, "members/directory must paginate past 200 users");

  const waWebhook = fs.readFileSync(path.resolve("src/app/api/whatsapp/webhook/route.ts"), "utf8");
  assert.match(waWebhook, /timingSafeEqual/, "whatsapp/webhook GET verify_token must use timingSafeEqual");

  const bookLayout = fs.readFileSync(path.resolve("src/app/book/[bookId]/layout.tsx"), "utf8");
  assert.match(bookLayout, /key=\{params\.bookId\}/, "BookAudioProvider must be keyed by params.bookId to reset across book switches");

  const audioProvider = fs.readFileSync(path.resolve("src/components/audio/BookAudioProvider.tsx"), "utf8");
  assert.match(audioProvider, /isStandaloneVoiceOnlyRead/, "BookAudioProvider must not mount duplicate VoiceReader on voice-only /read");
  assert.match(audioProvider, /if\s*\(podcastPlaying\)\s*return;/, "BookAudioProvider must not clobber AI Podcast MediaSession");

  const studioPlayer = fs.readFileSync(path.resolve("src/components/audio/StudioNeuralPlayer.tsx"), "utf8");
  assert.match(studioPlayer, /const\s+wasPlaying\s*=\s*playingRef\.current/, "stopPlayback must only save position when actually playing");
  assert.match(studioPlayer, /const\s+resumeGen\s*=\s*jobGenRef\.current/, "fast-resume must bind advanceAfterFinishRef to current generation");

  const liquidReader = fs.readFileSync(path.resolve("src/components/readers/LiquidReader.tsx"), "utf8");
  assert.match(liquidReader, /modelGenRef/, "LiquidReader must use modelGenRef instead of cancelling in-flight fetches on window expand");

  const checkoutModal = fs.readFileSync(path.resolve("src/components/readers/SessionCheckoutModal.tsx"), "utf8");
  assert.match(checkoutModal, /1440/, "SessionCheckoutModal must clamp minutes_read <= 1440 to match firestore.rules");

  const loginPage = fs.readFileSync(path.resolve("src/app/login/page.tsx"), "utf8");
  assert.match(loginPage, /<form\s+onSubmit=/, "Login page must use <form onSubmit> so Enter submits credentials");

  const noteEditor = fs.readFileSync(path.resolve("src/components/notes/NoteEditor.tsx"), "utf8");
  assert.match(noteEditor, /type === "exercise" \|\| type === "action"/, "NoteEditor must preserve done on action notes");

  // 4. Orphaned root copies stay removed
  assert.equal(fs.existsSync(path.resolve("PDFReader.tsx")), false);
  assert.equal(fs.existsSync(path.resolve("VoiceReader.tsx")), false);

  // 5. All Firestore onSnapshot listeners in src/ attach an error handler
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    const rel = path.relative(process.cwd(), f).replace(/\\/g, "/");
    let idx = 0;
    while ((idx = text.indexOf("onSnapshot(", idx)) !== -1) {
      // Find matching closing paren of onSnapshot(...)
      let depth = 0;
      let args = 1;
      let inStr = null;
      let escaped = false;
      for (let i = idx + "onSnapshot".length; i < text.length; i++) {
        const ch = text[i];
        if (inStr) {
          if (escaped) { escaped = false; continue; }
          if (ch === "\\") { escaped = true; continue; }
          if (ch === inStr) inStr = null;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") { inStr = ch; continue; }
        if (ch === "(" || ch === "{" || ch === "[") depth++;
        else if (ch === ")" || ch === "}" || ch === "]") {
          depth--;
          if (depth === 0) break;
        } else if (ch === "," && depth === 1) {
          args++;
        }
      }
      assert.ok(
        args >= 3,
        `${rel} has an onSnapshot() call without an error callback (only ${args} args)`,
      );
      idx += "onSnapshot(".length;
    }
  }
});

// ============================================================================
// 8. AUTH GUARD OFFLINE SAFETY & WHATSAPP STATUS HARDENING
// ============================================================================

test("shouldSignOutForMissingUserDoc only signs out on confirmed missing doc or permission-denied (never offline/unavailable)", async () => {
  const prevGetDoc = globalThis.__ML_TEST_MOCKS__.firestore.getDoc;
  try {
    // 1. Existing member doc -> keep signed in
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = async () => ({
      exists: () => true,
      metadata: { fromCache: false },
      data: () => ({ role: "member" }),
    });
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc("u_valid"), false);

    // 2. Confirmed server non-existence -> sign out
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = async () => ({
      exists: () => false,
      metadata: { fromCache: false },
      data: () => undefined,
    });
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc("u_uninvited"), true);

    // 3. Offline cache miss (fromCache: true) -> keep signed in
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = async () => ({
      exists: () => false,
      metadata: { fromCache: true },
      data: () => undefined,
    });
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc("u_offline_cache"), false);

    // 4. Transient offline/unavailable Firestore error -> NEVER sign out
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = async () => {
      const err = new Error("Failed to get document because the client is offline.");
      err.code = "unavailable";
      throw err;
    };
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc("u_offline"), false);

    // 5. Generic network / timeout error without code -> NEVER sign out
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = async () => {
      throw new TypeError("Failed to fetch");
    };
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc("u_neterr"), false);

    // 6. Explicit permission-denied -> sign out
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = async () => {
      const err = new Error("Missing or insufficient permissions.");
      err.code = "permission-denied";
      throw err;
    };
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc("u_denied"), true);

    // 7. Prefixed firestore/permission-denied -> sign out
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = async () => {
      const err = new Error("Denied");
      err.code = "firestore/permission-denied";
      throw err;
    };
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc("u_denied2"), true);

    // 8. Empty uid -> false
    assert.equal(await authGuardMod.shouldSignOutForMissingUserDoc(""), false);
  } finally {
    globalThis.__ML_TEST_MOCKS__.firestore.getDoc = prevGetDoc;
  }
});

test("phonesMatch & findUserIdByWhatsAppPhone paginate cleanly past 200+ users without missing matches", async () => {
  assert.equal(whatsappMod.phonesMatch("+234 801-234-5678", "08012345678"), true);
  assert.equal(whatsappMod.phonesMatch("002348012345678", "2348012345678"), true);
  assert.equal(whatsappMod.phonesMatch("12345", "12345"), false);
  assert.equal(whatsappMod.phonesMatch("+2348012345678", "+2348099999999"), false);

  // Build 550 users (well past both the old 200 limit and default 500 pageSize!)
  const syntheticUsers = [];
  for (let i = 0; i < 550; i++) {
    const uid = `u_${String(i).padStart(4, "0")}`;
    // Leave every 10th user without a phone to verify where(">", "") filtering
    const phone =
      i === 535
        ? "+234 809-555-1234"
        : i === 540
          ? "+234 809-777-9999"
          : i % 10 === 0
            ? ""
            : `+1555${String(1000000 + i)}`;
    syntheticUsers.push({
      id: uid,
      disabled: i === 540,
      life_profile: phone ? { whatsapp_phone: phone } : {},
    });
  }

  let queryCount = 0;
  const prevAdminQuery = globalThis.__ML_TEST_MOCKS__.adminQuery;
  globalThis.__ML_TEST_MOCKS__.adminQuery = async (col, state) => {
    assert.equal(col, "users");
    queryCount++;
    // Simulate Firestore's single-field filter, orderBy("life_profile.whatsapp_phone"), cursor, and limit
    let rows = syntheticUsers.filter((u) => {
      const p = u.life_profile?.whatsapp_phone;
      return typeof p === "string" && p > "";
    });
    rows.sort((a, b) => {
      const cmp = a.life_profile.whatsapp_phone.localeCompare(b.life_profile.whatsapp_phone);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });
    if (state.cursor) {
      const cursorIdx = rows.findIndex((r) => r.id === state.cursor.id);
      rows = cursorIdx >= 0 ? rows.slice(cursorIdx + 1) : [];
    }
    const page = state.limitVal ? rows.slice(0, state.limitVal) : rows;
    return {
      empty: page.length === 0,
      docs: page.map((r) => ({
        id: r.id,
        exists: true,
        data: () => ({
          ...(state.selects.includes("disabled") ? { disabled: r.disabled } : {}),
          life_profile: { whatsapp_phone: r.life_profile.whatsapp_phone },
        }),
      })),
    };
  };

  try {
    // Match user #535 across multiple pages using local format (08095551234 vs +234 809-555-1234)
    queryCount = 0;
    const hit = await whatsappUsersMod.findUserIdByWhatsAppPhone("08095551234", {
      pageSize: 150,
    });
    assert.equal(hit, "u_0535");
    assert.ok(queryCount >= 2, `Expected multi-page cursor scan (ran ${queryCount} pages)`);

    // excludeUid skips own record
    const selfSkip = await whatsappUsersMod.findUserIdByWhatsAppPhone("08095551234", {
      excludeUid: "u_0535",
      pageSize: 150,
    });
    assert.equal(selfSkip, null);

    // Disabled user #540 is skipped when skipDisabled=true (webhook), but still blocks duplicate linking when false
    assert.equal(
      await whatsappUsersMod.findUserIdByWhatsAppPhone("08097779999", {
        skipDisabled: true,
        pageSize: 150,
      }),
      null,
    );
    assert.equal(
      await whatsappUsersMod.findUserIdByWhatsAppPhone("08097779999", {
        skipDisabled: false,
        pageSize: 150,
      }),
      "u_0540",
    );
  } finally {
    globalThis.__ML_TEST_MOCKS__.adminQuery = prevAdminQuery;
  }
});

test("POST /api/whatsapp/status hardens error handling across all actions & detects paginated duplicate phones cleanly", async () => {
  const prevProj = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const prevEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const prevKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-proj";
  process.env.FIREBASE_ADMIN_CLIENT_EMAIL = "svc@demo.iam.gserviceaccount.com";
  process.env.FIREBASE_ADMIN_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----";

  const prevDocGet = globalThis.__ML_TEST_MOCKS__.adminDocGet;
  const prevDocSet = globalThis.__ML_TEST_MOCKS__.adminDocSet;
  const prevQuery = globalThis.__ML_TEST_MOCKS__.adminQuery;

  const adminWrites = [];
  const makePostReq = (body, token = "active-admin-token") => ({
    headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}),
    nextUrl: new URL("https://example.com/api/whatsapp/status"),
    json: async () => {
      if (body === "__THROW_JSON__") throw new SyntaxError("Unexpected token");
      return body;
    },
  });

  try {
    // 1. Malformed JSON and non-object JSON -> 400
    assert.equal((await whatsappStatusRoute.POST(makePostReq("__THROW_JSON__"))).status, 400);
    assert.equal((await whatsappStatusRoute.POST(makePostReq(null))).status, 400);
    assert.equal((await whatsappStatusRoute.POST(makePostReq(["not-an-object"]))).status, 400);

    // 2. register_relay_token: transient Firestore write error -> clean 500 JSON (not unhandled rejection)
    globalThis.__ML_TEST_MOCKS__.adminDocSet = async () => {
      throw new Error("Transient Firestore outage on settings/desktop_sync");
    };
    const relayFailRes = await whatsappStatusRoute.POST(
      makePostReq({ action: "register_relay_token", relayToken: "super-secret-relay-token" }),
    );
    assert.equal(relayFailRes.status, 500);
    assert.match((await relayFailRes.json()).error, /Could not register relay token/);

    // register_relay_token: non-admin -> 403, short token -> 400, happy path -> 200
    assert.equal(
      (await whatsappStatusRoute.POST(
        makePostReq({ action: "register_relay_token", relayToken: "super-secret-relay-token" }, "member-token"),
      )).status,
      403,
    );
    assert.equal(
      (await whatsappStatusRoute.POST(
        makePostReq({ action: "register_relay_token", relayToken: "short" }),
      )).status,
      400,
    );
    adminWrites.length = 0;
    globalThis.__ML_TEST_MOCKS__.adminDocSet = async (p, d, o) => { adminWrites.push({ p, d, o }); };
    const relayOkRes = await whatsappStatusRoute.POST(
      makePostReq({ action: "register_relay_token", relayToken: "super-secret-relay-token" }),
    );
    assert.equal(relayOkRes.status, 200);
    assert.equal(adminWrites.length, 1);
    assert.equal(adminWrites[0].p, "settings/desktop_sync");

    // 3. dedupe_thread: transient Firestore get() error -> clean 500 JSON
    globalThis.__ML_TEST_MOCKS__.adminDocGet = async (p) => {
      if (p.startsWith("accountability_threads/")) {
        throw new Error("Transient Firestore read failure");
      }
      return globalThis.__ML_TEST_MOCKS__.adminGetDoc("users", p.split("/")[1]);
    };
    const dedupeFailRes = await whatsappStatusRoute.POST(makePostReq({ action: "dedupe_thread" }));
    assert.equal(dedupeFailRes.status, 500);
    assert.match((await dedupeFailRes.json()).error, /Could not deduplicate thread/);

    // dedupe_thread: happy path cleans duplicate user+coach pairs cleanly
    adminWrites.length = 0;
    globalThis.__ML_TEST_MOCKS__.adminDocGet = async (p) => {
      if (p === "accountability_threads/admin_ok_coach") {
        return {
          exists: true,
          data: () => ({
            messages: [
              { role: "user", content: "Hi coach" },
              { role: "assistant", content: "Old reply" },
              { role: "user", content: "Hi coach" },
              { role: "assistant", content: "New reply" },
            ],
          }),
        };
      }
      return globalThis.__ML_TEST_MOCKS__.adminGetDoc("users", p.split("/")[1]);
    };
    const dedupeOkRes = await whatsappStatusRoute.POST(makePostReq({ action: "dedupe_thread" }));
    assert.equal(dedupeOkRes.status, 200);
    const dedupeBody = await dedupeOkRes.json();
    assert.equal(dedupeBody.before, 4);
    assert.equal(dedupeBody.after, 2);

    // 4. dismissFollowUpId: transient Firestore get() error -> clean 500 JSON (previously outside try/catch!)
    globalThis.__ML_TEST_MOCKS__.adminDocGet = async (p) => {
      if (p.startsWith("accountability_threads/")) {
        throw new Error("Transient read error during follow-up dismiss");
      }
      return globalThis.__ML_TEST_MOCKS__.adminGetDoc("users", p.split("/")[1]);
    };
    const dismissFailRes = await whatsappStatusRoute.POST(
      makePostReq({ dismissFollowUpId: "fu_1" }, "member-token"),
    );
    assert.equal(dismissFailRes.status, 500);
    assert.match((await dismissFailRes.json()).error, /Could not save WhatsApp settings/);

    // dismissFollowUpId: happy path marks only target follow-up as dismissed
    adminWrites.length = 0;
    globalThis.__ML_TEST_MOCKS__.adminDocGet = async (p) => {
      if (p === "accountability_threads/member_1_coach") {
        return {
          exists: true,
          data: () => ({
            pending_followups: [
              { id: "fu_1", topic: "Chapter 3", status: "pending" },
              { id: "fu_2", topic: "Chapter 4", status: "pending" },
            ],
          }),
        };
      }
      return globalThis.__ML_TEST_MOCKS__.adminGetDoc("users", p.split("/")[1]);
    };
    const dismissOkRes = await whatsappStatusRoute.POST(
      makePostReq({ dismissFollowUpId: "fu_1" }, "member-token"),
    );
    assert.equal(dismissOkRes.status, 200);
    assert.equal(adminWrites[0].d.pending_followups[0].status, "dismissed");
    assert.equal(adminWrites[0].d.pending_followups[1].status, "pending");

    // 5. Duplicate phone check across >500 users -> returns 409 with ZERO writes
    adminWrites.length = 0;
    const allUsers = Array.from({ length: 520 }, (_, i) => ({
      id: i === 515 ? "other_member_515" : `member_bulk_${i}`,
      phone: i === 515 ? "+234 803 111 2222" : `+1444${String(1000000 + i)}`,
    }));
    globalThis.__ML_TEST_MOCKS__.adminQuery = async (_col, state) => {
      let rows = [...allUsers].sort((a, b) => a.phone.localeCompare(b.phone) || a.id.localeCompare(b.id));
      if (state.cursor) {
        const idx = rows.findIndex((r) => r.id === state.cursor.id);
        rows = idx >= 0 ? rows.slice(idx + 1) : [];
      }
      const page = state.limitVal ? rows.slice(0, state.limitVal) : rows;
      return {
        empty: page.length === 0,
        docs: page.map((r) => ({
          id: r.id,
          exists: true,
          data: () => ({ life_profile: { whatsapp_phone: r.phone } }),
        })),
      };
    };
    const dupRes = await whatsappStatusRoute.POST(
      makePostReq({ whatsappPhone: "08031112222", coachVoice: "Brian" }, "member-token"),
    );
    assert.equal(dupRes.status, 409);
    assert.equal(adminWrites.length, 0, "409 conflict must not write thread or user docs");

    // 6. Unique phone -> saves cleanly to both accountability_threads and users
    const saveOkRes = await whatsappStatusRoute.POST(
      makePostReq({ whatsappPhone: "+234 805 000 1234", coachVoice: "Brian" }, "member-token"),
    );
    assert.equal(saveOkRes.status, 200);
    assert.equal(adminWrites.length, 2);

    // 7. Transient Firestore error during paginated duplicate-phone lookup -> 500 JSON & ZERO writes
    adminWrites.length = 0;
    globalThis.__ML_TEST_MOCKS__.adminQuery = async () => {
      throw new Error("Firestore DEADLINE_EXCEEDED");
    };
    const queryFailRes = await whatsappStatusRoute.POST(
      makePostReq({ whatsappPhone: "+234 805 999 8888" }, "member-token"),
    );
    assert.equal(queryFailRes.status, 500);
    assert.equal(adminWrites.length, 0, "Failed phone lookup must NOT bypass uniqueness check and write");

    // 8. null field coercion NEVER writes literal "null"; non-string non-null rejected with 400
    adminWrites.length = 0;
    globalThis.__ML_TEST_MOCKS__.adminQuery = async () => ({ docs: [], empty: true });
    const nullCoerceRes = await whatsappStatusRoute.POST(
      makePostReq(
        { whatsappPhone: null, coachVoice: null, coachNickname: null },
        "member-token",
      ),
    );
    assert.equal(nullCoerceRes.status, 200);
    const threadWrite = adminWrites.find((w) => w.p.startsWith("accountability_threads/"));
    const userWrite = adminWrites.find((w) => w.p.startsWith("users/"));
    assert.equal(threadWrite?.d?.coach_voice, "Andrew");
    assert.equal(threadWrite?.d?.coach_nickname, "");
    assert.equal(userWrite?.d?.life_profile?.whatsapp_phone, "");

    assert.equal(
      (await whatsappStatusRoute.POST(makePostReq({ whatsappPhone: 12345 }, "member-token"))).status,
      400,
    );
    assert.equal(
      (await whatsappStatusRoute.POST(makePostReq({ coachVoice: { bad: 1 } }, "member-token"))).status,
      400,
    );

    // 9. Invalid quiet-hours times ("99:99", "25:75") are NOT persisted; valid "6:30" normalized to "06:30"
    adminWrites.length = 0;
    const quietRes = await whatsappStatusRoute.POST(
      makePostReq(
        { nudgeQuietStart: "99:99", nudgeQuietEnd: "6:30" },
        "member-token",
      ),
    );
    assert.equal(quietRes.status, 200);
    assert.equal("nudge_quiet_start" in adminWrites[0].d, false, "Invalid quiet start 99:99 must be ignored");
    assert.equal(adminWrites[0].d.nudge_quiet_end, "06:30");

    // 10. Unknown action returns 400 with ZERO writes
    adminWrites.length = 0;
    const unknownActRes = await whatsappStatusRoute.POST(
      makePostReq({ action: "typo_unknown_action" }),
    );
    assert.equal(unknownActRes.status, 400);
    assert.equal(adminWrites.length, 0);

    // 11. dedupe_thread preserves unrelated consecutive user messages and empty messages
    adminWrites.length = 0;
    globalThis.__ML_TEST_MOCKS__.adminDocGet = async (p) => {
      if (p === "accountability_threads/admin_ok_coach") {
        return {
          exists: true,
          data: () => ({
            messages: [
              { role: "user", content: "Hi" },
              { role: "user", content: "Also check chapter 2" },
              { role: "user", content: "Hi" },
              { role: "user", content: "" },
              { role: "coach", content: "Reply" },
              { role: "user", content: "" },
            ],
          }),
        };
      }
      return globalThis.__ML_TEST_MOCKS__.adminGetDoc("users", p.split("/")[1]);
    };
    const dedupeSafeRes = await whatsappStatusRoute.POST(makePostReq({ action: "dedupe_thread" }));
    assert.equal(dedupeSafeRes.status, 200);
    const dedupeSafeBody = await dedupeSafeRes.json();
    assert.equal(dedupeSafeBody.after, 6, "Must not delete unrelated consecutive user messages or empty items");
  } finally {
    globalThis.__ML_TEST_MOCKS__.adminDocGet = prevDocGet;
    globalThis.__ML_TEST_MOCKS__.adminDocSet = prevDocSet;
    globalThis.__ML_TEST_MOCKS__.adminQuery = prevQuery;
    if (prevProj === undefined) delete process.env.FIREBASE_ADMIN_PROJECT_ID; else process.env.FIREBASE_ADMIN_PROJECT_ID = prevProj;
    if (prevEmail === undefined) delete process.env.FIREBASE_ADMIN_CLIENT_EMAIL; else process.env.FIREBASE_ADMIN_CLIENT_EMAIL = prevEmail;
    if (prevKey === undefined) delete process.env.FIREBASE_ADMIN_PRIVATE_KEY; else process.env.FIREBASE_ADMIN_PRIVATE_KEY = prevKey;
  }
});

test("AuthContext snapshot classifier, WhatsApp index fallback, webhook lookup resilience, nudge-tick/checkin JSON guards & server-users scaling", async () => {
  // 1. resolveUserDocSnapshot & isPermissionDeniedError
  assert.deepEqual(
    authGuardMod.resolveUserDocSnapshot({ exists: () => false, metadata: { fromCache: true }, data: () => undefined }),
    { apply: false },
    "Offline cache miss must not overwrite userDoc to null",
  );
  assert.deepEqual(
    authGuardMod.resolveUserDocSnapshot({ exists: () => false, metadata: { fromCache: false }, data: () => undefined }),
    { apply: true, value: null },
  );
  assert.deepEqual(
    authGuardMod.resolveUserDocSnapshot({ exists: () => true, metadata: { fromCache: true }, data: () => ({ role: "member" }) }),
    { apply: true, value: { role: "member" } },
  );
  assert.equal(authGuardMod.isPermissionDeniedError({ code: "permission-denied" }), true);
  assert.equal(authGuardMod.isPermissionDeniedError({ code: "PERMISSION_DENIED" }), true);
  assert.equal(authGuardMod.isPermissionDeniedError({ code: "firestore/permission-denied" }), true);
  assert.equal(authGuardMod.isPermissionDeniedError({ code: "unavailable" }), false);

  // 2. findUserIdByWhatsAppPhone handles NaN pageSize & FAILED_PRECONDITION fallback to __name__
  const prevQuery = globalThis.__ML_TEST_MOCKS__.adminQuery;
  const prevDocGet = globalThis.__ML_TEST_MOCKS__.adminDocGet;
  const prevDocSet = globalThis.__ML_TEST_MOCKS__.adminDocSet;
  const prevToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const prevPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const prevSecret = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_ACCESS_TOKEN = "test-wa-tok";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "123456789";
  delete process.env.WHATSAPP_APP_SECRET;

  try {
    let seenLimit = null;
    globalThis.__ML_TEST_MOCKS__.adminQuery = async (_col, state) => {
      seenLimit = state.limitVal;
      return { docs: [], empty: true };
    };
    await whatsappUsersMod.findUserIdByWhatsAppPhone("+2348012345678", { pageSize: Number.NaN });
    assert.equal(seenLimit, 500, "NaN pageSize must default cleanly to 500");

    // Simulate Firestore FAILED_PRECONDITION (code 9) on phone index -> fallback to __name__ pagination
    const fallbackUsers = Array.from({ length: 260 }, (_, i) => ({
      id: `u_${String(i).padStart(4, "0")}`,
      disabled: false,
      display_name: `Reader ${i}`,
      role: i === 0 ? "admin" : "member",
      life_profile: i === 255 ? { whatsapp_phone: "+234 809 333 4444" } : {},
    }));
    let fallbackQueries = 0;
    globalThis.__ML_TEST_MOCKS__.adminQuery = async (_col, state) => {
      if (state.wheres.some((w) => w.field === "life_profile.whatsapp_phone")) {
        const err = new Error("9 FAILED_PRECONDITION: single-field index exempted");
        err.code = 9;
        throw err;
      }
      assert.equal(state.orderBys[0]?.field, "__name__");
      fallbackQueries++;
      let rows = [...fallbackUsers].sort((a, b) => a.id.localeCompare(b.id));
      if (state.cursor) {
        const idx = rows.findIndex((r) => r.id === state.cursor.id);
        rows = idx >= 0 ? rows.slice(idx + 1) : [];
      }
      const page = state.limitVal ? rows.slice(0, state.limitVal) : rows;
      return {
        empty: page.length === 0,
        docs: page.map((r) => ({
          id: r.id,
          exists: true,
          data: () => ({
            disabled: r.disabled,
            display_name: r.display_name,
            role: r.role,
            life_profile: r.life_profile,
          }),
        })),
      };
    };

    const fallbackHit = await whatsappUsersMod.findUserIdByWhatsAppPhone("08093334444", {
      pageSize: 100,
    });
    assert.equal(fallbackHit, "u_0255");
    assert.ok(fallbackQueries >= 3, `Expected multi-page __name__ fallback scan (ran ${fallbackQueries})`);

    // 3. listActiveDirectoryMembers paginates past 200+ users & skips caller
    const dirMembers = await serverUsersMod.listActiveDirectoryMembers("u_0000", { pageSize: 100 });
    assert.equal(dirMembers.length, 259, "Directory must include all 259 active peers beyond 200");
    assert.equal(dirMembers.some((m) => m.uid === "u_0000"), false);

    // 4. filterActiveUserIds checks specific UIDs directly (active kept, disabled/missing dropped)
    globalThis.__ML_TEST_MOCKS__.adminDocGet = async (p) => {
      if (p === "users/u_active_999") return { id: "u_active_999", exists: true, data: () => ({ disabled: false }) };
      if (p === "users/u_disabled") return { id: "u_disabled", exists: true, data: () => ({ disabled: true }) };
      return { id: p.split("/")[1], exists: false, data: () => undefined };
    };
    const validIds = await serverUsersMod.filterActiveUserIds([
      "u_active_999",
      "u_disabled",
      "u_missing",
      "../evil",
    ]);
    assert.deepEqual(validIds, ["u_active_999"]);

    // 5. Webhook POST handles transient findUserByWhatsAppPhone failure gracefully without crashing unhandled
    globalThis.__ML_TEST_MOCKS__.adminQuery = async () => {
      throw new Error("Transient Firestore outage during webhook lookup");
    };
    globalThis.__ML_TEST_MOCKS__.adminDocGet = async () => ({ exists: false, data: () => undefined });
    globalThis.__ML_TEST_MOCKS__.adminDocSet = async () => {};
    const badJsonWebhook = await whatsappWebhookRoute.POST({
      headers: new Headers(),
      nextUrl: new URL("https://example.com/api/whatsapp/webhook"),
      text: async () => "null",
    });
    assert.equal(badJsonWebhook.status, 400);

    const lookupFailWebhook = await whatsappWebhookRoute.POST({
      headers: new Headers(),
      nextUrl: new URL("https://example.com/api/whatsapp/webhook"),
      text: async () =>
        JSON.stringify({
          entry: [
            {
              changes: [
                {
                  value: {
                    messages: [
                      {
                        id: "wamid.transient_lookup_test",
                        from: "2348012345678",
                        type: "text",
                        text: { body: "Hello Coach" },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }),
    });
    assert.equal(lookupFailWebhook.status, 200, "Webhook must handle lookup errors cleanly instead of crashing unhandled");

    // 6. nudge-tick & checkin reject non-object JSON (null / arrays) with 400
    const nullNudge = await whatsappNudgeTickRoute.POST({
      headers: new Headers(),
      nextUrl: new URL("https://example.com/api/whatsapp/nudge-tick"),
      text: async () => "null",
    });
    assert.equal(nullNudge.status, 400);

    const arrCheckin = await whatsappCheckinRoute.POST({
      headers: new Headers(),
      nextUrl: new URL("https://example.com/api/whatsapp/checkin"),
      text: async () => "[]",
    });
    assert.equal(arrCheckin.status, 400);

    // 7. saveLifeProfile clamps lengths and finite indexes to match firestore.rules
    resetTestState();
    await planningMod.saveLifeProfile("u1", {
      ...planningMod.DEFAULT_LIFE_PROFILE,
      active_pillar_index: Number.NaN,
      whatsapp_phone: "+234" + "9".repeat(60),
      reminder_email: "a".repeat(400),
      preferred_voice: "V".repeat(200),
    });
    assert.equal(calls.setDoc.length, 1);
    const savedLp = calls.setDoc[0].data.life_profile;
    assert.equal(savedLp.active_pillar_index, 0);
    assert.equal(savedLp.whatsapp_phone.length, 32);
    assert.equal(savedLp.reminder_email.length, 320);
    assert.equal(savedLp.preferred_voice.length, 120);
  } finally {
    globalThis.__ML_TEST_MOCKS__.adminQuery = prevQuery;
    globalThis.__ML_TEST_MOCKS__.adminDocGet = prevDocGet;
    globalThis.__ML_TEST_MOCKS__.adminDocSet = prevDocSet;
    if (prevToken === undefined) delete process.env.WHATSAPP_ACCESS_TOKEN; else process.env.WHATSAPP_ACCESS_TOKEN = prevToken;
    if (prevPhoneId === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID; else process.env.WHATSAPP_PHONE_NUMBER_ID = prevPhoneId;
    if (prevSecret === undefined) delete process.env.WHATSAPP_APP_SECRET; else process.env.WHATSAPP_APP_SECRET = prevSecret;
  }
});

test("Studio Neural TTS advance buffering invariants (singleton pump, idle-reset timeout, mobile visibility)", () => {
  const edgeTts = fs.readFileSync(path.resolve("src/lib/edge-tts.ts"), "utf8");
  assert.match(edgeTts, /resetIdleTimer/, "Edge TTS must reset an idle watchdog on incoming data packets instead of hard wall-clock killing healthy streams");
  assert.match(edgeTts, /connectTimeoutMs/, "Edge TTS must separate connect/handshake timeout from stream duration");
  assert.match(edgeTts, /turnEndReceived/, "Edge TTS must guard against accepting truncated audio before turn.end");

  const ttsServer = fs.readFileSync(path.resolve("src/lib/studio-tts-server.ts"), "utf8");
  assert.match(ttsServer, /idleTimeoutMs/, "studio-tts-server must pass idleTimeoutMs to synthesizeStudioNeural");
  assert.match(ttsServer, /maxStreamMs/, "studio-tts-server must pass maxStreamMs ceiling to synthesizeStudioNeural");

  const studioPlayer = fs.readFileSync(path.resolve("src/components/audio/StudioNeuralPlayer.tsx"), "utf8");
  assert.match(studioPlayer, /pumpRunningGenRef/, "StudioNeuralPlayer must enforce a singleton rolling buffer pump per generation to prevent worker storms");
  assert.match(studioPlayer, /failedCooldownRef/, "StudioNeuralPlayer must auto-retry transient missed chunks after cooldown instead of leaving permanent gaps");
  assert.match(studioPlayer, /activeChunk\.nextTier/, "Fast-resume must preserve activeChunk.nextTier so pausing during Chunk #0 still hits warm Chunk #1");
  assert.match(studioPlayer, /addEventListener\("online"/, "StudioNeuralPlayer must auto-heal buffered gaps on browser online reconnect");

  const audioProvider = fs.readFileSync(path.resolve("src/components/audio/BookAudioProvider.tsx"), "utf8");
  const bufBlockStart = audioProvider.indexOf("studioState.bufferedAheadSec >= 5");
  assert.ok(bufBlockStart > 0);
  const bufBlock = audioProvider.slice(bufBlockStart, bufBlockStart + 500);
  assert.equal(/className="[^"]*\bhidden\b[^"]*sm:inline-flex/.test(bufBlock), false, "Live buffer pill must stay visible on mobile (<640px)");
});

test("Hardware-rate PCM WAV encoder, word-timing calibration, and pitch-lock invariants", async () => {
  // 1. Canonical 16-bit PCM WAV encoding at 48,000 Hz (fmt chunk size 16, exact sample clamping)
  const samples = new Float32Array([0, 0.5, 1.0, -1.0, 1.5, -1.5]);
  const wavBlob = audioWavMod.encodeMonoPcm16Wav(samples, 48000);
  assert.equal(wavBlob.type, "audio/wav");
  const wavBuf = new DataView(await wavBlob.arrayBuffer());
  assert.equal(wavBuf.byteLength, 44 + samples.length * 2);
  assert.equal(wavBuf.getUint32(0, false), 0x52494646); // RIFF
  assert.equal(wavBuf.getUint32(8, false), 0x57415645); // WAVE
  assert.equal(wavBuf.getUint32(16, true), 16); // canonical PCM fmt size
  assert.equal(wavBuf.getUint16(20, true), 1); // PCM format
  assert.equal(wavBuf.getUint16(22, true), 1); // mono
  assert.equal(wavBuf.getUint32(24, true), 48000); // exact hardware rate
  assert.equal(wavBuf.getUint16(34, true), 16); // 16-bit signed
  assert.equal(wavBuf.getInt16(44, true), 0);
  assert.equal(wavBuf.getInt16(48, true), 32767);
  assert.equal(wavBuf.getInt16(50, true), -32768);
  assert.equal(wavBuf.getInt16(52, true), 32767);
  assert.equal(wavBuf.getInt16(54, true), -32768);

  // 2. WordBoundary timestamp calibration
  const rawStarts = [0.2, 1.0, 2.0, 3.0];
  // Edge within tolerance stays untouched
  assert.deepEqual(
    audioWavMod.calibrateWordStarts(rawStarts, 4.0, 4.05, "edge"),
    rawStarts,
  );
  // Fallback estimate with 10% drift gets scaled accurately
  assert.deepEqual(
    audioWavMod.calibrateWordStarts(rawStarts, 4.0, 4.4, "google"),
    [0.22, 1.1, 2.2, 3.3],
  );

  // 3. Static guards: no 8kHz keepalive WAV, hardware-rate WAV decoding + clean audio reset + preservesPitch
  const ambSrc = fs.readFileSync(path.resolve("src/lib/studio-ambience.ts"), "utf8");
  assert.equal(/sampleRate\s*=\s*8000/.test(ambSrc), false, "studio-ambience must not play an 8 kHz keepalive WAV");
  assert.match(ambSrc, /createStandardSilentWavUrl/, "studio-ambience must use hardware-rate 16-bit PCM silent WAV");

  const playerSrc = fs.readFileSync(path.resolve("src/components/audio/StudioNeuralPlayer.tsx"), "utf8");
  assert.match(playerSrc, /decodeAudioBlobToHardwareWav/, "StudioNeuralPlayer must decode 24 kHz MP3 to hardware-rate PCM WAV");
  assert.match(playerSrc, /audio\.load\(\)/, "StudioNeuralPlayer must reset the reused <audio> pipeline via audio.load()");
  assert.match(playerSrc, /preservesPitch\s*=\s*true/, "StudioNeuralPlayer must enforce preservesPitch = true");

  const podcastSrc = fs.readFileSync(path.resolve("src/components/audio/ChapterPodcastStage.tsx"), "utf8");
  assert.match(podcastSrc, /decodeAudioBlobToHardwareWav/, "ChapterPodcastStage must decode 24 kHz MP3 to hardware-rate PCM WAV");
  assert.match(podcastSrc, /el\.load\(\)/, "ChapterPodcastStage must reset the reused <audio> pipeline via el.load()");
});

// Restore fetch at the end
test.after(() => {
  globalThis.fetch = origFetch;
});
