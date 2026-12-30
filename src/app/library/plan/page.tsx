"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Download,
  Mail,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Stethoscope,
  Trash2,
  Zap,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookCover } from "@/components/library/BookCover";
import { LifeBalanceRadar } from "@/components/planning/LifeBalanceRadar";
import {
  GrowthCheckupModal,
  type CheckupModalMode,
} from "@/components/planning/GrowthCheckupModal";
import { QuickPcBookUploadModal } from "@/components/planning/QuickPcBookUploadModal";
import {
  ReadingStatusPill,
  SpiritualBalanceView,
} from "@/components/planning/SpiritualBalanceView";
import { Button } from "@/components/ui/Button";
import { SearchableBookPicker } from "@/components/ui/SearchableBookPicker";
import { StudioDialog } from "@/components/ui/StudioDialog";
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
  addWishlistItem,
  watchUserWishlist,
} from "@/lib/prescriptions";
import {
  removeGrowthTarget,
  saveLifeAreaPulseResult,
  saveSpiritualCheckupResult,
  upsertGrowthTarget,
  watchGrowthAssessment,
} from "@/lib/growth-assessments";
import { createNote, emptyAnchor } from "@/lib/notes";
import {
  classifyBookReadingState,
  computeSpiritualBalance,
  type OutsideGapFiller,
} from "@/lib/spiritual-framework";
import type { PcSpiritualBook } from "@/lib/spiritual-pc-catalog";
import {
  CULTURAL_CONTEXTS,
  LIFE_STAGES,
  ROOMS,
  ROOM_KEYS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_PILLAR_KEYS,
  roomLabel,
  stageLabel,
  type CulturalContext,
  type LifeStage,
  type Room,
} from "@/lib/taxonomy";
import type {
  Book,
  BookWishlistItem,
  GrowthAssessmentDoc,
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
  rotating_pillar: "Growth Pillar",
  prescription: "Prescription",
  academic: "Academic",
  free: "Free Read",
};

export default function ReadingPlanPage() {
  return (
    <AuthGuard>
      <Header />
      <Suspense
        fallback={
          <main className="mx-auto max-w-6xl px-6 py-12 text-sm text-ink-500">
            Loading your Reading Plan…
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectBookId = searchParams.get("bookId") ?? "";
  const urlTab = searchParams.get("tab");
  const urlFocus = searchParams.get("focus");

  const [tab, setTab] = useState<PlanTab>(() =>
    urlTab === "balance" || urlTab === "sprints" || urlTab === "profile"
      ? urlTab
      : urlFocus === "spiritual"
        ? "balance"
        : "timetable",
  );
  const [balanceFocus, setBalanceFocus] = useState<"all" | "spiritual">(() =>
    urlFocus === "spiritual" ? "spiritual" : "all",
  );
  const [localSpiritualIdx, setLocalSpiritualIdx] = useState<number | null>(
    null,
  );
  const [wishlist, setWishlist] = useState<BookWishlistItem[]>([]);
  const [wishlistBusyId, setWishlistBusyId] = useState<string | null>(null);
  const [uploadPcBook, setUploadPcBook] = useState<PcSpiritualBook | null>(
    null,
  );
  const [expandedRoom, setExpandedRoom] = useState<Room | null>(null);
  const [growthAssessment, setGrowthAssessment] =
    useState<GrowthAssessmentDoc | null>(null);
  const [checkupMode, setCheckupMode] = useState<CheckupModalMode | null>(null);
  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [sprints, setSprints] = useState<ReadingSprint[]>([]);
  const [liveUser, setLiveUser] = useState<UserDoc | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Clean Modal Builders (instead of permanent giant forms!)
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [sprintModalOpen, setSprintModalOpen] = useState(false);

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
  const [sprintDays, setSprintDays] = useState<number>(2);
  const [sprintHours, setSprintHours] = useState(3);
  const [sprintRecurrence, setSprintRecurrence] = useState(
    "Every 2 weeks (Weekend Immersion)",
  );
  const [savingSprint, setSavingSprint] = useState(false);

  // Editable Profile State
  const [profileDraft, setProfileDraft] =
    useState<LifeProfile>(DEFAULT_LIFE_PROFILE);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileInitialized, setProfileInitialized] = useState(false);

  const originUrl =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://my-library-gold.vercel.app";

  useEffect(() => {
    listBooks({ status: "published" }).then(setBooks).catch(() => {});
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      watchUserProgress(firebaseUser.uid, setProgressDocs),
      watchTimetableSlots(firebaseUser.uid, setSlots),
      watchReadingSprints(firebaseUser.uid, setSprints),
      watchUserWishlist(firebaseUser.uid, setWishlist),
      watchGrowthAssessment(firebaseUser.uid, setGrowthAssessment),
      onSnapshot(
        doc(db, "users", firebaseUser.uid),
        (snap) => {
          if (snap.exists()) setLiveUser(snap.data() as UserDoc);
        },
        (err) => console.warn("[plan] user snapshot error:", err),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  // Hydrate local fallback for active Spiritual Pillar rotation index
  useEffect(() => {
    if (!firebaseUser || typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(
        `ml.spiritualPillarIdx.${firebaseUser.uid}`,
      );
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed < 7) {
          setLocalSpiritualIdx(parsed);
        }
      }
    } catch {}
  }, [firebaseUser]);

  // React to URL deep links (?tab=balance&focus=spiritual)
  useEffect(() => {
    if (urlTab === "balance" || urlTab === "sprints" || urlTab === "profile" || urlTab === "timetable") {
      setTab(urlTab);
    } else if (urlFocus === "spiritual") {
      setTab("balance");
    }
    if (urlFocus === "spiritual") {
      setBalanceFocus("spiritual");
    }
  }, [urlTab, urlFocus]);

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

  // Apply ?bookId=... pre-selection and open the clean Add Block modal
  useEffect(() => {
    if (!preselectBookId || books.length === 0) return;
    const found = books.find((b) => b.id === preselectBookId);
    if (!found) return;
    setSlotBookId(found.id);
    setSlotLabel(found.title.slice(0, 42));
    if (found.rooms?.[0]) setSlotRoom(found.rooms[0]);
    setSprintBook1(found.id);
    setSprintTitle(`2-Day Sprint: ${found.title}`);
    setSlotModalOpen(true);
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
    () =>
      computeRoomBalance(
        books,
        progressDocs,
        effectiveProfile.daily_anchor_room,
      ),
    [books, progressDocs, effectiveProfile.daily_anchor_room],
  );

  const activeSpiritualIndex =
    effectiveProfile.active_spiritual_pillar_index ?? localSpiritualIdx ?? 0;

  const spiritualSummary = useMemo(
    () => computeSpiritualBalance(books, progressDocs, activeSpiritualIndex),
    [books, progressDocs, activeSpiritualIndex],
  );

  const balancedActiveRoomsCount = balanceMetrics.filter(
    (m) => !m.isNeglected,
  ).length;
  const neglectedMetrics = balanceMetrics.filter((m) => m.isNeglected);

  const activePillarRoom: Room =
    effectiveProfile.rotating_pillars[
      (effectiveProfile.active_pillar_index ?? 0) %
        Math.max(1, effectiveProfile.rotating_pillars.length)
    ] ?? "counting_room";

  const recommendedNextBooks = useMemo(() => {
    const weakRoomsFromPulse =
      growthAssessment?.life_areas?.top_weak_rooms?.map((w) => w.room) ?? [];
    const targetRooms = Array.from(
      new Set<Room>([
        ...weakRoomsFromPulse,
        activePillarRoom,
        ...neglectedMetrics.map((m) => m.room),
      ]),
    );
    const picked: Array<{ room: Room; book: Book; reason: string }> = [];
    const seenBookIds = new Set<string>();

    for (const room of targetRooms) {
      const candidates = books
        .filter((b) => {
          if (seenBookIds.has(b.id)) return false;
          if (!(b.rooms ?? []).includes(room)) return false;
          const reading = classifyBookReadingState(b, progressMap.get(b.id));
          return reading.state !== "completed" && reading.state !== "reflect";
        })
        .sort((a, b) => {
          const aUnread =
            classifyBookReadingState(a, progressMap.get(a.id)).state ===
            "not_started"
              ? 0
              : 1;
          const bUnread =
            classifyBookReadingState(b, progressMap.get(b.id)).state ===
            "not_started"
              ? 0
              : 1;
          if (aUnread !== bUnread) return aUnread - bUnread;
          const aStage = (a.life_stages ?? []).includes(
            effectiveProfile.current_stage,
          )
            ? 1
            : 0;
          const bStage = (b.life_stages ?? []).includes(
            effectiveProfile.current_stage,
          )
            ? 1
            : 0;
          return bStage - aStage;
        });

      if (candidates[0]) {
        seenBookIds.add(candidates[0].id);
        const livedScore = growthAssessment?.life_areas?.room_scores?.[room];
        picked.push({
          room,
          book: candidates[0],
          reason:
            typeof livedScore === "number" && livedScore < 74
              ? `Weak Area (${livedScore}%) · ${roomLabel(room).replace(/^The /, "")}`
              : room === activePillarRoom
                ? `Active Pillar · ${roomLabel(room).replace(/^The /, "")}`
                : `Balances ${roomLabel(room).replace(/^The /, "")}`,
        });
      }
      if (picked.length >= 4) break;
    }
    return picked;
  }, [
    books,
    progressMap,
    activePillarRoom,
    neglectedMetrics,
    effectiveProfile.current_stage,
    growthAssessment?.life_areas,
  ]);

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
        label: `Morning Anchor · ${roomLabel(anchorRoom).replace(/^The /, "")}`,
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
        label: `Growth Focus · ${roomLabel(activePillarRoom).replace(/^The /, "")}`,
        stream: "rotating_pillar",
        room: activePillarRoom,
        book_id: pillarBook?.id ?? null,
        book_title: pillarBook?.title,
        days_of_week: [1, 2, 3, 4, 5],
        start_time: "20:00",
        duration_minutes: Math.max(
          25,
          (effectiveProfile.daily_minutes_target || 45) - 20,
        ),
        target_pages: 20,
        reminder_channels: ["in_app", "gcal", "whatsapp"],
        active: true,
      });
      flash("Created your Morning Anchor + Evening Growth timetable!");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not seed timetable — please try again.");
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
          `${STREAM_LABELS[slotStream]} · ${roomLabel(slotRoom).replace(/^The /, "")}`,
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
      setSlotModalOpen(false);
      flash("Added block to your Reading Timetable.");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not add timetable block.");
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
          `${sprintDays}-Day Sprint: ${chosenBooks
            .map((b) => b.title)
            .join(" + ")
            .slice(0, 60)}`,
        goal_summary:
          sprintGoal.trim() ||
          `Finish ${chosenBooks.length} high-impact book${
            chosenBooks.length > 1 ? "s" : ""
          } in ${sprintDays} focused day${sprintDays > 1 ? "s" : ""}.`,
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
      setSprintModalOpen(false);
      setTab("sprints");
      flash("Intense Reading Sprint launched!");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not create reading sprint.");
    } finally {
      setSavingSprint(false);
    }
  }

  async function handleToggleSprintBlock(
    sprint: ReadingSprint,
    blockId: string,
  ) {
    const nextBlocks = sprint.blocks.map((b) => {
      if (b.id !== blockId) return b;
      const nextCompleted = !b.completed;
      if (nextCompleted) {
        return { ...b, completed: true, completed_at_ms: Date.now() };
      }
      const { completed_at_ms: _removed, ...rest } = b;
      void _removed;
      return { ...rest, completed: false };
    });
    const allDone = nextBlocks.every((b) => b.completed);
    await updateReadingSprint(sprint.id, {
      blocks: nextBlocks,
      status: allDone
        ? "completed"
        : sprint.status === "completed"
          ? "active"
          : sprint.status,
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
    flash(
      `Rotated to next Growth Pillar: ${roomLabel(
        nextProfile.rotating_pillars[nextIdx],
      )}.`,
    );
  }

  async function handleRotateSpiritualPillar(nextIndex: number) {
    if (!firebaseUser) return;
    const safeIdx =
      ((nextIndex % SPIRITUAL_PILLAR_KEYS.length) +
        SPIRITUAL_PILLAR_KEYS.length) %
      SPIRITUAL_PILLAR_KEYS.length;
    setLocalSpiritualIdx(safeIdx);
    try {
      window.localStorage.setItem(
        `ml.spiritualPillarIdx.${firebaseUser.uid}`,
        String(safeIdx),
      );
    } catch {}
    const nextProfile: LifeProfile = {
      ...effectiveProfile,
      active_spiritual_pillar_index: safeIdx,
    };
    setProfileDraft(nextProfile);
    try {
      await saveLifeProfile(firebaseUser.uid, nextProfile);
    } catch {
      // Local state still persists cleanly
    }
    const pillarKey = SPIRITUAL_PILLAR_KEYS[safeIdx];
    const p = SPIRITUAL_PILLARS[pillarKey];
    flash(`Spiritual rotation set to Pillar ${p.order}: ${p.shortLabel}.`);
  }

  async function handleAddGapFillerToWishlist(gf: OutsideGapFiller) {
    if (!firebaseUser || wishlistBusyId) return;
    setWishlistBusyId(gf.id);
    try {
      const p = SPIRITUAL_PILLARS[gf.pillar];
      await addWishlistItem(firebaseUser.uid, {
        title: gf.title,
        authors: gf.authors,
        why_needed: `[Spiritual Pillar ${p.order} · ${p.shortLabel} — ${gf.gapTag}] ${gf.whyNeeded}`,
        source: "balanced_plan",
        suggested_room: "chapel",
        suggested_domain: "spiritual_development",
        priority: gf.priority,
      });
      flash(`Added "${gf.title}" to your Acquisition Wishlist!`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not add book to wishlist.");
    } finally {
      setWishlistBusyId(null);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || savingProfile) return;
    setSavingProfile(true);
    try {
      const nextPhone = (profileDraft.whatsapp_phone ?? "").trim().slice(0, 32);
      const prevPhone = (effectiveProfile.whatsapp_phone ?? "").trim();
      // Route WhatsApp phone edits through /api/whatsapp/status so duplicate-number
      // uniqueness is enforced identically to the Coach setup modal.
      if (nextPhone !== prevPhone) {
        const token = await firebaseUser.getIdToken();
        const res = await fetch("/api/whatsapp/status", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ whatsappPhone: nextPhone }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          throw new Error(
            data.error || `Could not save WhatsApp number (HTTP ${res.status})`,
          );
        }
      }
      await saveLifeProfile(firebaseUser.uid, {
        ...profileDraft,
        whatsapp_phone: nextPhone,
      });
      flash("Saved your Growth Profile & reminder channels.");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not save profile preferences.");
    } finally {
      setSavingProfile(false);
    }
  }

  function buildWhatsAppTodayMessage(): string {
    const lines = [
      `📖 My Reading Plan (${localYmd(new Date())})`,
      ...todaySlots.map(
        (s) =>
          `• ${s.start_time} (${s.duration_minutes}m) — ${s.label}${
            s.book_title ? `: ${s.book_title}` : ""
          }`,
      ),
      activeSprints[0]
        ? `⚡ Active Sprint: ${activeSprints[0].title} (${
            activeSprints[0].blocks.filter((b) => b.completed).length
          }/${activeSprints[0].blocks.length} blocks done)`
        : null,
      `Open Studio: ${originUrl}/library/plan`,
    ].filter(Boolean);
    return lines.join("\n");
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 lg:pt-8">
      {/* ================================================================= */}
      {/* CLEAN WORKSPACE HEADER + MODAL TRIGGERS                           */}
      {/* ================================================================= */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-sans text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Plan, Timetable &amp; Sprints
          </h1>
          <p className="mt-0.5 text-sm text-ink-500">
            Daily reading rhythm + 1–2 day immersion projects across every area
            of your life.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {slots.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => downloadTimetableIcs(slots, originUrl)}
            >
              <Download size={13} />
              .ics Calendar
            </Button>
          )}
          <a
            href={whatsappDeepLink(
              effectiveProfile.whatsapp_phone,
              buildWhatsAppTodayMessage(),
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-forest-600/25 bg-forest-50 px-3 py-1.5 text-xs font-semibold text-forest-700 hover:bg-forest-100"
          >
            <MessageCircle size={13} />
            WhatsApp
          </a>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setSlotModalOpen(true)}
          >
            <Plus size={14} />
            Add Block
          </Button>
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={() => setSprintModalOpen(true)}
          >
            <Zap size={14} />
            New 1–2d Sprint
          </Button>
        </div>
      </header>

      {toast && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-forest-600/25 bg-forest-50 px-4 py-3 text-xs font-medium text-forest-700">
          <CheckCircle2 size={15} />
          {toast}
        </div>
      )}

      {/* ================================================================= */}
      {/* COMPACT BENTO SUMMARY STRIP                                       */}
      {/* ================================================================= */}
      <section className="mb-6 grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <MetricTile
          icon={Clock}
          badge="bg-blue-500/12 text-blue-600"
          label="Today's Rhythm"
          value={`${todayScheduledMinutes}m`}
          sub={`${todaySlots.length} block${todaySlots.length === 1 ? "" : "s"} on ${DAY_LABELS[todayDow]}`}
        />
        <MetricTile
          icon={Zap}
          badge="bg-amber-500/14 text-amber-600"
          label="Active Sprints"
          value={String(activeSprints.length)}
          sub={`Cadence: ${effectiveProfile.sprint_cadence}`}
        />
        <MetricTile
          icon={Compass}
          badge="bg-emerald-500/12 text-emerald-600"
          label="Life Balance"
          value={`${balancedActiveRoomsCount}/10`}
          sub={`Anchor: ${roomLabel(effectiveProfile.daily_anchor_room).replace(/^The /, "")}`}
        />
        <MetricTile
          icon={Sparkles}
          badge="bg-violet-500/12 text-violet-600"
          label="Life Stage"
          value={
            stageLabel(effectiveProfile.current_stage).split("—")[1]?.trim() ??
            stageLabel(effectiveProfile.current_stage)
          }
          sub={stageLabel(effectiveProfile.current_stage).split("—")[0].trim()}
        />
      </section>

      {/* ================================================================= */}
      {/* SEGMENTED NAVIGATION PILLS                                        */}
      {/* ================================================================= */}
      <div className="mb-6 flex flex-wrap items-center gap-1 rounded-xl bg-parchment-100 p-1 w-fit">
        {(
          [
            { id: "timetable", label: "Daily Timetable", icon: Calendar },
            {
              id: "sprints",
              label: `1–2 Day Sprints (${activeSprints.length})`,
              icon: Zap,
            },
            { id: "balance", label: "Life-Balance Radar", icon: Compass },
            { id: "profile", label: "Preferences", icon: Sliders },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
              (tab === id
                ? "bg-surface text-ink-900 shadow-2xs"
                : "text-ink-500 hover:text-ink-800")
            }
          >
            <Icon size={14} className={tab === id ? "text-oxblood-600" : ""} />
            {label}
          </button>
        ))}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: DAILY TIMETABLE (VISUAL TIMELINE — NO GIANT RAW FORM!)     */}
      {/* ================================================================= */}
      {tab === "timetable" && (
        <section className="space-y-4">
          {slots.length === 0 ? (
            <div className="ml-card mx-auto max-w-xl px-6 py-12 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-oxblood-50 text-oxblood-600">
                <Calendar size={22} />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-sans text-lg font-bold text-ink-900">
                  Set your daily reading rhythm
                </h2>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-500">
                  Create a 2-block balanced rhythm (Morning Anchor + Evening
                  Growth Pillar) in one tap, or design custom reading blocks
                  that sync straight to Google Calendar &amp; WhatsApp.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <Button
                  type="button"
                  variant="primary"
                  disabled={savingSlot}
                  onClick={handleSeedDefaultTimetable}
                >
                  <Sparkles size={14} />
                  Auto-Create Morning + Evening Rhythm
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSlotModalOpen(true)}
                >
                  <Plus size={14} />
                  Custom Block
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {slots.map((slot) => {
                const isToday =
                  slot.active && slot.days_of_week.includes(todayDow);
                const linkedBook = slot.book_id
                  ? bookMap.get(slot.book_id)
                  : undefined;
                return (
                  <div
                    key={slot.id}
                    className={
                      "ml-card flex flex-col justify-between gap-4 p-5 transition-opacity " +
                      (!slot.active
                        ? "opacity-55"
                        : isToday
                          ? "ring-1 ring-oxblood-600/25"
                          : "")
                    }
                  >
                    <div className="flex items-start gap-3.5">
                      {linkedBook && (
                        <Link
                          href={`/book/${linkedBook.id}`}
                          className="h-16 w-11 flex-shrink-0 overflow-hidden rounded-lg bg-parchment-100 shadow-2xs"
                        >
                          <BookCover
                            url={linkedBook.cover_url}
                            alt={linkedBook.title}
                            title={linkedBook.title}
                            authors={linkedBook.authors}
                            room={linkedBook.rooms?.[0]}
                          />
                        </Link>
                      )}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-lg bg-oxblood-50 px-2 py-0.5 font-mono text-xs font-semibold text-oxblood-700">
                            {slot.start_time}
                          </span>
                          <span className="ml-chip">
                            {slot.duration_minutes}m
                          </span>
                          <span className="ml-chip">
                            {STREAM_LABELS[slot.stream]}
                          </span>
                          {isToday && (
                            <span className="ml-chip ml-chip--forest">
                              Today
                            </span>
                          )}
                        </div>

                        <h3 className="font-sans text-base font-bold text-ink-900">
                          {slot.label}
                        </h3>
                        {(linkedBook?.title || slot.book_title) && (
                          <p className="truncate text-xs text-ink-500">
                            {linkedBook?.title ?? slot.book_title}
                            {slot.target_pages
                              ? ` · Target ${slot.target_pages} pp.`
                              : ""}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-1 pt-1">
                          {DAY_LABELS.map((d, idx) => {
                            const on = slot.days_of_week.includes(idx);
                            return (
                              <span
                                key={d}
                                className={
                                  "rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold " +
                                  (on
                                    ? "bg-ink-900 text-surface"
                                    : "bg-parchment-100 text-ink-400")
                                }
                              >
                                {d}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t ml-hairline pt-3">
                      <div className="flex items-center gap-1.5">
                        {slot.book_id && (
                          <Link
                            href={`/book/${slot.book_id}/read?minutes=${slot.duration_minutes}`}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                          >
                            <Play size={12} className="fill-current" />
                            Start
                          </Link>
                        )}
                        <a
                          href={googleCalendarUrlForSlot(slot, originUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Add recurring event to Google Calendar"
                          className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-parchment-100"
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
                              slot.book_id
                                ? `/book/${slot.book_id}/read?minutes=${slot.duration_minutes}`
                                : "/library/plan"
                            }`,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="WhatsApp reminder"
                          className="rounded-lg border ml-hairline bg-surface p-1.5 text-forest-700 hover:bg-forest-50"
                        >
                          <MessageCircle size={14} />
                        </a>
                        <a
                          href={emailReminderLink(
                            effectiveProfile.reminder_email ?? userDoc?.email,
                            `Reading Block: ${slot.label}`,
                            `Block: ${slot.label} at ${slot.start_time} (${slot.duration_minutes} min)\nBook: ${
                              slot.book_title ?? "Chosen from shelf"
                            }\nOpen: ${originUrl}/library/plan`,
                          )}
                          title="Email reminder"
                          className="rounded-lg border ml-hairline bg-surface p-1.5 text-ink-600 hover:bg-parchment-100"
                        >
                          <Mail size={14} />
                        </a>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateTimetableSlot(slot.id, {
                              active: !slot.active,
                            })
                          }
                          className="rounded-lg px-2.5 py-1 text-xs font-medium text-ink-600 hover:bg-parchment-100"
                        >
                          {slot.active ? "Pause" : "Resume"}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTimetableSlot(slot.id)}
                          aria-label="Delete slot"
                          className="rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-red-600"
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
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: INTENSE READING SPRINTS (1–2 DAY PROJECTS)                 */}
      {/* ================================================================= */}
      {tab === "sprints" && (
        <section className="space-y-4">
          {sprints.length === 0 ? (
            <div className="ml-card mx-auto max-w-xl px-6 py-12 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600">
                <Zap size={22} />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-sans text-lg font-bold text-ink-900">
                  Launch a 1–2 Day Reading Sprint
                </h2>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-500">
                  Finish 1 or 2 transformative books over a focused weekend. We
                  automatically break each book into Morning, Afternoon, and
                  Evening page-ranged blocks.
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                onClick={() => setSprintModalOpen(true)}
              >
                <Zap size={14} />
                Create Intense Sprint
              </Button>
            </div>
          ) : (
            <div className="space-y-5">
              {sprints.map((sprint) => {
                const doneCount = sprint.blocks.filter(
                  (b) => b.completed,
                ).length;
                const totalCount = Math.max(1, sprint.blocks.length);
                const pct = Math.round((doneCount / totalCount) * 100);
                return (
                  <div key={sprint.id} className="ml-card p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b ml-hairline pb-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={
                              "ml-chip capitalize " +
                              (sprint.status === "completed"
                                ? "ml-chip--forest"
                                : sprint.status === "active"
                                  ? "ml-chip--accent"
                                  : "")
                            }
                          >
                            {sprint.status}
                          </span>
                          <span className="text-xs font-medium text-ink-500">
                            {sprint.start_date} → {sprint.end_date}
                          </span>
                          {sprint.recurrence_note && (
                            <span className="ml-chip ml-chip--gold">
                              {sprint.recurrence_note}
                            </span>
                          )}
                        </div>
                        <h3 className="pt-1 font-sans text-lg font-bold text-ink-900">
                          {sprint.title}
                        </h3>
                        {sprint.goal_summary && (
                          <p className="text-xs text-ink-500">
                            {sprint.goal_summary}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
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
                          className="ml-input !w-auto !py-1.5 !text-xs"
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
                          className="rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-red-600"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs text-ink-500">
                        <span>
                          {doneCount} of {sprint.blocks.length} blocks completed
                        </span>
                        <span className="font-semibold text-ink-800">
                          {pct}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-parchment-100">
                        <div
                          className="h-full rounded-full bg-oxblood-600 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Blocks Grid */}
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {sprint.blocks.map((block) => (
                        <div
                          key={block.id}
                          className={
                            "rounded-xl border ml-hairline p-3.5 transition-colors " +
                            (block.completed
                              ? "bg-forest-50/50"
                              : "bg-parchment-50/60")
                          }
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleSprintBlock(sprint, block.id)
                                }
                                className={
                                  "mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border transition-colors " +
                                  (block.completed
                                    ? "border-forest-600 bg-forest-600 text-white"
                                    : "border-ink-400 bg-surface hover:border-oxblood-600")
                                }
                                aria-label="Toggle block completion"
                              >
                                {block.completed && <Check size={11} />}
                              </button>
                              <div className="min-w-0">
                                <p className="text-[11px] font-medium text-ink-500">
                                  {block.day_date} · {block.start_time} ·{" "}
                                  {block.duration_minutes}m
                                </p>
                                <p
                                  className={
                                    "mt-0.5 text-sm font-semibold " +
                                    (block.completed
                                      ? "line-through text-ink-400"
                                      : "text-ink-900")
                                  }
                                >
                                  {block.book_title}
                                  {block.page_start && block.page_end
                                    ? ` (pp. ${block.page_start}–${block.page_end})`
                                    : ""}
                                </p>
                                <p className="text-[11px] text-ink-400">
                                  {block.label}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1">
                              {block.book_id && (
                                <Link
                                  href={`/book/${block.book_id}/read?minutes=${block.duration_minutes}${
                                    block.page_start
                                      ? `&page=${block.page_start}`
                                      : ""
                                  }`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-oxblood-700"
                                >
                                  <BookOpen size={11} />
                                  Open
                                </Link>
                              )}
                              <a
                                href={googleCalendarUrlForSprintBlock(
                                  sprint,
                                  block,
                                  originUrl,
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-lg border ml-hairline bg-surface p-1.5 text-ink-600 hover:bg-parchment-100"
                                title="Add to Google Calendar"
                              >
                                <CalendarPlus size={13} />
                              </a>
                            </div>
                          </div>

                          <input
                            type="text"
                            defaultValue={block.takeaway ?? ""}
                            onBlur={(e) => {
                              if (e.target.value !== (block.takeaway ?? "")) {
                                handleSaveBlockTakeaway(
                                  sprint,
                                  block.id,
                                  e.target.value,
                                );
                              }
                            }}
                            placeholder="Add 1-line takeaway after reading…"
                            className="mt-2.5 w-full rounded-lg border border-transparent bg-surface/80 px-2.5 py-1.5 text-xs text-ink-700 placeholder:text-ink-400 focus:border-oxblood-600/40 focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 3: LIFE-BALANCE RADAR & ROTATION                              */}
      {/* ================================================================= */}
      {tab === "balance" && (
        <section className="space-y-4">
          {/* Single Compact Control Bar: Scope Switcher + Summary Chips */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-parchment-100 p-1">
              <button
                type="button"
                onClick={() => setBalanceFocus("all")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
                  (balanceFocus === "all"
                    ? "bg-surface text-ink-900 shadow-2xs"
                    : "text-ink-500 hover:text-ink-800")
                }
              >
                <Compass
                  size={13}
                  className={balanceFocus === "all" ? "text-oxblood-600" : ""}
                />
                All 10 Life Areas
                <span className="text-[11px] opacity-65">
                  {balancedActiveRoomsCount}/10
                </span>
              </button>
              <button
                type="button"
                onClick={() => setBalanceFocus("spiritual")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
                  (balanceFocus === "spiritual"
                    ? "bg-surface text-ink-900 shadow-2xs"
                    : "text-ink-500 hover:text-ink-800")
                }
              >
                <Sparkles
                  size={13}
                  className={
                    balanceFocus === "spiritual"
                      ? "text-amber-500"
                      : "text-amber-500/75"
                  }
                />
                Spiritual · 7 Pillars
                <span className="text-[11px] opacity-70">
                  {spiritualSummary.activePillarsCount}/7
                </span>
              </button>
            </div>

            {balanceFocus === "spiritual" ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="ml-chip">
                  {spiritualSummary.totalSpiritualBooks} on site · +
                  {spiritualSummary.totalPcOnlyBooks} on PC
                </span>
                <Link
                  href="/library/room/chapel"
                  className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-xs font-semibold text-oxblood-700 hover:bg-parchment-100"
                >
                  The Chapel
                  <ArrowUpRight size={12} />
                </Link>
              </div>
            ) : (
              <p className="text-xs text-ink-500">
                Weighted by{" "}
                <strong className="text-ink-700">Completed books</strong> →{" "}
                <strong className="text-ink-700">95% Reflect</strong> →{" "}
                <strong className="text-ink-700">Reading %</strong>
              </p>
            )}
          </div>

          {balanceFocus === "spiritual" ? (
            <SpiritualBalanceView
              books={books}
              progressDocs={progressDocs}
              activeSpiritualIndex={activeSpiritualIndex}
              onRotateSpiritualPillar={handleRotateSpiritualPillar}
              onScheduleBook={(book) => {
                setSlotBookId(book.id);
                setSlotRoom(book.rooms?.[0] ?? "chapel");
                setSlotStream("anchor");
                setSlotLabel(book.title.slice(0, 38));
                setSlotModalOpen(true);
              }}
              onSchedulePcBook={(pcBook) => {
                setSlotBookId("");
                setSlotRoom(pcBook.suggestedRoom);
                setSlotStream("anchor");
                setSlotLabel(pcBook.title.slice(0, 42));
                setSlotModalOpen(true);
              }}
              onUploadPcBook={(pcBook) => setUploadPcBook(pcBook)}
              wishlist={wishlist}
              onAddGapFillerToWishlist={handleAddGapFillerToWishlist}
              wishlistBusyId={wishlistBusyId}
              assessment={growthAssessment}
              onOpenFullCheckup={() =>
                setCheckupMode({ kind: "spiritual_full" })
              }
              onRecheckPillar={(pillar) =>
                setCheckupMode({ kind: "spiritual_recheck", pillar })
              }
              onConsultPrescriber={() =>
                router.push("/library/prescriber?fromCheckup=spiritual")
              }
              onStartGrowthTarget={async (opts) => {
                if (!firebaseUser) return;
                const next = await upsertGrowthTarget(
                  firebaseUser.uid,
                  growthAssessment,
                  {
                    scope: "spiritual",
                    pillar: opts.pillar,
                    subcategory: opts.subcategory,
                    room: "chapel",
                    book_id: opts.bookId ?? null,
                    book_title: opts.bookTitle,
                    why_reading: opts.whyReading,
                    action_experiment: opts.actionExperiment,
                    baseline_score: opts.baselineScore,
                    current_score: opts.baselineScore,
                  },
                );
                setGrowthAssessment(next);
                if (opts.bookId && opts.actionExperiment) {
                  void createNote(firebaseUser.uid, opts.bookId, {
                    type: "action",
                    body: opts.actionExperiment,
                    done: false,
                    life_domain: "spiritual_development",
                    anchor: emptyAnchor("manual"),
                  }).catch(() => {});
                }
                flash(
                  `Growth Target set for "${opts.bookTitle}" + daily practice added to Coach & Actions!`,
                );
              }}
              onRemoveGrowthTarget={async (targetId) => {
                if (!firebaseUser) return;
                const next = await removeGrowthTarget(
                  firebaseUser.uid,
                  growthAssessment,
                  targetId,
                );
                setGrowthAssessment(next);
              }}
            />
          ) : (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="ml-card p-6 space-y-4 lg:sticky lg:top-6 lg:col-span-5">
                <div>
                  <h2 className="font-sans text-lg font-bold text-ink-900">
                    Wholesome Growth Radar
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Completed books carry primary weight across your 10 core
                    life areas.
                  </p>
                </div>

                <LifeBalanceRadar
                  metrics={balanceMetrics}
                  livedRoomScores={growthAssessment?.life_areas?.room_scores}
                  onRoomClick={(room) => {
                    if (room === "chapel") setBalanceFocus("spiritual");
                  }}
                />

                {/* 10-Area Life Growth Pulse Trigger */}
                <div className="rounded-xl border border-oxblood-600/20 bg-oxblood-50/45 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-900">
                      <Compass size={13} className="text-oxblood-600" />
                      {growthAssessment?.life_areas
                        ? `Whole-Life Pulse #${growthAssessment.life_areas.checkup_count}`
                        : "Where Are You Coming Short?"}
                    </span>
                    {growthAssessment?.life_areas && (
                      <button
                        type="button"
                        onClick={() =>
                          router.push("/library/prescriber?fromCheckup=life")
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-oxblood-700 hover:underline"
                      >
                        <Stethoscope size={11} />
                        Prescriber →
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] leading-snug text-ink-600">
                    {growthAssessment?.life_areas
                      ? "Recommendations on the right now prioritize your lowest-scoring life areas."
                      : "Run a 90-sec 10-Area Pulse so recommendations target your real weaknesses — not just unread rooms."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setCheckupMode({ kind: "life_full" })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                  >
                    <Sparkles size={12} />
                    {growthAssessment?.life_areas
                      ? "Update 10-Area Pulse"
                      : "Take 90-Sec Life Pulse"}
                  </button>
                </div>

                <div className="rounded-xl bg-parchment-50 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-ink-500">
                        Daily Anchor
                      </p>
                      <p className="font-sans text-sm font-bold text-ink-900">
                        {roomLabel(effectiveProfile.daily_anchor_room)}
                      </p>
                    </div>
                    {effectiveProfile.daily_anchor_room === "chapel" ? (
                      <button
                        type="button"
                        onClick={() => setBalanceFocus("spiritual")}
                        className="ml-chip ml-chip--gold cursor-pointer transition-opacity hover:opacity-85"
                      >
                        7 Pillars ({spiritualSummary.activePillarsCount}/7) →
                      </button>
                    ) : (
                      <span className="ml-chip ml-chip--gold">Daily</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t ml-hairline pt-3">
                    <div>
                      <p className="text-[11px] font-medium text-oxblood-700">
                        Active Rotating Pillar
                      </p>
                      <p className="font-sans text-sm font-bold text-ink-900">
                        {roomLabel(activePillarRoom)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAdvancePillar}
                    >
                      <RefreshCw size={13} />
                      Rotate
                    </Button>
                  </div>
                </div>
              </div>

              <div className="space-y-4 lg:col-span-7">
                {neglectedMetrics.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-gold-50 px-3.5 py-2.5 text-xs">
                    <span className="flex items-center gap-2 text-ink-800">
                      <AlertCircle size={14} className="text-amber-600" />
                      <span>
                        <strong className="font-semibold">
                          {neglectedMetrics.length} untouched:
                        </strong>{" "}
                        {neglectedMetrics.map((m) => m.shortLabel).join(", ")}
                      </span>
                    </span>
                  </div>
                )}

                {/* Room-by-Room Breakdown FIRST (with exact status counts + inline book proof!) */}
                <div className="ml-card p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-sans text-sm font-bold text-ink-900">
                        Room-by-Room Breakdown
                      </h3>
                      <p className="text-[11px] text-ink-500">
                        Click Spiritual for its 7 Pillars, or click any room to
                        inspect all its books &amp; statuses
                      </p>
                    </div>
                    {expandedRoom && (
                      <button
                        type="button"
                        onClick={() => setExpandedRoom(null)}
                        className="text-xs font-semibold text-oxblood-700 hover:underline"
                      >
                        Collapse
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {balanceMetrics.map((m) => {
                      const isSpiritual = m.room === "chapel";
                      const isOpen = expandedRoom === m.room;

                      return (
                        <div
                          key={m.room}
                          className={
                            "rounded-xl border transition-colors " +
                            (isSpiritual
                              ? "border-amber-500/30 bg-amber-500/[0.04] hover:border-amber-500/55"
                              : isOpen
                                ? "border-oxblood-600/30 bg-parchment-50/80"
                                : "border-ink-500/10 bg-parchment-50/35 hover:bg-parchment-50/70")
                          }
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              if (isSpiritual) {
                                setBalanceFocus("spiritual");
                              } else {
                                setExpandedRoom(isOpen ? null : m.room);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                if (isSpiritual) setBalanceFocus("spiritual");
                                else setExpandedRoom(isOpen ? null : m.room);
                              }
                            }}
                            className="cursor-pointer px-3.5 py-2.5 focus:outline-none"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="flex items-center gap-1.5 font-semibold text-ink-900">
                                {m.shortLabel}{" "}
                                <span className="hidden font-normal text-ink-400 sm:inline">
                                  ({m.label.replace(/^The /, "")})
                                </span>
                                {isSpiritual && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                    7 Pillars ·{" "}
                                    {spiritualSummary.activePillarsCount}/7
                                    <ChevronRight size={11} />
                                  </span>
                                )}
                              </span>

                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {(() => {
                                  const lived =
                                    growthAssessment?.life_areas?.room_scores?.[
                                      m.room
                                    ];
                                  const prev =
                                    growthAssessment?.life_areas
                                      ?.prev_room_scores?.[m.room];
                                  if (typeof lived !== "number") return null;
                                  const d =
                                    typeof prev === "number" ? lived - prev : 0;
                                  return (
                                    <span
                                      className={
                                        "rounded-full px-2 py-0.5 font-mono text-[10px] font-bold " +
                                        (lived < 52
                                          ? "bg-rose-500/12 text-rose-600 dark:text-rose-400"
                                          : lived < 74
                                            ? "bg-gold-50 text-amber-700 dark:text-amber-300"
                                            : "bg-forest-50 text-forest-700")
                                      }
                                    >
                                      {lived}% str
                                      {d !== 0
                                        ? ` (${d > 0 ? `+${d}↑` : `${d}↓`})`
                                        : ""}
                                    </span>
                                  );
                                })()}
                                {m.completedCount > 0 && (
                                  <span className="rounded-full bg-forest-50 px-2 py-0.5 font-semibold text-forest-700">
                                    ✓ {m.completedCount} done
                                  </span>
                                )}
                                {m.reflectCount > 0 && (
                                  <span className="rounded-full bg-gold-50 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                                    ✦ {m.reflectCount} reflect
                                  </span>
                                )}
                                {m.readingCount > 0 && (
                                  <span className="rounded-full bg-oxblood-50 px-2 py-0.5 font-semibold text-oxblood-700">
                                    {m.readingCount} reading
                                  </span>
                                )}
                                <span className="text-ink-400">
                                  {m.unreadCount} unread
                                </span>
                                {!isSpiritual &&
                                  growthAssessment?.life_areas && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCheckupMode({
                                          kind: "life_recheck",
                                          room: m.room,
                                        });
                                      }}
                                      title="Re-check this life area"
                                      className="inline-flex items-center gap-0.5 rounded-md border ml-hairline bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-600 hover:bg-parchment-100"
                                    >
                                      <RotateCcw size={9} />
                                      Re-check
                                    </button>
                                  )}
                                {!isSpiritual && (
                                  <ChevronDown
                                    size={13}
                                    className={
                                      "text-ink-400 transition-transform " +
                                      (isOpen ? "rotate-180" : "")
                                    }
                                  />
                                )}
                              </div>
                            </div>

                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-parchment-200/75">
                              <div
                                className={
                                  "h-full rounded-full transition-all " +
                                  (m.isAnchor
                                    ? "bg-amber-500"
                                    : m.completedCount > 0
                                      ? "bg-forest-600"
                                      : "bg-oxblood-600")
                                }
                                style={{ width: `${m.score}%` }}
                              />
                            </div>

                            {/* Inline Book Proof Chips */}
                            {!isOpen && m.engagedBooks.length > 0 && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                {m.engagedBooks
                                  .slice(0, 3)
                                  .map(({ book, reading }) => (
                                    <Link
                                      key={book.id}
                                      href={
                                        reading.state === "reflect"
                                          ? `/book/${book.id}/reflect`
                                          : `/book/${book.id}/read`
                                      }
                                      onClick={(e) => e.stopPropagation()}
                                      className={
                                        "inline-flex max-w-[210px] items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium " +
                                        (reading.state === "completed"
                                          ? "border-forest-600/25 bg-forest-50/70 text-forest-700"
                                          : reading.state === "reflect"
                                            ? "border-amber-500/30 bg-gold-50/80 text-amber-800 dark:text-amber-200"
                                            : "border-ink-500/15 bg-surface text-ink-700")
                                      }
                                    >
                                      <span className="truncate">
                                        {book.title}
                                      </span>
                                      <span className="flex-shrink-0 font-mono text-[10px] opacity-80">
                                        {reading.state === "completed"
                                          ? "100%"
                                          : reading.state === "reflect"
                                            ? "95%·Reflect"
                                            : reading.percent > 0
                                              ? `${reading.percent}%`
                                              : `${reading.pagesRead}p`}
                                      </span>
                                    </Link>
                                  ))}
                                {m.engagedBooks.length > 3 && (
                                  <span className="text-[11px] text-ink-400">
                                    +{m.engagedBooks.length - 3} more
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Expanded Non-Spiritual Room Books */}
                          {isOpen && !isSpiritual && (
                            <div className="border-t ml-hairline px-3.5 pb-3.5 pt-3">
                              {m.allBooks.length === 0 ? (
                                <p className="text-xs text-ink-500">
                                  No books in {m.label} on the site yet.
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  {m.allBooks.map(({ book, reading }) => (
                                    <div
                                      key={book.id}
                                      className="flex items-center justify-between gap-2.5 rounded-xl border ml-hairline bg-surface p-2.5"
                                    >
                                      <Link
                                        href={`/book/${book.id}`}
                                        className="flex min-w-0 flex-1 items-center gap-2.5"
                                      >
                                        <div className="h-11 w-8 flex-shrink-0 overflow-hidden rounded-md bg-parchment-200">
                                          <BookCover
                                            url={book.cover_url}
                                            alt={book.title}
                                            title={book.title}
                                            authors={book.authors}
                                            room={book.rooms?.[0]}
                                          />
                                        </div>
                                        <div className="min-w-0 space-y-0.5">
                                          <p className="truncate text-xs font-semibold text-ink-900">
                                            {book.title}
                                          </p>
                                          <ReadingStatusPill
                                            state={reading.state}
                                            label={
                                              reading.state === "reflect"
                                                ? "Reflect → 100%"
                                                : reading.shortBadge
                                            }
                                            href={
                                              reading.state === "reflect"
                                                ? `/book/${book.id}/reflect`
                                                : undefined
                                            }
                                          />
                                        </div>
                                      </Link>
                                      <Link
                                        href={`/book/${book.id}/read`}
                                        className="flex-shrink-0 rounded-lg bg-parchment-100 p-2 text-ink-800 hover:bg-oxblood-600 hover:text-white"
                                      >
                                        <BookOpen size={13} />
                                      </Link>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Recommended Next to Balance You */}
                <div className="ml-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-sans text-base font-bold text-ink-900">
                        Recommended Next to Balance You
                      </h3>
                      <p className="text-xs text-ink-500">
                        Unread picks matched to{" "}
                        {stageLabel(effectiveProfile.current_stage)}
                      </p>
                    </div>
                    <Link
                      href="/library/prescriber"
                      className="text-xs font-semibold text-oxblood-700 hover:underline"
                    >
                      Ask Prescriber →
                    </Link>
                  </div>

                  {recommendedNextBooks.length === 0 ? (
                    <p className="text-xs text-ink-500">
                      Ask The Book Prescriber to discover the best books for
                      your unexplored rooms.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {recommendedNextBooks.map(({ book, reason, room }) => (
                        <div
                          key={book.id}
                          className="flex gap-3 rounded-xl border ml-hairline bg-parchment-50/60 p-3"
                        >
                          <Link
                            href={`/book/${book.id}`}
                            className="h-20 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-parchment-200 shadow-2xs"
                          >
                            <BookCover
                              url={book.cover_url}
                              alt={book.title}
                              title={book.title}
                              authors={book.authors}
                              room={book.rooms?.[0]}
                            />
                          </Link>
                          <div className="flex min-w-0 flex-1 flex-col justify-between">
                            <div>
                              <span className="text-[10.5px] font-semibold text-oxblood-700">
                                {reason}
                              </span>
                              <h4 className="line-clamp-1 font-sans text-sm font-bold text-ink-900">
                                {book.title}
                              </h4>
                              <p className="line-clamp-1 text-xs text-ink-500">
                                {book.authors?.join(", ")}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 pt-1.5">
                              <Link
                                href={`/book/${book.id}/read`}
                                className="rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                              >
                                Read
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  setSlotBookId(book.id);
                                  setSlotRoom(room);
                                  setSlotStream("rotating_pillar");
                                  setSlotLabel(book.title.slice(0, 38));
                                  setSlotModalOpen(true);
                                }}
                                className="rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-700 hover:bg-parchment-100"
                              >
                                Schedule
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 4: PREFERENCES & REMINDER CONTACTS                            */}
      {/* ================================================================= */}
      {tab === "profile" && (
        <form
          onSubmit={handleSaveProfile}
          className="ml-card max-w-3xl p-6 space-y-6"
        >
          <div>
            <h2 className="font-sans text-lg font-bold text-ink-900">
              Growth Preferences &amp; Reminders
            </h2>
            <p className="text-xs text-ink-500">
              Customize your current life stage, anchor habit, rotation pillars,
              and WhatsApp/email contacts.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ink-700">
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
                className="ml-input mt-1"
              >
                {Object.entries(LIFE_STAGES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-700">
                Daily Anchor Room
              </label>
              <select
                value={profileDraft.daily_anchor_room}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    daily_anchor_room: e.target.value as Room,
                  }))
                }
                className="ml-input mt-1"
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
              <label className="block text-xs font-medium text-ink-700">
                Daily Target (minutes)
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
                className="ml-input mt-1"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-700">
                Sprint Cadence
              </label>
              <select
                value={profileDraft.sprint_cadence}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    sprint_cadence: e.target.value as SprintCadence,
                  }))
                }
                className="ml-input mt-1"
              >
                <option value="weekly">Weekly</option>
                <option value="biweekly">Every 2 weeks</option>
                <option value="monthly">Monthly</option>
                <option value="custom">Custom / As Prescribed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-700">
                Weeks per Rotating Book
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
                className="ml-input mt-1"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-700">
              Preferred Perspectives (for The Book Prescriber)
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                Object.entries(CULTURAL_CONTEXTS) as Array<
                  [CulturalContext, string]
                >
              ).map(([key, label]) => {
                const selected = (
                  profileDraft.worldview_preference ?? []
                ).includes(key);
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
                      "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors " +
                      (selected
                        ? "bg-oxblood-600 text-white"
                        : "bg-parchment-100 text-ink-700 hover:bg-parchment-200")
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-700">
              Rotating Growth Pillars
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {ROOM_KEYS.filter(
                (r) => r !== profileDraft.daily_anchor_room,
              ).map((room) => {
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
                      "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors " +
                      (selected
                        ? "bg-forest-50 text-forest-700 ring-1 ring-forest-600/30"
                        : "bg-parchment-100 text-ink-600 hover:bg-parchment-200")
                    }
                  >
                    {ROOMS[room].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t ml-hairline pt-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ink-700">
                WhatsApp Number (e.g. 2348012345678)
              </label>
              <input
                type="tel"
                value={profileDraft.whatsapp_phone ?? ""}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    whatsapp_phone: e.target.value,
                  }))
                }
                placeholder="23480..."
                className="ml-input mt-1"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Reminder Email
              </label>
              <input
                type="email"
                value={profileDraft.reminder_email ?? userDoc?.email ?? ""}
                onChange={(e) =>
                  setProfileDraft((p) => ({
                    ...p,
                    reminder_email: e.target.value,
                  }))
                }
                placeholder="you@example.com"
                className="ml-input mt-1"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={savingProfile}>
              {savingProfile ? "Saving…" : "Save Preferences"}
            </Button>
          </div>
        </form>
      )}

      {/* ================================================================= */}
      {/* MODAL 1: ADD READING BLOCK TO TIMETABLE                           */}
      {/* ================================================================= */}
      <StudioDialog
        open={slotModalOpen}
        onClose={() => setSlotModalOpen(false)}
        title="Add Reading Block"
        subtitle="Put a consistent reading seat on your weekly timetable"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateSlot} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Block Name
            </label>
            <input
              value={slotLabel}
              onChange={(e) => setSlotLabel(e.target.value)}
              placeholder="e.g. Morning Devotional, Evening Business Study"
              className="ml-input mt-1"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Stream
              </label>
              <select
                value={slotStream}
                onChange={(e) =>
                  setSlotStream(e.target.value as ReadingStreamKind)
                }
                className="ml-input mt-1"
              >
                {Object.entries(STREAM_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Life Room
              </label>
              <select
                value={slotRoom}
                onChange={(e) => setSlotRoom(e.target.value as Room)}
                className="ml-input mt-1"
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
            <label className="block text-xs font-medium text-ink-700">
              Assign Book (optional)
            </label>
            <SearchableBookPicker
              books={books}
              value={slotBookId}
              onChange={setSlotBookId}
              placeholder="Search your library to assign a book…"
              emptyLabel="— Choose book when session starts —"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-700">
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
                      "rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors " +
                      (selected
                        ? "bg-oxblood-600 text-white"
                        : "bg-parchment-100 text-ink-600 hover:bg-parchment-200")
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Start Time
              </label>
              <input
                type="time"
                value={slotTime}
                onChange={(e) => setSlotTime(e.target.value)}
                className="ml-input mt-1"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Minutes
              </label>
              <input
                type="number"
                min={5}
                max={360}
                value={slotMinutes}
                onChange={(e) => setSlotMinutes(Number(e.target.value))}
                className="ml-input mt-1"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Target Pages
              </label>
              <input
                type="number"
                min={0}
                max={500}
                value={slotPages}
                onChange={(e) => setSlotPages(Number(e.target.value))}
                className="ml-input mt-1"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSlotModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={savingSlot}>
              Add to Timetable
            </Button>
          </div>
        </form>
      </StudioDialog>

      {/* ================================================================= */}
      {/* MODAL 2: CREATE CUSTOM MULTI-DAY READING SPRINT                   */}
      {/* ================================================================= */}
      <StudioDialog
        open={sprintModalOpen}
        onClose={() => setSprintModalOpen(false)}
        title="New Reading Sprint"
        subtitle="Divide 1 or 2 books into structured daily page-ranged blocks (1 to 30 days)"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateSprint} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Book 1 (search your library)
            </label>
            <SearchableBookPicker
              books={books}
              value={sprintBook1}
              onChange={setSprintBook1}
              placeholder="Search Book 1 by title or author…"
              emptyLabel="— No Book 1 selected —"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-700">
              Book 2 (optional — for a 2-book sprint)
            </label>
            <SearchableBookPicker
              books={books}
              value={sprintBook2}
              onChange={setSprintBook2}
              excludeBookId={sprintBook1}
              placeholder="Search optional Book 2…"
              emptyLabel="— Single-book sprint —"
            />
          </div>

          {!sprintBook1 && !sprintBook2 && (
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Or type a physical book title
              </label>
              <input
                value={sprintCustomTitle}
                onChange={(e) => setSprintCustomTitle(e.target.value)}
                placeholder="e.g. Deep Work (hardcopy)"
                className="ml-input mt-1"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Sprint Name (optional)
              </label>
              <input
                value={sprintTitle}
                onChange={(e) => setSprintTitle(e.target.value)}
                placeholder="e.g. 7-Day Business Breakthrough"
                className="ml-input mt-1"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Outcome Goal
              </label>
              <input
                value={sprintGoal}
                onChange={(e) => setSprintGoal(e.target.value)}
                placeholder="e.g. Extract 5 upgrades for my offer"
                className="ml-input mt-1"
              />
            </div>
          </div>

          {/* Sprint Duration Presets + Custom Days (1-30) */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-ink-700">
              Sprint Duration (Days)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 2, 3, 5, 7, 14, 21].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSprintDays(d)}
                  className={
                    "rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors " +
                    (sprintDays === d
                      ? "bg-oxblood-600 text-white"
                      : "bg-parchment-100 text-ink-700 hover:bg-parchment-200")
                  }
                >
                  {d}d
                </button>
              ))}
              <div className="ml-auto flex items-center gap-1.5">
                <span className="text-[11px] text-ink-500">Custom:</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  aria-label="Custom sprint days"
                  value={sprintDays}
                  onChange={(e) =>
                    setSprintDays(
                      Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                    )
                  }
                  className="ml-input !w-16 !py-1 text-center text-xs font-semibold"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Start Date
              </label>
              <input
                type="date"
                value={sprintStart}
                onChange={(e) => setSprintStart(e.target.value)}
                className="ml-input mt-1"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Hours / Day
              </label>
              <input
                type="number"
                step={0.5}
                min={0.5}
                max={12}
                value={sprintHours}
                onChange={(e) => setSprintHours(Number(e.target.value))}
                className="ml-input mt-1"
              />
            </div>
          </div>

          <div className="sticky bottom-0 -mx-6 -mb-5 flex justify-end gap-2 border-t ml-hairline bg-surface px-6 py-3.5">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSprintModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                savingSprint ||
                (!sprintBook1 && !sprintBook2 && !sprintCustomTitle.trim())
              }
            >
              <Zap size={14} />
              Launch {sprintDays}-Day Sprint
            </Button>
          </div>
        </form>
      </StudioDialog>

      {/* Quick 1-Click Upload from PC Shelf Modal */}
      <QuickPcBookUploadModal
        pcBook={uploadPcBook}
        onClose={() => setUploadPcBook(null)}
        onUploaded={() => {
          listBooks({ status: "published", forceRefresh: true })
            .then(setBooks)
            .catch(() => {});
          flash("Published your PC book to the cloud library!");
        }}
      />

      {/* Interactive 2-Stage Growth Checkup & 30-Sec Re-Check Modal */}
      <GrowthCheckupModal
        mode={checkupMode}
        existing={growthAssessment}
        onClose={() => setCheckupMode(null)}
        onSaveSpiritual={async (nextSpiritual, history) => {
          if (!firebaseUser) return;
          const saved = await saveSpiritualCheckupResult(
            firebaseUser.uid,
            growthAssessment,
            nextSpiritual,
            history,
          );
          setGrowthAssessment(saved);
          flash("Updated your 7-Pillar Spiritual Lived-Strength Radar!");
        }}
        onSaveLife={async (nextLife, history) => {
          if (!firebaseUser) return;
          const saved = await saveLifeAreaPulseResult(
            firebaseUser.uid,
            growthAssessment,
            nextLife,
            history,
          );
          setGrowthAssessment(saved);
          flash("Updated your 10-Area Life Growth Radar!");
        }}
        onConsultPrescriber={(scope) => {
          setCheckupMode(null);
          router.push(`/library/prescriber?fromCheckup=${scope}`);
        }}
      />
    </main>
  );
}

function MetricTile({
  icon: Icon,
  badge,
  label,
  value,
  sub,
}: {
  icon: typeof Clock;
  badge: string;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="ml-card flex items-start gap-3.5 p-4">
      <span
        className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ${badge}`}
      >
        <Icon size={17} />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-500">{label}</p>
        <p className="mt-0.5 truncate font-sans text-xl font-bold tracking-tight text-ink-900">
          {value}
        </p>
        <p className="truncate text-[11px] text-ink-400">{sub}</p>
      </div>
    </div>
  );
}
