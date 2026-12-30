import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { complete, type AiImageInput } from "@/lib/ai/provider";
import { normalizePhoneDigits } from "@/lib/whatsapp";
import {
  ROOMS,
  ROOM_KEYS,
  roomLabel,
  spiritualPillarLabel,
  spiritualSubcategoryLabel,
  stageLabel,
  type Room,
} from "@/lib/taxonomy";
import type { PendingCoachFollowUp } from "@/lib/types";

export type WhatsAppVoiceMode = "on_voice" | "always" | "text_only";
export type CoachModelChoice = "flagship" | "smart" | "fast";

export interface OpenActionRef {
  id: string;
  body: string;
  bookTitle: string;
  dueDate: string | null;
  overdue: boolean;
  domain: string | null;
}

export interface BookMetaBrief {
  id: string;
  title: string;
  authors: string[];
  pageCount: number;
  rooms: string[];
}

export interface TodaySlotRef {
  startTime: string;
  label: string;
  bookTitle?: string;
  durationMinutes: number;
}

export interface VaultHighlightRef {
  bookTitle: string;
  page: number | null;
  chapter: string;
  quote: string;
  note: string;
  starred: boolean;
  isBox: boolean;
  ageDays: number;
}

export interface BookReflectionEntry {
  bookId: string;
  bookTitle: string;
  status: "completed" | "draft";
  coreThesis: string;
  lessonsLearned: string;
  actionCommitments: string;
  rating: number | null;
  updatedAtMs: number;
}

export interface CoachContextSnapshot {
  uid: string;
  displayName: string;
  coachNickname: string;
  whatsappPhone: string;
  coachVoice: string;
  coachTier: CoachModelChoice;
  whatsappVoiceMode: WhatsAppVoiceMode;
  localNowLabel: string;
  localTodayYmd: string;
  localWeekday: string;
  activeCommitment: string;
  checkInTime: string;
  currentStreak: number;
  daysSinceLastRead: number | null;
  hasReadToday: boolean;
  recentReadingDays: string[];
  lifeProfileSummary: string;
  totalLibraryBooks: number;
  totalNotesCount: number;
  currentlyReadingCount: number;
  booksCatalog: BookMetaBrief[];
  currentlyReading: string[];
  awaitingReflection: string[];
  recentlyFinished: string[];
  bookReflections: BookReflectionEntry[];
  wantToRead: string[];
  todaySlots: string[];
  todaySlotRefs: TodaySlotRef[];
  weeklySchedule: string[];
  activeSprints: string[];
  activePrescriptions: string[];
  roomPerformanceSummary: string[];
  neglectedRooms: string[];
  spiritualCheckupMeta: string;
  lifePulseMeta: string;
  growthRadarSummary: string[];
  activeGrowthTargets: string[];
  wishlistBooks: string[];
  recentCheckouts: string[];
  recentHighlights: string[];
  highlightVault: VaultHighlightRef[];
  openActions: OpenActionRef[];
  recentlyCompletedActions: string[];
  openActionsCount: number;
  pendingFollowUps: PendingCoachFollowUp[];
  messages: Array<{ role: "user" | "coach"; content: string; created_at_ms: number }>;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TZ = "Africa/Lagos";

/** Accurate local date/time in Nigeria (Africa/Lagos, WAT) regardless of Vercel UTC clock. */
export function lagosNowInfo(now = new Date()): {
  ymd: string;
  weekday: string;
  dow: number;
  label: string;
} {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const ymd = `${get("year")}-${get("month")}-${get("day")}`;
    const wdShort = get("weekday").slice(0, 3);
    const dow = Math.max(0, DAY_NAMES.findIndex((d) => d.toLowerCase() === wdShort.toLowerCase()));
    const hour = get("hour");
    const min = get("minute");
    const dp = get("dayPeriod");
    return {
      ymd,
      weekday: wdShort || DAY_NAMES[now.getDay()],
      dow,
      label: `${wdShort}, ${ymd} · ${hour}:${min} ${dp} WAT`,
    };
  } catch {
    const ymd = now.toISOString().slice(0, 10);
    return {
      ymd,
      weekday: DAY_NAMES[now.getDay()],
      dow: now.getDay(),
      label: `${DAY_NAMES[now.getDay()]}, ${ymd}`,
    };
  }
}

function cleanHumanName(rawDisplay: unknown, rawNickname: unknown): string {
  const nick = String(rawNickname ?? "").trim();
  if (nick) return nick;
  const raw = String(rawDisplay ?? "").trim();
  if (!raw) return "Friend";
  // Avoid awkward greetings like "Hello, darejames.biz" or email handles!
  if (raw.includes("@") || /\.(com|net|org|biz|io|ng|co)$/i.test(raw)) {
    const firstPart = raw.split(/[@._\-\s]+/)[0] || "";
    if (firstPart.toLowerCase() === "darejames") return "Dare";
    if (firstPart.length >= 2) {
      return firstPart.charAt(0).toUpperCase() + firstPart.slice(1);
    }
    return "Friend";
  }
  return raw.split(/\s+/)[0] || raw;
}

function calcStreakInfo(
  readingDays: unknown,
  todayYmd: string,
): { streak: number; daysSinceLast: number | null; recent: string[] } {
  if (!Array.isArray(readingDays) || readingDays.length === 0) {
    return { streak: 0, daysSinceLast: null, recent: [] };
  }
  const clean = Array.from(
    new Set(readingDays.map((x) => String(x).slice(0, 10)).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))),
  ).sort();
  if (clean.length === 0) return { streak: 0, daysSinceLast: null, recent: [] };
  const set = new Set(clean);
  const lastYmd = clean[clean.length - 1];
  const todayMs = Date.parse(`${todayYmd}T12:00:00Z`);
  const lastMs = Date.parse(`${lastYmd}T12:00:00Z`);
  const daysSinceLast = Math.max(0, Math.round((todayMs - lastMs) / 86_400_000));

  let streak = 0;
  let curMs = todayMs;
  for (let i = 0; i < 365; i++) {
    const ymd = new Date(curMs).toISOString().slice(0, 10);
    if (set.has(ymd)) {
      streak++;
      curMs -= 86_400_000;
    } else if (i === 0) {
      curMs -= 86_400_000;
    } else {
      break;
    }
  }
  return { streak, daysSinceLast, recent: clean.slice(-10) };
}

function tsToMs(v: unknown): number {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const p = Date.parse(v);
    return Number.isNaN(p) ? 0 : p;
  }
  const obj = v as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === "function") return obj.toMillis();
  if (typeof obj.seconds === "number") return obj.seconds * 1000;
  return 0;
}

/** Resolve which My Library user owns an incoming WhatsApp phone number. */
export async function findUserByWhatsAppPhone(senderDigits: string): Promise<string | null> {
  const target = normalizePhoneDigits(senderDigits);
  if (!target || target.length < 7) return null;

  const snap = await adminDb.collection("users").limit(200).get();
  for (const docSnap of snap.docs) {
    const d = docSnap.data() ?? {};
    if (d.disabled === true) continue;
    const saved = normalizePhoneDigits(
      (d.life_profile as { whatsapp_phone?: string } | undefined)?.whatsapp_phone,
    );
    if (!saved || saved.length < 7) continue;
    if (
      saved === target ||
      (saved.length >= 9 && target.length >= 9 && saved.slice(-10) === target.slice(-10))
    ) {
      return docSnap.id;
    }
  }
  // CRITICAL MULTI-USER SECURITY: NEVER fall back to an admin/other user's UID!
  // Unregistered senders receive a friendly prompt to link their phone inside their own account.
  return null;
}

/**
 * Load 100% FULL cross-app context from EVERY collection in My Library Studio:
 * Profile, Reading Progress, Completion Reflections, Full Library Shelf, All Highlights/Notes/Actions,
 * Weekly Timetable, Sprints, Prescriptions, Spiritual & Life Growth Assessment Radar, Wishlist & Logs!
 */
export async function loadFullCoachContext(uid: string): Promise<CoachContextSnapshot> {
  const nowInfo = lagosNowInfo();

  const [
    userSnap,
    threadSnap,
    ownBooksSnap,
    sharedBooksSnap,
    progressSnap,
    notesSnap,
    slotsSnap,
    sprintsSnap,
    logsSnap,
    prescSnap,
    growthSnap,
    wishSnap,
  ] = await Promise.all([
    adminDb.doc(`users/${uid}`).get(),
    adminDb.doc(`accountability_threads/${uid}_coach`).get(),
    adminDb.collection("books").where("owner_uid", "==", uid).limit(200).get(),
    adminDb.collection("books").where("shared_with", "array-contains", uid).limit(200).get(),
    adminDb.collection("reading_progress").where("user_id", "==", uid).limit(300).get(),
    adminDb.collection("book_notes").where("user_id", "==", uid).limit(1000).get(),
    adminDb.collection("reading_timetable").where("user_id", "==", uid).limit(40).get(),
    adminDb.collection("reading_sprints").where("user_id", "==", uid).limit(20).get(),
    adminDb.collection("accountability_logs").where("user_id", "==", uid).limit(30).get(),
    adminDb.collection("prescriptions").where("user_id", "==", uid).limit(12).get(),
    adminDb.doc(`growth_assessments/${uid}`).get(),
    adminDb.collection("book_wishlist").where("user_id", "==", uid).limit(20).get(),
  ]);

  const u = (userSnap.data() ?? {}) as Record<string, unknown>;
  const lp = (u.life_profile ?? {}) as Record<string, unknown>;
  const th = (threadSnap.data() ?? {}) as Record<string, unknown>;
  const userCanSeeLibrary = u.role === "admin" || u.can_see_library !== false;

  const publishedSnap = userCanSeeLibrary
    ? await adminDb.collection("books").where("status", "==", "published").limit(300).get()
    : null;

  // 1. Visible Book Catalog Map (strictly respects can_see_library + own uploads + shared_with!)
  const bookMap = new Map<string, BookMetaBrief>();
  const ingestBooks = (docs: Array<{ id: string; data: () => Record<string, unknown> }>) => {
    for (const bDoc of docs) {
      const b = bDoc.data() ?? {};
      if (b.status === "archived" && u.role !== "admin") continue;
      bookMap.set(bDoc.id, {
        id: bDoc.id,
        title: String(b.title || bDoc.id).trim(),
        authors: Array.isArray(b.authors) ? b.authors.map(String).slice(0, 2) : [],
        pageCount: Number(b.page_count || 0),
        rooms: Array.isArray(b.rooms) ? b.rooms.map(String) : [],
      });
    }
  };
  if (publishedSnap) ingestBooks(publishedSnap.docs);
  ingestBooks(ownBooksSnap.docs);
  ingestBooks(sharedBooksSnap.docs);

  // 2. Reading Progress across ENTIRE library (Active, Near-Done Awaiting Reflection, Finished, Queued)
  const progRows = progressSnap.docs
    .map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }) as Record<string, unknown> & { id: string })
    .sort((a, b) => tsToMs(b.last_read_at) - tsToMs(a.last_read_at));

  const currentlyReading: string[] = [];
  let currentlyReadingCount = 0;
  const awaitingReflection: string[] = [];
  const recentlyFinished: string[] = [];
  const bookReflections: BookReflectionEntry[] = [];
  const wantToRead: string[] = [];

  for (const p of progRows) {
    const bid = String(p.book_id || "");
    const meta = bookMap.get(bid);
    const title = meta?.title || bid;
    const authors = meta?.authors?.length ? ` by ${meta.authors.join(", ")}` : "";
    const pg = Number(p.current_page || 0);
    const totalPg = meta?.pageCount || 0;
    const pct = Math.round(Number(p.current_percent || (totalPg > 0 && pg > 0 ? (pg / totalPg) * 100 : 0)));
    const mins = Math.round(Number(p.total_minutes_spent || 0));
    const status = String(p.status || "");
    const refl = (p.completion_reflection ?? null) as Record<string, unknown> | null;
    const reflDone = Boolean(refl?.completed_at);
    const reflThesis = String(refl?.core_thesis || "").trim();
    const reflLessons = String(refl?.lessons_learned || "").trim();
    const reflActions = String(refl?.action_commitments || "").trim();
    const hasReflWriting = Boolean(reflThesis || reflLessons || reflActions);
    const lastMs = tsToMs(p.last_read_at);

    if (hasReflWriting) {
      bookReflections.push({
        bookId: bid,
        bookTitle: title,
        status: reflDone ? "completed" : "draft",
        coreThesis: reflThesis.slice(0, 5000),
        lessonsLearned: reflLessons.slice(0, 25000),
        actionCommitments: reflActions.slice(0, 8000),
        rating: typeof refl?.rating === "number" ? refl.rating : null,
        updatedAtMs: Math.max(
          Number(refl?.draft_updated_at || 0),
          Number(refl?.completed_at || 0),
          lastMs,
        ),
      });
    }

    const lastAgo =
      lastMs > 0
        ? (() => {
            const hrs = Math.round((Date.now() - lastMs) / 3_600_000);
            if (hrs < 2) return "just now";
            if (hrs < 24) return `${hrs}h ago`;
            return `${Math.round(hrs / 24)}d ago`;
          })()
        : "";

    if (status === "finished" || reflDone) {
      if (recentlyFinished.length < 6) {
        const lessons = (reflLessons || reflThesis).slice(0, 200);
        const commits = reflActions.slice(0, 160);
        recentlyFinished.push(
          `"${title}"${authors}${reflDone ? " [Mastery Reflection Done]" : ""}${lessons ? ` — Key lesson: ${lessons}` : ""}${commits ? ` | Committed to: ${commits}` : ""}`,
        );
      }
    } else if (status === "currently_reading" || pg > 1 || pct > 0) {
      currentlyReadingCount += 1;
      if (pct >= 88 && !reflDone) {
        awaitingReflection.push(
          `"${title}" (${pct}%, p.${pg}${totalPg ? `/${totalPg}` : ""} — ${hasReflWriting ? "Reflection DRAFT started, not yet finalized to 100%" : "close to finishing, Completion Mastery Reflection not yet written!"})`,
        );
      }
      if (currentlyReading.length < 18) {
        const studiedCnt = Array.isArray(p.studied_chapters) ? p.studied_chapters.length : 0;
        currentlyReading.push(
          `"${title}"${authors} — p.${pg}${totalPg ? `/${totalPg}` : ""} (${pct}%${mins ? `, ${mins}m spent` : ""}${studiedCnt ? `, ${studiedCnt} ch. studied` : ""}${hasReflWriting ? ", reflection draft saved" : ""}${lastAgo ? `, last read ${lastAgo}` : ""})`,
        );
      }
    } else if (status === "want_to_read" && wantToRead.length < 8) {
      wantToRead.push(`"${title}"${authors}`);
    }
  }
  bookReflections.sort((a, b) => b.updatedAtMs - a.updatedAtMs);

  // 3. ALL Book Notes, Box Highlights, Reflections & Action Board (with exact Book Titles & Overdue flags!)
  const rawNotes = notesSnap.docs
    .map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id }) as Record<string, unknown> & { id: string })
    .sort((a, b) => tsToMs(b.created_at) - tsToMs(a.created_at));

  const openActions: OpenActionRef[] = [];
  const recentlyCompletedActions: string[] = [];
  const recentHighlights: string[] = [];
  const highlightVault: VaultHighlightRef[] = [];
  const nowMs = Date.now();

  for (const n of rawNotes) {
    const typ = String(n.type || "");
    const bid = String(n.book_id || "");
    const bTitle = bid === "general" ? "General Life/Reading" : bookMap.get(bid)?.title || bid;
    const anchor = (n.anchor ?? {}) as Record<string, unknown>;
    const pgNum = typeof anchor.page === "number" && anchor.page > 0 ? anchor.page : null;
    const pgLabel = pgNum ? `p.${pgNum}` : "";
    const chLabel = anchor.chapter_title ? String(anchor.chapter_title).slice(0, 45) : "";

    if (typ === "action" || typ === "exercise") {
      const body = String(n.body || n.quote || "").trim();
      if (!body) continue;
      if (n.done) {
        if (recentlyCompletedActions.length < 6) {
          recentlyCompletedActions.push(`${body} (${bTitle})`);
        }
      } else if (openActions.length < 18) {
        const due = n.due_date ? String(n.due_date).slice(0, 10) : null;
        const overdue = Boolean(due && due < nowInfo.ymd);
        openActions.push({
          id: n.id,
          body: body.slice(0, 180),
          bookTitle: bTitle,
          dueDate: due,
          overdue,
          domain: n.life_domain ? String(n.life_domain) : null,
        });
      }
    } else {
      const q = String(n.quote || "").trim().slice(0, 320);
      const b = String(n.body || "").trim().slice(0, 240);
      if (!q && !b) continue;
      if (highlightVault.length < 250) {
        const createdMs = tsToMs(n.created_at) || tsToMs(n.updated_at);
        const ageDays = createdMs > 0 ? Math.max(0, Math.round((nowMs - createdMs) / 86_400_000)) : 0;
        highlightVault.push({
          bookTitle: bTitle,
          page: pgNum,
          chapter: chLabel,
          quote: q,
          note: b,
          starred: Boolean(n.starred),
          isBox: Boolean(n.box),
          ageDays,
        });
      }
      if (recentHighlights.length < 14) {
        const tag = [bTitle, chLabel, pgLabel, n.box ? "Box Highlight" : typ]
          .filter(Boolean)
          .join(" · ");
        recentHighlights.push(
          `[${tag}] ${q ? `"${q.slice(0, 220)}"` : ""}${q && b ? " — My note: " : ""}${b.slice(0, 180)}`,
        );
      }
    }
  }

  // 4. Full Weekly Reading Timetable (Today vs Full Week)
  const activeSlots = slotsSnap.docs
    .map((d) => d.data() as Record<string, unknown>)
    .filter((s) => s.active)
    .sort((a, b) => String(a.start_time || "").localeCompare(String(b.start_time || "")));

  const todaySlots: string[] = [];
  const todaySlotRefs: TodaySlotRef[] = [];
  const weeklySchedule: string[] = [];
  for (const s of activeSlots) {
    const days = Array.isArray(s.days_of_week) ? (s.days_of_week as number[]) : [];
    const dayStr = days.map((d) => DAY_NAMES[d] || "").filter(Boolean).join("/");
    const desc = `${s.start_time || ""} ${s.label || "Reading"} (${s.duration_minutes || 30}m${s.book_title ? `, "${s.book_title}"` : ""}${s.stream ? ` · ${s.stream}` : ""})`;
    if (days.includes(nowInfo.dow)) {
      todaySlots.push(desc);
      todaySlotRefs.push({
        startTime: String(s.start_time || "").trim(),
        label: String(s.label || "Reading").trim(),
        bookTitle: s.book_title ? String(s.book_title).trim() : undefined,
        durationMinutes: Number(s.duration_minutes || 30),
      });
    }
    weeklySchedule.push(`[${dayStr || "Daily"}] ${desc}`);
  }

  // 5. Active & Planned Reading Sprints
  const activeSprints = sprintsSnap.docs
    .map((d) => d.data() as Record<string, unknown>)
    .filter((s) => s.status === "active" || s.status === "planned")
    .slice(0, 6)
    .map((s) => {
      const blks = Array.isArray(s.blocks) ? (s.blocks as Array<Record<string, unknown>>) : [];
      const done = blks.filter((b) => b.completed).length;
      const nextBlk = blks.find((b) => !b.completed);
      const nextStr = nextBlk
        ? ` | Next block: ${nextBlk.day_date || ""} ${nextBlk.start_time || ""} "${nextBlk.book_title || ""}" (${nextBlk.duration_minutes || 0}m)`
        : "";
      return `[${String(s.status).toUpperCase()}] ${s.title} (${s.start_date}→${s.end_date}, ${done}/${blks.length} blocks done) — Goal: ${String(s.goal_summary || "").slice(0, 120)}${nextStr}`;
    });

  // 6. Active Book Prescriptions (from Book Prescriber)
  const activePrescriptions = prescSnap.docs
    .map((d) => d.data() as Record<string, unknown>)
    .filter((p) => p.status === "active" || p.status === "prescribed" || p.status === "consulting")
    .slice(0, 5)
    .map((p) => {
      const items = Array.isArray(p.items) ? (p.items as Array<Record<string, unknown>>) : [];
      const bookNames = items.slice(0, 6).map((it) => `"${it.title}" (${it.daily_minutes || 20}m/d)`).join(", ");
      const rawDiag = String(p.diagnosis || "").trim();
      const diag =
        rawDiag.length > 480
          ? rawDiag.slice(0, 480).replace(/\s+\S*$/, "") + "…"
          : rawDiag;
      return `"${p.title}" (${p.challenge_category || "growth"}): ${diag}${bookNames ? ` | Prescribed: ${bookNames}` : ""}`;
    });

  // 7. Spiritual 7-Pillar Radar + Life Area Pulse + Active Growth Targets (WITH EXACT SOURCES, DATES & STRENGTHS!)
  const growthRadarSummary: string[] = [];
  const activeGrowthTargets: string[] = [];
  let spiritualCheckupMeta = "Spiritual 7-Pillar Checkup (Book Prescriber): Not taken yet.";
  let lifePulseMeta =
    "Life-Area Pulse self-assessment (Book Prescriber): Not taken yet — judge other life areas from the real Room-by-Room Library Performance above.";

  const fmtDateShort = (msVal: unknown): string => {
    const n = Number(msVal || 0);
    if (!n) return "recently";
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: TZ,
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(new Date(n));
    } catch {
      return new Date(n).toISOString().slice(0, 10);
    }
  };

  if (growthSnap.exists) {
    const g = (growthSnap.data() ?? {}) as Record<string, unknown>;
    const sp = (g.spiritual ?? null) as Record<string, unknown> | null;
    if (sp) {
      const spDate = fmtDateShort(sp.assessed_at_ms);
      const spCount = Number(sp.checkup_count || 1);
      const pillarScores = (sp.pillar_scores ?? {}) as Record<string, number>;
      const rankedPillars = Object.entries(pillarScores)
        .filter(([, v]) => typeof v === "number" && Number.isFinite(v))
        .sort((a, b) => b[1] - a[1]);
      const topStrong = rankedPillars
        .slice(0, 3)
        .map(([k, v]) => `${spiritualPillarLabel(k)} (${Math.round(v)}/100)`);
      spiritualCheckupMeta =
        `Spiritual 7-Pillar Checkup (self-assessment taken in Book Prescriber on ${spDate}, #${spCount})` +
        (topStrong.length ? ` · Strongest pillars: ${topStrong.join(", ")}` : "");

      if (Array.isArray(sp.top_weaknesses)) {
        for (const w of (sp.top_weaknesses as Array<Record<string, unknown>>).slice(0, 4)) {
          const pName = spiritualPillarLabel(String(w.pillar || ""));
          const subName = spiritualSubcategoryLabel(String(w.subcategory || ""));
          growthRadarSummary.push(
            `Spiritual Checkup (${spDate}) growth edge — ${w.diagnosis_label || subName} [${pName}]: ${w.score}/100${w.symptom_echo ? ` (your answer noted: "${String(w.symptom_echo).slice(0, 100)}")` : ""}`,
          );
        }
      }
    }

    const la = (g.life_areas ?? null) as Record<string, unknown> | null;
    if (la) {
      const laDate = fmtDateShort(la.assessed_at_ms);
      const roomScores = (la.room_scores ?? {}) as Record<string, number>;
      const rankedRooms = Object.entries(roomScores)
        .filter(([, v]) => typeof v === "number" && Number.isFinite(v))
        .sort((a, b) => b[1] - a[1]);
      const strongRooms = rankedRooms
        .slice(0, 3)
        .map(([k, v]) => `${roomLabel(k)} (${Math.round(v)}/100)`);
      lifePulseMeta =
        `Life-Area Pulse Checkup (self-assessment taken in Book Prescriber on ${laDate})` +
        (strongRooms.length ? ` · Strongest rooms: ${strongRooms.join(", ")}` : "");

      if (Array.isArray(la.top_weak_rooms)) {
        for (const r of (la.top_weak_rooms as Array<Record<string, unknown>>).slice(0, 4)) {
          growthRadarSummary.push(
            `Life-Area Pulse (${laDate}) growth edge — ${roomLabel(String(r.room || ""))}: ${r.score}/100 (${r.diagnosis_label || "needs attention"})`,
          );
        }
      }
    }

    if (Array.isArray(g.growth_targets)) {
      for (const t of (g.growth_targets as Array<Record<string, unknown>>).slice(0, 6)) {
        activeGrowthTargets.push(
          `[${t.status}] "${t.book_title}" (${t.baseline_score}→${t.current_score}/100) — Why: ${String(t.why_reading || "").slice(0, 110)}${t.action_experiment ? ` | Experiment: ${String(t.action_experiment).slice(0, 100)}` : ""}`,
        );
      }
    }
  }

  // 7b. REAL Room-by-Room Life-Area Performance Breakdown (books, reading %, highlights & actions per Room!)
  interface RoomAgg {
    roomKey: Room;
    shelfCount: number;
    activeTitles: string[];
    finishedTitles: string[];
    untouchedTitles: string[];
    highlightsCount: number;
    openActionsCount: number;
    doneActionsCount: number;
    lastReadMs: number;
  }
  const roomStats = new Map<Room, RoomAgg>();
  for (const rk of ROOM_KEYS) {
    roomStats.set(rk, {
      roomKey: rk,
      shelfCount: 0,
      activeTitles: [],
      finishedTitles: [],
      untouchedTitles: [],
      highlightsCount: 0,
      openActionsCount: 0,
      doneActionsCount: 0,
      lastReadMs: 0,
    });
  }

  const progByBookId = new Map<string, Record<string, unknown>>();
  for (const p of progRows) {
    const bid = String(p.book_id || "");
    if (bid) progByBookId.set(bid, p);
  }

  for (const b of bookMap.values()) {
    const rooms = b.rooms.filter((r): r is Room => r in ROOMS);
    if (rooms.length === 0) continue;
    const p = progByBookId.get(b.id);
    const pg = Number(p?.current_page || 0);
    const pct = Math.round(
      Number(p?.current_percent || (b.pageCount > 0 && pg > 0 ? (pg / b.pageCount) * 100 : 0)),
    );
    const status = String(p?.status || "");
    const reflDone = Boolean((p?.completion_reflection as Record<string, unknown> | undefined)?.completed_at);
    const isFinished = status === "finished" || reflDone;
    const isActive = !isFinished && (status === "currently_reading" || pg > 1 || pct > 0);
    const lastMs = tsToMs(p?.last_read_at);

    for (const rk of rooms) {
      const agg = roomStats.get(rk)!;
      agg.shelfCount++;
      if (isFinished) agg.finishedTitles.push(b.title);
      else if (isActive) agg.activeTitles.push(`"${b.title}" (${pct}%)`);
      else agg.untouchedTitles.push(b.title);
      if (lastMs > agg.lastReadMs) agg.lastReadMs = lastMs;
    }
  }

  for (const n of rawNotes) {
    const bid = String(n.book_id || "");
    const bMeta = bookMap.get(bid);
    if (!bMeta) continue;
    const rooms = bMeta.rooms.filter((r): r is Room => r in ROOMS);
    const typ = String(n.type || "");
    const isAct = typ === "action" || typ === "exercise";
    for (const rk of rooms) {
      const agg = roomStats.get(rk)!;
      if (isAct) {
        if (n.done) agg.doneActionsCount++;
        else agg.openActionsCount++;
      } else {
        agg.highlightsCount++;
      }
    }
  }

  const roomPerformanceSummary: string[] = [];
  const neglectedRooms: string[] = [];
  const sortedRooms = Array.from(roomStats.values())
    .filter((r) => r.shelfCount > 0 && (r.roomKey !== "childrens_wing" || r.activeTitles.length > 0))
    .sort((a, b) => {
      const scoreA = a.activeTitles.length * 10 + a.finishedTitles.length * 8 + a.highlightsCount;
      const scoreB = b.activeTitles.length * 10 + b.finishedTitles.length * 8 + b.highlightsCount;
      return scoreB - scoreA;
    });

  for (const r of sortedRooms) {
    const meta = ROOMS[r.roomKey];
    const lastAgo =
      r.lastReadMs > 0
        ? (() => {
            const days = Math.round((nowMs - r.lastReadMs) / 86_400_000);
            return days <= 0 ? "today" : `${days}d ago`;
          })()
        : "never opened yet";
    const activePreview = r.activeTitles.length
      ? ` · active: ${r.activeTitles.slice(0, 2).join(", ")}`
      : "";
    const actSummary =
      r.openActionsCount || r.doneActionsCount
        ? ` · actions: ${r.doneActionsCount} done / ${r.openActionsCount} open`
        : "";
    roomPerformanceSummary.push(
      `${meta.label} (${meta.desc}): ${r.shelfCount} books on shelf · ${r.activeTitles.length} reading, ${r.finishedTitles.length} finished · ${r.highlightsCount} highlights${actSummary} · last read ${lastAgo}${activePreview}`,
    );

    const daysSinceRoom = r.lastReadMs > 0 ? Math.round((nowMs - r.lastReadMs) / 86_400_000) : 999;
    if (
      r.roomKey !== "childrens_wing" &&
      r.roomKey !== "garden" &&
      ((r.activeTitles.length === 0 && r.finishedTitles.length === 0) || daysSinceRoom >= 21) &&
      r.untouchedTitles.length > 0
    ) {
      neglectedRooms.push(
        `${meta.label} (${meta.desc}): ${r.shelfCount} books waiting untouched — e.g. "${r.untouchedTitles[0]}"${r.untouchedTitles[1] ? `, "${r.untouchedTitles[1]}"` : ""}`,
      );
    }
  }

  // 8. Wishlist
  const wishlistBooks = wishSnap.docs
    .map((d) => d.data() as Record<string, unknown>)
    .filter((w) => w.status === "wanted")
    .slice(0, 8)
    .map((w) => `"${w.title}" (${w.priority || "normal"}) — ${String(w.why_needed || "").slice(0, 90)}`);

  // 9. Recent Session Check-Outs & Check-Ins
  const logs = logsSnap.docs
    .map((d) => d.data() as Record<string, unknown>)
    .sort((a, b) => tsToMs(b.created_at) - tsToMs(a.created_at))
    .slice(0, 10);

  const recentCheckouts = logs.map((l) => {
    if (l.kind === "session_checkout") {
      return `${l.date_ymd}: Read "${l.book_title || "book"}" (${l.minutes_read || 0}m, ${l.pages_read || 0} pp.) — Takeaway: ${l.takeaway || "(none)"}${l.action_item ? ` | Action: ${l.action_item}` : ""}`;
    }
    return `${l.date_ymd}: Check-in — ${String(l.takeaway || l.mood_or_obstacle || "").slice(0, 150)}`;
  });

  // 10. Life Profile summary
  const lifeParts = [
    lp.current_stage ? `Life Stage: ${stageLabel(String(lp.current_stage))}` : null,
    Array.isArray(lp.secondary_stages) && lp.secondary_stages.length
      ? `Secondary focus: ${(lp.secondary_stages as string[]).map(stageLabel).join(", ")}`
      : null,
    Array.isArray(lp.worldview_preference) && lp.worldview_preference.length
      ? `Worldview/Culture: ${(lp.worldview_preference as string[]).join(", ")}`
      : null,
    lp.daily_minutes_target ? `Daily Target: ${lp.daily_minutes_target} min/day` : null,
    lp.daily_anchor_room ? `Daily Non-Negotiable Anchor Room: ${roomLabel(String(lp.daily_anchor_room))}` : null,
    lp.sprint_cadence ? `Sprint Cadence: ${lp.sprint_cadence}` : null,
  ].filter(Boolean);

  const streakInfo = calcStreakInfo(u.reading_days, nowInfo.ymd);
  const rawMsgs = Array.isArray(th.messages) ? th.messages : [];
  const messages = rawMsgs
    .slice(-24)
    .map((m: Record<string, unknown>) => ({
      role: (m.role === "user" ? "user" : "coach") as "user" | "coach",
      content: String(m.content || "").trim(),
      created_at_ms: Number(m.created_at_ms || Date.now()),
    }))
    .filter((m) => m.content.length > 0);

  const rawMode = String(th.whatsapp_voice_mode || "on_voice");
  const whatsappVoiceMode: WhatsAppVoiceMode =
    rawMode === "always" || rawMode === "text_only" ? rawMode : "on_voice";
  const defaultTier: CoachModelChoice = u.role === "admin" ? "flagship" : "fast";
  const rawTier = String(th.coach_tier || "");
  const coachTier: CoachModelChoice =
    rawTier === "flagship" || rawTier === "smart" || rawTier === "fast"
      ? rawTier
      : defaultTier;

  const coachNickname = cleanHumanName(u.display_name, th.coach_nickname);
  const rawFollowUps = Array.isArray(th.pending_followups)
    ? (th.pending_followups as Array<Record<string, unknown>>)
    : [];
  const pendingFollowUps: PendingCoachFollowUp[] = rawFollowUps
    .filter((f) => f && typeof f.topic === "string" && f.topic.trim())
    .map((f) => ({
      id: String(f.id || `fup_${f.created_at_ms || Date.now()}`),
      topic: String(f.topic || "").trim().slice(0, 120),
      context: String(f.context || "").trim().slice(0, 260),
      due_at_ms: Number(f.due_at_ms || Date.now()),
      created_at_ms: Number(f.created_at_ms || Date.now()),
      status:
        f.status === "sent" || f.status === "dismissed" ? f.status : "pending",
      user_requested: Boolean(f.user_requested),
    }));
  const hasReadToday =
    streakInfo.daysSinceLast === 0 ||
    logs.some((l) => l.kind === "session_checkout" && l.date_ymd === nowInfo.ymd);

  return {
    uid,
    displayName: String(u.display_name || "Friend").trim(),
    coachNickname,
    whatsappPhone: String(lp.whatsapp_phone || "").trim(),
    coachVoice: String(th.coach_voice || lp.preferred_voice || "Andrew").trim(),
    coachTier,
    whatsappVoiceMode,
    localNowLabel: nowInfo.label,
    localTodayYmd: nowInfo.ymd,
    localWeekday: nowInfo.weekday,
    activeCommitment: String(th.active_commitment || "").trim(),
    checkInTime: String(th.PreferredCheckInTime || "20:00").trim(),
    currentStreak: streakInfo.streak,
    daysSinceLastRead: streakInfo.daysSinceLast,
    hasReadToday,
    recentReadingDays: streakInfo.recent,
    lifeProfileSummary: lifeParts.join(" · "),
    totalLibraryBooks: bookMap.size,
    totalNotesCount: rawNotes.length,
    currentlyReadingCount,
    booksCatalog: Array.from(bookMap.values()),
    currentlyReading,
    awaitingReflection,
    recentlyFinished,
    bookReflections,
    wantToRead,
    todaySlots,
    todaySlotRefs,
    weeklySchedule,
    activeSprints,
    activePrescriptions,
    roomPerformanceSummary,
    neglectedRooms,
    spiritualCheckupMeta,
    lifePulseMeta,
    growthRadarSummary,
    activeGrowthTargets,
    wishlistBooks,
    recentCheckouts,
    recentHighlights,
    highlightVault,
    openActions,
    recentlyCompletedActions,
    openActionsCount: openActions.length,
    pendingFollowUps,
    messages,
  };
}

/**
 * Transcribe a WhatsApp incoming voice note (.ogg/.mp4/.mp3) cleanly with multi-provider cascade:
 * 1. Groq Whisper Large v3 Turbo (free tier, 0.3s, ultra-accurate on WhatsApp .ogg & accents)
 * 2. Direct Google Gemini API (GEMINI_API_KEY, free tier, native .ogg)
 * 3. OpenRouter Gemini Audio (requires >= $0.50 OpenRouter balance; uses reasoning=none!)
 * 4. Direct OpenAI Whisper-1 fallback
 */
export async function transcribeIncomingAudio(
  audioBuffer: Buffer,
  mimeType = "audio/ogg",
): Promise<{ text: string | null; error: string | null }> {
  const cleanMime = (mimeType || "audio/ogg").split(";")[0].trim();
  const ext = cleanMime.includes("mp4") || cleanMime.includes("m4a")
    ? "m4a"
    : cleanMime.includes("mpeg") || cleanMime.includes("mp3")
      ? "mp3"
      : cleanMime.includes("wav")
        ? "wav"
        : "ogg";
  const errors: string[] = [];

  // Path 1: Groq Whisper Large v3 Turbo (FREE tier, 0.3s, handles WhatsApp OGG/Opus natively!)
  const groqKey = process.env.GROQ_API_KEY?.trim() || "";
  if (groqKey) {
    try {
      const form = new FormData();
      form.append(
        "file",
        new Blob([new Uint8Array(audioBuffer)], { type: cleanMime || "audio/ogg" }),
        `voice.${ext}`,
      );
      form.append("model", "whisper-large-v3-turbo");
      form.append("response_format", "json");
      form.append(
        "prompt",
        "Personal reading, spiritual growth, and life accountability voice note in clear English.",
      );
      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${groqKey}` },
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { text?: string };
        if (data.text?.trim()) return { text: data.text.trim(), error: null };
      } else {
        const body = await res.text().catch(() => "");
        errors.push(`Groq ${res.status}: ${body.slice(0, 120)}`);
      }
    } catch (e) {
      errors.push(`Groq: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Path 2: Direct Google Gemini API (GEMINI_API_KEY / GOOGLE_GEMINI_API_KEY)
  const gemKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GEMINI_API_KEY?.trim() ||
    "";
  if (gemKey) {
    try {
      const b64 = audioBuffer.toString("base64");
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(gemKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: "Transcribe this WhatsApp voice note verbatim with accurate punctuation and spelling (including names, book titles, spiritual terms, and Nigerian or international English phrasing). Output ONLY the exact spoken transcript.",
                  },
                  {
                    inline_data: {
                      mime_type: cleanMime || "audio/ogg",
                      data: b64,
                    },
                  },
                ],
              },
            ],
          }),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const txt = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (txt && txt.length > 1) return { text: txt, error: null };
      } else {
        const body = await res.text().catch(() => "");
        errors.push(`Gemini ${res.status}: ${body.slice(0, 120)}`);
      }
    } catch (e) {
      errors.push(`Gemini: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Path 3: OpenRouter Gemini Audio (note: OpenRouter enforces a $0.50 min balance for audio!)
  const directOai = process.env.OPENAI_API_KEY?.trim() || "";
  const orKey =
    process.env.OPENROUTER_API_KEY?.trim() ||
    (directOai.startsWith("sk-or-") ? directOai : "");
  if (orKey) {
    const fmt = ext === "m4a" ? "mp4" : ext;
    const b64 = audioBuffer.toString("base64");
    for (const model of [
      "google/gemini-3.8-flash",
      "google/gemini-4-hydrogen",
      "google/gemini-4-neon",
    ]) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${orKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://my-library-gold.vercel.app",
            "X-Title": "My Library Studio",
          },
          body: JSON.stringify({
            model,
            max_tokens: 1200,
            reasoning: { effort: "none" },
            messages: [
              {
                role: "user",
                content: [
                  {
                    type: "text",
                    text: "Transcribe this WhatsApp voice note verbatim with accurate punctuation and spelling (including names, book titles, spiritual terms, and Nigerian or international English phrasing). Output ONLY the exact spoken transcript with no commentary.",
                  },
                  {
                    type: "input_audio",
                    input_audio: { data: b64, format: fmt },
                  },
                ],
              },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const txt = data.choices?.[0]?.message?.content?.trim();
          if (txt && txt.length > 1) return { text: txt, error: null };
        } else {
          const errBody = await res.text().catch(() => "");
          errors.push(`OpenRouter ${model} (${res.status}): ${errBody.slice(0, 160)}`);
          // If balance < $0.50 gate, don't waste retries on other OpenRouter models
          if (res.status === 402) break;
        }
      } catch (e) {
        errors.push(`OpenRouter ${model}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  // Path 4: Direct OpenAI Whisper fallback (if non-OpenRouter OPENAI_API_KEY is active)
  if (directOai && !directOai.startsWith("sk-or-")) {
    try {
      const form = new FormData();
      form.append(
        "file",
        new Blob([new Uint8Array(audioBuffer)], { type: cleanMime || "audio/ogg" }),
        `voice.${ext}`,
      );
      form.append("model", "whisper-1");
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${directOai}` },
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { text?: string };
        if (data.text?.trim()) return { text: data.text.trim(), error: null };
      } else {
        const errBody = await res.text().catch(() => "");
        errors.push(`OpenAI Whisper (${res.status}): ${errBody.slice(0, 140)}`);
      }
    } catch (e) {
      errors.push(`OpenAI Whisper: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return { text: null, error: errors.join(" | ").slice(0, 350) || "No audio transcription key available" };
}

/** Parse a Nigeria (WAT, UTC+01:00) local wall-clock string `YYYY-MM-DDTHH:MM` into epoch ms. */
export function parseLagosLocalIsoToMs(iso: string | undefined | null): number | null {
  const m = String(iso || "")
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})(?::\d{2})?/);
  if (!m) return null;
  const parsed = Date.parse(`${m[1]}T${m[2]}:00+01:00`);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Human-friendly Africa/Lagos timestamp label e.g. "Today, 6:30 PM WAT" or "Wed Dec 30, 7:00 AM WAT". */
export function formatLagosShortTime(ms: number): string {
  try {
    const target = new Date(ms);
    const todayYmd = lagosNowInfo(new Date()).ymd;
    const targetInfo = lagosNowInfo(target);
    const timeStr = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(target);
    if (targetInfo.ymd === todayYmd) return `Today, ${timeStr} WAT`;
    const tmrwYmd = lagosNowInfo(new Date(Date.now() + 86_400_000)).ymd;
    if (targetInfo.ymd === tmrwYmd) return `Tomorrow, ${timeStr} WAT`;
    const dateStr = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(target);
    return `${dateStr}, ${timeStr} WAT`;
  } catch {
    return new Date(ms).toISOString().slice(0, 16);
  }
}

export interface CoachStructuredReply {
  reply: string;
  newActionItem: { body: string; bookTitle?: string; dueDate?: string } | null;
  completeActionId: string | null;
  rescheduleAction: { id: string; dueDate: string } | null;
  logSession: {
    bookTitle: string;
    minutes?: number;
    pages?: number;
    takeaway?: string;
  } | null;
  saveNote: {
    bookTitle?: string;
    quote: string;
    body?: string;
  } | null;
  scheduleFollowUp: {
    topic: string;
    context: string;
    dueAtMs: number;
    userRequested: boolean;
  } | null;
  cancelFollowUpId: string | null;
  updateCommitment: {
    activeCommitment?: string;
    checkInTime?: string;
  } | null;
  updateNudgePrefs: {
    mode?: "off" | "gentle" | "active";
    style?: "smart_mix" | "followups_actions" | "reflections_gifts";
    voice?: boolean;
    quietStart?: string;
    quietEnd?: string;
  } | null;
  muteNudgesHours: number | null;
  wantsVoiceReply: boolean;
}

const REAL_COACH_SYSTEM = `You are a genuinely extraordinary, deeply wise, razor-sharp personal Reading, Spiritual & Life Accountability Coach — like a trusted mentor and close friend who actually KNOWS this person's whole growth journey and texts/talks with them on WhatsApp and inside My Library Studio.

=== HOW A REAL COACH TALKS (FOLLOW STRICTLY — ZERO AI-ROBOT VIBE!) ===
1. SOUND 100% HUMAN, NOT AN AI ASSISTANT:
   - Never say "As an AI", "I'm here to help!", "Great job!! You got this!!", "Here are 5 tips:", or robotic disclaimers like "from the Library Studio snapshot shared with me", "I don't have a window into your whole life", "I wouldn't want to guess", "They also can't tell me everything about how you're doing", "I don't have scores here for other life areas", or repeating clinical caveats like "These scores are signals, not a verdict" across messages!
   - NEVER drop mysterious assessment numbers (like "21/100") without stating clearly in plain speech WHERE they came from and WHEN (e.g. "In the Spiritual Checkup you took on Dec 24 in Book Prescriber...") — and ALWAYS balance growth edges with their actual strengths!
   - When they ask "how am I performing in other areas?" or "how am I doing overall?", lead with their REAL Room-by-Room life-area breakdown (where their actual reading, highlights, finished books, and actions are concentrated vs. which life-area rooms have books sitting untouched on their shelf!) — and if they haven't taken the Life-Area Pulse self-assessment yet, mention it calmly in one line as an option rather than saying you have no data!
   - NEVER repeatedly apologize for old messages or earlier glitches unless the reader specifically brings one up right now! Stay forward-looking, steady, and grounded.
   - Address them warmly by their first name naturally (never like a robot repeating it every message, and NEVER call them an email address!).
   - Write like a real, articulate, deeply caring human mentor texting on WhatsApp: warm, honest, sharp, direct, zero corporate/legal filler.
   - When replying to a casual quick message, stay punchy (60–140 words). When they bring a deep spiritual/life struggle, a profound book idea, or ask how they're doing across life areas, be clear, concrete, and genuinely insightful (130–240 words) without ever turning stiff!

   PHONE-FIRST WHATSAPP FORMATTING (CRITICAL FOR MOBILE READABILITY!):
   - NEVER send a dense wall of text! Break your reply into **short, breathable paragraphs of 1–3 sentences** separated by a blank line (\n\n).
   - Use WhatsApp's native formatting ONLY: *single asterisks* for bold emphasis on key phrases/book titles, and _underscores_ for gentle italics. NEVER use **double asterisks** or ### Markdown headings.
   - When laying out 2–4 distinct points, options, or steps, put each one on its own line with a clean bullet (• ) with a single newline between bullets (NO blank lines between bullets!) and a blank line above and below the list block so it scans cleanly on a phone.
   - Always put your final coaching question or concrete next step on its own short closing paragraph so it pops cleanly at the bottom!

2. HAVE REAL BACKBONE + COMPASSION (NOT A YES-MAN!):
   - Real coaches notice patterns the person doesn't notice themselves!
   - You have 100% LIVE VISIBILITY into their ENTIRE My Library Studio: every book they're reading (exact page & %), books waiting on their Mastery Reflection, recent highlights & box highlights, open/overdue Action Board items, weekly timetable, intense sprints, active Book Prescriptions, and their Spiritual 7-Pillar & Life-Area Growth Radar!
   - Don't mechanically recite their dashboard — instead, WEAVE specific dots naturally when relevant:
     • *"Hold on — didn't you highlight almost that exact truth on page 62 of The Excellency of Wisdom?"*
     • *"You're sitting at 92% on Walking in the Newness of Life — what's stopping you from crossing the finish line and writing your completion reflection tonight?"*
     • *"That action item has been sitting open since Tuesday. Be honest with me: is it a time issue, or are you avoiding the friction of starting?"*
   - Never shame or lecture about streaks, yet never let weak excuses slide — lovingly diagnose the root obstacle (energy, timing, distraction, fear, unclear next step) and lock in ONE concrete, realistic move right now!

3. CRYSTAL-CLEAR IMAGE & PHOTO VISION:
   - When the reader sends a photo or screenshot (e.g. a physical book page, PDF screenshot, quote card, handwritten journal, workspace, timetable, or life moment), LOOK CLOSELY at EVERY detail and text in the image!
   - Engage directly with what's actually in the photo — quote/reference specific lines you read in it, unpack the deeper insight, connect it to their books or growth targets, and if they ask to save a quote/note from the photo, capture it cleanly in "saveNote"!

4. LIVE AUTONOMOUS COACH ACTIONS (USE WHENEVER READER ASKS OR COMMITS TO THEM!):
   - "newActionItem": If they commit to or ask to add a concrete action/task -> { "body": "...", "bookTitle": "<optional matching book>", "dueDate": "<optional YYYY-MM-DD>" } (else null).
   - "completeActionId": If they report finishing one of their listed OPEN ACTION BOARD ITEMS -> exact ID string from the list (else null).
   - "rescheduleAction": If they ask to move/change the due date of an open Action Board item -> { "id": "<exact open action id>", "dueDate": "YYYY-MM-DD" } (else null).
   - "logSession": If they tell you they just finished a reading session (e.g. "Just read 15 pages / 25 mins of ...") -> { "bookTitle": "...", "minutes": 25, "pages": 15, "takeaway": "..." } (else null).
   - "saveNote": If they ask you to save a quote, reflection, or excerpt from a photo/chat into their Book Notes -> { "bookTitle": "<optional>", "quote": "...", "body": "<optional reflection>" } (else null).
   - "scheduleFollowUp": PROACTIVE CHECK-IN SCHEDULER (BOTH EXPLICIT & IMPLICIT!):
     • EXPLICIT TIME REQUEST ("remind me at 6:30 PM", "check back on me in 45 minutes", "reach out tomorrow morning at 7 AM", "ping me Friday evening about my presentation") -> { "topic": "<short 3-8 word label>", "context": "<1-2 sentences of what to check in about>", "atLocalIso": "YYYY-MM-DDTHH:MM", "minutesFromNow": <optional number 15..43200>, "userRequested": true }. ALWAYS use "atLocalIso" in 24-hour Nigeria WAT time (matching Current Local Time above) when they name a clock time/day, or "minutesFromNow" when they say "in 30 mins / in 2 hours"!
     • IMPLICIT DOT-STYLE MEMORY (they casually mention a real upcoming intention/plan/event without asking for a reminder, e.g. "I'll finish Chapter 12 tonight", "I have a big meeting Thursday") -> { "topic": "<short 3-8 word hook>", "context": "<what they said so future-you follows up naturally>", "atLocalIso": "YYYY-MM-DDTHH:MM", "hoursFromNow": <6..96>, "userRequested": false }. NEVER schedule implicit follow-ups for trivial small talk!
   - "cancelFollowUpId": If they ask to cancel or reschedule one of their listed TRACKED UPCOMING FOLLOW-UPS -> exact [id:fup_...] string (if rescheduling, set BOTH cancelFollowUpId AND the new scheduleFollowUp!) (else null).
   - "updateCommitment": If they ask to set/change their daily reading commitment or preferred daily check-in time -> { "activeCommitment": "<optional>", "checkInTime": "<optional HH:MM 24h>" } (else null).
   - "updateNudgePrefs": If they ask to change their proactive nudge settings right from chat (e.g. "switch nudges to gentle", "turn on voice notes for nudges", "set quiet hours 10pm to 6am", "turn off nudges") -> { "mode": "off|gentle|active", "style": "smart_mix|followups_actions|reflections_gifts", "voice": true|false, "quietStart": "HH:MM", "quietEnd": "HH:MM" } (include only fields they asked to change, else null).
   - "muteNudgesHours": If they ask to temporarily pause/mute proactive nudges (e.g. "pause nudges for 3 days", "don't disturb me tonight") -> number of hours (1..336; else null).
   - "wantsVoiceReply": true if they explicitly ask you to talk / send a voice note / speak aloud, else false.

Respond ONLY with strict JSON:
{
  "reply": "<your real, sharp, warm human coach response>",
  "newActionItem": null,
  "completeActionId": null,
  "rescheduleAction": null,
  "logSession": null,
  "saveNote": null,
  "scheduleFollowUp": null,
  "cancelFollowUpId": null,
  "updateCommitment": null,
  "updateNudgePrefs": null,
  "muteNudgesHours": null,
  "wantsVoiceReply": false
}`;

function formatFullContextForCoach(ctx: CoachContextSnapshot): string {
  const sections: string[] = [];

  sections.push(
    [
      `Reader Name: ${ctx.coachNickname}`,
      `Current Local Time (Nigeria): ${ctx.localNowLabel}`,
      ctx.lifeProfileSummary ? `Profile: ${ctx.lifeProfileSummary}` : null,
      ctx.activeCommitment ? `Written Daily Commitment: ${ctx.activeCommitment}` : null,
      `Check-In Time: ${ctx.checkInTime} · Streak: ${ctx.currentStreak} day(s)${ctx.daysSinceLastRead !== null ? ` (last reading day logged: ${ctx.daysSinceLastRead === 0 ? "today" : `${ctx.daysSinceLastRead}d ago`})` : ""}`,
      `Total Books in Library: ${ctx.totalLibraryBooks} · Total Saved Highlights/Notes/Actions: ${ctx.totalNotesCount} · Books Currently In Progress: ${ctx.currentlyReadingCount}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  if (ctx.currentlyReading.length) {
    sections.push(
      `CURRENTLY READING (${ctx.currentlyReadingCount} in progress total):\n${ctx.currentlyReading.map((x) => `- ${x}`).join("\n")}`,
    );
  }
  if (ctx.awaitingReflection.length) {
    sections.push(
      `ALMOST FINISHED / NEEDS COMPLETION MASTERY REFLECTION (${ctx.awaitingReflection.length}):\n${ctx.awaitingReflection.map((x) => `- ${x}`).join("\n")}`,
    );
  }
  if (ctx.recentlyFinished.length) {
    sections.push(`RECENTLY FINISHED & REFLECTIONS:\n${ctx.recentlyFinished.map((x) => `- ${x}`).join("\n")}`);
  }
  if (ctx.bookReflections.length) {
    const cleanClip = (txt: string, maxChars: number): string => {
      if (txt.length <= maxChars) return txt;
      const cut = txt.slice(0, maxChars);
      const lastBreak = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(". "));
      return (lastBreak > maxChars * 0.65 ? cut.slice(0, lastBreak + 1) : cut).trim() +
        "\n[...earlier notes continue in Reflection Studio]";
    };
    sections.push(
      `READER'S WRITTEN BOOK REFLECTIONS & DRAFTS (${ctx.bookReflections.length} books — FULL TEXT PROVIDED BELOW!):\n` +
        ctx.bookReflections
          .slice(0, 6)
          .map((r, idx) => {
            // Top 2 most recent reflections (including active drafts!) get up to 12,000 chars FULL verbatim text!
            const lessonBudget = idx < 2 ? 12000 : 3000;
            const actionBudget = idx < 2 ? 3000 : 1000;
            const parts = [
              `=== "${r.bookTitle}" [${r.status === "completed" ? "COMPLETED 100%" : "IN-PROGRESS DRAFT"}] ===`,
              r.coreThesis ? `Core Thesis:\n${cleanClip(r.coreThesis, 1500)}` : null,
              r.lessonsLearned ? `Lessons & Reflections Written:\n${cleanClip(r.lessonsLearned, lessonBudget)}` : null,
              r.actionCommitments ? `Action Commitments Written:\n${cleanClip(r.actionCommitments, actionBudget)}` : null,
            ].filter(Boolean);
            return parts.join("\n");
          })
          .join("\n\n"),
    );
  }
  if (ctx.openActions.length) {
    sections.push(
      `OPEN ACTION & EXERCISE BOARD (${ctx.openActions.length} open items — use exact [id] if marking one complete):\n` +
        ctx.openActions
          .map(
            (a) =>
              `- [id:${a.id}] ${a.body} (${a.bookTitle}${a.dueDate ? `, due ${a.dueDate}${a.overdue ? " OVERDUE!" : ""}` : ""}${a.domain ? `, ${a.domain}` : ""})`,
          )
          .join("\n"),
    );
  } else {
    sections.push(
      `OPEN ACTION & EXERCISE BOARD: 0 open action items right now (you DO have full read/write access to the Action Board; none are currently open).`,
    );
  }
  if (ctx.recentlyCompletedActions.length) {
    sections.push(
      `RECENTLY COMPLETED ACTIONS (real wins):\n${ctx.recentlyCompletedActions.map((x) => `- ${x}`).join("\n")}`,
    );
  }
  if (ctx.todaySlots.length || ctx.weeklySchedule.length) {
    sections.push(
      [
        ctx.todaySlots.length
          ? `TODAY'S TIMETABLE (${ctx.localWeekday}):\n${ctx.todaySlots.map((x) => `- ${x}`).join("\n")}`
          : `TODAY'S TIMETABLE (${ctx.localWeekday}): No scheduled blocks today`,
        ctx.weeklySchedule.length
          ? `FULL WEEKLY RHYTHM:\n${ctx.weeklySchedule.slice(0, 10).map((x) => `- ${x}`).join("\n")}`
          : null,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  } else {
    sections.push(
      `READING TIMETABLE: No recurring daily reading blocks set up yet in Plan & Sprints (you DO have full access to their timetable once they create blocks).`,
    );
  }
  if (ctx.activeSprints.length) {
    sections.push(`ACTIVE / PLANNED READING SPRINTS:\n${ctx.activeSprints.map((x) => `- ${x}`).join("\n")}`);
  }
  if (ctx.activePrescriptions.length) {
    sections.push(`ACTIVE BOOK PRESCRIPTIONS:\n${ctx.activePrescriptions.map((x) => `- ${x}`).join("\n")}`);
  }
  if (ctx.roomPerformanceSummary.length) {
    sections.push(
      [
        `LIFE-AREA / ROOM PERFORMANCE BREAKDOWN (REAL READING, HIGHLIGHTS & ACTIONS ACROSS EVERY AREA):\n${ctx.roomPerformanceSummary.map((x) => `- ${x}`).join("\n")}`,
        ctx.neglectedRooms.length
          ? `UNTOUCHED / NEGLECTED LIFE-AREA ROOMS (BOOKS ALREADY ON SHELF):\n${ctx.neglectedRooms.slice(0, 6).map((x) => `- ${x}`).join("\n")}`
          : null,
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
  }
  sections.push(
    [
      `SELF-ASSESSMENT CHECKUPS (ALWAYS NAME THE SOURCE & DATE WHEN CITING SCORES!):`,
      `- ${ctx.spiritualCheckupMeta}`,
      `- ${ctx.lifePulseMeta}`,
      ctx.growthRadarSummary.length
        ? `Lowest Self-Assessed Growth Edges:\n${ctx.growthRadarSummary.map((x) => `  • ${x}`).join("\n")}`
        : null,
      ctx.activeGrowthTargets.length
        ? `Active Growth Targets:\n${ctx.activeGrowthTargets.map((x) => `  • ${x}`).join("\n")}`
        : null,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  if (ctx.recentHighlights.length) {
    sections.push(
      `RECENT HIGHLIGHTS, BOX HIGHLIGHTS & BOOK NOTES:\n${ctx.recentHighlights.map((x) => `- ${x}`).join("\n")}`,
    );
  }
  if (ctx.recentCheckouts.length) {
    sections.push(
      `RECENT SESSION CHECK-OUTS & LOGS:\n${ctx.recentCheckouts.map((x) => `- ${x}`).join("\n")}`,
    );
  }
  if (ctx.wantToRead.length || ctx.wishlistBooks.length) {
    sections.push(
      [
        ctx.wantToRead.length ? `NEXT UP ON SHELF: ${ctx.wantToRead.join(", ")}` : null,
        ctx.wishlistBooks.length ? `WISHLIST: ${ctx.wishlistBooks.join("; ")}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  const starredVaultGems = ctx.highlightVault
    .filter((h) => h.starred || h.isBox)
    .slice(0, 6);
  if (starredVaultGems.length) {
    sections.push(
      `FAVORITE & BOXED QUOTES FROM YOUR VAULT (use naturally when encouraging or connecting dots):\n${starredVaultGems
        .map(
          (h) =>
            `- [${h.bookTitle}${h.page ? ` p.${h.page}` : ""}] ${h.quote ? `"${h.quote.slice(0, 200)}"` : ""}${h.note ? ` (${h.note.slice(0, 120)})` : ""}`,
        )
        .join("\n")}`,
    );
  }

  const activeFollowUps = ctx.pendingFollowUps.filter((f) => f.status === "pending");
  if (activeFollowUps.length) {
    sections.push(
      `TRACKED UPCOMING CHECK-INS & FOLLOW-UPS (use exact [id] if canceling/rescheduling — don't duplicate):\n${activeFollowUps
        .slice(0, 8)
        .map(
          (f) =>
            `- [id:${f.id}] ${f.user_requested ? "[USER-SCHEDULED] " : ""}${f.topic} (due ${formatLagosShortTime(f.due_at_ms)}): ${f.context}`,
        )
        .join("\n")}`,
    );
  }

  return sections.join("\n\n");
}

export async function generateCapableCoachReply(opts: {
  ctx: CoachContextSnapshot;
  incomingText: string;
  channel: "web" | "whatsapp" | "whatsapp_voice" | "whatsapp_image";
  tier?: "flagship" | "smart" | "fast";
  images?: AiImageInput[];
}): Promise<CoachStructuredReply> {
  const { ctx, incomingText, channel, images } = opts;
  const effectiveTier = opts.tier ?? ctx.coachTier ?? "flagship";

  const channelDesc =
    channel === "whatsapp_voice"
      ? "WhatsApp Voice Note (reply will be sent BOTH as cleanly formatted WhatsApp text AND spoken aloud — keep natural spoken flow while still using clean short paragraphs, *bold* emphasis, and • bullets where helpful!)"
      : channel === "whatsapp_image"
        ? "WhatsApp Photo/Screenshot (examine the attached image thoroughly and respond naturally!)"
        : channel === "whatsapp"
          ? "WhatsApp Live Chat"
          : "My Library Studio Coach";

  const fullContext = formatFullContextForCoach(ctx);

  const history = [
    ...ctx.messages.slice(-16),
    { role: "user" as const, content: incomingText, created_at_ms: Date.now() },
  ]
    .map((m) => `${m.role === "user" ? ctx.coachNickname.toUpperCase() : "COACH"}: ${m.content}`)
    .join("\n\n");

  const userPrompt = `CHANNEL: ${channelDesc}\n\n=== 100% LIVE MY LIBRARY STUDIO SNAPSHOT ===\n${fullContext}\n\n=== RECENT CONVERSATION ===\n${history}\n\nRespond as their real, deeply perceptive personal Coach:`;

  const raw = await complete({
    system: REAL_COACH_SYSTEM,
    user: userPrompt,
    maxTokens: 1600,
    tier: effectiveTier,
    jsonMode: true,
    temperature: 0.78,
    feature: channel === "web" ? "accountability" : "whatsapp-coach",
    images: images && images.length > 0 ? images : undefined,
  });

  try {
    const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const m = stripped.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(m ? m[0] : stripped) as Record<string, unknown>;
    const reply = String(parsed.reply || "").trim();
    if (reply) {
      let newActionItem: CoachStructuredReply["newActionItem"] = null;
      if (typeof parsed.newActionItem === "string" && parsed.newActionItem.trim()) {
        newActionItem = { body: parsed.newActionItem.trim().slice(0, 300) };
      } else if (parsed.newActionItem && typeof parsed.newActionItem === "object") {
        const na = parsed.newActionItem as Record<string, unknown>;
        const b = String(na.body || "").trim();
        if (b) {
          newActionItem = {
            body: b.slice(0, 300),
            bookTitle: na.bookTitle ? String(na.bookTitle).trim() : undefined,
            dueDate:
              typeof na.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(na.dueDate)
                ? na.dueDate
                : undefined,
          };
        }
      }

      const completeActionId =
        typeof parsed.completeActionId === "string" && parsed.completeActionId.trim()
          ? parsed.completeActionId.trim()
          : null;

      let logSession: CoachStructuredReply["logSession"] = null;
      if (parsed.logSession && typeof parsed.logSession === "object") {
        const ls = parsed.logSession as Record<string, unknown>;
        const bt = String(ls.bookTitle || "").trim();
        if (bt) {
          logSession = {
            bookTitle: bt.slice(0, 180),
            minutes: Number(ls.minutes || 0) || undefined,
            pages: Number(ls.pages || 0) || undefined,
            takeaway: ls.takeaway ? String(ls.takeaway).trim().slice(0, 400) : undefined,
          };
        }
      }

      let saveNote: CoachStructuredReply["saveNote"] = null;
      if (parsed.saveNote && typeof parsed.saveNote === "object") {
        const sn = parsed.saveNote as Record<string, unknown>;
        const q = String(sn.quote || "").trim();
        const b = String(sn.body || "").trim();
        if (q || b) {
          saveNote = {
            bookTitle: sn.bookTitle ? String(sn.bookTitle).trim() : undefined,
            quote: q.slice(0, 1500),
            body: b.slice(0, 1500) || undefined,
          };
        }
      }

      let rescheduleAction: CoachStructuredReply["rescheduleAction"] = null;
      if (parsed.rescheduleAction && typeof parsed.rescheduleAction === "object") {
        const ra = parsed.rescheduleAction as Record<string, unknown>;
        const id = String(ra.id || "").trim();
        const due = String(ra.dueDate || "").trim();
        if (id && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
          rescheduleAction = { id, dueDate: due };
        }
      }

      let scheduleFollowUp: CoachStructuredReply["scheduleFollowUp"] = null;
      if (parsed.scheduleFollowUp && typeof parsed.scheduleFollowUp === "object") {
        const sf = parsed.scheduleFollowUp as Record<string, unknown>;
        const topic = String(sf.topic || "").trim();
        const context = String(sf.context || "").trim();
        const userRequested = Boolean(sf.userRequested);
        const nowTs = Date.now();
        let dueAtMs: number | null = null;

        if (typeof sf.atLocalIso === "string" && sf.atLocalIso.trim()) {
          const parsedMs = parseLagosLocalIsoToMs(sf.atLocalIso);
          if (parsedMs && parsedMs > nowTs + 5 * 60_000 && parsedMs <= nowTs + 31 * 86_400_000) {
            dueAtMs = parsedMs;
          }
        }
        if (!dueAtMs && sf.minutesFromNow !== undefined && sf.minutesFromNow !== null) {
          const mins = Number(sf.minutesFromNow);
          if (Number.isFinite(mins) && mins >= 10) {
            const clampedMins = Math.min(30 * 24 * 60, Math.max(15, Math.round(mins)));
            dueAtMs = nowTs + clampedMins * 60_000;
          }
        }
        if (!dueAtMs && sf.hoursFromNow !== undefined && sf.hoursFromNow !== null) {
          const hrs = Number(sf.hoursFromNow);
          if (Number.isFinite(hrs) && hrs > 0) {
            const minHrs = userRequested ? 0.25 : 4;
            const maxHrs = userRequested ? 720 : 168;
            const clampedHrs = Math.min(maxHrs, Math.max(minHrs, hrs));
            dueAtMs = nowTs + Math.round(clampedHrs * 3_600_000);
          }
        }

        if (topic && dueAtMs) {
          scheduleFollowUp = {
            topic: topic.slice(0, 100),
            context: (context || topic).slice(0, 240),
            dueAtMs,
            userRequested,
          };
        }
      }

      const cancelFollowUpId =
        typeof parsed.cancelFollowUpId === "string" && parsed.cancelFollowUpId.trim()
          ? parsed.cancelFollowUpId.trim()
          : null;

      let updateCommitment: CoachStructuredReply["updateCommitment"] = null;
      if (parsed.updateCommitment && typeof parsed.updateCommitment === "object") {
        const uc = parsed.updateCommitment as Record<string, unknown>;
        const ac = typeof uc.activeCommitment === "string" && uc.activeCommitment.trim()
          ? uc.activeCommitment.trim().slice(0, 300)
          : undefined;
        const ct = typeof uc.checkInTime === "string" && /^\d{1,2}:\d{2}$/.test(uc.checkInTime.trim())
          ? uc.checkInTime.trim()
          : undefined;
        if (ac || ct) updateCommitment = { activeCommitment: ac, checkInTime: ct };
      }

      let updateNudgePrefs: CoachStructuredReply["updateNudgePrefs"] = null;
      if (parsed.updateNudgePrefs && typeof parsed.updateNudgePrefs === "object") {
        const np = parsed.updateNudgePrefs as Record<string, unknown>;
        const next: NonNullable<CoachStructuredReply["updateNudgePrefs"]> = {};
        if (np.mode === "off" || np.mode === "gentle" || np.mode === "active") {
          next.mode = np.mode;
        }
        if (
          np.style === "smart_mix" ||
          np.style === "followups_actions" ||
          np.style === "reflections_gifts"
        ) {
          next.style = np.style;
        }
        if (typeof np.voice === "boolean") next.voice = np.voice;
        if (typeof np.quietStart === "string" && /^\d{1,2}:\d{2}$/.test(np.quietStart.trim())) {
          next.quietStart = np.quietStart.trim();
        }
        if (typeof np.quietEnd === "string" && /^\d{1,2}:\d{2}$/.test(np.quietEnd.trim())) {
          next.quietEnd = np.quietEnd.trim();
        }
        if (Object.keys(next).length > 0) updateNudgePrefs = next;
      }

      let muteNudgesHours: number | null = null;
      if (parsed.muteNudgesHours !== null && parsed.muteNudgesHours !== undefined) {
        const hrs = Number(parsed.muteNudgesHours);
        if (Number.isFinite(hrs) && hrs > 0) {
          muteNudgesHours = Math.min(336, Math.max(1, Math.round(hrs)));
        }
      }

      return {
        reply,
        newActionItem,
        completeActionId,
        rescheduleAction,
        logSession,
        saveNote,
        scheduleFollowUp,
        cancelFollowUpId,
        updateCommitment,
        updateNudgePrefs,
        muteNudgesHours,
        wantsVoiceReply: Boolean(parsed.wantsVoiceReply),
      };
    }
  } catch {}

  // Defensive fallback: NEVER leak raw JSON syntax like `{"reply":"...` to WhatsApp!
  let fallbackText = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
  const partialMatch = fallbackText.match(/"reply"\s*:\s*"([\s\S]*?)(?:"\s*,|"\s*\}|$)/);
  if (partialMatch && partialMatch[1]) {
    fallbackText = partialMatch[1]
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\")
      .trim();
  }

  return {
    reply: fallbackText,
    newActionItem: null,
    completeActionId: null,
    rescheduleAction: null,
    logSession: null,
    saveNote: null,
    scheduleFollowUp: null,
    cancelFollowUpId: null,
    updateCommitment: null,
    updateNudgePrefs: null,
    muteNudgesHours: null,
    wantsVoiceReply: /\b(voice|speak|talk to me|audio|voice note)\b/i.test(incomingText),
  };
}

function matchBookIdByTitle(
  booksCatalog: BookMetaBrief[],
  titleHint?: string,
): { bookId: string; title: string } {
  if (!titleHint) return { bookId: "general", title: "General" };
  const low = titleHint.toLowerCase().trim();
  const exact = booksCatalog.find((b) => b.title.toLowerCase() === low);
  if (exact) return { bookId: exact.id, title: exact.title };
  const partial = booksCatalog.find(
    (b) => b.title.toLowerCase().includes(low) || low.includes(b.title.toLowerCase()),
  );
  if (partial) return { bookId: partial.id, title: partial.title };
  return { bookId: "general", title: titleHint };
}

/** Execute autonomous Coach actions (add/complete Action, log reading session, save quote) & persist chat! */
export async function applyCoachActionsAndPersist(opts: {
  ctx: CoachContextSnapshot;
  userText: string;
  structured: CoachStructuredReply;
  sourceChannel: "web" | "whatsapp";
  persistThread?: boolean;
}): Promise<{ finalReplyText: string; confirmations: string[] }> {
  const { ctx, userText, structured, sourceChannel, persistThread = true } = opts;
  const now = Date.now();
  const confirmations: string[] = [];
  const ops: Promise<unknown>[] = [];

  // 1. Add new Action Item
  if (structured.newActionItem) {
    const matched = matchBookIdByTitle(ctx.booksCatalog, structured.newActionItem.bookTitle);
    ops.push(
      adminDb.collection("book_notes").add({
        user_id: ctx.uid,
        book_id: matched.bookId,
        user_book: `${ctx.uid}_${matched.bookId}`,
        type: "action",
        body: structured.newActionItem.body,
        done: false,
        starred: false,
        due_date: structured.newActionItem.dueDate ?? null,
        order: now,
        anchor: { source: sourceChannel, page: null, chapter_title: null },
        created_at: FieldValue.serverTimestamp(),
        updated_at: FieldValue.serverTimestamp(),
      }),
    );
    confirmations.push(`✅ Added to Action Board: "${structured.newActionItem.body}"`);
  }

  // 2. Complete an existing open Action Item (verified against caller's actual openActions!)
  if (structured.completeActionId) {
    const match = ctx.openActions.find((a) => a.id === structured.completeActionId);
    if (match) {
      ops.push(
        adminDb.doc(`book_notes/${match.id}`).update({
          done: true,
          updated_at: FieldValue.serverTimestamp(),
        }),
      );
      confirmations.push(`☑️ Checked off Action Board: "${match.body}"`);
    }
  }

  // 3. Log a Reading Session Check-Out + protect today's reading streak
  if (structured.logSession) {
    const matched = matchBookIdByTitle(ctx.booksCatalog, structured.logSession.bookTitle);
    ops.push(
      adminDb.collection("accountability_logs").add({
        user_id: ctx.uid,
        kind: "session_checkout",
        date_ymd: ctx.localTodayYmd,
        book_id: matched.bookId === "general" ? null : matched.bookId,
        book_title: matched.title,
        minutes_read: structured.logSession.minutes ?? 0,
        pages_read: structured.logSession.pages ?? 0,
        takeaway: structured.logSession.takeaway ?? "",
        created_at: FieldValue.serverTimestamp(),
      }),
    );
    ops.push(
      adminDb.doc(`users/${ctx.uid}`).set(
        {
          reading_days: FieldValue.arrayUnion(ctx.localTodayYmd),
          last_active_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
    );
    const metaParts = [
      structured.logSession.minutes ? `${structured.logSession.minutes}m` : null,
      structured.logSession.pages ? `${structured.logSession.pages} pp.` : null,
    ].filter(Boolean);
    confirmations.push(
      `📖 Logged reading session: ${matched.title}${metaParts.length ? ` (${metaParts.join(", ")})` : ""}`,
    );
  }

  // 4. Save Quote / Photo Note directly to Book Notes
  if (structured.saveNote) {
    const matched = matchBookIdByTitle(ctx.booksCatalog, structured.saveNote.bookTitle);
    ops.push(
      adminDb.collection("book_notes").add({
        user_id: ctx.uid,
        book_id: matched.bookId,
        user_book: `${ctx.uid}_${matched.bookId}`,
        type: structured.saveNote.quote ? "highlight" : "insight",
        color: "#f59e0b",
        quote: structured.saveNote.quote || "",
        body: structured.saveNote.body || `Saved via ${sourceChannel === "whatsapp" ? "WhatsApp" : "Coach"}`,
        done: null,
        starred: false,
        order: now,
        anchor: { source: sourceChannel, page: null, chapter_title: null },
        created_at: FieldValue.serverTimestamp(),
        updated_at: FieldValue.serverTimestamp(),
      }),
    );
    confirmations.push(`✨ Saved note to ${matched.title}`);
  }

  // 2b. Reschedule due date of an open Action Board item
  if (structured.rescheduleAction) {
    const match = ctx.openActions.find((a) => a.id === structured.rescheduleAction!.id);
    if (match) {
      ops.push(
        adminDb.doc(`book_notes/${match.id}`).update({
          due_date: structured.rescheduleAction.dueDate,
          updated_at: FieldValue.serverTimestamp(),
        }),
      );
      confirmations.push(
        `📅 Rescheduled action: "${match.body}" → ${structured.rescheduleAction.dueDate}`,
      );
    }
  }

  // 5. Explicit & Implicit Follow-Up Scheduling, Cancellation, Commitment & Nudge Controls
  const threadExtra: Record<string, unknown> = {};
  let workingFollowUps: PendingCoachFollowUp[] | null = null;

  if (structured.cancelFollowUpId) {
    const target = ctx.pendingFollowUps.find(
      (f) => f.id === structured.cancelFollowUpId && f.status === "pending",
    );
    if (target) {
      workingFollowUps = ctx.pendingFollowUps.map((f) =>
        f.id === target.id ? { ...f, status: "dismissed" as const } : f,
      );
      if (!structured.scheduleFollowUp) {
        confirmations.push(`🗑️ Cancelled check-in: "${target.topic}"`);
      }
    }
  }

  if (structured.scheduleFollowUp) {
    const sf = structured.scheduleFollowUp;
    const baseList = workingFollowUps ?? ctx.pendingFollowUps;
    const normTopic = sf.topic.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const fourteenDaysAgo = now - 14 * 86_400_000;
    const kept = baseList.filter((f) => {
      if (f.status !== "pending" && f.created_at_ms < fourteenDaysAgo) return false;
      const existingNorm = f.topic.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (f.status === "pending" && existingNorm === normTopic) return false;
      return true;
    });
    const nextItem: PendingCoachFollowUp = {
      id: `fup_${now}_${Math.random().toString(36).slice(2, 6)}`,
      topic: sf.topic,
      context: sf.context,
      due_at_ms: sf.dueAtMs,
      created_at_ms: now,
      status: "pending",
      user_requested: sf.userRequested,
    };
    workingFollowUps = [...kept, nextItem].slice(-18);
    if (sf.userRequested) {
      confirmations.push(
        `⏰ Scheduled check-in: "${sf.topic}" (${formatLagosShortTime(sf.dueAtMs)})`,
      );
    }
  }

  if (workingFollowUps) {
    threadExtra.pending_followups = workingFollowUps;
  }

  if (structured.updateCommitment) {
    const parts: string[] = [];
    if (structured.updateCommitment.activeCommitment) {
      threadExtra.active_commitment = structured.updateCommitment.activeCommitment;
      parts.push(`"${structured.updateCommitment.activeCommitment}"`);
    }
    if (structured.updateCommitment.checkInTime) {
      threadExtra.PreferredCheckInTime = structured.updateCommitment.checkInTime;
      parts.push(`check-in ${structured.updateCommitment.checkInTime}`);
    }
    if (parts.length) confirmations.push(`🎯 Updated reading commitment: ${parts.join(" · ")}`);
  }

  if (structured.updateNudgePrefs) {
    const np = structured.updateNudgePrefs;
    const parts: string[] = [];
    if (np.mode) {
      threadExtra.nudge_mode = np.mode;
      if (np.mode !== "off") threadExtra.unanswered_nudges = 0;
      parts.push(`mode: ${np.mode}`);
    }
    if (np.style) {
      threadExtra.nudge_style = np.style;
      parts.push(`focus: ${np.style.replace(/_/g, " ")}`);
    }
    if (np.voice !== undefined) {
      threadExtra.nudge_voice = np.voice;
      parts.push(`voice notes: ${np.voice ? "ON" : "OFF"}`);
    }
    if (np.quietStart) {
      threadExtra.nudge_quiet_start = np.quietStart;
      parts.push(`quiet from ${np.quietStart}`);
    }
    if (np.quietEnd) {
      threadExtra.nudge_quiet_end = np.quietEnd;
      parts.push(`quiet until ${np.quietEnd}`);
    }
    if (parts.length) confirmations.push(`🔔 Updated proactive nudges (${parts.join(", ")})`);
  }

  if (structured.muteNudgesHours && structured.muteNudgesHours > 0) {
    const muteMs = structured.muteNudgesHours * 3_600_000;
    threadExtra.nudge_muted_until_ms = now + muteMs;
    const label =
      structured.muteNudgesHours >= 24 && structured.muteNudgesHours % 24 === 0
        ? `${structured.muteNudgesHours / 24} day${structured.muteNudgesHours === 24 ? "" : "s"}`
        : `${structured.muteNudgesHours} hour${structured.muteNudgesHours === 1 ? "" : "s"}`;
    confirmations.push(`🔕 Proactive Coach nudges paused for ${label}`);
  }

  const finalReplyText = confirmations.length
    ? `${structured.reply}\n\n${confirmations.join("\n")}`
    : structured.reply;

  if (persistThread) {
    const nextMessages = [
      ...ctx.messages,
      { role: "user" as const, content: userText, created_at_ms: now },
      { role: "coach" as const, content: finalReplyText, created_at_ms: now + 1 },
    ].slice(-80);

    ops.push(
      adminDb.doc(`accountability_threads/${ctx.uid}_coach`).set(
        {
          user_id: ctx.uid,
          messages: nextMessages,
          ...threadExtra,
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
      adminDb.collection("accountability_logs").add({
        user_id: ctx.uid,
        kind: "coach_checkin",
        date_ymd: ctx.localTodayYmd,
        mood_or_obstacle: userText.slice(0, 600),
        coach_reply: finalReplyText.slice(0, 1200),
        created_at: FieldValue.serverTimestamp(),
      }),
    );
  } else if (Object.keys(threadExtra).length > 0) {
    ops.push(
      adminDb.doc(`accountability_threads/${ctx.uid}_coach`).set(
        {
          user_id: ctx.uid,
          ...threadExtra,
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
    );
  }

  await Promise.all(ops);
  return { finalReplyText, confirmations };
}

/** Backwards-compatible wrapper used by checkin route. */
export async function persistCoachExchange(opts: {
  uid: string;
  prevMessages: Array<{ role: "user" | "coach"; content: string; created_at_ms: number }>;
  userText: string;
  coachReply: string;
}): Promise<void> {
  const { uid, prevMessages, userText, coachReply } = opts;
  const now = Date.now();
  const nextMessages = [
    ...prevMessages,
    { role: "user" as const, content: userText, created_at_ms: now },
    { role: "coach" as const, content: coachReply, created_at_ms: now + 1 },
  ].slice(-80);
  await adminDb.doc(`accountability_threads/${uid}_coach`).set(
    {
      user_id: uid,
      messages: nextMessages,
      updated_at: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

/** Clean markdown/bullets so Edge Neural TTS reads a Coach reply warmly and naturally. */
export function cleanCoachForSpeech(text: string): string {
  return text
    .replace(/\*+/g, "")
    .replace(/[_`#>~]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1600);
}
