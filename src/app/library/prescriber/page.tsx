"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUp,
  BookMarked,
  BookOpen,
  Briefcase,
  CalendarPlus,
  Check,
  CheckCircle2,
  Compass,
  Flame,
  Globe,
  Headphones,
  Heart,
  History,
  KeyRound,
  Plus,
  Sparkles,
  Stethoscope,
  Target,
  Trash2,
  Zap,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookCover } from "@/components/library/BookCover";
import {
  AiChatMessage,
  AiErrorBanner,
  AiThinkingRow,
} from "@/components/ui/AiChatMessage";
import { Button } from "@/components/ui/Button";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { useAuth } from "@/contexts/AuthContext";
import { listBooks } from "@/lib/books";
import { watchUserProgress } from "@/lib/progress";
import {
  addWishlistItem,
  createPrescription,
  deletePrescription,
  deleteWishlistItem,
  updatePrescription,
  updateWishlistItem,
  watchUserPrescriptions,
  watchUserWishlist,
} from "@/lib/prescriptions";
import {
  createReadingSprint,
  createTimetableSlot,
  generateSprintBlocks,
} from "@/lib/planning";
import { localYmd } from "@/lib/passport";
import { ROOMS, domainLabel, roomLabel, type Room } from "@/lib/taxonomy";
import { resolveBookSpiritualClassification } from "@/lib/spiritual-framework";
import { getCachedGrowthAssessment, watchGrowthAssessment } from "@/lib/growth-assessments";
import { buildPrescriberCheckupPrompt } from "@/lib/growth-diagnostic";
import type {
  Book,
  BookWishlistItem,
  GrowthAssessmentDoc,
  PrescribedBookItem,
  PrescriberMessage,
  Prescription,
  ReadingProgressDoc,
} from "@/lib/types";

type ActiveTab = "prescriber" | "keeper" | "wishlist";

const PRESCRIBER_STARTERS = [
  {
    label: "Business & revenue traction",
    sub: "Diagnose offer, sales, or growth bottlenecks",
    icon: Briefcase,
    badge: "bg-amber-500/12 text-amber-600",
    prompt:
      "My business / offer has been struggling to gain real traction and consistent revenue, and I need to diagnose the root cause and read the exact books that will turn it around.",
  },
  {
    label: "Spiritual renewal & depth",
    sub: "Overcome dryness and rebuild daily intimacy",
    icon: Heart,
    badge: "bg-violet-500/12 text-violet-600",
    prompt:
      "I'm struggling with consistency and depth in my spiritual life right now. I feel distracted and want a genuine renewal, not just guilt.",
  },
  {
    label: "Discipline & follow-through",
    sub: "Break procrastination and finish what matters",
    icon: Target,
    badge: "bg-emerald-500/12 text-emerald-600",
    prompt:
      "I know what I should be doing and I have big goals, but I keep procrastinating and losing consistency. Help me diagnose what's underneath and prescribe a fix.",
  },
  {
    label: "Clarity on my next season",
    sub: "Prioritize skills, money, and purpose",
    icon: Compass,
    badge: "bg-blue-500/12 text-blue-600",
    prompt:
      "I feel stuck between stages of my life and career — unsure what to prioritize next across skill building, finances, and purpose.",
  },
];

const KEEPER_STARTERS = [
  {
    label: "What should I read next?",
    sub: "Tailored to your current stage & shelf",
    icon: Sparkles,
    badge: "bg-blue-500/12 text-blue-600",
    prompt:
      "Look at my library catalogue, my current life stage, and what I've read so far. What 2–3 books should I read next and in what order?",
  },
  {
    label: "Audit my blind spots",
    sub: "Find neglected areas across your 11 Rooms",
    icon: Compass,
    badge: "bg-violet-500/12 text-violet-600",
    prompt:
      "Audit my reading across the 11 Rooms. Which critical rooms or life areas am I neglecting, and which books should balance me out?",
  },
  {
    label: "Pair with my current read",
    sub: "Companion & follow-up books on your shelf",
    icon: BookOpen,
    badge: "bg-emerald-500/12 text-emerald-600",
    prompt:
      "Suggest strong companion or follow-up books that pair with what I'm currently reading or recently finished.",
  },
  {
    label: "Pick a 2-day sprint book",
    sub: "High-leverage immersion for this weekend",
    icon: Flame,
    badge: "bg-amber-500/12 text-amber-600",
    prompt:
      "Pick 1 or 2 high-leverage books from my library (or essential missing ones) ideal for an intense 2-day immersion reading project.",
  },
];

export default function PrescriberPage() {
  return (
    <AuthGuard>
      <Header />
      <Suspense
        fallback={
          <main className="mx-auto max-w-6xl px-6 py-12 text-sm text-ink-500">
            Opening The Book Prescriber…
          </main>
        }
      >
        <PrescriberWorkspace />
      </Suspense>
    </AuthGuard>
  );
}

function PrescriberWorkspace() {
  const { firebaseUser, userDoc, isAdmin } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromCheckup = searchParams.get("fromCheckup");
  const checkupPrefilledRef = useRef(false);

  const [tab, setTab] = useState<ActiveTab>("prescriber");
  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [wishlist, setWishlist] = useState<BookWishlistItem[]>([]);
  const [growthAssessment, setGrowthAssessment] =
    useState<GrowthAssessmentDoc | null>(null);

  const [activeRxId, setActiveRxId] = useState<string | null>(null);
  const [draftMessages, setDraftMessages] = useState<PrescriberMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastAttempt, setLastAttempt] = useState<{
    text: string;
    forcePrescribe: boolean;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  // Modals (clean & hidden until needed!)
  const [historyOpen, setHistoryOpen] = useState(false);
  const [wishModalOpen, setWishModalOpen] = useState(false);

  // Manual wishlist form
  const [wishTitle, setWishTitle] = useState("");
  const [wishAuthor, setWishAuthor] = useState("");
  const [wishWhy, setWishWhy] = useState("");
  const [wishRoom, setWishRoom] = useState<Room>("workshop");
  const [wishPriority, setWishPriority] = useState<"urgent" | "high" | "normal">("high");

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listBooks({ status: "published" }).then(setBooks).catch(() => {});
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      watchUserProgress(firebaseUser.uid, setProgressDocs),
      watchUserPrescriptions(firebaseUser.uid, setPrescriptions),
      watchUserWishlist(firebaseUser.uid, setWishlist),
      watchGrowthAssessment(firebaseUser.uid, setGrowthAssessment),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  // Pre-load Growth Checkup diagnostic summary when arriving via ?fromCheckup=spiritual|life
  useEffect(() => {
    if (
      !firebaseUser ||
      checkupPrefilledRef.current ||
      (fromCheckup !== "spiritual" && fromCheckup !== "life")
    ) {
      return;
    }
    const src = growthAssessment ?? getCachedGrowthAssessment(firebaseUser.uid);
    if (!src) return;
    if (fromCheckup === "spiritual" && !src.spiritual) return;
    if (fromCheckup === "life" && !src.life_areas) return;

    checkupPrefilledRef.current = true;
    setTab("prescriber");
    setActiveRxId(null);
    setDraftMessages([]);
    setInput(
      buildPrescriberCheckupPrompt({
        scope: fromCheckup,
        spiritual: src.spiritual,
        lifeAreas: src.life_areas,
      }),
    );
    flash(
      "Loaded your Growth Checkup results below — hit Send (or add a personal note) to begin!",
    );
  }, [firebaseUser, fromCheckup, growthAssessment]);

  const activeRx = useMemo(
    () => prescriptions.find((p) => p.id === activeRxId) ?? null,
    [prescriptions, activeRxId],
  );

  const visibleMessages: PrescriberMessage[] = activeRx
    ? activeRx.messages ?? []
    : draftMessages;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [visibleMessages.length, sending]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4000);
  }

  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const progressByBook = useMemo(
    () => new Map(progressDocs.map((p) => [p.book_id, p])),
    [progressDocs],
  );
  const wantedTitles = useMemo(
    () => new Set(wishlist.map((w) => w.title.trim().toLowerCase())),
    [wishlist],
  );

  const catalogPayload = useMemo(() => {
    return books.slice(0, 140).map((b) => {
      const sp = resolveBookSpiritualClassification(b);
      return {
        id: b.id,
        title: b.title,
        authors: b.authors ?? [],
        rooms: b.rooms ?? [],
        ...(sp.pillars.length > 0 ? { spiritual_pillars: sp.pillars } : {}),
        life_domains: b.life_domains ?? [],
        life_stages: b.life_stages ?? [],
        outcomes: b.outcomes ?? [],
        pairs_with: b.pairs_with ?? [],
        status_for_user: progressByBook.get(b.id)?.status,
      };
    });
  }, [books, progressByBook]);

  const userContextPayload = useMemo(() => {
    const finishedTitles: string[] = [];
    const currentlyReadingTitles: string[] = [];
    for (const p of progressDocs) {
      const b = bookMap.get(p.book_id);
      if (!b) continue;
      if (p.status === "finished") finishedTitles.push(b.title);
      if (p.status === "currently_reading") currentlyReadingTitles.push(b.title);
    }
    const lp = userDoc?.life_profile;
    return {
      displayName: userDoc?.display_name,
      currentStage: lp?.current_stage,
      worldview: lp?.worldview_preference,
      dailyMinutes: lp?.daily_minutes_target,
      finishedTitles,
      currentlyReadingTitles,
    };
  }, [userDoc, progressDocs, bookMap]);

  function startNewConsultation(targetTab?: "prescriber" | "keeper") {
    if (targetTab) setTab(targetTab);
    setActiveRxId(null);
    setDraftMessages([]);
    setError(null);
    setInput("");
  }

  async function sendMessage(textOverride?: string, forcePrescribe = false) {
    if (!firebaseUser || sending) return;
    const content = (textOverride ?? input).trim();
    if (!content && !forcePrescribe) return;

    setError(null);
    setLastAttempt({ text: content, forcePrescribe });
    setSending(true);
    const mode: "prescriber" | "keeper" = tab === "keeper" ? "keeper" : "prescriber";

    const userText =
      content ||
      "I'm ready — please deliver my full structured Book Prescription now based on everything we discussed.";
    const prevLast = visibleMessages[visibleMessages.length - 1];
    const baseMessages =
      prevLast && prevLast.role === "user" && prevLast.content === userText
        ? visibleMessages.slice(0, -1)
        : visibleMessages;

    const nextMessages: PrescriberMessage[] = [
      ...baseMessages,
      {
        role: "user",
        content: userText,
        created_at_ms: Date.now(),
      },
    ];

    if (!activeRx) setDraftMessages(nextMessages);
    setInput("");

    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/prescriber", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode,
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          catalog: catalogPayload,
          userContext: userContextPayload,
          forcePrescribe,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      const replyMsg: PrescriberMessage = {
        role: "prescriber",
        content:
          String(data.reply || "").trim() ||
          "Tell me a bit more about what you're facing.",
        created_at_ms: Date.now(),
      };
      const updatedMessages = [...nextMessages, replyMsg];
      const rx =
        data.ready_to_prescribe && data.prescription ? data.prescription : null;

      if (activeRx) {
        await updatePrescription(activeRx.id, {
          messages: updatedMessages,
          ...(rx
            ? {
                title: rx.title,
                challenge_category: rx.challenge_category,
                status: "prescribed",
                diagnosis: rx.diagnosis,
                items: rx.items,
                total_course_length: rx.total_course_length,
                signs_of_progress: rx.signs_of_progress,
                follow_up_note: rx.follow_up_note,
              }
            : {}),
        });
      } else {
        const defaultTitle =
          rx?.title ||
          (mode === "keeper"
            ? `Keeper · ${content.slice(0, 44)}`
            : content.slice(0, 56));
        const newId = await createPrescription(firebaseUser.uid, {
          title: defaultTitle,
          challenge_category:
            rx?.challenge_category || (mode === "keeper" ? "keeper" : "consultation"),
          status: rx ? "prescribed" : "consulting",
          messages: updatedMessages,
          diagnosis: rx?.diagnosis,
          items: rx?.items,
          total_course_length: rx?.total_course_length,
          signs_of_progress: rx?.signs_of_progress,
          follow_up_note: rx?.follow_up_note,
        });
        setActiveRxId(newId);
        setDraftMessages([]);
      }
      setLastAttempt(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  async function handleAddSingleWishlist(item: PrescribedBookItem, rxId?: string) {
    if (!firebaseUser) return;
    const key = item.title.trim().toLowerCase();
    if (wantedTitles.has(key)) {
      flash(`"${item.title}" is already on your Wishlist.`);
      return;
    }
    setActionBusy(`wish:${item.title}`);
    try {
      await addWishlistItem(firebaseUser.uid, {
        title: item.title,
        authors: item.authors ?? [],
        why_needed: item.why_for_you || "Prescribed by The Book Prescriber",
        source: "prescriber",
        prescription_id: rxId ?? null,
        suggested_room: item.suggested_room,
        suggested_domain: item.suggested_domain,
        priority: item.order === 1 ? "urgent" : "high",
      });
      flash(`Saved "${item.title}" to your Wishlist.`);
    } finally {
      setActionBusy(null);
    }
  }

  async function handleWishlistAllMissing(rx: Prescription) {
    if (!firebaseUser || !rx.items?.length) return;
    const missing = rx.items.filter(
      (i) => !i.library_book_id && !wantedTitles.has(i.title.trim().toLowerCase()),
    );
    if (!missing.length) {
      flash("All missing books in this prescription are already on your Wishlist.");
      return;
    }
    setActionBusy("wish-all");
    try {
      for (const item of missing) {
        await addWishlistItem(firebaseUser.uid, {
          title: item.title,
          authors: item.authors ?? [],
          why_needed: item.why_for_you || rx.diagnosis || "Prescribed reading",
          source: "prescriber",
          prescription_id: rx.id,
          suggested_room: item.suggested_room,
          suggested_domain: item.suggested_domain,
          priority: item.order === 1 ? "urgent" : "high",
        });
      }
      flash(
        `Saved ${missing.length} missing book${missing.length === 1 ? "" : "s"} to your Wishlist.`,
      );
    } finally {
      setActionBusy(null);
    }
  }

  async function handleLaunchSprintFromRx(rx: Prescription) {
    if (!firebaseUser || !rx.items?.length) return;
    setActionBusy("sprint");
    try {
      const owned = rx.items.filter((i) => i.library_book_id);
      const chosen = (owned.length > 0 ? owned : rx.items).slice(0, 2);

      const booksMeta = chosen.map((it) => {
        const libBook = it.library_book_id ? bookMap.get(it.library_book_id) : undefined;
        return {
          book_id: it.library_book_id ?? null,
          title: libBook?.title ?? it.title,
          authors: libBook?.authors ?? it.authors ?? [],
          total_pages:
            libBook?.page_count ??
            Math.max(120, Math.round((it.estimated_hours || 5) * 35)),
        };
      });

      const startDate = localYmd(new Date());
      const daysCount: 1 | 2 =
        chosen.length > 1 || (booksMeta[0]?.total_pages ?? 200) > 180 ? 2 : 1;
      const { blocks, endDate } = generateSprintBlocks({
        books: booksMeta,
        startDate,
        daysCount,
        hoursPerDay: 4.5,
      });

      await createReadingSprint(firebaseUser.uid, {
        title: `Rx Sprint: ${rx.title}`,
        goal_summary: rx.diagnosis || `Intense first-pass immersion for ${rx.title}`,
        source: "prescription",
        prescription_id: rx.id,
        room: chosen[0]?.suggested_room,
        book_ids: chosen
          .map((c) => c.library_book_id)
          .filter((id): id is string => Boolean(id)),
        books_meta: booksMeta,
        start_date: startDate,
        end_date: endDate,
        status: "active",
        blocks,
      });

      await updatePrescription(rx.id, { status: "active" });
      router.push("/library/plan");
    } finally {
      setActionBusy(null);
    }
  }

  async function handleAddRxToTimetable(rx: Prescription) {
    if (!firebaseUser || !rx.items?.length) return;
    setActionBusy("timetable");
    try {
      const first = rx.items.find((i) => i.library_book_id) ?? rx.items[0];
      const libBook = first.library_book_id ? bookMap.get(first.library_book_id) : undefined;
      await createTimetableSlot(firebaseUser.uid, {
        label: `Rx · ${rx.title.slice(0, 42)}`,
        stream: "prescription",
        room: first.suggested_room ?? libBook?.rooms?.[0],
        book_id: first.library_book_id ?? null,
        book_title: libBook?.title ?? first.title,
        days_of_week: [1, 2, 3, 4, 5, 6],
        start_time: "20:00",
        duration_minutes: Math.max(20, first.daily_minutes || 35),
        target_pages: Math.max(10, Math.round((first.daily_minutes || 35) * 0.55)),
        reminder_channels: ["in_app", "gcal", "whatsapp"],
        active: true,
      });
      await updatePrescription(rx.id, { status: "active" });
      flash(`Scheduled "${first.title}" into your Daily Timetable!`);
    } finally {
      setActionBusy(null);
    }
  }

  async function handleManualWishlistSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !wishTitle.trim()) return;
    setActionBusy("manual-wish");
    try {
      await addWishlistItem(firebaseUser.uid, {
        title: wishTitle.trim(),
        authors: wishAuthor
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        why_needed: wishWhy.trim() || "Important book to acquire for my library",
        source: "manual",
        suggested_room: wishRoom,
        priority: wishPriority,
      });
      setWishTitle("");
      setWishAuthor("");
      setWishWhy("");
      setWishModalOpen(false);
      flash("Saved to your Wishlist.");
    } finally {
      setActionBusy(null);
    }
  }

  const wantedCount = wishlist.filter((w) => w.status === "wanted").length;

  return (
    <main className="mx-auto max-w-4xl px-4 pb-24 pt-6 sm:px-6 lg:pt-8">
      {/* ================================================================= */}
      {/* TOP BAR: SEGMENTED MODE PILLS + COMPACT HISTORY / NEW BUTTONS     */}
      {/* ================================================================= */}
      <header className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-parchment-100 p-1">
          <button
            type="button"
            onClick={() => setTab("prescriber")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
              (tab === "prescriber"
                ? "bg-surface text-ink-900 shadow-2xs"
                : "text-ink-500 hover:text-ink-800")
            }
          >
            <Stethoscope size={14} className="text-oxblood-600" />
            Prescriber
          </button>
          <button
            type="button"
            onClick={() => setTab("keeper")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
              (tab === "keeper"
                ? "bg-surface text-ink-900 shadow-2xs"
                : "text-ink-500 hover:text-ink-800")
            }
          >
            <KeyRound size={14} className="text-oxblood-600" />
            Library Keeper
          </button>
          <button
            type="button"
            onClick={() => setTab("wishlist")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
              (tab === "wishlist"
                ? "bg-surface text-ink-900 shadow-2xs"
                : "text-ink-500 hover:text-ink-800")
            }
          >
            <BookMarked size={14} className="text-oxblood-600" />
            Wishlist
            {wantedCount > 0 && (
              <span className="rounded-full bg-oxblood-50 px-1.5 py-0.5 text-[10px] font-bold text-oxblood-700">
                {wantedCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          {tab === "wishlist" ? (
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => setWishModalOpen(true)}
            >
              <Plus size={14} />
              Add Book
            </Button>
          ) : (
            <>
              {prescriptions.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setHistoryOpen(true)}
                >
                  <History size={14} />
                  Past ({prescriptions.length})
                </Button>
              )}
              {(visibleMessages.length > 0 || activeRx) && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => startNewConsultation(tab)}
                >
                  <Plus size={14} />
                  New Session
                </Button>
              )}
            </>
          )}
        </div>
      </header>

      {toast && (
        <div className="mb-6 flex items-center justify-between rounded-xl border border-forest-600/25 bg-forest-50 px-4 py-3 text-xs font-medium text-forest-700">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={15} />
            {toast}
          </span>
          <Link href="/library/plan" className="font-semibold underline">
            View Plan →
          </Link>
        </div>
      )}

      {/* ================================================================= */}
      {/* WISHLIST VIEW                                                     */}
      {/* ================================================================= */}
      {tab === "wishlist" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-sans text-xl font-bold text-ink-900">
                Books to Acquire
              </h1>
              <p className="text-xs text-ink-500">
                World-class books recommended for your growth that aren&apos;t on
                your shelf yet.
              </p>
            </div>
            {isAdmin && (
              <Link
                href="/admin/books/new"
                className="text-xs font-semibold text-oxblood-700 hover:underline"
              >
                Upload a PDF/EPUB →
              </Link>
            )}
          </div>

          {wishlist.length === 0 ? (
            <div className="ml-card py-14 px-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-oxblood-50 text-oxblood-600">
                <BookMarked size={20} />
              </div>
              <h2 className="font-sans text-base font-bold text-ink-900">
                Your Wishlist is clear
              </h2>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-500">
                Whenever The Book Prescriber recommends a must-read book you
                don&apos;t own yet, save it here in one tap so you acquire the
                exact books your life needs.
              </p>
              <div className="pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setWishModalOpen(true)}
                >
                  <Plus size={13} />
                  Add a Book Manually
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {wishlist.map((item) => (
                <div
                  key={item.id}
                  className={
                    "ml-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center " +
                    (item.status === "acquired" ? "opacity-60" : "")
                  }
                >
                  <div className="hidden h-20 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-parchment-100 shadow-2xs sm:block">
                    <BookCover
                      url={null}
                      alt={item.title}
                      title={item.title}
                      authors={item.authors}
                      room={item.suggested_room}
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={
                          "ml-chip " +
                          (item.status === "acquired"
                            ? "ml-chip--forest"
                            : item.priority === "urgent"
                              ? "ml-chip--accent"
                              : "ml-chip--gold")
                        }
                      >
                        {item.status === "acquired"
                          ? "Acquired"
                          : item.priority.charAt(0).toUpperCase() +
                            item.priority.slice(1)}
                      </span>
                      {item.suggested_room && (
                        <span className="ml-chip">
                          {roomLabel(item.suggested_room).replace(/^The /, "")}
                        </span>
                      )}
                      {item.suggested_domain && (
                        <span className="ml-chip">
                          {domainLabel(item.suggested_domain)}
                        </span>
                      )}
                    </div>

                    <h3 className="font-sans text-base font-bold text-ink-900">
                      {item.title}
                    </h3>
                    {item.authors?.length > 0 && (
                      <p className="text-xs text-ink-500">
                        {item.authors.join(", ")}
                      </p>
                    )}
                    <p className="text-xs leading-relaxed text-ink-600">
                      {item.why_needed}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        updateWishlistItem(item.id, {
                          status:
                            item.status === "acquired" ? "wanted" : "acquired",
                        })
                      }
                    >
                      <Check size={13} />
                      {item.status === "acquired" ? "Wanted" : "Acquired"}
                    </Button>
                    {isAdmin && item.status === "wanted" && (
                      <>
                        <Link
                          href={`/admin/books/bulk?mode=public_domain&q=${encodeURIComponent(
                            item.title,
                          )}`}
                          className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-parchment-100"
                          title="Search Project Gutenberg for free public-domain edition"
                        >
                          <Globe size={13} />
                          Free Edition
                        </Link>
                        <Link
                          href="/admin/books/new"
                          className="inline-flex items-center gap-1 rounded-lg bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                        >
                          <Plus size={13} />
                          Upload
                        </Link>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteWishlistItem(item.id)}
                      aria-label="Remove from wishlist"
                      className="rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-red-600"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        /* ================================================================= */
        /* CENTERED CALM CONSULTATION STUDIO (PRESCRIBER & KEEPER)           */
        /* ================================================================= */
        <section className="space-y-6">
          {/* Structured Prescription Rx Card when issued */}
          {activeRx?.items && activeRx.items.length > 0 && (
            <div className="ml-card overflow-hidden p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b ml-hairline pb-4">
                <div className="space-y-1">
                  <span className="ml-chip ml-chip--accent">
                    <Sparkles size={12} />
                    Reading Prescription
                    {activeRx.total_course_length
                      ? ` · ${activeRx.total_course_length}`
                      : ""}
                  </span>
                  <h2 className="pt-1 font-display text-2xl font-medium text-ink-900">
                    {activeRx.title}
                  </h2>
                  {activeRx.diagnosis && (
                    <p className="text-sm leading-relaxed text-ink-600">
                      <strong className="font-semibold text-ink-900">
                        Diagnosis:{" "}
                      </strong>
                      {activeRx.diagnosis}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={actionBusy !== null}
                    onClick={() => handleLaunchSprintFromRx(activeRx)}
                  >
                    <Zap size={13} />
                    {actionBusy === "sprint"
                      ? "Creating…"
                      : "Start 1–2 Day Sprint"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={actionBusy !== null}
                    onClick={() => handleAddRxToTimetable(activeRx)}
                  >
                    <CalendarPlus size={13} />
                    {actionBusy === "timetable"
                      ? "Scheduling…"
                      : "Add to Timetable"}
                  </Button>
                  {activeRx.items.some((i) => !i.library_book_id) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={actionBusy !== null}
                      onClick={() => handleWishlistAllMissing(activeRx)}
                    >
                      <BookMarked size={13} />
                      Save Missing
                    </Button>
                  )}
                </div>
              </div>

              {/* Prescribed Books with Tactile Covers */}
              <div className="space-y-3.5">
                {[...activeRx.items]
                  .sort((a, b) => a.order - b.order)
                  .map((item, idx) => {
                    const inLib = item.library_book_id
                      ? bookMap.get(item.library_book_id)
                      : undefined;
                    const onWishlist = wantedTitles.has(
                      item.title.trim().toLowerCase(),
                    );
                    return (
                      <div
                        key={`${item.title}-${idx}`}
                        className="flex flex-col gap-4 rounded-2xl border ml-hairline bg-parchment-50/60 p-4 sm:flex-row"
                      >
                        {/* Book Cover Thumbnail */}
                        <div className="relative mx-auto h-28 w-20 flex-shrink-0 overflow-hidden rounded-xl bg-parchment-200 shadow-book-cover sm:mx-0">
                          <BookCover
                            url={inLib?.cover_url ?? null}
                            alt={inLib?.title ?? item.title}
                            title={inLib?.title ?? item.title}
                            authors={inLib?.authors ?? item.authors}
                            room={inLib?.rooms?.[0] ?? item.suggested_room}
                          />
                          <span className="absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-oxblood-600 text-[11px] font-bold text-white shadow-sm">
                            {item.order}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {inLib ? (
                                <span className="ml-chip ml-chip--forest">
                                  ✓ On Your Shelf
                                </span>
                              ) : (
                                <span className="ml-chip ml-chip--gold">
                                  Acquire / Wishlist
                                </span>
                              )}
                              <span className="ml-chip">
                                ~{item.estimated_hours}h · {item.daily_minutes}m/day
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {inLib ? (
                                <>
                                  <Link
                                    href={`/book/${inLib.id}/read?minutes=${item.daily_minutes}`}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                                  >
                                    <BookOpen size={13} />
                                    Read
                                  </Link>
                                  <Link
                                    href={`/book/${inLib.id}/read?${
                                      inLib.pdf_url ? "mode=pdf&voice=1" : "mode=epub"
                                    }`}
                                    className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-800 hover:bg-parchment-100"
                                  >
                                    <Headphones size={13} className="text-oxblood-600" />
                                    Listen
                                  </Link>
                                </>
                              ) : (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={
                                      onWishlist || actionBusy === `wish:${item.title}`
                                    }
                                    onClick={() =>
                                      handleAddSingleWishlist(item, activeRx.id)
                                    }
                                  >
                                    <BookMarked size={13} />
                                    {onWishlist ? "Saved ✓" : "Wishlist"}
                                  </Button>
                                  {isAdmin && (
                                    <Link
                                      href={`/admin/books/bulk?mode=public_domain&q=${encodeURIComponent(
                                        item.title,
                                      )}`}
                                      className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-700 hover:bg-parchment-100"
                                      title="Search Project Gutenberg"
                                    >
                                      <Globe size={12} />
                                      Free Edition
                                    </Link>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          <div>
                            <h3 className="font-sans text-base font-bold text-ink-900">
                              {inLib?.title ?? item.title}
                            </h3>
                            {(inLib?.authors?.length || item.authors?.length) ? (
                              <p className="text-xs text-ink-500">
                                {(inLib?.authors ?? item.authors).join(", ")}
                              </p>
                            ) : null}
                          </div>

                          <p className="text-xs leading-relaxed text-ink-700">
                            {item.why_for_you}
                          </p>

                          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                            <div className="rounded-xl bg-surface p-2.5 text-xs ring-1 ring-black/[0.05]">
                              <span className="font-semibold text-oxblood-700">
                                First Pass:{" "}
                              </span>
                              <span className="text-ink-700">
                                {item.first_pass_dosage}
                              </span>
                            </div>
                            {item.second_pass_dosage && (
                              <div className="rounded-xl bg-surface p-2.5 text-xs ring-1 ring-black/[0.05]">
                                <span className="font-semibold text-forest-700">
                                  Deep Study:{" "}
                                </span>
                                <span className="text-ink-700">
                                  {item.second_pass_dosage}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>

              {(activeRx.signs_of_progress?.length || activeRx.follow_up_note) && (
                <div className="grid grid-cols-1 gap-4 border-t ml-hairline pt-4 md:grid-cols-2">
                  {activeRx.signs_of_progress &&
                    activeRx.signs_of_progress.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-forest-700">
                          Signs It&apos;s Working
                        </p>
                        <ul className="space-y-1 text-xs text-ink-600">
                          {activeRx.signs_of_progress.map((sign, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <CheckCircle2
                                size={13}
                                className="mt-0.5 flex-shrink-0 text-forest-600"
                              />
                              <span>{sign}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  {activeRx.follow_up_note && (
                    <div className="rounded-xl bg-parchment-50 p-3.5 text-xs leading-relaxed text-ink-600">
                      <p className="mb-1 font-semibold text-ink-900">
                        Doctor&apos;s Follow-Up Note
                      </p>
                      {activeRx.follow_up_note}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Conversation Canvas */}
          {visibleMessages.length === 0 ? (
            <div className="space-y-6 py-4">
              <div className="space-y-2 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-oxblood-50 text-oxblood-600">
                  {tab === "keeper" ? (
                    <Compass size={22} />
                  ) : (
                    <Stethoscope size={22} />
                  )}
                </div>
                <h1 className="font-display text-3xl font-medium tracking-tight text-ink-900 sm:text-4xl">
                  {tab === "keeper"
                    ? "Ask your Library Keeper"
                    : "What challenge are you solving right now?"}
                </h1>
                <p className="mx-auto max-w-lg text-sm leading-relaxed text-ink-500">
                  {tab === "keeper"
                    ? `Indexing ${books.length} books across your 11 Rooms — find what to read next, pair books, or spot blind spots.`
                    : "Share what isn't working in plain words. I'll ask one crisp question at a time to uncover the real root cause, then prescribe the exact books and dosage."}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(tab === "keeper" ? KEEPER_STARTERS : PRESCRIBER_STARTERS).map(
                  (s) => {
                    const Icon = s.icon;
                    return (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => sendMessage(s.prompt)}
                        className="ml-card group flex items-start gap-3.5 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-oxblood-600/30 hover:shadow-paper-lg"
                      >
                        <span
                          className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ${s.badge}`}
                        >
                          <Icon size={17} />
                        </span>
                        <div className="min-w-0">
                          <p className="font-sans text-sm font-semibold text-ink-900 group-hover:text-oxblood-700">
                            {s.label}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-500">{s.sub}</p>
                        </div>
                      </button>
                    );
                  },
                )}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 pb-4">
              {visibleMessages.map((m, idx) => (
                <AiChatMessage
                  key={idx}
                  role={m.role === "user" ? "user" : "assistant"}
                  content={m.content}
                  assistantName={
                    tab === "keeper" ? "Library Keeper" : "The Book Prescriber"
                  }
                  assistantIcon={
                    tab === "keeper" ? (
                      <Compass size={14} />
                    ) : (
                      <Stethoscope size={14} />
                    )
                  }
                />
              ))}

              {sending && (
                <AiThinkingRow
                  icon={
                    tab === "keeper" ? (
                      <Compass size={14} className="animate-pulse" />
                    ) : (
                      <Stethoscope size={14} className="animate-pulse" />
                    )
                  }
                  label={
                    tab === "keeper"
                      ? "Reviewing your shelves & 11 Rooms…"
                      : "Analyzing root cause & prescriptions…"
                  }
                />
              )}

              {error && (
                <AiErrorBanner
                  message={error}
                  onRetry={
                    lastAttempt
                      ? () =>
                          void sendMessage(
                            lastAttempt.text,
                            lastAttempt.forcePrescribe,
                          )
                      : undefined
                  }
                />
              )}

              <div ref={chatEndRef} />
            </div>
          )}

          {/* ChatGPT / Claude-Style Pill Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="sticky bottom-20 z-20 mx-auto max-w-3xl lg:bottom-5"
          >
            <div className="rounded-3xl border ml-hairline bg-surface/95 px-4 py-2.5 shadow-paper-lg backdrop-blur-md focus-within:border-oxblood-600/45">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  tab === "keeper"
                    ? "Ask Library Keeper anything about your shelves…"
                    : "Message The Book Prescriber…"
                }
                className="w-full resize-none bg-transparent py-1 text-[0.9375rem] leading-relaxed text-ink-900 placeholder:text-ink-400 focus:outline-none"
              />

              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-[11px] text-ink-400">
                  Enter to send · Shift+Enter for new line
                </span>
                <div className="flex items-center gap-2">
                  {visibleMessages.length >= 1 && !activeRx?.items?.length && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage("", true)}
                      className="inline-flex items-center gap-1 rounded-full border border-oxblood-600/25 bg-oxblood-50 px-3 py-1.5 text-xs font-semibold text-oxblood-700 transition-colors hover:bg-oxblood-100 disabled:opacity-50"
                      title="Deliver full prescription right now"
                    >
                      <Sparkles size={12} />
                      Prescribe Now
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label="Send message"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-oxblood-600 text-white shadow-sm transition-colors hover:bg-oxblood-700 disabled:opacity-35"
                  >
                    <ArrowUp size={16} />
                  </button>
                </div>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* ================================================================= */}
      {/* PAST CONSULTATIONS MODAL                                          */}
      {/* ================================================================= */}
      <StudioDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Past Consultations & Prescriptions"
        subtitle="Reopen any saved diagnosis or reading course"
      >
        <ul className="divide-y divide-ink-500/10">
          {prescriptions.map((rx) => (
            <li
              key={rx.id}
              className="flex items-center justify-between gap-3 py-3"
            >
              <button
                type="button"
                onClick={() => {
                  setActiveRxId(rx.id);
                  setTab("prescriber");
                  setHistoryOpen(false);
                }}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate text-sm font-semibold text-ink-900 hover:text-oxblood-700">
                  {rx.title}
                </p>
                <div className="mt-1 flex items-center gap-2 text-xs text-ink-500">
                  <span className="ml-chip capitalize">{rx.status}</span>
                  {rx.items?.length ? (
                    <span>
                      {rx.items.length} book{rx.items.length === 1 ? "" : "s"}
                    </span>
                  ) : null}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeRxId === rx.id) setActiveRxId(null);
                  deletePrescription(rx.id);
                }}
                aria-label="Delete consultation"
                className="rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-red-600"
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      </StudioDialog>

      {/* ================================================================= */}
      {/* ADD TO WISHLIST MODAL                                             */}
      {/* ================================================================= */}
      <StudioDialog
        open={wishModalOpen}
        onClose={() => setWishModalOpen(false)}
        title="Add Book to Wishlist"
        subtitle="Track an important book you want to acquire next"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleManualWishlistSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Book Title
            </label>
            <input
              required
              value={wishTitle}
              onChange={(e) => setWishTitle(e.target.value)}
              placeholder="e.g. $100M Offers"
              className="ml-input mt-1"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Author(s)
            </label>
            <input
              value={wishAuthor}
              onChange={(e) => setWishAuthor(e.target.value)}
              placeholder="e.g. Alex Hormozi"
              className="ml-input mt-1"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Life Room
              </label>
              <select
                value={wishRoom}
                onChange={(e) => setWishRoom(e.target.value as Room)}
                className="ml-input mt-1"
              >
                {Object.entries(ROOMS).map(([k, r]) => (
                  <option key={k} value={k}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-700">
                Priority
              </label>
              <select
                value={wishPriority}
                onChange={(e) =>
                  setWishPriority(e.target.value as "urgent" | "high" | "normal")
                }
                className="ml-input mt-1"
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Why you want it
            </label>
            <textarea
              rows={2}
              value={wishWhy}
              onChange={(e) => setWishWhy(e.target.value)}
              placeholder="What challenge or area will this unlock?"
              className="ml-input mt-1"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setWishModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={actionBusy === "manual-wish" || !wishTitle.trim()}
            >
              Save to Wishlist
            </Button>
          </div>
        </form>
      </StudioDialog>
    </main>
  );
}
