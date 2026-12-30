"use client";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase/client";
import { localYmd } from "./passport";
import {
  classifyBookReadingState,
  type BookReadingSummary,
} from "./spiritual-framework";
import { ROOMS, type Room } from "./taxonomy";
import type {
  Book,
  LifeProfile,
  ReadingProgressDoc,
  ReadingSprint,
  ReadingSprintDoc,
  ReadingStreamKind,
  ReminderChannel,
  SprintBlock,
  SprintStatus,
  TimetableSlot,
  TimetableSlotDoc,
} from "./types";

const TIMETABLE_COL = "reading_timetable";
const SPRINTS_COL = "reading_sprints";

export const DEFAULT_LIFE_PROFILE: LifeProfile = {
  current_stage: "establishment",
  secondary_stages: ["skill_building", "expansion"],
  worldview_preference: ["christian", "nigerian"],
  daily_minutes_target: 45,
  daily_anchor_room: "chapel",
  rotating_pillars: [
    "counting_room",
    "workshop",
    "foundation_room",
    "war_room",
    "drawing_room",
    "observatory",
    "hall_of_elders",
    "garden",
  ],
  active_pillar_index: 0,
  rotation_weeks_per_book: 2,
  sprint_cadence: "biweekly",
  sprint_preferred_days: ["Sat", "Sun"],
};

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const ICAL_BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

// ---------------------------------------------------------------------------
// Life Profile (stored on users/{uid}.life_profile)
// ---------------------------------------------------------------------------

export async function saveLifeProfile(
  userId: string,
  profile: LifeProfile,
): Promise<void> {
  const rawPillarIdx = profile.active_pillar_index ?? 0;
  const clean: Record<string, unknown> = {
    current_stage: profile.current_stage,
    daily_minutes_target: Math.max(5, Math.min(720, Math.round(profile.daily_minutes_target || 45))),
    daily_anchor_room: profile.daily_anchor_room,
    rotating_pillars: profile.rotating_pillars.slice(0, 12),
    active_pillar_index: Number.isFinite(rawPillarIdx)
      ? Math.max(0, Math.min(100, Math.round(rawPillarIdx)))
      : 0,
    rotation_weeks_per_book: Math.max(1, Math.min(26, Math.round(profile.rotation_weeks_per_book || 2))),
    sprint_cadence: profile.sprint_cadence,
    updated_at_ms: Date.now(),
  };
  if (profile.active_spiritual_pillar_index !== undefined) {
    const rawSpIdx = profile.active_spiritual_pillar_index;
    clean.active_spiritual_pillar_index = Number.isFinite(rawSpIdx)
      ? Math.max(0, Math.min(6, Math.round(rawSpIdx)))
      : 0;
  }
  if (profile.secondary_stages) clean.secondary_stages = profile.secondary_stages;
  if (profile.worldview_preference) clean.worldview_preference = profile.worldview_preference;
  if (profile.sprint_preferred_days) clean.sprint_preferred_days = profile.sprint_preferred_days;
  if (profile.whatsapp_phone !== undefined) {
    clean.whatsapp_phone = profile.whatsapp_phone.trim().slice(0, 32);
  }
  if (profile.reminder_email !== undefined) {
    clean.reminder_email = profile.reminder_email.trim().slice(0, 320);
  }
  if (profile.preferred_voice !== undefined) {
    clean.preferred_voice = profile.preferred_voice.trim().slice(0, 120);
  }
  if (profile.preferred_speed !== undefined) clean.preferred_speed = profile.preferred_speed;
  if (profile.theme_preference !== undefined) clean.theme_preference = profile.theme_preference;
  if (profile.paper_tint !== undefined) clean.paper_tint = profile.paper_tint;

  try {
    await setDoc(
      doc(db, "users", userId),
      { life_profile: clean, updated_at: serverTimestamp() },
      { merge: true },
    );
  } catch (err) {
    // Graceful fallback if Firestore security rules haven't been redeployed yet
    // with `active_spiritual_pillar_index` in `isValidLifeProfile`.
    const code = (err as { code?: string } | null)?.code;
    if (
      code === "permission-denied" &&
      "active_spiritual_pillar_index" in clean
    ) {
      const { active_spiritual_pillar_index: _omit, ...fallbackClean } = clean;
      void _omit;
      await setDoc(
        doc(db, "users", userId),
        { life_profile: fallbackClean, updated_at: serverTimestamp() },
        { merge: true },
      );
      return;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Daily Timetable CRUD
// ---------------------------------------------------------------------------

function stripUndefinedDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (val && typeof val === "object" && Object.getPrototypeOf(val) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return val;
}

export function watchTimetableSlots(
  userId: string,
  cb: (slots: TimetableSlot[]) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, TIMETABLE_COL), where("user_id", "==", userId)),
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...(d.data() as TimetableSlotDoc) }),
      );
      list.sort((a, b) => (a.start_time || "00:00").localeCompare(b.start_time || "00:00"));
      cb(list);
    },
    (err) => {
      console.warn("[planning] watchTimetableSlots error:", err);
    },
  );
}

export async function createTimetableSlot(
  userId: string,
  input: {
    label: string;
    stream: ReadingStreamKind;
    room?: Room;
    book_id?: string | null;
    book_title?: string;
    days_of_week: number[];
    start_time: string;
    duration_minutes: number;
    target_pages?: number;
    reminder_channels?: ReminderChannel[];
    active?: boolean;
  },
): Promise<string> {
  const payload: Record<string, unknown> = {
    user_id: userId,
    label: input.label.trim() || "Reading Block",
    stream: input.stream,
    days_of_week: input.days_of_week.length ? input.days_of_week : [1, 2, 3, 4, 5],
    start_time: input.start_time || "06:30",
    duration_minutes: Math.max(5, Math.min(720, Math.round(input.duration_minutes || 30))),
    reminder_channels: input.reminder_channels ?? ["in_app", "gcal"],
    active: input.active ?? true,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (input.room) payload.room = input.room;
  if (input.book_id !== undefined) payload.book_id = input.book_id;
  if (input.book_title !== undefined) payload.book_title = input.book_title;
  if (typeof input.target_pages === "number" && input.target_pages > 0) {
    payload.target_pages = input.target_pages;
  }

  const ref = await addDoc(collection(db, TIMETABLE_COL), payload);
  return ref.id;
}

export async function updateTimetableSlot(
  slotId: string,
  patch: Partial<Omit<TimetableSlotDoc, "user_id" | "created_at">>,
): Promise<void> {
  const clean: Record<string, unknown> = { updated_at: serverTimestamp() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) clean[k] = v;
  }
  await updateDoc(doc(db, TIMETABLE_COL, slotId), clean);
}

export async function deleteTimetableSlot(slotId: string): Promise<void> {
  await deleteDoc(doc(db, TIMETABLE_COL, slotId));
}

// ---------------------------------------------------------------------------
// Intense Reading Projects (1-2 Day Sprints) CRUD
// ---------------------------------------------------------------------------

export function watchReadingSprints(
  userId: string,
  cb: (sprints: ReadingSprint[]) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, SPRINTS_COL), where("user_id", "==", userId)),
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...(d.data() as ReadingSprintDoc) }),
      );
      list.sort((a, b) => {
        const order: Record<SprintStatus, number> = {
          active: 0,
          planned: 1,
          paused: 2,
          completed: 3,
        };
        const diff = (order[a.status] ?? 4) - (order[b.status] ?? 4);
        if (diff !== 0) return diff;
        return (b.start_date || "").localeCompare(a.start_date || "");
      });
      cb(list);
    },
    (err) => {
      console.warn("[planning] watchReadingSprints error:", err);
    },
  );
}

export async function createReadingSprint(
  userId: string,
  input: Omit<ReadingSprintDoc, "user_id" | "created_at" | "updated_at">,
): Promise<string> {
  const payload: Record<string, unknown> = {
    user_id: userId,
    title: input.title.trim(),
    goal_summary: input.goal_summary.trim(),
    source: input.source,
    book_ids: input.book_ids,
    books_meta: stripUndefinedDeep(input.books_meta),
    start_date: input.start_date,
    end_date: input.end_date,
    status: input.status,
    blocks: stripUndefinedDeep(input.blocks),
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (input.prescription_id !== undefined) payload.prescription_id = input.prescription_id;
  if (input.room) payload.room = input.room;
  if (input.recurrence_note) payload.recurrence_note = input.recurrence_note;

  const ref = await addDoc(collection(db, SPRINTS_COL), payload);
  return ref.id;
}

export async function updateReadingSprint(
  sprintId: string,
  patch: Partial<Omit<ReadingSprintDoc, "user_id" | "created_at">>,
): Promise<void> {
  const clean: Record<string, unknown> = { updated_at: serverTimestamp() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) clean[k] = stripUndefinedDeep(v);
  }
  await updateDoc(doc(db, SPRINTS_COL, sprintId), clean);
}

export async function deleteReadingSprint(sprintId: string): Promise<void> {
  await deleteDoc(doc(db, SPRINTS_COL, sprintId));
}

// ---------------------------------------------------------------------------
// Auto-Sprint Block Generator (1-2 Day Intense Reading Projects)
// ---------------------------------------------------------------------------

export function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + delta);
  return localYmd(dt);
}

export function generateSprintBlocks(opts: {
  books: Array<{
    book_id?: string | null;
    title: string;
    total_pages: number;
  }>;
  startDate: string; // YYYY-MM-DD
  daysCount: number;
  hoursPerDay?: number;
}): { blocks: SprintBlock[]; endDate: string } {
  const books = opts.books.length
    ? opts.books
    : [{ book_id: null, title: "Selected Book", total_pages: 200 }];
  const days = Math.max(1, Math.min(30, Math.round(opts.daysCount || 2)));
  const hours = Math.max(0.5, Math.min(12, opts.hoursPerDay ?? 4.5));

  // Scale blocks per day thoughtfully: 3 immersion blocks for intense sprints (1-3d or >=3h/day),
  // 2 blocks for medium multi-day sprints, 1 focused block for light multi-week sprints!
  const slotDefs =
    days <= 3 || hours >= 3.5
      ? [
          { start: "07:00", ratio: 0.4, label: "Morning Immersion", pass: "first_pass" as const },
          { start: "13:30", ratio: 0.35, label: "Afternoon Deep Block", pass: "deep_pass" as const },
          { start: "19:30", ratio: 0.25, label: "Evening Consolidation", pass: "consolidation" as const },
        ]
      : hours >= 1.75
        ? [
            { start: "07:00", ratio: 0.55, label: "Morning Deep Read", pass: "first_pass" as const },
            { start: "19:30", ratio: 0.45, label: "Evening Synthesis", pass: "consolidation" as const },
          ]
        : [
            { start: "19:30", ratio: 1.0, label: "Daily Sprint Block", pass: "deep_pass" as const },
          ];

  const blocks: SprintBlock[] = [];
  const totalSlots = days * slotDefs.length;

  // Assign contiguous slots per book weighted by page count
  const totalPagesAll = books.reduce((s, b) => s + Math.max(40, b.total_pages || 200), 0);
  const slotAssignments: Array<{
    book: (typeof books)[number];
    pageStart: number;
    pageEnd: number;
  }> = [];

  let cursorSlot = 0;
  books.forEach((book, bi) => {
    const pages = Math.max(40, book.total_pages || 200);
    const remainingBooks = books.length - bi - 1;
    const rawSlots =
      bi === books.length - 1
        ? totalSlots - cursorSlot
        : Math.max(
            1,
            Math.min(
              totalSlots - cursorSlot - remainingBooks,
              Math.round((pages / totalPagesAll) * totalSlots),
            ),
          );
    const pagesPerSlot = Math.max(1, Math.ceil(pages / rawSlots));
    for (let s = 0; s < rawSlots; s++) {
      const pStart = Math.min(pages, s * pagesPerSlot + 1);
      const pEnd = s === rawSlots - 1 ? pages : Math.min(pages, (s + 1) * pagesPerSlot);
      slotAssignments.push({ book, pageStart: pStart, pageEnd: pEnd });
      cursorSlot += 1;
    }
  });

  let idx = 0;
  for (let d = 0; d < days; d++) {
    const dayDate = addDaysYmd(opts.startDate, d);
    for (const def of slotDefs) {
      const assign = slotAssignments[idx] ?? slotAssignments[slotAssignments.length - 1];
      const mins = Math.max(25, Math.round((hours * 60 * def.ratio) / 5) * 5);
      blocks.push({
        id: `blk_${d + 1}_${idx + 1}`,
        day_date: dayDate,
        start_time: def.start,
        duration_minutes: mins,
        label: `Day ${d + 1} · ${def.label}`,
        book_id: assign.book.book_id ?? null,
        book_title: assign.book.title,
        page_start: assign.pageStart,
        page_end: assign.pageEnd,
        pass_type: def.pass,
        completed: false,
      });
      idx += 1;
    }
  }

  return {
    blocks,
    endDate: addDaysYmd(opts.startDate, days - 1),
  };
}

// ---------------------------------------------------------------------------
// Life-Balance Radar & Next-Room Recommendation
// ---------------------------------------------------------------------------

export interface RoomBalanceMetric {
  room: Room;
  label: string;
  shortLabel: string;
  desc: string;
  libraryCount: number;
  completedCount: number;
  reflectCount: number;
  readingCount: number;
  unreadCount: number;
  activeOrFinishedCount: number;
  pagesRead: number;
  creditPoints: number;
  /** Normalized 0..100 balance score weighted primarily by Completed -> Reflect -> Reading % */
  score: number;
  isAnchor: boolean;
  isNeglected: boolean;
  engagedBooks: Array<{
    book: Book;
    reading: BookReadingSummary;
  }>;
  allBooks: Array<{
    book: Book;
    reading: BookReadingSummary;
  }>;
}

const CORE_BALANCE_ROOMS: Room[] = [
  "chapel",
  "counting_room",
  "workshop",
  "foundation_room",
  "drawing_room",
  "war_room",
  "observatory",
  "garden",
  "hall_of_awakening",
  "hall_of_elders",
];

const SHORT_ROOM_LABELS: Record<Room, string> = {
  chapel: "Spiritual",
  counting_room: "Finance",
  workshop: "Skills/Craft",
  foundation_room: "Habits/Health",
  drawing_room: "Relationships",
  war_room: "Leadership",
  observatory: "Vision/Strategy",
  garden: "Rest/Creativity",
  hall_of_awakening: "Purpose",
  hall_of_elders: "Wisdom",
  childrens_wing: "Children",
};

export function computeRoomBalance(
  books: Book[],
  progressDocs: ReadingProgressDoc[],
  anchorRoom: Room = "chapel",
): RoomBalanceMetric[] {
  const progMap = new Map(progressDocs.map((p) => [p.book_id, p]));
  const buckets: Record<
    string,
    {
      libraryCount: number;
      completedCount: number;
      reflectCount: number;
      readingCount: number;
      unreadCount: number;
      pagesRead: number;
      creditPoints: number;
      allBooks: Array<{ book: Book; reading: BookReadingSummary }>;
    }
  > = {};

  for (const r of CORE_BALANCE_ROOMS) {
    buckets[r] = {
      libraryCount: 0,
      completedCount: 0,
      reflectCount: 0,
      readingCount: 0,
      unreadCount: 0,
      pagesRead: 0,
      creditPoints: 0,
      allBooks: [],
    };
  }

  for (const b of books) {
    const reading = classifyBookReadingState(b, progMap.get(b.id));
    for (const r of b.rooms ?? []) {
      const bucket = buckets[r];
      if (!bucket) continue;
      bucket.libraryCount += 1;
      if (reading.state === "completed") bucket.completedCount += 1;
      else if (reading.state === "reflect") bucket.reflectCount += 1;
      else if (reading.state === "reading" || reading.state === "paused") {
        bucket.readingCount += 1;
      } else {
        bucket.unreadCount += 1;
      }
      bucket.pagesRead += reading.pagesRead;
      bucket.creditPoints += reading.creditPoints;
      bucket.allBooks.push({ book: b, reading });
    }
  }

  const stateOrder = {
    completed: 0,
    reflect: 1,
    reading: 2,
    paused: 3,
    not_started: 4,
  } as const;

  const maxPts = Math.max(
    100,
    ...CORE_BALANCE_ROOMS.map((r) => buckets[r].creditPoints),
  );

  return CORE_BALANCE_ROOMS.map((room) => {
    const b = buckets[room];
    b.allBooks.sort((a, c) => {
      const d = stateOrder[a.reading.state] - stateOrder[c.reading.state];
      if (d !== 0) return d;
      if (c.reading.creditPoints !== a.reading.creditPoints) {
        return c.reading.creditPoints - a.reading.creditPoints;
      }
      return a.book.title.localeCompare(c.book.title);
    });
    const engagedBooks = b.allBooks.filter(
      (x) => x.reading.state !== "not_started",
    );
    const score =
      b.creditPoints === 0
        ? 0
        : Math.min(
            100,
            Math.max(14, Math.round((b.creditPoints / maxPts) * 100)),
          );
    return {
      room,
      label: ROOMS[room].label,
      shortLabel: SHORT_ROOM_LABELS[room],
      desc: ROOMS[room].desc,
      libraryCount: b.libraryCount,
      completedCount: b.completedCount,
      reflectCount: b.reflectCount,
      readingCount: b.readingCount,
      unreadCount: b.unreadCount,
      activeOrFinishedCount:
        b.completedCount * 2 + b.reflectCount * 2 + b.readingCount,
      pagesRead: b.pagesRead,
      creditPoints: b.creditPoints,
      score,
      isAnchor: room === anchorRoom,
      isNeglected: b.creditPoints === 0,
      engagedBooks,
      allBooks: b.allBooks,
    };
  });
}

// ---------------------------------------------------------------------------
// External Reminders: Google Calendar, RFC 5545 .ics, WhatsApp & Email
// ---------------------------------------------------------------------------

function formatGCalLocal(ymd: string, hhmm: string, addMinutes = 0): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 7, (mm || 0) + addMinutes, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}` +
    `T${pad(dt.getHours())}${pad(dt.getMinutes())}00`
  );
}

/** Find the next calendar date matching one of days_of_week (0=Sun..6=Sat). */
function nextDateForDays(daysOfWeek: number[]): string {
  const allowed = new Set(daysOfWeek.length ? daysOfWeek : [0, 1, 2, 3, 4, 5, 6]);
  const d = new Date();
  for (let i = 0; i < 7; i++) {
    if (allowed.has(d.getDay())) return localYmd(d);
    d.setDate(d.getDate() + 1);
  }
  return localYmd(new Date());
}

export function googleCalendarUrlForSlot(slot: TimetableSlot, originUrl?: string): string {
  const startDate = nextDateForDays(slot.days_of_week);
  const startStr = formatGCalLocal(startDate, slot.start_time, 0);
  const endStr = formatGCalLocal(startDate, slot.start_time, slot.duration_minutes);
  const byday = slot.days_of_week.map((d) => ICAL_BYDAY[d] ?? "MO").join(",");

  const title = `📖 ${slot.label}${slot.book_title ? ` — ${slot.book_title}` : ""}`;
  const readerLink =
    originUrl && slot.book_id
      ? `${originUrl}/book/${slot.book_id}/read?minutes=${slot.duration_minutes}`
      : originUrl
        ? `${originUrl}/library/plan`
        : "";
  const details = [
    `My Library Studio Reading Block (${slot.duration_minutes} min).`,
    slot.room ? `Room: ${ROOMS[slot.room]?.label ?? slot.room}` : null,
    slot.target_pages ? `Target: ${slot.target_pages} pages` : null,
    readerLink ? `Open directly in Studio Reader: ${readerLink}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${startStr}/${endStr}`,
    details,
    recur: `RRULE:FREQ=WEEKLY;BYDAY=${byday || "MO,TU,WE,TH,FR"}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function googleCalendarUrlForSprintBlock(
  sprint: ReadingSprint,
  block: SprintBlock,
  originUrl?: string,
): string {
  const startStr = formatGCalLocal(block.day_date, block.start_time, 0);
  const endStr = formatGCalLocal(block.day_date, block.start_time, block.duration_minutes);
  const title = `⚡ Sprint: ${block.book_title} (${block.label})`;
  const readerLink =
    originUrl && block.book_id
      ? `${originUrl}/book/${block.book_id}/read?minutes=${block.duration_minutes}${
          block.page_start ? `&page=${block.page_start}` : ""
        }`
      : "";
  const details = [
    `Intense Reading Project: ${sprint.title}`,
    sprint.goal_summary ? `Goal: ${sprint.goal_summary}` : null,
    block.page_start && block.page_end
      ? `Target Pages: p. ${block.page_start} – ${block.page_end}`
      : null,
    readerLink ? `Launch Studio Reader: ${readerLink}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${startStr}/${endStr}`,
    details,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function escapeIcs(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function triggerTextDownload(filename: string, mime: string, text: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTimetableIcs(slots: TimetableSlot[], originUrl?: string) {
  const active = slots.filter((s) => s.active);
  const nowStamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const events = active.map((slot) => {
    const startDate = nextDateForDays(slot.days_of_week);
    const dtStart = formatGCalLocal(startDate, slot.start_time, 0);
    const dtEnd = formatGCalLocal(startDate, slot.start_time, slot.duration_minutes);
    const byday = slot.days_of_week.map((d) => ICAL_BYDAY[d] ?? "MO").join(",");
    const summary = `${slot.label}${slot.book_title ? ` — ${slot.book_title}` : ""}`;
    const desc = [
      `My Library Studio (${slot.duration_minutes}m)`,
      slot.book_id && originUrl
        ? `Open: ${originUrl}/book/${slot.book_id}/read?minutes=${slot.duration_minutes}`
        : null,
    ]
      .filter(Boolean)
      .join("\n");

    return [
      "BEGIN:VEVENT",
      `UID:mls-slot-${slot.id}@mylibrary.studio`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${byday || "MO,TU,WE,TH,FR"}`,
      `SUMMARY:${escapeIcs(summary)}`,
      `DESCRIPTION:${escapeIcs(desc)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT10M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcs(`Reading block starts in 10 min: ${summary}`)}`,
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n");
  });

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My Library Studio//Reading Timetable//EN",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
  ].join("\r\n");

  triggerTextDownload("my-library-reading-timetable.ics", "text/calendar;charset=utf-8", ics);
}

export function downloadSprintIcs(sprint: ReadingSprint, originUrl?: string) {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const events = sprint.blocks.map((block) => {
    const dtStart = formatGCalLocal(block.day_date, block.start_time, 0);
    const dtEnd = formatGCalLocal(block.day_date, block.start_time, block.duration_minutes);
    const summary = `Sprint: ${block.book_title} (${block.label})`;
    const desc = [
      sprint.goal_summary || sprint.title,
      block.page_start && block.page_end
        ? `Pages ${block.page_start}-${block.page_end}`
        : null,
      block.book_id && originUrl
        ? `Open: ${originUrl}/book/${block.book_id}/read?minutes=${block.duration_minutes}`
        : null,
    ]
      .filter(Boolean)
      .join("\n");

    return [
      "BEGIN:VEVENT",
      `UID:mls-sprint-${sprint.id}-${block.id}@mylibrary.studio`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${escapeIcs(summary)}`,
      `DESCRIPTION:${escapeIcs(desc)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT15M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcs(`Intense reading block in 15 min: ${block.book_title}`)}`,
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n");
  });

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My Library Studio//Intense Reading Project//EN",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
  ].join("\r\n");

  const safeSlug = sprint.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "sprint";
  triggerTextDownload(`sprint-${safeSlug}.ics`, "text/calendar;charset=utf-8", ics);
}

export function whatsappDeepLink(phone: string | undefined, message: string): string {
  const digits = (phone ?? "").replace(/[^\d]/g, "");
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function emailReminderLink(
  email: string | undefined,
  subject: string,
  body: string,
): string {
  const to = encodeURIComponent(email?.trim() ?? "");
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
