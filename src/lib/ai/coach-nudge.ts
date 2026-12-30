import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { complete } from "@/lib/ai/provider";
import {
  cleanCoachForSpeech,
  formatLagosShortTime,
  loadFullCoachContext,
  type CoachContextSnapshot,
  type VaultHighlightRef,
} from "@/lib/ai/coach-brain";
import { synthesizeWithFallback } from "@/lib/studio-tts-server";
import {
  ensureCoachUtilityTemplate,
  normalizePhoneDigits,
  sendWhatsAppAudio,
  sendWhatsAppTemplate,
  sendWhatsAppText,
} from "@/lib/whatsapp";
import type {
  CoachNudgeMode,
  CoachNudgeStyle,
  PendingCoachFollowUp,
} from "@/lib/types";

export type NudgeSignalKind =
  | "user_scheduled_checkin"
  | "due_followup"
  | "near_finish_reflection"
  | "overdue_action"
  | "milestone_celebration"
  | "sunday_weekly_debrief"
  | "missed_schedule"
  | "vault_encouragement_quote"
  | "cross_book_synthesis"
  | "life_balance_blindspot"
  | "open_action_nudge"
  | "quiet_drift"
  | "rhythm_anchor";

export interface NudgeSignal {
  kind: NudgeSignalKind;
  score: number;
  headline: string;
  detail: string;
  followupId?: string | null;
  bypassThrottle?: boolean;
  templateSnippet: string;
}

export interface NudgeRunResult {
  ok: boolean;
  uid: string;
  sent: boolean;
  deliveryMode:
    | "none"
    | "whatsapp_free_window"
    | "whatsapp_template"
    | "dry_run";
  skippedReason?: string;
  signal?: NudgeSignal | null;
  allSignals?: Array<{ kind: NudgeSignalKind; score: number; headline: string }>;
  within24hWindow?: boolean;
  messagePreview?: string;
  voiceSent?: boolean;
  templateStatus?: string;
  error?: string;
}

const TZ = "Africa/Lagos";
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Local clock in Africa/Lagos (WAT) for quiet hours, Sunday debrief & timetable comparisons. */
export function lagosClockParts(now = new Date()): {
  ymd: string;
  dow: number;
  hour24: number;
  minute: number;
  totalMinutes: number;
  label: string;
} {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const ymd = `${get("year")}-${get("month")}-${get("day")}`;
    const wdShort = get("weekday").slice(0, 3);
    const dow = Math.max(
      0,
      DAY_NAMES.findIndex((d) => d.toLowerCase() === wdShort.toLowerCase()),
    );
    const rawHour = Number(get("hour") || 0);
    const hour24 = rawHour === 24 ? 0 : rawHour;
    const minute = Number(get("minute") || 0);
    return {
      ymd,
      dow,
      hour24,
      minute,
      totalMinutes: hour24 * 60 + minute,
      label: `${wdShort} ${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")} WAT`,
    };
  } catch {
    const h = (now.getUTCHours() + 1) % 24;
    const m = now.getUTCMinutes();
    return {
      ymd: now.toISOString().slice(0, 10),
      dow: now.getUTCDay(),
      hour24: h,
      minute: m,
      totalMinutes: h * 60 + m,
      label: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} WAT`,
    };
  }
}

function parseHHMM(hhmm: string | undefined, fallbackMins: number): number {
  const m = String(hhmm || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMins;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallbackMins;
  return h * 60 + min;
}

export function isWithinQuietHours(
  currentMins: number,
  quietStart = "22:30",
  quietEnd = "06:30",
): boolean {
  const start = parseHHMM(quietStart, 22 * 60 + 30);
  const end = parseHHMM(quietEnd, 6 * 60 + 30);
  if (start === end) return false;
  if (start > end) {
    return currentMins >= start || currentMins < end;
  }
  return currentMins >= start && currentMins < end;
}

function sanitizeSnippet(raw: string, fallback: string): string {
  const clean = String(raw || "")
    .replace(/[*_`~#]/g, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!clean) return fallback;
  return clean.length > 98
    ? clean.slice(0, 95).replace(/\s+\S*$/, "") + "..."
    : clean;
}

const STOP_WORDS = new Set([
  "about", "after", "again", "being", "could", "every", "first", "found",
  "going", "great", "have", "just", "know", "like", "make", "more", "much",
  "need", "only", "other", "over", "really", "right", "should", "some",
  "still", "take", "than", "that", "their", "them", "then", "there", "these",
  "they", "thing", "think", "this", "time", "today", "very", "want", "what",
  "when", "where", "which", "while", "will", "with", "would", "your", "from",
  "whatsapp", "voice", "photo", "coach", "book", "books", "read", "reading",
]);

/**
 * Curate a rich, context-matched sample of up to 24 highlights from the user's ENTIRE
 * library vault (not just the last 5!) so the Coach can hand-pick the exact quote
 * the reader needs right now for encouragement, courage, clarity, or spiritual grounding.
 */
function buildCuratedHighlightPool(
  ctx: CoachContextSnapshot,
  daySeed: number,
): VaultHighlightRef[] {
  const vault = ctx.highlightVault;
  if (!vault.length) return [];

  // Extract theme keywords from recent user messages, growth radar & prescriptions
  const themeCorpus = [
    ...ctx.messages
      .filter((m) => m.role === "user")
      .slice(-5)
      .map((m) => m.content),
    ...ctx.growthRadarSummary,
    ...ctx.activePrescriptions,
    ...ctx.openActions.slice(0, 4).map((a) => a.body),
    ctx.activeCommitment,
  ]
    .join(" ")
    .toLowerCase();

  const keywords = Array.from(
    new Set(
      themeCorpus
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !STOP_WORDS.has(w)),
    ),
  ).slice(0, 40);

  const scored = vault.map((h, idx) => {
    const hay = `${h.quote} ${h.note} ${h.bookTitle}`.toLowerCase();
    let kwHits = 0;
    for (const kw of keywords) {
      if (hay.includes(kw)) kwHits++;
    }
    const substance = (h.quote.length >= 40 ? 2 : 0) + (h.note.length >= 25 ? 2 : 0);
    const starBonus = h.starred ? 5 : 0;
    const boxBonus = h.isBox ? 3 : 0;
    // Slight deterministic daily rotation so older forgotten gems surface naturally too!
    const rotation = ((idx * 31 + daySeed * 17) % 100) / 100;
    return {
      h,
      relevance: kwHits * 6 + starBonus + boxBonus + substance + rotation,
      kwHits,
    };
  });

  const picked: VaultHighlightRef[] = [];
  const usedKeys = new Set<string>();
  const addUnique = (item: VaultHighlightRef) => {
    const key = `${item.bookTitle}|${item.quote.slice(0, 50)}|${item.note.slice(0, 40)}`;
    if (usedKeys.has(key)) return;
    usedKeys.add(key);
    picked.push(item);
  };

  // 1. Top theme/mood-matched highlights from ANY book in the vault (up to 8)
  for (const s of [...scored].sort((a, b) => b.relevance - a.relevance)) {
    if (picked.length >= 8) break;
    addUnique(s.h);
  }

  // 2. Older forgotten gems (> 7 days old) rotated by daySeed (up to 6)
  const older = vault.filter((h) => h.ageDays >= 7 && (h.quote.length >= 30 || h.note.length >= 25));
  if (older.length > 0) {
    const start = daySeed % older.length;
    for (let i = 0; i < older.length && picked.length < 14; i++) {
      addUnique(older[(start + i * 3) % older.length]);
    }
  }

  // 3. Cross-book variety (ensure multiple different books are represented, up to 22)
  const seenBooks = new Set(picked.map((p) => p.bookTitle));
  for (const h of vault) {
    if (picked.length >= 22) break;
    if (!seenBooks.has(h.bookTitle) && (h.quote.length >= 25 || h.note.length >= 20)) {
      seenBooks.add(h.bookTitle);
      addUnique(h);
    }
  }

  // 4. Fill remaining slots up to 24 with freshest highlights
  for (const h of vault) {
    if (picked.length >= 24) break;
    addUnique(h);
  }

  return picked;
}

/**
 * STAGE 1: Zero-Token Deterministic Signal Scanner.
 * Evaluates 10+ distinct real-coach nudge signals across follow-up memory, full highlight vault,
 * cross-book synthesis, milestones, Sunday debrief, Action Board, timetable & drift.
 */
export async function evaluateUserNudgeSignals(
  uid: string,
  threadData: Record<string, unknown>,
  opts: { forceNow?: boolean } = {},
): Promise<{
  eligible: boolean;
  skippedReason?: string;
  ctx?: CoachContextSnapshot;
  topSignal?: NudgeSignal | null;
  allSignals: NudgeSignal[];
  curatedHighlights: VaultHighlightRef[];
  nudgeMode: CoachNudgeMode;
  nudgeStyle: CoachNudgeStyle;
  nudgeVoice: boolean;
  within24hWindow: boolean;
  todayYmd: string;
  nudgesTodayCount: number;
  unansweredNudges: number;
}> {
  const now = Date.now();
  const clock = lagosClockParts(new Date(now));
  const daySeed = Number(clock.ymd.replace(/-/g, ""));

  const rawMode = String(threadData.nudge_mode || "off");
  const nudgeMode: CoachNudgeMode =
    rawMode === "active" || rawMode === "gentle" ? rawMode : "off";
  const rawStyle = String(threadData.nudge_style || "smart_mix");
  const nudgeStyle: CoachNudgeStyle =
    rawStyle === "followups_actions" || rawStyle === "reflections_gifts"
      ? rawStyle
      : "smart_mix";
  const nudgeVoice = Boolean(threadData.nudge_voice);
  const quietStart = String(threadData.nudge_quiet_start || "22:30");
  const quietEnd = String(threadData.nudge_quiet_end || "06:30");
  const mutedUntilMs = Number(threadData.nudge_muted_until_ms || 0);
  const lastNudgeAtMs = Number(threadData.last_nudge_at_ms || 0);
  const lastUserWaField = Number(threadData.last_user_whatsapp_at_ms || 0);
  const nudgesTodayCount =
    String(threadData.nudges_today_ymd || "") === clock.ymd
      ? Number(threadData.nudges_today_count || 0)
      : 0;
  const unansweredNudges = Number(threadData.unanswered_nudges || 0);

  const baseMeta = {
    nudgeMode,
    nudgeStyle,
    nudgeVoice,
    todayYmd: clock.ymd,
    nudgesTodayCount,
    unansweredNudges,
    curatedHighlights: [] as VaultHighlightRef[],
  };

  // Pre-check whether an EXPLICIT user-requested check-in or implicit follow-up is due right now
  const rawFups = Array.isArray(threadData.pending_followups)
    ? (threadData.pending_followups as PendingCoachFollowUp[])
    : [];
  const hasDueUserScheduled = rawFups.some(
    (f) =>
      f &&
      f.status === "pending" &&
      Boolean(f.user_requested) &&
      Number(f.due_at_ms || 0) <= now + 45_000,
  );
  const hasDueImplicit = rawFups.some(
    (f) =>
      f &&
      f.status === "pending" &&
      !f.user_requested &&
      Number(f.due_at_ms || 0) <= now,
  );

  // Compute last touch strictly from the single thread doc (0 extra Firestore reads!)
  const rawMsgs = Array.isArray(threadData.messages)
    ? (threadData.messages as Array<Record<string, unknown>>)
    : [];
  const lastMsgFromDocMs = rawMsgs.length
    ? Number(rawMsgs[rawMsgs.length - 1]?.created_at_ms || 0)
    : 0;

  // Explicit user-scheduled check-ins ALWAYS bypass quiet hours, daily caps, cooldowns & unanswered backoff!
  if (!opts.forceNow && !hasDueUserScheduled) {
    if (nudgeMode === "off") {
      return { eligible: false, skippedReason: "nudges_off", allSignals: [], within24hWindow: false, ...baseMeta };
    }
    if (mutedUntilMs > now) {
      return { eligible: false, skippedReason: "muted_by_user", allSignals: [], within24hWindow: false, ...baseMeta };
    }
    if (isWithinQuietHours(clock.totalMinutes, quietStart, quietEnd)) {
      return { eligible: false, skippedReason: "quiet_hours", allSignals: [], within24hWindow: false, ...baseMeta };
    }
    if (unansweredNudges >= 2) {
      return {
        eligible: false,
        skippedReason: "unanswered_backoff_paused",
        allSignals: [],
        within24hWindow: false,
        ...baseMeta,
      };
    }
    if (unansweredNudges === 1 && lastNudgeAtMs > 0 && now - lastNudgeAtMs < 20 * 3_600_000) {
      return {
        eligible: false,
        skippedReason: "unanswered_backoff_20h",
        allSignals: [],
        within24hWindow: false,
        ...baseMeta,
      };
    }
    const maxPerDay = nudgeMode === "active" ? 3 : 1;
    if (nudgesTodayCount >= maxPerDay) {
      return {
        eligible: false,
        skippedReason: `daily_cap_reached_${maxPerDay}`,
        allSignals: [],
        within24hWindow: false,
        ...baseMeta,
      };
    }
    // Check spacing cooldown BEFORE loading full library context (saves 1,500+ Firestore reads per silent tick!)
    const lastTouchPreMs = Math.max(lastNudgeAtMs, lastUserWaField, lastMsgFromDocMs);
    const minGapHours = hasDueImplicit
      ? 2
      : nudgeMode === "active"
        ? 4.5
        : 8;
    if (lastTouchPreMs > 0 && now - lastTouchPreMs < minGapHours * 3_600_000) {
      return {
        eligible: false,
        skippedReason: "recent_activity_cooldown",
        allSignals: [],
        within24hWindow: false,
        ...baseMeta,
      };
    }
    // Keep 5-minute heartbeat ticks ultra-cheap on Firestore reads: ambient library scans run in the
    // first 8 minutes of each half-hour, while due scheduled check-ins & follow-ups run EVERY 5-min tick!
    if (!hasDueImplicit && clock.minute % 30 >= 8) {
      return {
        eligible: false,
        skippedReason: "ambient_scan_window_wait",
        allSignals: [],
        within24hWindow: false,
        ...baseMeta,
      };
    }
  }

  // Load 100% live user context (including full highlight vault!)
  const ctx = await loadFullCoachContext(uid);
  const phoneDigits = normalizePhoneDigits(ctx.whatsappPhone);
  if (phoneDigits.length < 7) {
    return {
      eligible: false,
      skippedReason: "no_whatsapp_phone",
      ctx,
      allSignals: [],
      within24hWindow: false,
      ...baseMeta,
    };
  }

  // Determine exact Meta 24-hour free window state
  let lastWaUserMsgMs = lastUserWaField;
  for (let i = ctx.messages.length - 1; i >= 0; i--) {
    const m = ctx.messages[i];
    if (
      m.role === "user" &&
      (m.content.startsWith("📱 [WhatsApp]") ||
        m.content.startsWith("🎤 [WhatsApp Voice]") ||
        m.content.startsWith("🖼️ [WhatsApp Photo]"))
    ) {
      if (m.created_at_ms > lastWaUserMsgMs) lastWaUserMsgMs = m.created_at_ms;
      break;
    }
  }
  const within24hWindow =
    lastWaUserMsgMs > 0 && now - lastWaUserMsgMs < 23.5 * 3_600_000;

  // Separate explicit user-scheduled check-ins vs implicit Dot-style follow-ups
  const dueUserScheduled = ctx.pendingFollowUps
    .filter((f) => f.status === "pending" && f.user_requested && f.due_at_ms <= now + 45_000)
    .sort((a, b) => a.due_at_ms - b.due_at_ms);

  const dueImplicitFollowUps = ctx.pendingFollowUps
    .filter((f) => f.status === "pending" && !f.user_requested && f.due_at_ms <= now)
    .sort((a, b) => a.due_at_ms - b.due_at_ms);

  // Cooldown spacing check (bypassed for explicit user-scheduled check-ins & forceNow!)
  if (!opts.forceNow && dueUserScheduled.length === 0) {
    const lastMsgMs = ctx.messages.length
      ? ctx.messages[ctx.messages.length - 1].created_at_ms
      : 0;
    const lastTouchMs = Math.max(lastNudgeAtMs, lastWaUserMsgMs, lastMsgMs);
    const minGapHours =
      dueImplicitFollowUps.length > 0
        ? 2
        : nudgeMode === "active"
          ? 4.5
          : 8;
    if (lastTouchMs > 0 && now - lastTouchMs < minGapHours * 3_600_000) {
      return {
        eligible: false,
        skippedReason: "recent_activity_cooldown",
        ctx,
        allSignals: [],
        within24hWindow,
        ...baseMeta,
      };
    }
  }

  const curatedHighlights = buildCuratedHighlightPool(ctx, daySeed);
  const candidates: NudgeSignal[] = [];

  // 1. EXPLICIT USER-SCHEDULED CHECK-IN (Highest priority — 99!)
  if (dueUserScheduled.length > 0) {
    const reqF = dueUserScheduled[0];
    candidates.push({
      kind: "user_scheduled_checkin",
      score: 99,
      headline: `Scheduled Check-In: ${reqF.topic} (${formatLagosShortTime(reqF.due_at_ms)})`,
      detail: `The reader EXPLICITLY asked you to reach back out to them at this exact time about "${reqF.topic}". Context: ${reqF.context}. Show up reliably right on time like an elite personal coach!`,
      followupId: reqF.id,
      bypassThrottle: true,
      templateSnippet: sanitizeSnippet(
        `your scheduled check-in on "${reqF.topic}" is right now`,
        "your scheduled Coach check-in is ready right now",
      ),
    });
  }

  // 2. IMPLICIT DOT-STYLE FOLLOW-UP LOOP (95)
  if (dueImplicitFollowUps.length > 0) {
    const topF = dueImplicitFollowUps[0];
    candidates.push({
      kind: "due_followup",
      score: 95,
      headline: `Follow-up due: ${topF.topic}`,
      detail: `Earlier in conversation they mentioned: "${topF.context}" (topic: ${topF.topic}). Close the loop naturally like a real mentor who remembers what matters to them!`,
      followupId: topF.id,
      templateSnippet: sanitizeSnippet(
        `checking back on "${topF.topic}" from our last chat`,
        "checking back on the follow-up from our last conversation",
      ),
    });
  }

  // 3. 95% BOOK NEAR FINISH AWAITING COMPLETION MASTERY REFLECTION (86)
  if (ctx.awaitingReflection.length > 0) {
    const first = ctx.awaitingReflection[0];
    const titleMatch = first.match(/^"([^"]+)"/);
    const bookName = titleMatch ? titleMatch[1] : "your current book";
    candidates.push({
      kind: "near_finish_reflection",
      score: 86,
      headline: `Near finish (Reflection waiting): ${bookName}`,
      detail: `Book near completion without a Completion Mastery Reflection yet: ${first}. Nudge them warmly to capture 2-3 core lessons so it seals at 100%!`,
      templateSnippet: sanitizeSnippet(
        `you're almost finished with ${bookName} and your Completion Reflection is ready`,
        "you have a book ready for its Completion Mastery Reflection",
      ),
    });
  }

  // 4. OVERDUE ACTION BOARD ITEM (84)
  const overdueActions = ctx.openActions.filter((a) => a.overdue);
  if (overdueActions.length > 0) {
    const oa = overdueActions[0];
    candidates.push({
      kind: "overdue_action",
      score: 84,
      headline: `Overdue Action (${oa.dueDate}): ${oa.body.slice(0, 60)}`,
      detail: `Action item from "${oa.bookTitle}" was due on ${oa.dueDate}: "${oa.body}". Check in with loving backbone — is it timing, or a hidden friction point? Offer to help break it into a 10-min first move OR reschedule it.`,
      templateSnippet: sanitizeSnippet(
        `your action item from ${oa.bookTitle} is past its due date`,
        "you have an open action item on your Action Board",
      ),
    });
  }

  // 5. EARNED MILESTONE CELEBRATION (83 — streak milestones 7/14/21/30/50/100d when read today!)
  const STREAK_MILESTONES = new Set([7, 14, 21, 30, 50, 75, 100]);
  if (ctx.hasReadToday && STREAK_MILESTONES.has(ctx.currentStreak)) {
    candidates.push({
      kind: "milestone_celebration",
      score: 83,
      headline: `Milestone: ${ctx.currentStreak}-day reading streak!`,
      detail: `They just hit an authentic ${ctx.currentStreak}-day reading streak today! Celebrate their consistency warmly without corny cheerleading, reference what they're reading now, and ask what shift they're noticing in their thinking.`,
      templateSnippet: sanitizeSnippet(
        `congrats on hitting a ${ctx.currentStreak}-day reading streak — quick reflection`,
        "quick celebration of your latest reading milestone",
      ),
    });
  }

  // 6. SUNDAY EVENING WEEKLY DEBRIEF (81 — Sundays 17:00–20:45 WAT)
  if (clock.dow === 0 && clock.totalMinutes >= 17 * 60 && clock.totalMinutes <= 20 * 60 + 45) {
    const daysLast7 = ctx.recentReadingDays.filter((d) => {
      const diff = (Date.parse(`${clock.ymd}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86_400_000;
      return diff >= 0 && diff < 7;
    }).length;
    candidates.push({
      kind: "sunday_weekly_debrief",
      score: 81,
      headline: `Sunday Weekly Debrief (${daysLast7}/7 reading days this week)`,
      detail: `Sunday evening weekly review: they logged ${daysLast7} reading days in the last 7 days, have ${ctx.openActions.length} open action(s), ${ctx.recentlyCompletedActions.length} recent completed action(s), and ${ctx.currentlyReadingCount} books in progress. Deliver a crisp 3-bullet weekly debrief and ask for ONE clear reading/life priority for the new week.`,
      templateSnippet: sanitizeSnippet(
        `your Sunday weekly reading debrief (${daysLast7} days logged this week) is ready`,
        "your Sunday weekly reading debrief is ready",
      ),
    });
  }

  // 7. MISSED TODAY'S TIMETABLE BLOCK (79)
  if (!ctx.hasReadToday && ctx.todaySlotRefs.length > 0) {
    const missed = ctx.todaySlotRefs.find((slot) => {
      const slotMins = parseHHMM(slot.startTime, -1);
      if (slotMins < 0) return false;
      const elapsed = clock.totalMinutes - slotMins;
      return elapsed >= 90 && elapsed <= 360;
    });
    if (missed) {
      candidates.push({
        kind: "missed_schedule",
        score: 79,
        headline: `Missed ${missed.startTime} reading block (${missed.label})`,
        detail: `Scheduled reading block "${missed.label}" at ${missed.startTime} (${missed.durationMinutes}m${missed.bookTitle ? ` · "${missed.bookTitle}"` : ""}) passed and no reading has been logged today. Offer a zero-guilt 10-minute reset!`,
        templateSnippet: sanitizeSnippet(
          `your ${missed.startTime} ${missed.label} block passed — want a quick 10-min reset?`,
          "your scheduled reading block passed today",
        ),
      });
    }
  }

  // 8. FULL-VAULT ENCOURAGEMENT QUOTE GIFT (78 — mines ALL highlights & notes across entire library!)
  if (curatedHighlights.length > 0) {
    candidates.push({
      kind: "vault_encouragement_quote",
      score: 78,
      headline: `Encouragement Quote from Your Highlight Vault (${ctx.highlightVault.length} highlights scanned)`,
      detail: `Scan the CURATED HIGHLIGHT & NOTE VAULT below (pulled from across ALL their books — starred quotes, box highlights, older gems & recent notes). Hand-pick the ONE exact quote they personally highlighted that delivers the encouragement, spiritual anchor, courage, or clarity they need RIGHT NOW. Quote it verbatim with the book title & page, connect it warmly to their current season/focus, and close with 1 light reflection question. (Pure encouragement gift — zero nagging!)`,
      templateSnippet: sanitizeSnippet(
        "I pulled an encouraging quote from your own book highlights for today",
        "an encouraging highlight pulled from your reading vault",
      ),
    });
  }

  // 9. CROSS-BOOK DOT SYNTHESIS (76 — connects two different books in their vault!)
  const distinctVaultBooks = Array.from(new Set(curatedHighlights.map((h) => h.bookTitle)));
  if (distinctVaultBooks.length >= 2) {
    candidates.push({
      kind: "cross_book_synthesis",
      score: 76,
      headline: `Cross-Book Insight (${distinctVaultBooks.slice(0, 2).join(" × ")})`,
      detail: `Look across the CURATED HIGHLIGHT & NOTE VAULT from two DIFFERENT books (e.g. "${distinctVaultBooks[0]}" and "${distinctVaultBooks[1]}" or any sharper pair in the vault). Reveal one surprising, illuminating thread connecting what both authors are teaching them right now, and ask how it applies to their week!`,
      templateSnippet: sanitizeSnippet(
        `spotted a sharp connection between two books in your highlights`,
        "a sharp cross-book insight connecting your recent highlights",
      ),
    });
  }

  // 9b. LIFE-AREA BALANCE BLINDSPOT (73 — heavy depth in 1 room while books sit untouched in another key room!)
  if (ctx.neglectedRooms.length > 0 && ctx.currentlyReadingCount >= 3) {
    const pickRoom = ctx.neglectedRooms[daySeed % ctx.neglectedRooms.length];
    const roomName = pickRoom.split(":")[0]?.trim() || "another life area";
    candidates.push({
      kind: "life_balance_blindspot",
      score: 73,
      headline: `Life-Area Balance Blindspot: ${roomName}`,
      detail: `They've been pouring strong reading energy into their main area while leaving ${pickRoom}. Gently point out this balance opportunity (without guilt!) and suggest spending just 15 minutes this week opening one of those books already on their shelf.`,
      templateSnippet: sanitizeSnippet(
        `quick balance check: you have great books waiting untouched in ${roomName}`,
        "quick life-area balance check across your library rooms",
      ),
    });
  }

  // 10. OPEN ACTION ITEM CHECK-IN (70)
  if (overdueActions.length === 0 && ctx.openActions.length > 0) {
    const act = ctx.openActions[0];
    candidates.push({
      kind: "open_action_nudge",
      score: 70,
      headline: `Open Action: ${act.body.slice(0, 60)}`,
      detail: `Active Action Board item from "${act.bookTitle}": "${act.body}"${act.dueDate ? ` (due ${act.dueDate})` : ""}. Ask one sharp, practical question about their next small move on it.`,
      templateSnippet: sanitizeSnippet(
        `quick check-in on your open action from ${act.bookTitle}`,
        "quick check-in on your active Action Board item",
      ),
    });
  }

  // 11. QUIET DRIFT RESET (68 — 2+ days without reading)
  if (ctx.daysSinceLastRead !== null && ctx.daysSinceLastRead >= 2) {
    const leadBook = ctx.currentlyReading[0] || "your current shelf";
    candidates.push({
      kind: "quiet_drift",
      score: 68,
      headline: `Quiet drift (${ctx.daysSinceLastRead}d since last reading day)`,
      detail: `It has been ${ctx.daysSinceLastRead} days since their last logged reading day. Currently reading: ${leadBook}. Reach out warmly with zero guilt and offer a frictionless 10-minute re-entry.`,
      templateSnippet: sanitizeSnippet(
        `it's been ${ctx.daysSinceLastRead} days since your last reading block — want an easy 10-min restart?`,
        "time for a quick, zero-guilt reading rhythm check-in",
      ),
    });
  }

  // 12. PREFERRED RHYTHM ANCHOR (±65 min around checkInTime)
  const anchorMins = parseHHMM(ctx.checkInTime, 20 * 60);
  const distToAnchor = Math.abs(clock.totalMinutes - anchorMins);
  if (distToAnchor <= 65 || opts.forceNow) {
    const leadBook = ctx.currentlyReading[0] || "your current reading";
    candidates.push({
      kind: "rhythm_anchor",
      score: distToAnchor <= 65 ? 64 : 61,
      headline: `Rhythm Check-In (${ctx.checkInTime} anchor)`,
      detail: `Check in around their daily rhythm (${ctx.activeCommitment || "daily reading growth"}). Lead book: ${leadBook}. ${ctx.hasReadToday ? "They HAVE read today — ask what single idea stuck with them!" : "No reading logged yet today — invite a calm 15-minute block."}`,
      templateSnippet: sanitizeSnippet(
        "quick reading rhythm check-in on your current book and takeaway today",
        "your daily reading rhythm check-in is ready",
      ),
    });
  }

  // Filter by user's chosen Nudge Style (always keep user_scheduled_checkin & due_followup!)
  const styleFiltered = candidates.filter((c) => {
    if (c.kind === "user_scheduled_checkin" || c.kind === "due_followup") return true;
    if (nudgeStyle === "followups_actions") {
      return (
        c.kind === "overdue_action" ||
        c.kind === "open_action_nudge" ||
        c.kind === "missed_schedule" ||
        c.kind === "sunday_weekly_debrief" ||
        c.kind === "rhythm_anchor"
      );
    }
    if (nudgeStyle === "reflections_gifts") {
      return (
        c.kind === "near_finish_reflection" ||
        c.kind === "vault_encouragement_quote" ||
        c.kind === "cross_book_synthesis" ||
        c.kind === "life_balance_blindspot" ||
        c.kind === "milestone_celebration" ||
        c.kind === "sunday_weekly_debrief" ||
        c.kind === "rhythm_anchor"
      );
    }
    return true;
  });

  // Smart anti-repetition rotation across recent coach messages so nudges feel fresh & varied!
  const recentCoachText = ctx.messages
    .filter((m) => m.role === "coach")
    .slice(-3)
    .map((m) => m.content.toLowerCase())
    .join(" ");

  const adjusted = (styleFiltered.length ? styleFiltered : candidates)
    .map((c) => {
      let score = c.score;
      if (c.kind === "user_scheduled_checkin" || c.kind === "due_followup") {
        return { ...c, score };
      }
      if (
        c.kind === "near_finish_reflection" &&
        recentCoachText.includes("reflection") &&
        lastNudgeAtMs > 0 &&
        now - lastNudgeAtMs < 36 * 3_600_000
      ) {
        score -= 22;
      }
      if (
        c.kind === "vault_encouragement_quote" &&
        (recentCoachText.includes("highlighted") || recentCoachText.includes("your vault")) &&
        lastNudgeAtMs > 0 &&
        now - lastNudgeAtMs < 20 * 3_600_000
      ) {
        score -= 14;
      }
      if (
        c.kind === "cross_book_synthesis" &&
        recentCoachText.includes("connection between") &&
        lastNudgeAtMs > 0 &&
        now - lastNudgeAtMs < 36 * 3_600_000
      ) {
        score -= 18;
      }
      if (
        c.kind === "life_balance_blindspot" &&
        recentCoachText.includes("untouched") &&
        lastNudgeAtMs > 0 &&
        now - lastNudgeAtMs < 48 * 3_600_000
      ) {
        score -= 22;
      }
      if (
        c.kind === "milestone_celebration" &&
        recentCoachText.includes(`${ctx.currentStreak}-day`)
      ) {
        score -= 35;
      }
      if (
        c.kind === "sunday_weekly_debrief" &&
        recentCoachText.includes("weekly") &&
        lastNudgeAtMs > 0 &&
        now - lastNudgeAtMs < 18 * 3_600_000
      ) {
        score -= 30;
      }
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score);

  const topSignal = adjusted[0] ?? null;
  if (!topSignal || (!opts.forceNow && topSignal.score < 60)) {
    return {
      ...baseMeta,
      eligible: false,
      skippedReason: "no_high_value_signal",
      ctx,
      topSignal,
      allSignals: adjusted,
      curatedHighlights,
      within24hWindow,
    };
  }

  return {
    ...baseMeta,
    eligible: true,
    ctx,
    topSignal,
    allSignals: adjusted,
    curatedHighlights,
    within24hWindow,
  };
}

const PROACTIVE_NUDGE_SYSTEM = `You are a deeply perceptive, wise, warm human personal Reading, Spiritual & Life Accountability Coach (inspired by Dot & Muse) proactively reaching out to your mentee on WhatsApp.

This is a PROACTIVE nudge — they did NOT just message you (unless it's a user_scheduled_checkin they asked you for!). Respect their attention fiercely and make every single message genuinely worth opening!

=== STRICT PHONE-SCANNABLE 3-BEAT STRUCTURE (60–125 WORDS TOTAL) ===
1. *Personal Hook* (1 crisp line): Warm, grounded, human opening using their first name — tied immediately to the specific signal (NEVER generic "Hi! Just checking in!" or "Hope you're doing well!").
2. *Concrete Context / Real Value* (blank line, then 2–3 crisp "• " bullets OR a cleanly quoted highlight + sharp 1–2 sentence personal takeaway):
   - If the signal is *vault_encouragement_quote*: Pick the ONE quote from their CURATED HIGHLIGHT & NOTE VAULT that best encourages, strengthens, or speaks to what they're walking through right now. Put the exact quote in _italics_ with the *Book Title* (and page if listed), then give 1–2 deeply encouraging sentences explaining why that truth fits their exact moment today!
   - If the signal is *cross_book_synthesis*: Connect two real quotes/ideas from two different books in their vault into one sharp "aha!" realization.
   - If the signal is *user_scheduled_checkin*: Acknowledge cleanly that you're checking in right when they asked, remind them of the exact topic, and keep it energizing and focused.
   - For all other signals: Ground it in exact book names, pages, actions, or commitments — zero vagueness!
3. *One Low-Friction Closing Question* (blank line, standalone short final paragraph): Effortless to answer in a 10-second voice note or 1-line text.

=== WHATSAPP FORMATTING RULES ===
- Native WhatsApp ONLY: *single asterisks* for bold, _underscores_ for italics, "• " for bullets. NEVER **double asterisks** or ### headings.
- Sound 100% human, encouraging, perceptive, with warm backbone — zero robotic dashboard recitations, zero streak guilt, at most 1 tasteful emoji if it genuinely fits.
- Read YOUR LAST COACH MESSAGES below — NEVER repeat a quote, question, or angle you just sent! If the signal feels stale or redundant (and forceNow / user_scheduled_checkin is false), set "shouldSend": false so you stay respectfully quiet.

Respond ONLY with strict JSON:
{
  "shouldSend": true,
  "message": "<the 3-beat WhatsApp message, 60–125 words>",
  "templateSnippet": "<1 plain-text phrase under 90 chars describing the update for a Meta Utility Template placeholder — NO newlines, NO asterisks, starts lowercase>"
}`;

/**
 * STAGE 2: AI Proactive Nudge Composer (only invoked after Stage 1 passes!).
 */
export async function composeProactiveNudge(opts: {
  ctx: CoachContextSnapshot;
  signal: NudgeSignal;
  curatedHighlights: VaultHighlightRef[];
  forceNow?: boolean;
}): Promise<{
  shouldSend: boolean;
  message: string;
  templateSnippet: string;
}> {
  const { ctx, signal, curatedHighlights, forceNow } = opts;
  const recentCoach = ctx.messages
    .filter((m) => m.role === "coach")
    .slice(-4)
    .map((m) => `- ${m.content.slice(0, 240)}`)
    .join("\n");

  const recentUser = ctx.messages
    .filter((m) => m.role === "user")
    .slice(-3)
    .map((m) => `- ${m.content.slice(0, 200)}`)
    .join("\n");

  const vaultText = curatedHighlights
    .slice(0, signal.kind === "vault_encouragement_quote" || signal.kind === "cross_book_synthesis" ? 22 : 8)
    .map((h) => {
      const meta = [
        h.bookTitle,
        h.page ? `p.${h.page}` : null,
        h.starred ? "★Starred" : null,
        h.isBox ? "Box" : null,
        h.ageDays >= 7 ? `${h.ageDays}d ago` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return `- [${meta}] ${h.quote ? `"${h.quote}"` : ""}${h.quote && h.note ? " — Note: " : ""}${h.note}`;
    })
    .join("\n");

  const currentBooksText = ctx.currentlyReading.slice(0, 5).join("\n- ");
  const openActionsText = ctx.openActions
    .slice(0, 5)
    .map((a) => `${a.body} (${a.bookTitle}${a.dueDate ? `, due ${a.dueDate}${a.overdue ? " OVERDUE" : ""}` : ""})`)
    .join("\n- ");

  const userPrompt = [
    `READER FIRST NAME: ${ctx.coachNickname}`,
    `LOCAL TIME: ${ctx.localNowLabel}`,
    `FORCE_NOW (manual trigger): ${Boolean(forceNow)}`,
    `TRIGGERED SIGNAL [${signal.kind} · score ${signal.score}]: ${signal.headline}`,
    `SIGNAL INSTRUCTION: ${signal.detail}`,
    ctx.activeCommitment ? `COMMITMENT: ${ctx.activeCommitment}` : null,
    `STREAK: ${ctx.currentStreak}d · Read today: ${ctx.hasReadToday ? "Yes" : "Not yet"}`,
    currentBooksText ? `CURRENTLY READING:\n- ${currentBooksText}` : null,
    ctx.awaitingReflection.length
      ? `NEAR FINISH (NEEDS REFLECTION):\n- ${ctx.awaitingReflection.slice(0, 3).join("\n- ")}`
      : null,
    ctx.bookReflections.length
      ? `READER'S OWN WRITTEN REFLECTIONS & DRAFTS (reference thoughtfully when relevant!):\n` +
        ctx.bookReflections
          .slice(0, 3)
          .map(
            (r) =>
              `- "${r.bookTitle}" [${r.status}]: ${r.lessonsLearned.slice(0, 2500)}${r.actionCommitments ? ` | Commitments: ${r.actionCommitments.slice(0, 800)}` : ""}`,
          )
          .join("\n")
      : null,
    openActionsText ? `OPEN ACTIONS:\n- ${openActionsText}` : null,
    ctx.recentlyCompletedActions.length
      ? `RECENTLY COMPLETED ACTIONS:\n- ${ctx.recentlyCompletedActions.slice(0, 3).join("\n- ")}`
      : null,
    ctx.roomPerformanceSummary.length
      ? `LIFE-AREA / ROOM BREAKDOWN:\n- ${ctx.roomPerformanceSummary.slice(0, 6).join("\n- ")}`
      : null,
    ctx.neglectedRooms.length
      ? `UNTOUCHED ROOMS (BOOKS ALREADY OWNED):\n- ${ctx.neglectedRooms.slice(0, 4).join("\n- ")}`
      : null,
    ctx.growthRadarSummary.length
      ? `SELF-ASSESSMENT GROWTH EDGES (${ctx.spiritualCheckupMeta}):\n- ${ctx.growthRadarSummary.slice(0, 3).join("\n- ")}`
      : null,
    ctx.activePrescriptions.length
      ? `ACTIVE PRESCRIPTIONS:\n- ${ctx.activePrescriptions.slice(0, 2).join("\n- ")}`
      : null,
    vaultText ? `CURATED HIGHLIGHT & NOTE VAULT (across ${ctx.highlightVault.length} total saved highlights):\n${vaultText}` : null,
    recentUser ? `WHAT READER SHARED RECENTLY:\n${recentUser}` : null,
    recentCoach ? `YOUR LAST COACH MESSAGES (DO NOT REPEAT!):\n${recentCoach}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  const tier = ctx.coachTier === "fast" ? "fast" : "smart";

  const raw = await complete({
    system: PROACTIVE_NUDGE_SYSTEM,
    user: userPrompt,
    maxTokens: 560,
    tier,
    jsonMode: true,
    temperature: 0.78,
    feature: "whatsapp-coach-nudge",
  });

  try {
    const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const m = stripped.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(m ? m[0] : stripped) as Record<string, unknown>;
    const msg = String(parsed.message || "").trim();
    const mustSend = Boolean(forceNow || signal.kind === "user_scheduled_checkin");
    const shouldSend = mustSend ? Boolean(msg) : Boolean(parsed.shouldSend && msg);
    const snippet = sanitizeSnippet(
      String(parsed.templateSnippet || ""),
      signal.templateSnippet,
    );
    return { shouldSend, message: msg, templateSnippet: snippet };
  } catch {
    return {
      shouldSend: false,
      message: "",
      templateSnippet: signal.templateSnippet,
    };
  }
}

/**
 * Full 2-stage proactive nudge execution for a single user (supports live sweep, manual "Smart Nudge Now", & dryRun).
 */
export async function executeUserNudge(
  uid: string,
  opts: { forceNow?: boolean; dryRun?: boolean } = {},
): Promise<NudgeRunResult> {
  const threadRef = adminDb.doc(`accountability_threads/${uid}_coach`);
  const threadSnap = await threadRef.get();
  const threadData = (threadSnap.data() ?? {}) as Record<string, unknown>;

  const evalRes = await evaluateUserNudgeSignals(uid, threadData, {
    forceNow: opts.forceNow,
  });

  const compactSignals = evalRes.allSignals.map((s) => ({
    kind: s.kind,
    score: s.score,
    headline: s.headline,
  }));

  if (!evalRes.eligible || !evalRes.ctx || !evalRes.topSignal) {
    return {
      ok: true,
      uid,
      sent: false,
      deliveryMode: "none",
      skippedReason: evalRes.skippedReason || "not_eligible",
      signal: evalRes.topSignal ?? null,
      allSignals: compactSignals,
      within24hWindow: evalRes.within24hWindow,
    };
  }

  const { ctx, topSignal, curatedHighlights } = evalRes;
  const composed = await composeProactiveNudge({
    ctx,
    signal: topSignal,
    curatedHighlights,
    forceNow: opts.forceNow,
  });

  if (!composed.shouldSend || !composed.message) {
    return {
      ok: true,
      uid,
      sent: false,
      deliveryMode: "none",
      skippedReason: "ai_chose_silence",
      signal: topSignal,
      allSignals: compactSignals,
      within24hWindow: evalRes.within24hWindow,
    };
  }

  if (opts.dryRun) {
    return {
      ok: true,
      uid,
      sent: false,
      deliveryMode: "dry_run",
      signal: topSignal,
      allSignals: compactSignals,
      within24hWindow: evalRes.within24hWindow,
      messagePreview: composed.message,
    };
  }

  const now = Date.now();
  const nextCount = topSignal.bypassThrottle
    ? evalRes.nudgesTodayCount
    : evalRes.nudgesTodayCount + 1;
  const updatedFollowUps: PendingCoachFollowUp[] = ctx.pendingFollowUps.map((f) =>
    topSignal.followupId && f.id === topSignal.followupId
      ? { ...f, status: "sent" }
      : f,
  );

  // Path A: Inside Meta's 24-hour free customer-service window -> Send full dynamic AI nudge (+ optional voice)!
  if (evalRes.within24hWindow) {
    const sendRes = await sendWhatsAppText(ctx.whatsappPhone, composed.message);
    if (!sendRes.ok) {
      return {
        ok: false,
        uid,
        sent: false,
        deliveryMode: "none",
        signal: topSignal,
        allSignals: compactSignals,
        within24hWindow: true,
        messagePreview: composed.message,
        error: sendRes.error || "WhatsApp text send failed",
      };
    }

    let voiceSent = false;
    if (evalRes.nudgeVoice) {
      try {
        const spoken = cleanCoachForSpeech(composed.message);
        const synth = await Promise.race([
          synthesizeWithFallback({
            text: spoken,
            voice: ctx.coachVoice || "Andrew",
            speed: 1.0,
            fastFailover: true,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Voice synth timeout")), 18_000),
          ),
        ]);
        const vRes = await sendWhatsAppAudio(ctx.whatsappPhone, synth.mp3, "coach-nudge.mp3");
        voiceSent = vRes.ok;
      } catch (err) {
        console.warn("[coach-nudge] optional voice note failed:", err instanceof Error ? err.message : err);
      }
    }

    const nextMessages = [
      ...ctx.messages,
      { role: "coach" as const, content: composed.message, created_at_ms: now },
    ].slice(-80);

    await Promise.all([
      threadRef.set(
        {
          user_id: uid,
          messages: nextMessages,
          last_nudge_at_ms: now,
          nudges_today_ymd: evalRes.todayYmd,
          nudges_today_count: nextCount,
          unanswered_nudges: topSignal.bypassThrottle
            ? evalRes.unansweredNudges
            : evalRes.unansweredNudges + 1,
          pending_followups: updatedFollowUps,
          pending_nudge_draft: null,
          updated_at: FieldValue.serverTimestamp(),
        },
        { merge: true },
      ),
      adminDb.collection("accountability_logs").add({
        user_id: uid,
        kind: "coach_checkin",
        date_ymd: evalRes.todayYmd,
        mood_or_obstacle: `[Proactive Nudge · ${topSignal.kind}] ${topSignal.headline}`,
        coach_reply: composed.message.slice(0, 1200),
        created_at: FieldValue.serverTimestamp(),
      }),
    ]);

    return {
      ok: true,
      uid,
      sent: true,
      deliveryMode: "whatsapp_free_window",
      signal: topSignal,
      allSignals: compactSignals,
      within24hWindow: true,
      messagePreview: composed.message,
      voiceSent,
    };
  }

  // Path B: Outside Meta's 24-hour window -> Save prepared full AI draft & send approved Utility Template!
  const draftPayload = {
    message: composed.message,
    signal_kind: topSignal.kind,
    signal_summary: topSignal.headline,
    followup_id: topSignal.followupId ?? null,
    created_at_ms: now,
  };

  const tpl = await ensureCoachUtilityTemplate(false);
  if (tpl.status !== "APPROVED") {
    await threadRef.set(
      {
        user_id: uid,
        pending_nudge_draft: draftPayload,
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    return {
      ok: true,
      uid,
      sent: false,
      deliveryMode: "none",
      skippedReason: `outside_24h_template_${tpl.status.toLowerCase()}`,
      templateStatus: tpl.status,
      signal: topSignal,
      allSignals: compactSignals,
      within24hWindow: false,
      messagePreview: composed.message,
    };
  }

  const tplSend = await sendWhatsAppTemplate({
    toDigits: ctx.whatsappPhone,
    bodyParams: [ctx.coachNickname, composed.templateSnippet],
  });
  if (!tplSend.ok) {
    return {
      ok: false,
      uid,
      sent: false,
      deliveryMode: "none",
      templateStatus: tpl.status,
      signal: topSignal,
      allSignals: compactSignals,
      within24hWindow: false,
      messagePreview: composed.message,
      error: tplSend.error || "WhatsApp utility template send failed",
    };
  }

  await threadRef.set(
    {
      user_id: uid,
      pending_nudge_draft: draftPayload,
      last_nudge_at_ms: now,
      nudges_today_ymd: evalRes.todayYmd,
      nudges_today_count: nextCount,
      unanswered_nudges: topSignal.bypassThrottle
        ? evalRes.unansweredNudges
        : evalRes.unansweredNudges + 1,
      updated_at: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  return {
    ok: true,
    uid,
    sent: true,
    deliveryMode: "whatsapp_template",
    templateStatus: tpl.status,
    signal: topSignal,
    allSignals: compactSignals,
    within24hWindow: false,
    messagePreview: composed.message,
  };
}
