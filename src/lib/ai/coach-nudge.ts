import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { complete } from "@/lib/ai/provider";
import {
  cleanCoachForSpeech,
  loadFullCoachContext,
  type CoachContextSnapshot,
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
  | "due_followup"
  | "near_finish_reflection"
  | "overdue_action"
  | "missed_schedule"
  | "highlight_gift"
  | "open_action_nudge"
  | "quiet_drift"
  | "rhythm_anchor";

export interface NudgeSignal {
  kind: NudgeSignalKind;
  score: number;
  headline: string;
  detail: string;
  followupId?: string | null;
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

/** Local clock in Africa/Lagos (WAT) for quiet hours & timetable comparisons. */
export function lagosClockParts(now = new Date()): {
  ymd: string;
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
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const ymd = `${get("year")}-${get("month")}-${get("day")}`;
    const rawHour = Number(get("hour") || 0);
    const hour24 = rawHour === 24 ? 0 : rawHour;
    const minute = Number(get("minute") || 0);
    return {
      ymd,
      hour24,
      minute,
      totalMinutes: hour24 * 60 + minute,
      label: `${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")} WAT`,
    };
  } catch {
    const h = (now.getUTCHours() + 1) % 24;
    const m = now.getUTCMinutes();
    return {
      ymd: now.toISOString().slice(0, 10),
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
    // Overnight window, e.g. 22:30 -> 06:30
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
  return clean.length > 98 ? clean.slice(0, 95).replace(/\s+\S*$/, "") + "..." : clean;
}

/**
 * STAGE 1: Zero-Token Deterministic Signal Scanner.
 * Scores live library, Action Board, follow-up memory, highlights & rhythm signals.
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
  };

  if (!opts.forceNow) {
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
  }

  // Load 100% live user context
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

  // Determine exact Meta 24-hour free window state (also inspects recent 📱/🎤/🖼️ WhatsApp msgs!)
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

  // Check if any Dot-style pending follow-up is due right now
  const dueFollowUps = ctx.pendingFollowUps
    .filter((f) => f.status === "pending" && f.due_at_ms <= now)
    .sort((a, b) => a.due_at_ms - b.due_at_ms);

  // Cooldown spacing check (relaxed to 2h only if a due_followup is waiting!)
  if (!opts.forceNow) {
    const lastMsgMs = ctx.messages.length
      ? ctx.messages[ctx.messages.length - 1].created_at_ms
      : 0;
    const lastTouchMs = Math.max(lastNudgeAtMs, lastWaUserMsgMs, lastMsgMs);
    const minGapHours =
      dueFollowUps.length > 0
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

  // Build candidate signals across all categories
  const candidates: NudgeSignal[] = [];

  // 1. Implicit Follow-Up Loop (Dot's signature feature)
  if (dueFollowUps.length > 0) {
    const topF = dueFollowUps[0];
    candidates.push({
      kind: "due_followup",
      score: 95,
      headline: `Follow-up due: ${topF.topic}`,
      detail: `Earlier they mentioned: "${topF.context}" (topic: ${topF.topic}). Follow up warmly and naturally on how it went!`,
      followupId: topF.id,
      templateSnippet: sanitizeSnippet(
        `checking back on "${topF.topic}" from our last chat`,
        "checking back on the follow-up from our last conversation",
      ),
    });
  }

  // 2. Book Near Finish Awaiting Completion Mastery Reflection (88%–95%)
  if (ctx.awaitingReflection.length > 0) {
    const first = ctx.awaitingReflection[0];
    const titleMatch = first.match(/^"([^"]+)"/);
    const bookName = titleMatch ? titleMatch[1] : "your current book";
    candidates.push({
      kind: "near_finish_reflection",
      score: 86,
      headline: `Near finish (Reflection waiting): ${bookName}`,
      detail: `Book near completion without a Mastery Reflection yet: ${first}. Help them capture 2-3 core lessons so they seal it at 100%!`,
      templateSnippet: sanitizeSnippet(
        `you're almost finished with ${bookName} and your Completion Reflection is ready`,
        "you have a book ready for its Completion Mastery Reflection",
      ),
    });
  }

  // 3. Overdue Action Board Item
  const overdueActions = ctx.openActions.filter((a) => a.overdue);
  if (overdueActions.length > 0) {
    const oa = overdueActions[0];
    candidates.push({
      kind: "overdue_action",
      score: 84,
      headline: `Overdue Action (${oa.dueDate}): ${oa.body.slice(0, 60)}`,
      detail: `Action item from "${oa.bookTitle}" was due on ${oa.dueDate}: "${oa.body}". Check in with loving backbone — is it a timing issue or a hidden friction point?`,
      templateSnippet: sanitizeSnippet(
        `your action item from ${oa.bookTitle} is past its due date`,
        "you have an open action item on your Action Board",
      ),
    });
  }

  // 4. Missed Today's Timetable Block (>90m past start, <=6h past start, hasn't read today)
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
        score: 78,
        headline: `Missed ${missed.startTime} reading block (${missed.label})`,
        detail: `Scheduled reading block "${missed.label}" at ${missed.startTime} (${missed.durationMinutes}m${missed.bookTitle ? ` · "${missed.bookTitle}"` : ""}) passed and no reading has been logged today. Offer a zero-guilt 10-minute reset!`,
        templateSnippet: sanitizeSnippet(
          `your ${missed.startTime} ${missed.label} block passed — want a quick 10-min reset?`,
          "your scheduled reading block passed today",
        ),
      });
    }
  }

  // 5. Thoughtful Highlight "Gift" (Dot's Gift Paradigm — resurface a highlight connected to their Growth Radar / current week)
  if (ctx.recentHighlights.length > 0) {
    // Rotate through top 5 highlights by day-of-year so it doesn't always pick index 0
    const daySeed = Number(clock.ymd.replace(/-/g, "")) % Math.min(5, ctx.recentHighlights.length);
    const chosen = ctx.recentHighlights[daySeed] || ctx.recentHighlights[0];
    const radarHint = ctx.growthRadarSummary[0]
      ? ` Connect it gently to their current growth focus: ${ctx.growthRadarSummary[0]}.`
      : "";
    candidates.push({
      kind: "highlight_gift",
      score: 74,
      headline: `Highlight Gift from recent reading`,
      detail: `Resurface this exact saved highlight as a thoughtful midday/evening gift (NOT a nag): ${chosen}.${radarHint}`,
      templateSnippet: sanitizeSnippet(
        "I pulled a sharp highlight from your recent reading to reflect on today",
        "a quick highlight reflection from your recent reading",
      ),
    });
  }

  // 6. Open Action Item Check-in (non-overdue)
  if (overdueActions.length === 0 && ctx.openActions.length > 0) {
    const act = ctx.openActions[0];
    candidates.push({
      kind: "open_action_nudge",
      score: 69,
      headline: `Open Action: ${act.body.slice(0, 60)}`,
      detail: `Active Action Board item from "${act.bookTitle}": "${act.body}"${act.dueDate ? ` (due ${act.dueDate})` : ""}. Ask one sharp, practical question about their next small step on it.`,
      templateSnippet: sanitizeSnippet(
        `quick check-in on your open action from ${act.bookTitle}`,
        "quick check-in on your active Action Board item",
      ),
    });
  }

  // 7. Quiet Drift Reset (2+ days since last reading day)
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

  // 8. Preferred Rhythm Anchor (±65 min around checkInTime) or active-reading evening check-in
  const anchorMins = parseHHMM(ctx.checkInTime, 20 * 60);
  const distToAnchor = Math.abs(clock.totalMinutes - anchorMins);
  if (distToAnchor <= 65 || opts.forceNow) {
    const leadBook = ctx.currentlyReading[0] || "your current reading";
    candidates.push({
      kind: "rhythm_anchor",
      score: distToAnchor <= 65 ? 64 : 61,
      headline: `Rhythm Check-In (${ctx.checkInTime} anchor)`,
      detail: `Check in around their daily rhythm (${ctx.activeCommitment || "daily reading growth"}). Current lead book: ${leadBook}. ${ctx.hasReadToday ? "They HAVE read today — ask what single idea stuck with them!" : "No reading logged yet today — invite a calm 15-minute block before bed."}`,
      templateSnippet: sanitizeSnippet(
        "quick reading rhythm check-in on your current book and takeaway today",
        "your daily reading rhythm check-in is ready",
      ),
    });
  }

  // Filter by user's chosen Nudge Style
  const styleFiltered = candidates.filter((c) => {
    if (nudgeStyle === "followups_actions") {
      return (
        c.kind === "due_followup" ||
        c.kind === "overdue_action" ||
        c.kind === "open_action_nudge" ||
        c.kind === "missed_schedule" ||
        c.kind === "rhythm_anchor"
      );
    }
    if (nudgeStyle === "reflections_gifts") {
      return (
        c.kind === "due_followup" ||
        c.kind === "near_finish_reflection" ||
        c.kind === "highlight_gift" ||
        c.kind === "rhythm_anchor"
      );
    }
    return true;
  });

  // Anti-repetition: avoid sending the same signal angle twice in 24h (except due follow-ups)
  const lastCoachMsg = [...ctx.messages].reverse().find((m) => m.role === "coach");
  const lastCoachTextLow = (lastCoachMsg?.content || "").toLowerCase();
  const adjusted = (styleFiltered.length ? styleFiltered : candidates)
    .map((c) => {
      let score = c.score;
      if (
        c.kind === "near_finish_reflection" &&
        lastCoachTextLow.includes("completion") &&
        lastCoachTextLow.includes("reflection") &&
        lastNudgeAtMs > 0 &&
        now - lastNudgeAtMs < 36 * 3_600_000
      ) {
        score -= 22;
      }
      if (
        c.kind === "highlight_gift" &&
        lastCoachTextLow.includes("highlight") &&
        lastNudgeAtMs > 0 &&
        now - lastNudgeAtMs < 24 * 3_600_000
      ) {
        score -= 16;
      }
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score);

  const topSignal = adjusted[0] ?? null;
  if (!topSignal || (!opts.forceNow && topSignal.score < 60)) {
    return {
      eligible: false,
      skippedReason: "no_high_value_signal",
      ctx,
      topSignal,
      allSignals: adjusted,
      within24hWindow,
      ...baseMeta,
    };
  }

  return {
    eligible: true,
    ctx,
    topSignal,
    allSignals: adjusted,
    within24hWindow,
    ...baseMeta,
  };
}

const PROACTIVE_NUDGE_SYSTEM = `You are a deeply perceptive, warm, human personal Reading & Life Accountability Coach (inspired by Dot & Muse) proactively reaching out to your mentee on WhatsApp.

This is a PROACTIVE nudge — they did NOT just message you. Respect their attention fiercely!

=== STRICT STRUCTURE (PHONE-SCANNABLE 3-BEAT FORMAT, 55–115 WORDS TOTAL) ===
1. *Personal Hook* (1 crisp line): Warm, natural opening using their first name — grounded immediately in the specific signal (NEVER generic "Hi! Just checking in!" or "Hope you're having a great day!").
2. *Concrete Context / Value* (blank line, then 2–3 tight bullets with "• " OR 2 sharp sentences): Quote the exact highlight, book page/%, overdue action, or open commitment cleanly so the message delivers real insight or clarity on its own.
3. *One Low-Friction Question* (blank line, then 1 short standalone closing question): Effortless to answer in a 10-second voice note or 1-line text.

=== WHATSAPP FORMATTING RULES ===
- Use native WhatsApp *single asterisks* for bold and _underscores_ for italics. NEVER use **double asterisks** or ### headers.
- Sound 100% human, steady, encouraging, with gentle backbone — zero robotic dashboard recitations, zero streak guilt, zero emojis overload (at most 1 tasteful emoji if natural).
- Check the RECENT COACH MESSAGES below — NEVER repeat a question or observation you just sent! If the signal feels stale or redundant (and forceNow is false), set "shouldSend": false so you stay respectfully quiet.

Respond ONLY with strict JSON:
{
  "shouldSend": true,
  "message": "<the 3-beat WhatsApp message, 55–115 words>",
  "templateSnippet": "<1 plain-text phrase under 90 chars describing the update for a Meta Utility Template placeholder — NO newlines, NO asterisks, starts lowercase e.g. 'your reflection on The Excellency of Wisdom is ready to seal'>"
}`;

/**
 * STAGE 2: AI Proactive Nudge Composer (only invoked after Stage 1 passes!).
 */
export async function composeProactiveNudge(opts: {
  ctx: CoachContextSnapshot;
  signal: NudgeSignal;
  forceNow?: boolean;
}): Promise<{
  shouldSend: boolean;
  message: string;
  templateSnippet: string;
}> {
  const { ctx, signal, forceNow } = opts;
  const recentCoach = ctx.messages
    .filter((m) => m.role === "coach")
    .slice(-3)
    .map((m) => `- ${m.content.slice(0, 220)}`)
    .join("\n");

  const recentHighlightsText = ctx.recentHighlights.slice(0, 5).join("\n- ");
  const currentBooksText = ctx.currentlyReading.slice(0, 5).join("\n- ");
  const openActionsText = ctx.openActions
    .slice(0, 5)
    .map((a) => `${a.body} (${a.bookTitle}${a.dueDate ? `, due ${a.dueDate}` : ""})`)
    .join("\n- ");

  const userPrompt = [
    `READER FIRST NAME: ${ctx.coachNickname}`,
    `LOCAL TIME: ${ctx.localNowLabel}`,
    `FORCE_NOW (user clicked manual test): ${Boolean(forceNow)}`,
    `TRIGGERED SIGNAL [${signal.kind} · score ${signal.score}]: ${signal.headline}`,
    `SIGNAL CONTEXT: ${signal.detail}`,
    ctx.activeCommitment ? `COMMITMENT: ${ctx.activeCommitment}` : null,
    currentBooksText ? `CURRENTLY READING:\n- ${currentBooksText}` : null,
    ctx.awaitingReflection.length
      ? `NEAR FINISH (NEEDS REFLECTION):\n- ${ctx.awaitingReflection.slice(0, 3).join("\n- ")}`
      : null,
    openActionsText ? `OPEN ACTIONS:\n- ${openActionsText}` : null,
    recentHighlightsText ? `RECENT HIGHLIGHTS:\n- ${recentHighlightsText}` : null,
    ctx.growthRadarSummary.length
      ? `GROWTH RADAR:\n- ${ctx.growthRadarSummary.slice(0, 3).join("\n- ")}`
      : null,
    recentCoach ? `YOUR LAST COACH MESSAGES (DO NOT REPEAT!):\n${recentCoach}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  // Use GPT-6.1 Terra ("smart") for flagship/smart users, Haiku 5.5 ("fast") for fast users — ultra sharp & penny-cost!
  const tier = ctx.coachTier === "fast" ? "fast" : "smart";

  const raw = await complete({
    system: PROACTIVE_NUDGE_SYSTEM,
    user: userPrompt,
    maxTokens: 520,
    tier,
    jsonMode: true,
    temperature: 0.75,
    feature: "whatsapp-coach-nudge",
  });

  try {
    const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const m = stripped.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(m ? m[0] : stripped) as Record<string, unknown>;
    const msg = String(parsed.message || "").trim();
    const shouldSend = forceNow ? Boolean(msg) : Boolean(parsed.shouldSend && msg);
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

  const { ctx, topSignal } = evalRes;
  const composed = await composeProactiveNudge({
    ctx,
    signal: topSignal,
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
  const nextCount = evalRes.nudgesTodayCount + 1;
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
          unanswered_nudges: evalRes.unansweredNudges + 1,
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
    // Save the prepared draft safely so it's ready as soon as template approves or user opens chat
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
      unanswered_nudges: evalRes.unansweredNudges + 1,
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
