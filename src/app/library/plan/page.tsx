"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Download,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { LifeBalanceRadar } from "@/components/planning/LifeBalanceRadar";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/firebase/client";
import { listBooks } from "@/lib/books";
import { watchUserProgress } from "@/lib/progress";
import { localYmd } from "@/lib/passport";
import {
  DAY_LABELS,
  DEFAULT_LIFE_PROFILE,
  computeRoomBalance,
  createReadingSprint,
  createTimetableSlot,
  deleteReadingSprint,
  deleteTimetableSlot,
  downloadSprintIcs,
  downloadTimetableIcs,
  emailReminderLink,
  generateSprintBlocks,
  googleCalendarUrlForSlot,
  googleCalendarUrlForSprintBlock,
  saveLifeProfile,
  updateReadingSprint,
  updateTimetableSlot,
  watchReadingSprints,
  watchTimetableSlots,
  whatsappDeepLink,
} from "@/lib/planning";
import {
  CULTURAL_CONTEXTS,
  LIFE_STAGES,
  ROOMS,
  ROOM_KEYS,
  roomLabel,
  stageLabel,
  type CulturalContext,
  type LifeStage,
  type Room,
} from "@/lib/taxonomy";
import type {
  Book,
  LifeProfile,
  ReadingProgressDoc,
  ReadingSprint,
  ReadingStreamKind,
  ReminderChannel,
  SprintCadence,
  SprintStatus,
  TimetableSlot,
  UserDoc,
} from "@/lib/types";

type PlanTab = "timetable" | "sprints" | "balance" | "profile";

const STREAM_LABELS: Record<ReadingStreamKind, string> = {
  anchor: "Daily Anchor",
  rotating_pillar: "Rotating Pillar",
  prescription: "Book Prescription",
  academic: "Academic / Course",
  free: "Free Reading",
};

export default function ReadingPlanPage() {
  return (
    <AuthGuard>
      <Header />
      <Suspense
        fallback={
          <main className="mx-auto max-w-7xl px-6 py-12 font-mono text-xs uppercase tracking-[0.2em] text-ink-500">
            Loading Reading Plan &amp; Timetable…
          </main>
        }
      >
        <ReadingPlanWorkspace />
      </Suspense>
    </AuthGuard>
  );
}

function ReadingPlanWorkspace() {
  const { firebaseUser, userDoc } = useAuth();
  const searchParams = useSearchParams();
  const preselectBookId = searchParams.get("bookId") ?? "";

  const [tab, setTab] = useState<PlanTab>("timetable");
  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [sprints, setSprints] = useState<ReadingSprint[]>([]);
  const [liveUser, setLiveUser] = useState<UserDoc | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // New Timetable Slot form
  const [slotLabel, setSlotLabel] = useState("");
  const [slotStream, setSlotStream] = useState<ReadingStreamKind>("rotating_pillar");
  const [slotRoom, setSlotRoom] = useState<Room>("workshop");
  const [slotBookId, setSlotBookId] = useState<string>("");
  const [slotDays, setSlotDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [slotTime, setSlotTime] = useState("06:30");
  const [slotMinutes, setSlotMinutes] = useState(35);
  const [slotPages, setSlotPages] = useState(20);
  const [slotChannels, setSlotChannels] = useState<ReminderChannel[]>([
    "in_app",
    "gcal",
    "whatsapp",
  ]);
  const [savingSlot, setSavingSlot] = useState(false);

  // New Intense Sprint form
  const [sprintTitle, setSprintTitle] = useState("");
  const [sprintGoal, setSprintGoal] = useState("");
  const [sprintBook1, setSprintBook1] = useState("");
  const [sprintBook2, setSprintBook2] = useState("");
  const [sprintCustomTitle, setSprintCustomTitle] = useState("");
  const [sprintStart, setSprintStart] = useState(() => localYmd(new Date()));
  const [sprintDays, setSprintDays] = useState<1 | 2 | 3>(2);
  const [sprintHours, setSprintHours] = useState(4.5);
  const [sprintRecurrence, setSprintRecurrence] = useState("Every 2 weeks (Weekend Immersion)");
  const [savingSprint, setSavingSprint] = useState(false);

  // Editable Profile State
  const [profileDraft, setProfileDraft] = useState<LifeProfile>(DEFAULT_LIFE_PROFILE);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileInitialized, setProfileInitialized] = useState(false);

  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "https://my-library-gold.vercel.app";

  useEffect(() => {
    listBooks({ status: "published" }).then(setBooks).catch(() => {});
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      watchUserProgress(firebaseUser.uid, setProgressDocs),
      watchTimetableSlots(firebaseUser.uid, setSlots),
      watchReadingSprints(firebaseUser.uid, setSprints),
      onSnapshot(doc(db, "users", firebaseUser.uid), (snap) => {
        if (snap.exists()) setLiveUser(snap.data() as UserDoc);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const effectiveProfile: LifeProfile = useMemo(() => {
    const src = liveUser?.life_profile ?? userDoc?.life_profile;
    return src ? { ...DEFAULT_LIFE_PROFILE, ...src } : DEFAULT_LIFE_PROFILE;
  }, [liveUser, userDoc]);

  useEffect(() => {
    if (!profileInitialized && (liveUser || userDoc)) {
      setProfileDraft(effectiveProfile);
      setProfileInitialized(true);
    }
  }, [effectiveProfile, liveUser, userDoc, profileInitialized]);

  // Apply ?bookId=... pre-selection once books load
  useEffect(() => {
    if (!preselectBookId || books.length === 0) return;
    const found = books.find((b) => b.id === preselectBookId);
    if (!found) return;
    setSlotBookId(found.id);
    setSlotLabel(`Read · ${found.title.slice(0, 36)}`);
    if (found.rooms?.[0]) setSlotRoom(found.rooms[0]);
    setSprintBook1(found.id);
    setSprintTitle(`2-Day Sprint: ${found.title}`);
  }, [preselectBookId, books]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4000);
  }

  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const progressMap = useMemo(
    () => new Map(progressDocs.map((p) => [p.book_id, p])),
    [progressDocs],
  );

  const todayDow = new Date().getDay();
  const todaySlots = useMemo(
    () => slots.filter((s) => s.active && s.days_of_week.includes(todayDow)),
    [slots, todayDow],
  );
  const todayScheduledMinutes = useMemo(
    () => todaySlots.reduce((sum, s) => sum + (s.duration_minutes || 0), 0),
    [todaySlots],
  );

  const activeSprints = useMemo(
    () => sprints.filter((s) => s.status === "active" || s.status === "planned"),
    [sprints],
  );

  const balanceMetrics = useMemo(
    () => computeRoomBalance(books, progressDocs, effectiveProfile.daily_anchor_room),
    [books, progressDocs, effectiveProfile.daily_anchor_room],
  );

  const balancedActiveRoomsCount = balanceMetrics.filter((m) => !m.isNeglected).length;
  const neglectedMetrics = balanceMetrics.filter((m) => m.isNeglected);

  const activePillarRoom: Room =
    effectiveProfile.rotating_pillars[
      (effectiveProfile.active_pillar_index ?? 0) %
        Math.max(1, effectiveProfile.rotating_pillars.length)
    ] ?? "counting_room";

  // Recommended next balanced books for neglected rooms or active pillar
  const recommendedNextBooks = useMemo(() => {
    const targetRooms = [
      activePillarRoom,
      ...neglectedMetrics.map((m) => m.room),
    ];
    const picked: Array<{ room: Room; book: Book; reason: string }> = [];
    const seenBookIds = new Set<string>();

    for (const room of targetRooms) {
      const candidates = books
        .filter((b) => {
          if (seenBookIds.has(b.id)) return false;
          if (!(b.rooms ?? []).includes(room)) return false;
          const st = progressMap.get(b.id)?.status;
          return st !== "finished";
        })
        .sort((a, b) => {
          const aStage = (a.life_stages ?? []).includes(effectiveProfile.current_stage) ? 1 : 0;
          const bStage = (b.life_stages ?? []).includes(effectiveProfile.current_stage) ? 1 : 0;
          return bStage - aStage;
        });

      if (candidates[0]) {
        seenBookIds.add(candidates[0].id);
        picked.push({
          room,
          book: candidates[0],
          reason:
            room === activePillarRoom
              ? `Current Rotating Pillar (${roomLabel(room)})`
              : `Balances neglected room: ${roomLabel(room)}`,
        });
      }
      if (picked.length >= 4) break;
    }
    return picked;
  }, [books, progressMap, activePillarRoom, neglectedMetrics, effectiveProfile.current_stage]);

  // Handlers
  async function handleSeedDefaultTimetable() {
    if (!firebaseUser) return;
    setSavingSlot(true);
    try {
      const anchorRoom = effectiveProfile.daily_anchor_room;
      const anchorBook = books.find(
        (b) =>
          (b.rooms ?? []).includes(anchorRoom) &&
          progressMap.get(b.id)?.status !== "finished",
      );
      const pillarBook = books.find(
        (b) =>
          (b.rooms ?? []).includes(activePillarRoom) &&
          progressMap.get(b.id)?.status !== "finished",
      );

      await createTimetableSlot(firebaseUser.uid, {
        label: `Morning Anchor · ${roomLabel(anchorRoom)}`,
        stream: "anchor",
        room: anchorRoom,
        book_id: anchorBook?.id ?? null,
        book_title: anchorBook?.title,
        days_of_week: [0, 1, 2, 3, 4, 5, 6],
        start_time: "06:15",
        duration_minutes: 25,
        target_pages: 12,
        reminder_channels: ["in_app", "gcal", "whatsapp"],
        active: true,
      });

      await createTimetableSlot(firebaseUser.uid, {
        label: `Growth Pillar · ${roomLabel(activePillarRoom)}`,
        stream: "rotating_pillar",
        room: activePillarRoom,
        book_id: pillarBook?.id ?? null,
        book_title: pillarBook?.title,
        days_of_week: [1, 2, 3, 4, 5],
        start_time: "20:00",
        duration_minutes: Math.max(25, (effectiveProfile.daily_minutes_target || 45) - 20),
        target_pages: 20,
        reminder_channels: ["in_app", "gcal", "whatsapp"],
        active: true,
      });
      flash("Seeded your balanced Daily Anchor + Rotating Pillar timetable!");
    } finally {
      setSavingSlot(false);
    }
  }

  async function handleCreateSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || savingSlot) return;
    setSavingSlot(true);
    try {
      const chosenBook = slotBookId ? bookMap.get(slotBookId) : undefined;
      await createTimetableSlot(firebaseUser.uid, {
        label:
          slotLabel.trim() ||
          `${STREAM_LABELS[slotStream]} · ${roomLabel(slotRoom)}`,
        stream: slotStream,
        room: slotRoom,
        book_id: chosenBook?.id ?? null,
        book_title: chosenBook?.title,
        days_of_week: slotDays.length ? slotDays : [1, 2, 3, 4, 5],
        start_time: slotTime,
        duration_minutes: slotMinutes,
        target_pages: slotPages,
        reminder_channels: slotChannels,
        active: true,
      });
      setSlotLabel("");
      flash("Added block to your Reading Timetable.");
    } finally {
      setSavingSlot(false);
    }
  }

  async function handleCreateSprint(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || savingSprint) return;
    const chosenBooks: Array<{
      book_id?: string | null;
      title: string;
      authors: string[];
      total_pages: number;
    }> = [];

    for (const id of [sprintBook1, sprintBook2]) {
      if (!id) continue;
      const b = bookMap.get(id);
      if (b) {
        chosenBooks.push({
          book_id: b.id,
          title: b.title,
          authors: b.authors ?? [],
          total_pages: b.page_count ?? 220,
        });
      }
    }
    if (chosenBooks.length === 0 && sprintCustomTitle.trim()) {
      chosenBooks.push({
        book_id: null,
        title: sprintCustomTitle.trim(),
        authors: [],
        total_pages: 220,
      });
    }
    if (chosenBooks.length === 0) return;

    setSavingSprint(true);
    try {
      const { blocks, endDate } = generateSprintBlocks({
        books: chosenBooks,
        startDate: sprintStart,
        daysCount: sprintDays,
        hoursPerDay: sprintHours,
      });
      const firstBook = sprintBook1 ? bookMap.get(sprintBook1) : undefined;
      await createReadingSprint(firebaseUser.uid, {
        title:
          sprintTitle.trim() ||
          `${sprintDays}-Day Immersion: ${chosenBooks.map((b) => b.title).join(" + ").slice(0, 60)}`,
        goal_summary:
          sprintGoal.trim() ||
          `Finish ${chosenBooks.length} high-impact book${chosenBooks.length > 1 ? "s" : ""} in ${sprintDays} focused day${sprintDays > 1 ? "s" : ""}.`,
        source: "manual",
        room: firstBook?.rooms?.[0],
        book_ids: chosenBooks
          .map((b) => b.book_id)
          .filter((id): id is string => Boolean(id)),
        books_meta: chosenBooks,
        start_date: sprintStart,
        end_date: endDate,
        status: "active",
        blocks,
        recurrence_note: sprintRecurrence.trim() || undefined,
      });
      setSprintTitle("");
      setSprintGoal("");
      setSprintCustomTitle("");
      flash("Intense Reading Project launched! Your page-ranged blocks are ready.");
    } finally {
      setSavingSprint(false);
    }
  }

  async function handleToggleSprintBlock(sprint: ReadingSprint, blockId: string) {
    const nextBlocks = sprint.blocks.map((b) =>
      b.id === blockId
        ? {
            ...b,
            completed: !b.completed,
            completed_at_ms: !b.completed ? Date.now() : undefined,
          }
        : b,
    );
    const allDone = nextBlocks.every((b) => b.completed);
    await updateReadingSprint(sprint.id, {
      blocks: nextBlocks,
      status: allDone ? "completed" : sprint.status === "completed" ? "active" : sprint.status,
    });
  }

  async function handleSaveBlockTakeaway(
    sprint: ReadingSprint,
    blockId: string,
    takeaway: string,
  ) {
    const nextBlocks = sprint.blocks.map((b) =>
      b.id === blockId ? { ...b, takeaway } : b,
    );
    await updateReadingSprint(sprint.id, { blocks: nextBlocks });
  }

  async function handleAdvancePillar() {
    if (!firebaseUser) return;
    const len = Math.max(1, effectiveProfile.rotating_pillars.length);
    const nextIdx = ((effectiveProfile.active_pillar_index ?? 0) + 1) % len;
    const nextProfile: LifeProfile = {
      ...effectiveProfile,
      active_pillar_index: nextIdx,
    };
    await saveLifeProfile(firebaseUser.uid, nextProfile);
    setProfileDraft(nextProfile);
    flash(`Rotated to next Growth Pillar: ${roomLabel(nextProfile.rotating_pillars[nextIdx])}.`);
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || savingProfile) return;
    setSavingProfile(true);
    try {
      await saveLifeProfile(firebaseUser.uid, profileDraft);
      flash("Personal Life Profile & reminder channels saved.");
    } finally {
      setSavingProfile(false);
    }
  }

  function buildWhatsAppTodayMessage(): string {
    const lines = [
      `📖 My Reading Commitment (${localYmd(new Date())})`,
      ...todaySlots.map(
        (s) =>
          `• ${s.start_time} (${s.duration_minutes}m) — ${s.label}${
            s.book_title ? `: ${s.book_title}` : ""
          }`,
      ),
      activeSprints[0]
        ? `⚡ Active Sprint: ${activeSprints[0].title} (${activeSprints[0].blocks.filter((b) => b.completed).length}/${activeSprints[0].blocks.length} blocks done)`
        : null,
      `Open Studio: ${originUrl}/library/plan`,
    ].filter(Boolean);
    return lines.join("\n");
  }

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      {/* Header */}
      <header className="mb-8 flex flex-col gap-4 border-b ml-hairline pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
            Commitment Architecture &amp; Wholesome Growth
          </p>
          <h1 className="mt-2 font-display text-3xl tracking-tightest sm:text-4xl">
            Reading Plan, Timetable &amp; Sprints
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-600">
            Combine a steady daily rhythm (Anchor + Rotating Growth Pillars) with 1–2 day Intense Reading Projects, synced to Google Calendar, Apple/Outlook (.ics), and WhatsApp.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {slots.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => downloadTimetableIcs(slots, originUrl)}
            >
              <Download size={14} />
              Export Timetable (.ics)
            </Button>
          )}
          <a
            href={whatsappDeepLink(effectiveProfile.whatsapp_phone, buildWhatsAppTodayMessage())}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-sm border border-forest-600/35 bg-forest-50 px-3 py-2 text-xs font-medium text-forest-700 hover:bg-forest-100"
          >
            <MessageCircle size={14} />
            Send to WhatsApp
          </a>
        </div>
      </header>

      {toast && (
        <div className="mb-6 flex items-center gap-2 rounded-sm border border-forest-600/30 bg-forest-50 px-4 py-2.5 text-sm text-forest-700">
          <CheckCircle2 size={15} />
          {toast}
        </div>
      )}

      {/* Summary KPI Strip */}
      <section className="mb-8 grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <KpiCard
          label="Today's Schedule"
          value={`${todayScheduledMinutes}m`}
          sub={`${todaySlots.length} active block${todaySlots.length === 1 ? "" : "s"} today`}
        />
        <KpiCard
          label="Active Sprints"
          value={String(activeSprints.length)}
          sub={`Cadence: ${effectiveProfile.sprint_cadence}`}
        />
        <KpiCard
          label="Life-Balance Coverage"
          value={`${balancedActiveRoomsCount}/10`}
          sub={`Anchor: ${roomLabel(effectiveProfile.daily_anchor_room).replace(/^The /, "")}`}
        />
        <KpiCard
          label="Current Life Stage"
          value={stageLabel(effectiveProfile.current_stage).split("—")[0].trim()}
          sub={stageLabel(effectiveProfile.current_stage).split("—")[1]?.trim() ?? ""}
        />
      </section>

      {/* Navigation Tabs */}
      <div className="mb-6 flex flex-wrap gap-2 border-b ml-hairline pb-3">
        {(
          [
            { id: "timetable", label: "Daily Timetable", icon: Calendar },
            {
              id: "sprints",
              label: `Intense Reading Sprints (${activeSprints.length})`,
              icon: Zap,
            },
            { id: "balance", label: "Balanced Growth Radar", icon: Compass },
            { id: "profile", label: "Life Profile & Reminders", icon: Sliders },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={
              "inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors " +
              (tab === id
                ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
                : "border-ink-500/20 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
            }
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: DAILY TIMETABLE                                            */}
      {/* ================================================================= */}
      {tab === "timetable" && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Active Schedule */}
          <div className="lg:col-span-7 space-y-5">
            {slots.length === 0 ? (
              <div className="ml-card p-8 text-center space-y-4">
                <Calendar size={28} className="mx-auto text-oxblood-700" />
                <h2 className="font-display text-2xl text-ink-900">
                  Design Your Unbreakable Reading Rhythm
                </h2>
                <p className="mx-auto max-w-md text-sm text-ink-600">
                  Reading happens when it has a real seat on your calendar. Seed a balanced 2-block rhythm (Daily Anchor + Rotating Pillar) in one click, or build custom blocks on the right.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  disabled={savingSlot}
                  onClick={handleSeedDefaultTimetable}
                >
                  <Sparkles size={14} />
                  Auto-Seed Balanced Daily Rhythm
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
                    Your Weekly Reading Timetable ({slots.length} slot{slots.length === 1 ? "" : "s"})
                  </p>
                  <span className="font-mono text-[0.62rem] text-ink-500">
                    Today is {DAY_LABELS[todayDow]}
                  </span>
                </div>

                {slots.map((slot) => {
                  const isToday = slot.active && slot.days_of_week.includes(todayDow);
                  const linkedBook = slot.book_id ? bookMap.get(slot.book_id) : undefined;
                  return (
                    <div
                      key={slot.id}
                      className={
                        "ml-card p-4 transition-opacity " +
                        (!slot.active
                          ? "opacity-55"
                          : isToday
                            ? "border-oxblood-700/35"
                            : "")
                      }
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-oxblood-700">
                              {slot.start_time}
                            </span>
                            <span className="ml-chip">{slot.duration_minutes} min</span>
                            <span className="ml-chip ml-chip--gold">
                              {STREAM_LABELS[slot.stream]}
                            </span>
                            {slot.room && (
                              <span className="ml-chip">{roomLabel(slot.room)}</span>
                            )}
                            {isToday && (
                              <span className="rounded-sm bg-forest-50 px-2 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.14em] text-forest-700">
                                Today
                              </span>
                            )}
                          </div>

                          <h3 className="mt-2 font-display text-xl text-ink-900">
                            {slot.label}
                          </h3>
                          {(linkedBook?.title || slot.book_title) && (
                            <p className="mt-0.5 text-sm text-ink-700">
                              Book: <span className="font-medium">{linkedBook?.title ?? slot.book_title}</span>
                              {slot.target_pages ? ` · Target ${slot.target_pages} pp.` : ""}
                            </p>
                          )}

                          {/* Day pills */}
                          <div className="mt-2.5 flex flex-wrap gap-1">
                            {DAY_LABELS.map((d, idx) => {
                              const on = slot.days_of_week.includes(idx);
                              return (
                                <span
                                  key={d}
                                  className={
                                    "rounded-sm px-1.5 py-0.5 font-mono text-[0.58rem] uppercase " +
                                    (on
                                      ? "bg-ink-900 text-parchment-50"
                                      : "bg-parchment-100 text-ink-400")
                                  }
                                >
                                  {d}
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {slot.book_id && (
                            <Link
                              href={`/book/${slot.book_id}/read?minutes=${slot.duration_minutes}`}
                              className="inline-flex items-center gap-1 rounded-sm bg-oxblood-700 px-3 py-1.5 text-xs font-medium text-parchment-50 hover:bg-oxblood-800"
                            >
                              <BookOpen size={13} />
                              Start
                            </Link>
                          )}
                          <a
                            href={googleCalendarUrlForSlot(slot, originUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Add recurring event to Google Calendar"
                            className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2.5 py-1.5 text-xs text-ink-800 hover:bg-parchment-100"
                          >
                            <CalendarPlus size={13} />
                            GCal
                          </a>
                          <a
                            href={whatsappDeepLink(
                              effectiveProfile.whatsapp_phone,
                              `⏰ Reading Block (${slot.start_time}, ${slot.duration_minutes}m): ${slot.label}${
                                slot.book_title ? ` — ${slot.book_title}` : ""
                              }\nOpen: ${originUrl}${
                                slot.book_id ? `/book/${slot.book_id}/read?minutes=${slot.duration_minutes}` : "/library/plan"
                              }`,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Send WhatsApp reminder"
                            className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2 py-1.5 text-xs text-forest-700 hover:bg-forest-50"
                          >
                            <MessageCircle size={13} />
                          </a>
                          <a
                            href={emailReminderLink(
                              effectiveProfile.reminder_email ?? userDoc?.email,
                              `Reading Timetable: ${slot.label}`,
                              `Block: ${slot.label} at ${slot.start_time} (${slot.duration_minutes} min)\nBook: ${slot.book_title ?? "Chosen from shelf"}\nOpen: ${originUrl}/library/plan`,
                            )}
                            title="Email reminder"
                            className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2 py-1.5 text-xs text-ink-700 hover:bg-parchment-100"
                          >
                            <Mail size={13} />
                          </a>
                          <button
                            type="button"
                            onClick={() => updateTimetableSlot(slot.id, { active: !slot.active })}
                            className="rounded-sm border border-ink-500/25 px-2 py-1.5 font-mono text-[0.6rem] uppercase text-ink-700 hover:bg-parchment-100"
                          >
                            {slot.active ? "Pause" : "Resume"}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteTimetableSlot(slot.id)}
                            aria-label="Delete slot"
                            className="rounded-sm p-1.5 text-ink-400 hover:bg-parchment-200 hover:text-oxblood-700"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Add New Timetable Slot */}
          <form onSubmit={handleCreateSlot} className="lg:col-span-5 ml-card h-fit p-5 space-y-4">
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
                New Time Block
              </p>
              <h2 className="mt-1 font-display text-2xl">Add to Timetable</h2>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Block Name
              </label>
              <input
                value={slotLabel}
                onChange={(e) => setSlotLabel(e.target.value)}
                placeholder="e.g. Morning Devotional, Evening Business Study"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                  Stream Type
                </label>
                <select
                  value={slotStream}
                  onChange={(e) => setSlotStream(e.target.value as ReadingStreamKind)}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
                >
                  {Object.entries(STREAM_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                  Room Focus
                </label>
                <select
                  value={slotRoom}
                  onChange={(e) => setSlotRoom(e.target.value as Room)}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
                >
                  {ROOM_KEYS.map((r) => (
                    <option key={r} value={r}>
                      {ROOMS[r].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Assign Book (Optional)
              </label>
              <select
                value={slotBookId}
                onChange={(e) => setSlotBookId(e.target.value)}
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
              >
                <option value="">— Pick any book when session starts —</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Days of Week
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {DAY_LABELS.map((label, idx) => {
                  const selected = slotDays.includes(idx);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() =>
                        setSlotDays((prev) =>
                          prev.includes(idx)
                            ? prev.filter((d) => d !== idx)
                            : [...prev, idx].sort(),
                        )
                      }
                      className={
                        "rounded-sm border px-2.5 py-1 font-mono text-[0.65rem] uppercase transition-colors " +
                        (selected
                          ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
                          : "border-ink-500/25 bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Start Time
                </label>
                <input
                  type="time"
                  value={slotTime}
                  onChange={(e) => setSlotTime(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-2 text-sm text-ink-900"
                />
              </div>
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Minutes
                </label>
                <input
                  type="number"
                  min={5}
                  max={360}
                  value={slotMinutes}
                  onChange={(e) => setSlotMinutes(Number(e.target.value))}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-2 text-sm text-ink-900"
                />
              </div>
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Target pp.
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={slotPages}
                  onChange={(e) => setSlotPages(Number(e.target.value))}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-2 text-sm text-ink-900"
                />
              </div>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Reminder Channels
              </label>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {(
                  [
                    ["in_app", "In-App"],
                    ["gcal", "Google Calendar"],
                    ["whatsapp", "WhatsApp"],
                    ["email", "Email"],
                  ] as Array<[ReminderChannel, string]>
                ).map(([ch, label]) => {
                  const on = slotChannels.includes(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() =>
                        setSlotChannels((prev) =>
                          prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch],
                        )
                      }
                      className={
                        "rounded-sm border px-2.5 py-1 text-xs " +
                        (on
                          ? "border-forest-600 bg-forest-50 text-forest-700"
                          : "border-ink-500/25 text-ink-600")
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full justify-center"
              disabled={savingSlot}
            >
              <Plus size={14} />
              Add Timetable Slot
            </Button>
          </form>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: INTENSE READING PROJECTS (1-2 DAY SPRINTS)                 */}
      {/* ================================================================= */}
      {tab === "sprints" && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Existing Sprints */}
          <div className="lg:col-span-7 space-y-5">
            {sprints.length === 0 ? (
              <div className="ml-card p-8 text-center space-y-3">
                <Zap size={28} className="mx-auto text-oxblood-700" />
                <h2 className="font-display text-2xl">
                  Launch Your First Intense Reading Project
                </h2>
                <p className="mx-auto max-w-md text-sm text-ink-600">
                  Finish 1–2 transformative books in 1–2 focused days. The planner automatically divides each book into Morning, Afternoon, and Evening page-ranged immersion blocks.
                </p>
              </div>
            ) : (
              sprints.map((sprint) => {
                const doneCount = sprint.blocks.filter((b) => b.completed).length;
                const totalCount = Math.max(1, sprint.blocks.length);
                const pct = Math.round((doneCount / totalCount) * 100);
                return (
                  <div key={sprint.id} className="ml-card p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b ml-hairline pb-3.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={
                              "ml-chip " +
                              (sprint.status === "completed"
                                ? "bg-forest-50 text-forest-700 border-forest-600/30"
                                : sprint.status === "active"
                                  ? "bg-oxblood-700/10 text-oxblood-700 border-oxblood-700/30"
                                  : "")
                            }
                          >
                            {sprint.status.toUpperCase()}
                          </span>
                          <span className="font-mono text-[0.65rem] text-ink-500">
                            {sprint.start_date} → {sprint.end_date}
                          </span>
                          {sprint.recurrence_note && (
                            <span className="ml-chip ml-chip--gold">
                              {sprint.recurrence_note}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-2 font-display text-2xl text-ink-900">
                          {sprint.title}
                        </h3>
                        {sprint.goal_summary && (
                          <p className="mt-1 text-sm text-ink-600">{sprint.goal_summary}</p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => downloadSprintIcs(sprint, originUrl)}
                        >
                          <Download size={13} />
                          .ics
                        </Button>
                        <select
                          aria-label="Sprint status"
                          value={sprint.status}
                          onChange={(e) =>
                            updateReadingSprint(sprint.id, {
                              status: e.target.value as SprintStatus,
                            })
                          }
                          className="rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-1.5 text-xs text-ink-800"
                        >
                          <option value="planned">Planned</option>
                          <option value="active">Active</option>
                          <option value="paused">Paused</option>
                          <option value="completed">Completed</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => deleteReadingSprint(sprint.id)}
                          aria-label="Delete sprint"
                          className="rounded-sm p-1.5 text-ink-400 hover:bg-parchment-200 hover:text-oxblood-700"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div>
                      <div className="mb-1 flex items-center justify-between font-mono text-[0.62rem] uppercase tracking-[0.14em] text-ink-600">
                        <span>
                          {doneCount} of {sprint.blocks.length} immersion blocks completed
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-parchment-200">
                        <div
                          className="h-full bg-oxblood-700 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Sprint Blocks */}
                    <div className="space-y-2.5">
                      {sprint.blocks.map((block) => (
                        <div
                          key={block.id}
                          className={
                            "rounded-sm border ml-hairline p-3 transition-colors " +
                            (block.completed
                              ? "bg-forest-50/60 border-forest-600/25"
                              : "bg-parchment-50")
                          }
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => handleToggleSprintBlock(sprint, block.id)}
                                className={
                                  "mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-sm border transition-colors " +
                                  (block.completed
                                    ? "border-forest-600 bg-forest-600 text-white"
                                    : "border-ink-500/40 bg-parchment-50 hover:border-oxblood-700")
                                }
                                aria-label="Toggle block completion"
                              >
                                {block.completed && <Check size={12} />}
                              </button>
                              <div className="min-w-0">
                                <p className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-ink-500">
                                  {block.day_date} · {block.start_time} · {block.duration_minutes}m ·{" "}
                                  {block.label}
                                </p>
                                <p
                                  className={
                                    "mt-0.5 text-sm font-medium " +
                                    (block.completed
                                      ? "line-through text-ink-500"
                                      : "text-ink-900")
                                  }
                                >
                                  {block.book_title}
                                  {block.page_start && block.page_end
                                    ? ` (pp. ${block.page_start}–${block.page_end})`
                                    : ""}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {block.book_id && (
                                <Link
                                  href={`/book/${block.book_id}/read?minutes=${block.duration_minutes}${
                                    block.page_start ? `&page=${block.page_start}` : ""
                                  }`}
                                  className="inline-flex items-center gap-1 rounded-sm bg-oxblood-700 px-2.5 py-1 text-xs font-medium text-parchment-50 hover:bg-oxblood-800"
                                >
                                  <BookOpen size={12} />
                                  Open Block
                                </Link>
                              )}
                              <a
                                href={googleCalendarUrlForSprintBlock(sprint, block, originUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2 py-1 text-xs text-ink-700 hover:bg-parchment-100"
                                title="Add this block to Google Calendar"
                              >
                                <CalendarPlus size={12} />
                                GCal
                              </a>
                            </div>
                          </div>

                          <input
                            type="text"
                            defaultValue={block.takeaway ?? ""}
                            onBlur={(e) => {
                              if (e.target.value !== (block.takeaway ?? "")) {
                                handleSaveBlockTakeaway(sprint, block.id, e.target.value);
                              }
                            }}
                            placeholder="1-line takeaway after finishing this block…"
                            className="mt-2 w-full rounded-sm border border-ink-500/15 bg-transparent px-2.5 py-1 text-xs text-ink-700 placeholder:text-ink-400 focus:border-oxblood-700/40 focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Right: Create 1–2 Day Intense Sprint */}
          <form onSubmit={handleCreateSprint} className="lg:col-span-5 ml-card h-fit p-5 space-y-4">
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
                1–2 Day Deep Immersion
              </p>
              <h2 className="mt-1 font-display text-2xl">Create Intense Sprint</h2>
              <p className="mt-1 text-xs text-ink-600">
                Choose 1 or 2 books and we&apos;ll divide them into page-ranged Morning, Afternoon, and Evening blocks.
              </p>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Book 1 (From Your Library)
              </label>
              <select
                value={sprintBook1}
                onChange={(e) => setSprintBook1(e.target.value)}
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
              >
                <option value="">— Select Book 1 —</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} {b.page_count ? `(${b.page_count} pp.)` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Book 2 (Optional — for 2-Book Sprint)
              </label>
              <select
                value={sprintBook2}
                onChange={(e) => setSprintBook2(e.target.value)}
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
              >
                <option value="">— Single-book immersion —</option>
                {books
                  .filter((b) => b.id !== sprintBook1)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} {b.page_count ? `(${b.page_count} pp.)` : ""}
                    </option>
                  ))}
              </select>
            </div>

            {!sprintBook1 && !sprintBook2 && (
              <div>
                <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                  Or Enter Physical / External Book Title
                </label>
                <input
                  value={sprintCustomTitle}
                  onChange={(e) => setSprintCustomTitle(e.target.value)}
                  placeholder="e.g. Deep Work (physical copy)"
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
                />
              </div>
            )}

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Project Title (Optional)
              </label>
              <input
                value={sprintTitle}
                onChange={(e) => setSprintTitle(e.target.value)}
                placeholder="e.g. Weekend Business Breakthrough Sprint"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Outcome Goal
              </label>
              <input
                value={sprintGoal}
                onChange={(e) => setSprintGoal(e.target.value)}
                placeholder="e.g. Extract 5 actionable upgrades for my offer & pricing"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Start Date
                </label>
                <input
                  type="date"
                  value={sprintStart}
                  onChange={(e) => setSprintStart(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-2 text-xs text-ink-900"
                />
              </div>
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Length
                </label>
                <select
                  value={sprintDays}
                  onChange={(e) => setSprintDays(Number(e.target.value) as 1 | 2 | 3)}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-2 text-xs text-ink-900"
                >
                  <option value={1}>1 Day</option>
                  <option value={2}>2 Days</option>
                  <option value={3}>3 Days</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-600">
                  Hours / Day
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={2}
                  max={10}
                  value={sprintHours}
                  onChange={(e) => setSprintHours(Number(e.target.value))}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2 py-2 text-xs text-ink-900"
                />
              </div>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Recurring Cadence Note
              </label>
              <input
                value={sprintRecurrence}
                onChange={(e) => setSprintRecurrence(e.target.value)}
                placeholder="e.g. Monthly first weekend, Biweekly Sat–Sun"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full justify-center"
              disabled={savingSprint || (!sprintBook1 && !sprintBook2 && !sprintCustomTitle.trim())}
            >
              <Zap size={14} />
              Generate &amp; Launch Sprint
            </Button>
          </form>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 3: WHOLESOME LIFE-BALANCE RADAR & ROTATION                    */}
      {/* ================================================================= */}
      {tab === "balance" && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Radar Card */}
          <div className="lg:col-span-5 ml-card p-6 space-y-4">
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
                All-Round Growth Diagnostic
              </p>
              <h2 className="mt-1 font-display text-2xl">Life-Balance Radar</h2>
              <p className="mt-1 text-xs text-ink-600">
                Measures pages and books engaged across 10 core rooms so your growth never becomes one-sided.
              </p>
            </div>

            <LifeBalanceRadar metrics={balanceMetrics} />

            {/* Active Anchor + Rotating Pillar bar */}
            <div className="rounded-sm border ml-hairline bg-parchment-100/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-[0.58rem] uppercase tracking-[0.16em] text-ink-500">
                    Daily Anchor Room
                  </p>
                  <p className="font-display text-lg text-ink-900">
                    {roomLabel(effectiveProfile.daily_anchor_room)}
                  </p>
                </div>
                <span className="ml-chip ml-chip--gold">Every Day</span>
              </div>

              <div className="flex items-center justify-between gap-2 border-t ml-hairline pt-3">
                <div>
                  <p className="font-mono text-[0.58rem] uppercase tracking-[0.16em] text-oxblood-700">
                    Current Rotating Pillar
                  </p>
                  <p className="font-display text-lg text-ink-900">
                    {roomLabel(activePillarRoom)}
                  </p>
                </div>
                <Button type="button" variant="outline" onClick={handleAdvancePillar}>
                  <RefreshCw size={13} />
                  Next Pillar
                </Button>
              </div>
            </div>
          </div>

          {/* Right: Room breakdown + Neglected Alerts + Recommended Next Reads */}
          <div className="lg:col-span-7 space-y-6">
            {neglectedMetrics.length > 0 && (
              <div className="rounded-sm border border-gold-500/40 bg-gold-500/10 p-4">
                <p className="flex items-center gap-2 font-medium text-sm text-ink-900">
                  <AlertCircle size={15} className="text-oxblood-700" />
                  {neglectedMetrics.length} Life Aspect{neglectedMetrics.length === 1 ? "" : "s"} Need Attention
                </p>
                <p className="mt-1 text-xs text-ink-700">
                  Zero reading activity so far in:{" "}
                  <span className="font-medium">
                    {neglectedMetrics.map((m) => m.label).join(", ")}
                  </span>
                  . Rotate one of these into your next weekly slot or consult The Book Prescriber.
                </p>
              </div>
            )}

            {/* Recommended Next Balanced Books */}
            <div className="ml-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
                    Stage-Aligned Recommendations ({stageLabel(effectiveProfile.current_stage)})
                  </p>
                  <h3 className="mt-1 font-display text-xl">
                    Next Books to Balance Your Growth
                  </h3>
                </div>
                <Link
                  href="/library/prescriber"
                  className="font-mono text-xs text-oxblood-700 hover:underline"
                >
                  Ask Prescriber →
                </Link>
              </div>

              {recommendedNextBooks.length === 0 ? (
                <p className="text-sm text-ink-600">
                  Add books across your rooms or ask The Book Prescriber to discover the best books for your neglected rooms.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {recommendedNextBooks.map(({ book, reason, room }) => (
                    <div
                      key={book.id}
                      className="rounded-sm border ml-hairline bg-parchment-50 p-3.5 flex flex-col justify-between gap-2"
                    >
                      <div>
                        <span className="ml-chip">{reason}</span>
                        <h4 className="mt-2 font-display text-lg leading-snug text-ink-900">
                          {book.title}
                        </h4>
                        <p className="text-xs text-ink-600">{book.authors?.join(", ")}</p>
                      </div>
                      <div className="flex items-center gap-2 pt-2">
                        <Link
                          href={`/book/${book.id}/read`}
                          className="inline-flex items-center gap-1 rounded-sm bg-oxblood-700 px-2.5 py-1 text-xs text-parchment-50 hover:bg-oxblood-800"
                        >
                          <BookOpen size={12} />
                          Read
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setSlotBookId(book.id);
                            setSlotRoom(room);
                            setSlotStream("rotating_pillar");
                            setSlotLabel(`Balanced · ${book.title.slice(0, 34)}`);
                            setTab("timetable");
                          }}
                          className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2.5 py-1 text-xs text-ink-800 hover:bg-parchment-100"
                        >
                          <CalendarPlus size={12} />
                          Schedule
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Room Matrix Table */}
            <div className="ml-card p-5">
              <p className="mb-3 font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
                Room-by-Room Balance Breakdown
              </p>
              <div className="space-y-2.5">
                {balanceMetrics.map((m) => (
                  <div key={m.room}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink-900">
                        {m.label}{" "}
                        {m.isAnchor && (
                          <span className="ml-1 font-mono text-[0.58rem] uppercase text-oxblood-700">
                            (Daily Anchor)
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[0.65rem] text-ink-600">
                        {m.pagesRead} pp. read · {m.libraryCount} in library
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-parchment-200">
                      <div
                        className={
                          "h-full transition-all " +
                          (m.isAnchor ? "bg-gold-500" : "bg-oxblood-700")
                        }
                        style={{ width: `${m.score}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 4: PERSONAL LIFE PROFILE & REMINDER CHANNELS                  */}
      {/* ================================================================= */}
      {tab === "profile" && (
        <form onSubmit={handleSaveProfile} className="ml-card max-w-3xl p-6 space-y-6">
          <div>
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
              Personal Growth Configuration
            </p>
            <h2 className="mt-1 font-display text-2xl">
              Life Stage, Rotation Pillars &amp; External Reminders
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Current Life Stage
              </label>
              <select
                value={profileDraft.current_stage}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    current_stage: e.target.value as LifeStage,
                  }))
                }
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              >
                {Object.entries(LIFE_STAGES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Daily Anchor Room (Non-Negotiable Daily Habit)
              </label>
              <select
                value={profileDraft.daily_anchor_room}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    daily_anchor_room: e.target.value as Room,
                  }))
                }
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              >
                {ROOM_KEYS.map((r) => (
                  <option key={r} value={r}>
                    {ROOMS[r].label} ({ROOMS[r].desc})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Daily Reading Target (min)
              </label>
              <input
                type="number"
                min={10}
                max={480}
                value={profileDraft.daily_minutes_target}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    daily_minutes_target: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Intense Sprint Cadence
              </label>
              <select
                value={profileDraft.sprint_cadence}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    sprint_cadence: e.target.value as SprintCadence,
                  }))
                }
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              >
                <option value="weekly">Weekly (1–2 day sprint every week)</option>
                <option value="biweekly">Biweekly (Every 2 weeks)</option>
                <option value="monthly">Monthly (Once a month)</option>
                <option value="custom">Custom / As Prescribed</option>
              </select>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Weeks Per Rotating Book
              </label>
              <input
                type="number"
                min={1}
                max={12}
                value={profileDraft.rotation_weeks_per_book}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    rotation_weeks_per_book: Number(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>
          </div>

          {/* Worldview lens */}
          <div>
            <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
              Preferred Perspectives (Guides The Book Prescriber)
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {(Object.entries(CULTURAL_CONTEXTS) as Array<[CulturalContext, string]>).map(
                ([key, label]) => {
                  const selected = (profileDraft.worldview_preference ?? []).includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setProfileDraft((p) => {
                          const cur = p.worldview_preference ?? [];
                          return {
                            ...p,
                            worldview_preference: cur.includes(key)
                              ? cur.filter((x) => x !== key)
                              : [...cur, key],
                          };
                        })
                      }
                      className={
                        "rounded-sm border px-3 py-1.5 text-xs transition-colors " +
                        (selected
                          ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
                          : "border-ink-500/25 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                      }
                    >
                      {label}
                    </button>
                  );
                },
              )}
            </div>
          </div>

          {/* Rotating Pillars multi-select */}
          <div>
            <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
              Rotating Growth Pillars (Rooms You Cycle Through)
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {ROOM_KEYS.filter((r) => r !== profileDraft.daily_anchor_room).map((room) => {
                const selected = profileDraft.rotating_pillars.includes(room);
                return (
                  <button
                    key={room}
                    type="button"
                    onClick={() =>
                      setProfileDraft((p) => ({
                        ...p,
                        rotating_pillars: p.rotating_pillars.includes(room)
                          ? p.rotating_pillars.filter((x) => x !== room)
                          : [...p.rotating_pillars, room],
                      }))
                    }
                    className={
                      "rounded-sm border px-3 py-1.5 text-xs transition-colors " +
                      (selected
                        ? "border-forest-600 bg-forest-50 text-forest-700 font-medium"
                        : "border-ink-500/20 bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                    }
                  >
                    {ROOMS[room].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* External Reminder Contacts */}
          <div className="grid grid-cols-1 gap-4 border-t ml-hairline pt-4 sm:grid-cols-2">
            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                WhatsApp Phone (International, e.g. 2348012345678)
              </label>
              <input
                type="tel"
                value={profileDraft.whatsapp_phone ?? ""}
                onChange={(e) =>
                  setProfileDraft((p) => ({ ...p, whatsapp_phone: e.target.value }))
                }
                placeholder="23480..."
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
              <p className="mt-1 text-[0.7rem] text-ink-500">
                Powers 1-click WhatsApp self-reminders and buddy check-ins.
              </p>
            </div>
            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Reminder Email
              </label>
              <input
                type="email"
                value={profileDraft.reminder_email ?? userDoc?.email ?? ""}
                onChange={(e) =>
                  setProfileDraft((p) => ({ ...p, reminder_email: e.target.value }))
                }
                placeholder="you@example.com"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={savingProfile}>
              <Clock size={14} />
              {savingProfile ? "Saving Profile…" : "Save Growth Profile"}
            </Button>
          </div>
        </form>
      )}
    </main>
  );
}

function KpiCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="ml-card p-4">
      <p className="font-mono text-[0.6rem] uppercase tracking-[0.18em] text-ink-500">
        {label}
      </p>
      <p className="mt-2 font-display text-3xl tracking-tight text-ink-900">{value}</p>
      <p className="mt-0.5 truncate text-xs text-ink-600">{sub}</p>
    </div>
  );
}
