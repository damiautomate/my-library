"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  CheckSquare,
  Flame,
  HeartHandshake,
  MessageCircle,
  Plus,
  Send,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/firebase/client";
import { listBooks } from "@/lib/books";
import { watchUserProgress } from "@/lib/progress";
import {
  createNote,
  deleteNote,
  emptyAnchor,
  noteTypeMeta,
  toggleNoteDone,
  updateNote,
  watchAllUserNotes,
} from "@/lib/notes";
import { computeStreaks, localYmd } from "@/lib/passport";
import {
  DAY_LABELS,
  watchReadingSprints,
  watchTimetableSlots,
  whatsappDeepLink,
} from "@/lib/planning";
import {
  logCoachCheckIn,
  saveCoachThread,
  watchAccountabilityLogs,
  watchCoachThread,
} from "@/lib/accountability";
import {
  LIFE_DOMAINS,
  domainLabel,
  type LifeDomain,
} from "@/lib/taxonomy";
import type {
  AccountabilityLog,
  AccountabilityThreadDoc,
  Book,
  CoachMessage,
  Note,
  ReadingProgressDoc,
  ReadingSprint,
  TimetableSlot,
  UserDoc,
} from "@/lib/types";

type CoachTab = "coach" | "actions" | "recall";

const QUICK_CHECKINS = [
  {
    label: "I hit today's reading block",
    prompt: "I completed today's reading block! Here's what stayed with me:",
    sendImmediate: false,
  },
  {
    label: "I missed / got stuck today",
    prompt:
      "I missed my reading block today and feel a bit scattered. Help me troubleshoot what got in the way and pick one small, realistic reset for tomorrow.",
    sendImmediate: true,
  },
  {
    label: "Adjust my timetable",
    prompt:
      "My current reading schedule has been colliding with my actual energy and work hours. Help me redesign a more sustainable daily commitment.",
    sendImmediate: true,
  },
  {
    label: "Weekly reflection review",
    prompt:
      "Look at my recent reading sessions and open action items, and walk me through a short, honest weekly check-in.",
    sendImmediate: true,
  },
];

export default function CoachHubPage() {
  return (
    <AuthGuard>
      <Header />
      <CoachHubWorkspace />
    </AuthGuard>
  );
}

function CoachHubWorkspace() {
  const { firebaseUser, userDoc } = useAuth();

  const [tab, setTab] = useState<CoachTab>("coach");
  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [allNotes, setAllNotes] = useState<Note[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [sprints, setSprints] = useState<ReadingSprint[]>([]);
  const [logs, setLogs] = useState<AccountabilityLog[]>([]);
  const [thread, setThread] = useState<AccountabilityThreadDoc | null>(null);
  const [liveUser, setLiveUser] = useState<UserDoc | null>(null);

  // Coach chat state
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [commitmentDraft, setCommitmentDraft] = useState("");
  const [checkInTimeDraft, setCheckInTimeDraft] = useState("20:00");
  const [commitmentInit, setCommitmentInit] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Action Board filters + manual add
  const [actionFilter, setActionFilter] = useState<"open" | "done" | "all">("open");
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [newActionBody, setNewActionBody] = useState("");
  const [newActionBookId, setNewActionBookId] = useState("");
  const [newActionDue, setNewActionDue] = useState("");
  const [newActionDomain, setNewActionDomain] = useState<LifeDomain | "">("");

  useEffect(() => {
    listBooks({ status: "published" }).then(setBooks).catch(() => {});
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      watchUserProgress(firebaseUser.uid, setProgressDocs),
      watchAllUserNotes(firebaseUser.uid, setAllNotes),
      watchTimetableSlots(firebaseUser.uid, setSlots),
      watchReadingSprints(firebaseUser.uid, setSprints),
      watchAccountabilityLogs(firebaseUser.uid, setLogs),
      watchCoachThread(firebaseUser.uid, setThread),
      onSnapshot(doc(db, "users", firebaseUser.uid), (snap) => {
        if (snap.exists()) setLiveUser(snap.data() as UserDoc);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  useEffect(() => {
    if (!commitmentInit && thread) {
      setCommitmentDraft(thread.active_commitment ?? "");
      setCheckInTimeDraft(thread.PreferredCheckInTime ?? "20:00");
      setCommitmentInit(true);
    }
  }, [thread, commitmentInit]);

  const messages: CoachMessage[] = thread?.messages ?? [];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, sending]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4000);
  }

  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const streaks = useMemo(
    () => computeStreaks(liveUser?.reading_days ?? userDoc?.reading_days),
    [liveUser, userDoc],
  );

  // Action & Exercise Board items
  const actionNotes = useMemo(() => {
    return allNotes
      .filter((n) => n.type === "action" || n.type === "exercise")
      .sort((a, b) => {
        const aDone = Boolean(a.done);
        const bDone = Boolean(b.done);
        if (aDone !== bDone) return aDone ? 1 : -1;
        if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
        if (a.due_date) return -1;
        if (b.due_date) return 1;
        return (b.order ?? 0) - (a.order ?? 0);
      });
  }, [allNotes]);

  const openActionsCount = useMemo(
    () => actionNotes.filter((a) => !a.done).length,
    [actionNotes],
  );

  const visibleActions = useMemo(() => {
    return actionNotes.filter((n) => {
      if (actionFilter === "open" && n.done) return false;
      if (actionFilter === "done" && !n.done) return false;
      if (domainFilter !== "all") {
        const effectiveDom = n.life_domain ?? bookMap.get(n.book_id)?.life_domains?.[0];
        if (effectiveDom !== domainFilter) return false;
      }
      return true;
    });
  }, [actionNotes, actionFilter, domainFilter, bookMap]);

  // Daily Recall Spaced-Repetition Digest (5 highest-value notes due for recall)
  const recallDeck = useMemo(() => {
    const recallTypes = new Set(["insight", "highlight", "meditation", "reflection", "summary"]);
    const candidates = allNotes.filter(
      (n) => recallTypes.has(n.type) && (n.body?.trim() || n.quote?.trim()),
    );
    return candidates
      .sort((a, b) => {
        // Prioritize never-recalled or oldest-recalled, with a gentle boost for starred gems
        const aRec = a.last_recalled_ms ?? 0;
        const bRec = b.last_recalled_ms ?? 0;
        if (aRec !== bRec) return aRec - bRec;
        return Number(Boolean(b.starred)) - Number(Boolean(a.starred));
      })
      .slice(0, 6);
  }, [allNotes]);

  async function handleSaveCommitment(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    await saveCoachThread(firebaseUser.uid, {
      active_commitment: commitmentDraft.trim(),
      PreferredCheckInTime: checkInTimeDraft,
    });
    flash("Saved your active reading commitment & daily check-in time.");
  }

  async function handleSendCoach(textOverride?: string) {
    if (!firebaseUser || sending) return;
    const text = (textOverride ?? input).trim();
    if (!text) return;

    setCoachError(null);
    setSending(true);
    setInput("");

    const nextMessages: CoachMessage[] = [
      ...messages,
      { role: "user", content: text, created_at_ms: Date.now() },
    ];

    try {
      const todayDow = new Date().getDay();
      const todaySlotStrings = slots
        .filter((s) => s.active && s.days_of_week.includes(todayDow))
        .map(
          (s) =>
            `${s.start_time} ${s.label} (${s.duration_minutes}m${s.book_title ? `, ${s.book_title}` : ""})`,
        );

      const sprintStrings = sprints
        .filter((s) => s.status === "active")
        .map(
          (s) =>
            `${s.title} (${s.blocks.filter((b) => b.completed).length}/${s.blocks.length} blocks done)`,
        );

      const checkoutStrings = logs.slice(0, 5).map((l) => {
        if (l.kind === "session_checkout") {
          return `${l.date_ymd}: Read "${l.book_title ?? "book"}" (${l.minutes_read ?? 0}m, ${l.pages_read ?? 0} pp.) — Takeaway: ${l.takeaway ?? "(none)"}`;
        }
        return `${l.date_ymd}: Check-in — ${l.takeaway ?? l.mood_or_obstacle ?? ""}`;
      });

      const currentlyReading = progressDocs
        .filter((p) => p.status === "currently_reading")
        .map((p) => bookMap.get(p.book_id)?.title)
        .filter((t): t is string => Boolean(t));

      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/accountability", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          context: {
            displayName: userDoc?.display_name,
            activeCommitment: thread?.active_commitment ?? commitmentDraft,
            checkInTime: thread?.PreferredCheckInTime ?? checkInTimeDraft,
            todaySlots: todaySlotStrings,
            activeSprints: sprintStrings,
            recentCheckouts: checkoutStrings,
            openActionsCount,
            currentlyReading,
            currentStreak: streaks.current,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);

      const replyText = String(data.reply || "").trim();
      const finalMessages: CoachMessage[] = [
        ...nextMessages,
        { role: "coach", content: replyText, created_at_ms: Date.now() },
      ];

      await saveCoachThread(firebaseUser.uid, { messages: finalMessages });
      await logCoachCheckIn(firebaseUser.uid, {
        mood_or_obstacle: text.slice(0, 600),
        coach_reply: replyText.slice(0, 1200),
      });
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  async function handleAddManualAction(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !newActionBody.trim()) return;
    const bookId = newActionBookId || books[0]?.id || "general";
    const linkedBook = bookMap.get(bookId);
    await createNote(firebaseUser.uid, bookId, {
      type: "action",
      body: newActionBody.trim(),
      done: false,
      due_date: newActionDue || null,
      life_domain: (newActionDomain || linkedBook?.life_domains?.[0] || null) as LifeDomain | null,
      anchor: emptyAnchor("manual"),
    });
    setNewActionBody("");
    setNewActionDue("");
    flash("Added to your Action & Exercise Implementation Board.");
  }

  async function handleMarkRecalled(note: Note) {
    await updateNote(note.id, {
      last_recalled_ms: Date.now(),
      recall_count: (note.recall_count ?? 0) + 1,
    });
    flash("Marked internalized — scheduled for spaced recall later.");
  }

  async function handlePromoteToAction(note: Note) {
    if (!firebaseUser) return;
    const text = note.body?.trim() || note.quote?.trim();
    if (!text) return;
    await createNote(firebaseUser.uid, note.book_id, {
      type: "action",
      quote: note.quote,
      body: `Apply: ${text.slice(0, 260)}`,
      done: false,
      life_domain: note.life_domain ?? bookMap.get(note.book_id)?.life_domains?.[0] ?? null,
      anchor: note.anchor,
    });
    flash("Promoted highlight/insight straight onto your Action Board!");
  }

  function buildWhatsAppCheckInReport(): string {
    const today = localYmd(new Date());
    const todayCheckouts = logs.filter((l) => l.date_ymd === today && l.kind === "session_checkout");
    const minsToday = todayCheckouts.reduce((s, l) => s + (l.minutes_read ?? 0), 0);
    const lines = [
      `🤝 Reading Accountability Check-In (${today})`,
      thread?.active_commitment ? `Commitment: ${thread.active_commitment}` : null,
      `Rhythm: ${streaks.current}-day streak · ${minsToday} min logged today`,
      todayCheckouts[0]?.takeaway
        ? `Today's Takeaway: "${todayCheckouts[0].takeaway}"`
        : null,
      `Open Action Items: ${openActionsCount}`,
    ].filter(Boolean);
    return lines.join("\n");
  }

  const todayDow = new Date().getDay();
  const todaySlotCount = slots.filter(
    (s) => s.active && s.days_of_week.includes(todayDow),
  ).length;

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      <header className="mb-8 flex flex-col gap-4 border-b ml-hairline pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
            Follow-Through &amp; Life Application
          </p>
          <h1 className="mt-2 font-display text-3xl tracking-tightest sm:text-4xl">
            Accountability Coach, Actions &amp; Recall
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-600">
            Turn reading into real life change — check in with a warm zero-guilt accountability partner, execute every action item across all your books, and review your sharpest insights daily.
          </p>
        </div>

        <a
          href={whatsappDeepLink(
            liveUser?.life_profile?.whatsapp_phone ?? userDoc?.life_profile?.whatsapp_phone,
            buildWhatsAppCheckInReport(),
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-sm border border-forest-600/35 bg-forest-50 px-3.5 py-2 text-xs font-medium text-forest-700 hover:bg-forest-100"
        >
          <MessageCircle size={14} />
          WhatsApp Check-In Report
        </a>
      </header>

      {toast && (
        <div className="mb-6 flex items-center gap-2 rounded-sm border border-forest-600/30 bg-forest-50 px-4 py-2.5 text-sm text-forest-700">
          <CheckCircle2 size={15} />
          {toast}
        </div>
      )}

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap gap-2 border-b ml-hairline pb-3">
        <button
          type="button"
          onClick={() => setTab("coach")}
          className={
            "inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors " +
            (tab === "coach"
              ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
              : "border-ink-500/20 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
          }
        >
          <HeartHandshake size={14} />
          Accountability Partner
        </button>
        <button
          type="button"
          onClick={() => setTab("actions")}
          className={
            "inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors " +
            (tab === "actions"
              ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
              : "border-ink-500/20 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
          }
        >
          <CheckSquare size={14} />
          Action &amp; Exercise Board
          {openActionsCount > 0 && (
            <span className="ml-0.5 rounded-full bg-gold-500/25 px-1.5 py-0.5 font-mono text-[0.6rem]">
              {openActionsCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab("recall")}
          className={
            "inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors " +
            (tab === "recall"
              ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
              : "border-ink-500/20 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
          }
        >
          <Brain size={14} />
          Daily Recall Digest ({recallDeck.length})
        </button>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: ACCOUNTABILITY PARTNER & SESSION PROOF LOG                 */}
      {/* ================================================================= */}
      {tab === "coach" && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Commitment + Recent Session Check-Outs */}
          <div className="lg:col-span-4 space-y-5">
            <form onSubmit={handleSaveCommitment} className="ml-card p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[0.62rem] uppercase tracking-[0.2em] text-oxblood-700">
                  Your Active Commitment
                </p>
                <span className="inline-flex items-center gap-1 font-mono text-xs text-oxblood-700">
                  <Flame size={13} />
                  {streaks.current}d
                </span>
              </div>

              <textarea
                rows={3}
                value={commitmentDraft}
                onChange={(e) => setCommitmentDraft(e.target.value)}
                placeholder="e.g. Read 25 min in The Chapel every morning at 6:15 AM, plus 35 min in my current business book weeknights."
                className="w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />

              <div className="flex items-center justify-between gap-2">
                <label className="font-mono text-[0.6rem] uppercase tracking-[0.15em] text-ink-600">
                  Daily Check-In Time
                </label>
                <input
                  type="time"
                  value={checkInTimeDraft}
                  onChange={(e) => setCheckInTimeDraft(e.target.value)}
                  className="rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-1 text-xs text-ink-900"
                />
              </div>

              <Button type="submit" variant="primary" className="w-full justify-center">
                Save Commitment
              </Button>
              <p className="text-[0.7rem] text-ink-500">
                {todaySlotCount} timetable slot{todaySlotCount === 1 ? "" : "s"} active for{" "}
                {DAY_LABELS[todayDow]}.{" "}
                <Link href="/library/plan" className="text-oxblood-700 underline">
                  Edit Timetable
                </Link>
              </p>
            </form>

            {/* Recent Session Check-Outs */}
            <div className="ml-card p-5 space-y-3">
              <p className="font-mono text-[0.62rem] uppercase tracking-[0.2em] text-ink-500">
                Recent Session Check-Outs ({logs.filter((l) => l.kind === "session_checkout").length})
              </p>
              {logs.filter((l) => l.kind === "session_checkout").length === 0 ? (
                <p className="text-xs leading-relaxed text-ink-500">
                  Finish any reading block in the Studio Reader and click <strong>Check Out</strong> to record your 30-second takeaway here.
                </p>
              ) : (
                <ul className="max-h-[360px] space-y-3 overflow-y-auto pr-1">
                  {logs
                    .filter((l) => l.kind === "session_checkout")
                    .slice(0, 10)
                    .map((log) => (
                      <li
                        key={log.id}
                        className="rounded-sm border ml-hairline bg-parchment-50 p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[0.58rem] uppercase text-oxblood-700">
                            {log.date_ymd}
                          </span>
                          <span className="font-mono text-[0.58rem] text-ink-500">
                            {log.minutes_read ?? 0}m · {log.pages_read ?? 0} pp.
                          </span>
                        </div>
                        <p className="font-medium text-ink-900">{log.book_title}</p>
                        {log.takeaway && (
                          <p className="text-ink-700 italic">&ldquo;{log.takeaway}&rdquo;</p>
                        )}
                        {log.action_item && (
                          <p className="text-forest-700">→ Action: {log.action_item}</p>
                        )}
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </div>

          {/* Right: Accountability Partner Chat */}
          <div className="lg:col-span-8 ml-card flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b ml-hairline bg-parchment-100/60 px-5 py-3">
              <div className="flex items-center gap-2">
                <HeartHandshake size={15} className="text-oxblood-700" />
                <span className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-ink-700">
                  Zero-Guilt Accountability Partner
                </span>
              </div>
              <span className="font-mono text-[0.6rem] text-ink-500">
                Knows your Timetable, Sprints &amp; Check-Outs
              </span>
            </div>

            <div className="min-h-[360px] max-h-[520px] overflow-y-auto p-5 space-y-4">
              {messages.length === 0 ? (
                <div className="space-y-4 py-4">
                  <h2 className="font-display text-2xl text-ink-900">
                    How is your reading rhythm feeling this week?
                  </h2>
                  <p className="max-w-xl text-sm text-ink-600">
                    No guilt, no streak lectures. Share a win and what stayed with you, or tell me honestly where you got stuck so we can make one small, realistic adjustment together.
                  </p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {QUICK_CHECKINS.map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => {
                          if (q.sendImmediate) handleSendCoach(q.prompt);
                          else setInput(q.prompt + " ");
                        }}
                        className="rounded-sm border ml-hairline bg-parchment-50 p-3.5 text-left hover:border-oxblood-700/40 hover:bg-parchment-100"
                      >
                        <p className="text-sm font-medium text-ink-900">{q.label}</p>
                        <p className="mt-1 line-clamp-2 text-xs text-ink-600">{q.prompt}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={
                        "flex " + (m.role === "user" ? "justify-end" : "justify-start")
                      }
                    >
                      <div
                        className={
                          "max-w-[85%] whitespace-pre-line rounded-sm px-4 py-3 text-sm leading-relaxed " +
                          (m.role === "user"
                            ? "bg-oxblood-700 text-parchment-50"
                            : "border ml-hairline bg-parchment-50 text-ink-900")
                        }
                      >
                        {m.content}
                      </div>
                    </div>
                  ))}
                  {/* Quick prompt chips even in ongoing thread */}
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {QUICK_CHECKINS.map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => {
                          if (q.sendImmediate) handleSendCoach(q.prompt);
                          else setInput(q.prompt + " ");
                        }}
                        className="rounded-full border border-ink-500/20 bg-parchment-100 px-3 py-1 text-[0.7rem] text-ink-700 hover:border-oxblood-700/40 hover:text-ink-900"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-sm border ml-hairline bg-parchment-100 px-4 py-2 font-mono text-xs text-ink-600">
                    Thinking with you…
                  </div>
                </div>
              )}

              {coachError && (
                <div className="rounded-sm border border-oxblood-700/40 bg-oxblood-700/10 px-4 py-3 text-xs text-oxblood-700">
                  {coachError}
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendCoach();
              }}
              className="flex items-end gap-2 border-t ml-hairline bg-parchment-50 p-3"
            >
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendCoach();
                  }
                }}
                placeholder="Check in about today's session, an obstacle, or your commitment…"
                className="flex-1 resize-none rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900 focus:border-oxblood-700 focus:outline-none"
              />
              <Button
                type="submit"
                variant="primary"
                disabled={sending || !input.trim()}
                className="h-10"
              >
                <Send size={14} />
                Check In
              </Button>
            </form>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: ACTION & EXERCISE IMPLEMENTATION BOARD                     */}
      {/* ================================================================= */}
      {tab === "actions" && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Quick Add Action */}
          <form onSubmit={handleAddManualAction} className="lg:col-span-4 ml-card h-fit p-5 space-y-4">
            <div>
              <p className="font-mono text-[0.62rem] uppercase tracking-[0.2em] text-oxblood-700">
                Execution Over Theory
              </p>
              <h2 className="mt-1 font-display text-2xl">Add Action Item</h2>
              <p className="mt-1 text-xs text-ink-600">
                Every <strong>Action</strong> and <strong>Exercise</strong> note you capture in any book lands here automatically.
              </p>
            </div>

            <div>
              <label className="block font-mono text-[0.6rem] uppercase tracking-[0.15em] text-ink-600">
                Concrete Action
              </label>
              <textarea
                required
                rows={3}
                value={newActionBody}
                onChange={(e) => setNewActionBody(e.target.value)}
                placeholder="e.g. Call 5 past clients this week to ask what problem they'd pay to solve next…"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <div>
              <label className="block font-mono text-[0.6rem] uppercase tracking-[0.15em] text-ink-600">
                Source Book
              </label>
              <select
                value={newActionBookId}
                onChange={(e) => setNewActionBookId(e.target.value)}
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
              >
                <option value="">— General / Current Read —</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Target Date
                </label>
                <input
                  type="date"
                  value={newActionDue}
                  onChange={(e) => setNewActionDue(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-1.5 text-xs text-ink-900"
                />
              </div>
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Life Domain
                </label>
                <select
                  value={newActionDomain}
                  onChange={(e) => setNewActionDomain(e.target.value as LifeDomain | "")}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-1.5 text-xs text-ink-900"
                >
                  <option value="">Auto from book</option>
                  {Object.entries(LIFE_DOMAINS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Button type="submit" variant="primary" className="w-full justify-center">
              <Plus size={14} />
              Add to Implementation Board
            </Button>
          </form>

          {/* Actions List */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {(["open", "done", "all"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setActionFilter(f)}
                    className={
                      "rounded-sm border px-3 py-1 font-mono text-[0.62rem] uppercase tracking-[0.14em] " +
                      (actionFilter === f
                        ? "border-ink-900 bg-ink-900 text-parchment-50"
                        : "border-ink-500/20 text-ink-700 hover:bg-parchment-100")
                    }
                  >
                    {f} (
                    {f === "open"
                      ? openActionsCount
                      : f === "done"
                        ? actionNotes.length - openActionsCount
                        : actionNotes.length}
                    )
                  </button>
                ))}
              </div>

              <select
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
                className="rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-1.5 text-xs text-ink-800"
              >
                <option value="all">All Life Domains</option>
                {Object.entries(LIFE_DOMAINS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            {visibleActions.length === 0 ? (
              <div className="ml-card p-8 text-center space-y-2">
                <CheckSquare size={26} className="mx-auto text-ink-400" />
                <h3 className="font-display text-xl">No matching action items</h3>
                <p className="text-sm text-ink-600">
                  Capture an Action or Exercise inside any book&apos;s reader, Session Check-Out, or Ask Book drawer and execute it here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleActions.map((note) => {
                  const book = bookMap.get(note.book_id);
                  const dom = note.life_domain ?? book?.life_domains?.[0];
                  const isDone = Boolean(note.done);
                  return (
                    <div
                      key={note.id}
                      className={
                        "ml-card p-4 transition-opacity " + (isDone ? "opacity-65" : "")
                      }
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => toggleNoteDone(note.id, !isDone)}
                          aria-label="Toggle action done"
                          className={
                            "mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-sm border transition-colors " +
                            (isDone
                              ? "border-forest-600 bg-forest-600 text-white"
                              : "border-ink-500/40 bg-parchment-50 hover:border-oxblood-700")
                          }
                        >
                          {isDone && <Check size={12} />}
                        </button>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="ml-chip"
                              style={{ borderColor: noteTypeMeta(note.type).color }}
                            >
                              {noteTypeMeta(note.type).label}
                            </span>
                            {dom && <span className="ml-chip">{domainLabel(dom)}</span>}
                            {book && (
                              <Link
                                href={`/book/${book.id}/read${
                                  note.anchor?.page ? `?page=${note.anchor.page}` : ""
                                }`}
                                className="inline-flex items-center gap-1 font-mono text-[0.62rem] text-oxblood-700 hover:underline"
                              >
                                <BookOpen size={11} />
                                {book.title}
                                {note.anchor?.page ? ` · p.${note.anchor.page}` : ""}
                              </Link>
                            )}
                          </div>

                          <p
                            className={
                              "text-sm leading-relaxed " +
                              (isDone ? "line-through text-ink-500" : "text-ink-900")
                            }
                          >
                            {note.body || note.quote}
                          </p>
                          {note.quote && note.body && (
                            <p className="border-l-2 border-gold-500/60 pl-2.5 text-xs italic text-ink-600">
                              &ldquo;{note.quote}&rdquo;
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <label className="inline-flex items-center gap-1.5 font-mono text-[0.6rem] uppercase text-ink-500">
                              Due:
                              <input
                                type="date"
                                value={note.due_date ?? ""}
                                onChange={(e) =>
                                  updateNote(note.id, {
                                    due_date: e.target.value || null,
                                  })
                                }
                                className="rounded-sm border border-ink-500/20 bg-parchment-50 px-1.5 py-0.5 text-[0.65rem] text-ink-800"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => deleteNote(note.id)}
                              className="ml-auto inline-flex items-center gap-1 text-xs text-ink-400 hover:text-oxblood-700"
                            >
                              <Trash2 size={12} />
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 3: DAILY RECALL (SPACED-REPETITION DIGEST)                    */}
      {/* ================================================================= */}
      {tab === "recall" && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
                Spaced-Repetition Review
              </p>
              <h2 className="mt-1 font-display text-2xl">
                Today&apos;s Insights &amp; Highlights to Remember
              </h2>
            </div>
            <p className="font-mono text-xs text-ink-500">
              Showing {recallDeck.length} due gem{recallDeck.length === 1 ? "" : "s"} from across your library
            </p>
          </div>

          {recallDeck.length === 0 ? (
            <div className="ml-card p-10 text-center space-y-3">
              <Brain size={28} className="mx-auto text-ink-400" />
              <h3 className="font-display text-2xl">Your Recall Vault Is Ready</h3>
              <p className="mx-auto max-w-md text-sm text-ink-600">
                Highlight passages, save insights, or complete 30-second Session Check-Outs while reading — My Library Studio will gently resurface your best ideas here so you never forget what you read.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {recallDeck.map((note) => {
                const book = bookMap.get(note.book_id);
                const meta = noteTypeMeta(note.type);
                return (
                  <article
                    key={note.id}
                    className="ml-card flex flex-col justify-between p-5 space-y-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="ml-chip"
                            style={{ borderColor: meta.color, color: meta.color }}
                          >
                            {meta.label}
                          </span>
                          {note.starred && (
                            <Star size={12} className="fill-gold-500 text-gold-500" />
                          )}
                        </div>
                        <span className="font-mono text-[0.6rem] text-ink-500">
                          Recalled {note.recall_count ?? 0}×
                        </span>
                      </div>

                      {note.quote && (
                        <blockquote className="border-l-2 border-oxblood-700/50 pl-3 font-display text-lg leading-snug text-ink-900">
                          &ldquo;{note.quote}&rdquo;
                        </blockquote>
                      )}

                      {note.body && (
                        <p className="text-sm leading-relaxed text-ink-800">{note.body}</p>
                      )}

                      {book && (
                        <Link
                          href={`/book/${book.id}/read${
                            note.anchor?.page ? `?page=${note.anchor.page}` : ""
                          }`}
                          className="inline-flex items-center gap-1.5 font-mono text-[0.65rem] text-oxblood-700 hover:underline"
                        >
                          <BookOpen size={12} />
                          {book.title}
                          {note.anchor?.page ? ` · Page ${note.anchor.page}` : ""}
                        </Link>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t ml-hairline pt-3">
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => handleMarkRecalled(note)}
                      >
                        <CheckCircle2 size={14} />
                        Remembered
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handlePromoteToAction(note)}
                      >
                        <Sparkles size={13} />
                        Turn Into Action
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
