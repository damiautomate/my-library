"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookMarked,
  BookOpen,
  CalendarPlus,
  Check,
  CheckCircle2,
  Compass,
  Globe,
  Headphones,
  KeyRound,
  Plus,
  Send,
  Sparkles,
  Stethoscope,
  Trash2,
  Zap,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { Button } from "@/components/ui/Button";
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
import type {
  Book,
  BookWishlistItem,
  PrescribedBookItem,
  PrescriberMessage,
  Prescription,
  ReadingProgressDoc,
} from "@/lib/types";

type ActiveTab = "prescriber" | "keeper" | "wishlist";

const PRESCRIBER_STARTERS = [
  {
    label: "Business isn't working out",
    prompt:
      "My business / offer has been struggling to gain real traction and consistent revenue, and I need to diagnose the root cause and read the exact books that will turn it around.",
  },
  {
    label: "Spiritual dryness & renewal",
    prompt:
      "I'm struggling with consistency and depth in my spiritual life right now. I feel distracted and want a genuine renewal, not just guilt.",
  },
  {
    label: "Discipline & follow-through",
    prompt:
      "I know what I should be doing and I have big goals, but I keep procrastinating and losing consistency. Help me diagnose what's underneath and prescribe a fix.",
  },
  {
    label: "Clarity on my next stage",
    prompt:
      "I feel stuck between stages of my life and career — unsure what to prioritize next across skill building, finances, and purpose.",
  },
];

const KEEPER_STARTERS = [
  {
    label: "What should I read next?",
    prompt:
      "Look at my library catalogue, my current life stage, and what I've read so far. What 2–3 books should I read next and in what order?",
  },
  {
    label: "Where are my blind spots?",
    prompt:
      "Audit my reading across the 11 Rooms. Which critical rooms or life areas am I neglecting, and which books should balance me out?",
  },
  {
    label: "Pair with my current read",
    prompt:
      "Suggest strong companion or follow-up books that pair with what I'm currently reading or recently finished.",
  },
  {
    label: "Design a 2-day sprint",
    prompt:
      "Pick 1 or 2 high-leverage books from my library (or essential missing ones) ideal for an intense 2-day immersion reading project.",
  },
];

export default function PrescriberPage() {
  return (
    <AuthGuard>
      <Header />
      <PrescriberWorkspace />
    </AuthGuard>
  );
}

function PrescriberWorkspace() {
  const { firebaseUser, userDoc, isAdmin } = useAuth();
  const router = useRouter();

  const [tab, setTab] = useState<ActiveTab>("prescriber");
  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [wishlist, setWishlist] = useState<BookWishlistItem[]>([]);

  const [activeRxId, setActiveRxId] = useState<string | null>(null);
  const [draftMessages, setDraftMessages] = useState<PrescriberMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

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
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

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
    return books.slice(0, 140).map((b) => ({
      id: b.id,
      title: b.title,
      authors: b.authors ?? [],
      rooms: b.rooms ?? [],
      life_domains: b.life_domains ?? [],
      life_stages: b.life_stages ?? [],
      outcomes: b.outcomes ?? [],
      pairs_with: b.pairs_with ?? [],
      status_for_user: progressByBook.get(b.id)?.status,
    }));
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
    setSending(true);
    const mode: "prescriber" | "keeper" = tab === "keeper" ? "keeper" : "prescriber";

    const nextMessages: PrescriberMessage[] = [
      ...visibleMessages,
      {
        role: "user",
        content:
          content ||
          "I'm ready — please deliver my full structured Book Prescription now based on everything we discussed.",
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
        content: String(data.reply || "").trim() || "Tell me a bit more about what you're facing.",
        created_at_ms: Date.now(),
      };
      const updatedMessages = [...nextMessages, replyMsg];
      const rx = data.ready_to_prescribe && data.prescription ? data.prescription : null;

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
            ? `Library Keeper · ${content.slice(0, 44)}`
            : content.slice(0, 56));
        const newId = await createPrescription(firebaseUser.uid, {
          title: defaultTitle,
          challenge_category: rx?.challenge_category || (mode === "keeper" ? "keeper" : "consultation"),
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
      flash(`Added "${item.title}" to your Missing Books Wishlist.`);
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
      flash("Every missing book in this prescription is already on your Wishlist.");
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
      flash(`Added ${missing.length} missing book${missing.length === 1 ? "" : "s"} to your Wishlist.`);
    } finally {
      setActionBusy(null);
    }
  }

  async function handleLaunchSprintFromRx(rx: Prescription) {
    if (!firebaseUser || !rx.items?.length) return;
    setActionBusy("sprint");
    try {
      // Pick top 1–2 books (preferring owned books if available, otherwise top prescribed books)
      const owned = rx.items.filter((i) => i.library_book_id);
      const chosen = (owned.length > 0 ? owned : rx.items).slice(0, 2);

      const booksMeta = chosen.map((it) => {
        const libBook = it.library_book_id ? bookMap.get(it.library_book_id) : undefined;
        return {
          book_id: it.library_book_id ?? null,
          title: libBook?.title ?? it.title,
          authors: libBook?.authors ?? it.authors ?? [],
          total_pages: libBook?.page_count ?? Math.max(120, Math.round((it.estimated_hours || 5) * 35)),
        };
      });

      const startDate = localYmd(new Date());
      const daysCount: 1 | 2 = chosen.length > 1 || (booksMeta[0]?.total_pages ?? 200) > 180 ? 2 : 1;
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
      flash("Intense Reading Sprint created! Opening your Reading Plan…");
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
      flash(`Scheduled "${first.title}" into your Daily Reading Timetable!`);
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
      flash("Book added to your Missing Books Wishlist.");
    } finally {
      setActionBusy(null);
    }
  }

  const wantedCount = wishlist.filter((w) => w.status === "wanted").length;

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
      {/* Header & Mode Switcher */}
      <header className="mb-8 flex flex-col gap-4 border-b ml-hairline pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
            Consultation Room &amp; v2 Curator
          </p>
          <h1 className="mt-2 font-display text-3xl tracking-tightest sm:text-4xl">
            The Book Prescriber
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-600">
            Diagnose a business, spiritual, personal, or career challenge and receive a doctor-grade reading prescription — from your own shelves and the best books in the world.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("prescriber")}
            className={
              "inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors " +
              (tab === "prescriber"
                ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
                : "border-ink-500/25 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
            }
          >
            <Stethoscope size={14} />
            Book Prescriber
          </button>
          <button
            type="button"
            onClick={() => setTab("keeper")}
            className={
              "inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors " +
              (tab === "keeper"
                ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
                : "border-ink-500/25 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
            }
          >
            <KeyRound size={14} />
            Library Keeper
          </button>
          <button
            type="button"
            onClick={() => setTab("wishlist")}
            className={
              "inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium transition-colors " +
              (tab === "wishlist"
                ? "border-oxblood-700 bg-oxblood-700 text-parchment-50"
                : "border-ink-500/25 bg-parchment-50 text-ink-800 hover:bg-parchment-100")
            }
          >
            <BookMarked size={14} />
            Missing Books Wishlist
            {wantedCount > 0 && (
              <span className="ml-0.5 rounded-full bg-gold-500/20 px-1.5 py-0.5 font-mono text-[0.6rem]">
                {wantedCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {toast && (
        <div className="mb-6 flex items-center justify-between rounded-sm border border-forest-600/30 bg-forest-50 px-4 py-2.5 text-sm text-forest-700">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={15} />
            {toast}
          </span>
          <Link href="/library/plan" className="font-mono text-xs underline">
            Open Plan →
          </Link>
        </div>
      )}

      {tab === "wishlist" ? (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Add missing book form */}
          <form onSubmit={handleManualWishlistSubmit} className="ml-card h-fit p-5 space-y-4">
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
                Acquire Next
              </p>
              <h2 className="mt-1 font-display text-xl">Add to Wishlist</h2>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Book Title
              </label>
              <input
                required
                value={wishTitle}
                onChange={(e) => setWishTitle(e.target.value)}
                placeholder="e.g. $100M Offers"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Author(s)
              </label>
              <input
                value={wishAuthor}
                onChange={(e) => setWishAuthor(e.target.value)}
                placeholder="e.g. Alex Hormozi"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                  Target Room
                </label>
                <select
                  value={wishRoom}
                  onChange={(e) => setWishRoom(e.target.value as Room)}
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
                >
                  {Object.entries(ROOMS).map(([k, r]) => (
                    <option key={k} value={k}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                  Priority
                </label>
                <select
                  value={wishPriority}
                  onChange={(e) =>
                    setWishPriority(e.target.value as "urgent" | "high" | "normal")
                  }
                  className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-2.5 py-2 text-sm text-ink-900"
                >
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.15em] text-ink-600">
                Why This Book Matters Right Now
              </label>
              <textarea
                rows={3}
                value={wishWhy}
                onChange={(e) => setWishWhy(e.target.value)}
                placeholder="What problem or life area will this book unlock?"
                className="mt-1 w-full rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full justify-center"
              disabled={actionBusy === "manual-wish" || !wishTitle.trim()}
            >
              <Plus size={14} />
              Save to Wishlist
            </Button>
          </form>

          {/* Wishlist items */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
                {wantedCount} missing important book{wantedCount === 1 ? "" : "s"} to acquire
              </p>
              {isAdmin && (
                <Link
                  href="/admin/books/new"
                  className="font-mono text-xs text-oxblood-700 hover:underline"
                >
                  + Upload a new book →
                </Link>
              )}
            </div>

            {wishlist.length === 0 ? (
              <div className="ml-card p-8 text-center">
                <BookMarked size={26} className="mx-auto text-ink-400" />
                <h3 className="mt-3 font-display text-xl">Your Wishlist is Clear</h3>
                <p className="mt-1.5 text-sm text-ink-600">
                  Whenever The Book Prescriber recommends a world-class book you don&apos;t own yet, add it here in one click so you build the exact library your life needs.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {wishlist.map((item) => (
                  <div
                    key={item.id}
                    className={
                      "ml-card p-4 transition-opacity " +
                      (item.status === "acquired" ? "opacity-65" : "")
                    }
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={
                              "ml-chip " +
                              (item.status === "acquired"
                                ? "bg-forest-50 text-forest-700 border-forest-600/30"
                                : item.priority === "urgent"
                                  ? "bg-oxblood-700/10 text-oxblood-700 border-oxblood-700/30"
                                  : "ml-chip--gold")
                            }
                          >
                            {item.status === "acquired"
                              ? "Acquired"
                              : item.priority.toUpperCase()}
                          </span>
                          {item.suggested_room && (
                            <span className="ml-chip">{roomLabel(item.suggested_room)}</span>
                          )}
                          {item.suggested_domain && (
                            <span className="ml-chip">{domainLabel(item.suggested_domain)}</span>
                          )}
                          <span className="font-mono text-[0.6rem] uppercase tracking-[0.14em] text-ink-500">
                            via {item.source}
                          </span>
                        </div>
                        <h3 className="mt-2 font-display text-xl leading-snug text-ink-900">
                          {item.title}
                        </h3>
                        {item.authors?.length > 0 && (
                          <p className="text-xs text-ink-600">
                            by {item.authors.join(", ")}
                          </p>
                        )}
                        <p className="mt-2 text-sm text-ink-700">{item.why_needed}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateWishlistItem(item.id, {
                              status: item.status === "acquired" ? "wanted" : "acquired",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2.5 py-1.5 text-xs text-ink-800 hover:bg-parchment-100"
                        >
                          <Check size={13} />
                          {item.status === "acquired" ? "Mark Wanted" : "Mark Acquired"}
                        </button>
                        {isAdmin && item.status === "wanted" && (
                          <>
                            <Link
                              href={`/admin/books/bulk?mode=public_domain&q=${encodeURIComponent(item.title)}`}
                              className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2.5 py-1.5 text-xs text-ink-800 hover:bg-parchment-100"
                              title="Search Project Gutenberg for a free public-domain edition"
                            >
                              <Globe size={13} />
                              Free Public Domain
                            </Link>
                            <Link
                              href="/admin/books/new"
                              className="inline-flex items-center gap-1 rounded-sm bg-oxblood-700 px-2.5 py-1.5 text-xs text-parchment-50 hover:bg-oxblood-800"
                            >
                              <Plus size={13} />
                              Upload Copy
                            </Link>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteWishlistItem(item.id)}
                          aria-label="Remove from wishlist"
                          className="rounded-sm p-1.5 text-ink-500 hover:bg-parchment-200 hover:text-oxblood-700"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Sidebar: Past Consultations */}
          <aside className="lg:col-span-4 xl:col-span-3 space-y-3">
            <Button
              type="button"
              variant="primary"
              className="w-full justify-center"
              onClick={() => startNewConsultation(tab)}
            >
              <Plus size={14} />
              New {tab === "keeper" ? "Keeper Query" : "Consultation"}
            </Button>

            <div className="ml-card p-3">
              <p className="px-2 pb-2 font-mono text-[0.6rem] uppercase tracking-[0.2em] text-ink-500">
                Past Consultations ({prescriptions.length})
              </p>
              {prescriptions.length === 0 ? (
                <p className="px-2 py-4 text-xs text-ink-500">
                  Your saved diagnoses and prescriptions will appear here.
                </p>
              ) : (
                <ul className="max-h-[460px] space-y-1 overflow-y-auto">
                  {prescriptions.map((rx) => {
                    const selected = rx.id === activeRxId;
                    return (
                      <li
                        key={rx.id}
                        className={
                          "group flex items-start justify-between gap-2 rounded-sm px-2.5 py-2 transition-colors " +
                          (selected
                            ? "bg-parchment-200 text-ink-900"
                            : "hover:bg-parchment-100 text-ink-700")
                        }
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRxId(rx.id);
                            setError(null);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate font-medium text-xs text-ink-900">
                            {rx.title}
                          </p>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span
                              className={
                                "inline-block rounded-sm px-1.5 py-0.5 font-mono text-[0.55rem] uppercase tracking-[0.12em] " +
                                (rx.status === "active"
                                  ? "bg-forest-50 text-forest-700"
                                  : rx.status === "prescribed"
                                    ? "bg-oxblood-700/10 text-oxblood-700"
                                    : "bg-parchment-100 text-ink-600")
                              }
                            >
                              {rx.status}
                            </span>
                            {rx.items?.length ? (
                              <span className="font-mono text-[0.58rem] text-ink-500">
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
                          className="rounded p-1 text-ink-400 opacity-0 transition-opacity hover:text-oxblood-700 group-hover:opacity-100"
                        >
                          <Trash2 size={12} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* Main Consultation Room */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-6">
            {/* Structured Prescription Rx Card if issued */}
            {activeRx?.items && activeRx.items.length > 0 && (
              <div className="ml-card border-oxblood-700/30 p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b ml-hairline pb-4">
                  <div>
                    <p className="flex items-center gap-1.5 font-mono text-[0.65rem] uppercase tracking-[0.22em] text-oxblood-700">
                      <Sparkles size={12} />
                      Official Book Prescription · {activeRx.challenge_category}
                    </p>
                    <h2 className="mt-1.5 font-display text-2xl sm:text-3xl tracking-tight text-ink-900">
                      {activeRx.title}
                    </h2>
                    {activeRx.diagnosis && (
                      <p className="mt-2 text-sm text-ink-700">
                        <span className="font-semibold text-ink-900">Diagnosis: </span>
                        {activeRx.diagnosis}
                      </p>
                    )}
                    {activeRx.total_course_length && (
                      <p className="mt-1 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
                        Course length: {activeRx.total_course_length}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      disabled={actionBusy !== null}
                      onClick={() => handleLaunchSprintFromRx(activeRx)}
                    >
                      <Zap size={14} />
                      {actionBusy === "sprint" ? "Building Sprint…" : "Launch 1–2 Day Sprint"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={actionBusy !== null}
                      onClick={() => handleAddRxToTimetable(activeRx)}
                    >
                      <CalendarPlus size={14} />
                      {actionBusy === "timetable" ? "Adding…" : "Add to Daily Timetable"}
                    </Button>
                    {activeRx.items.some((i) => !i.library_book_id) && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={actionBusy !== null}
                        onClick={() => handleWishlistAllMissing(activeRx)}
                      >
                        <BookMarked size={14} />
                        Wishlist Missing
                      </Button>
                    )}
                  </div>
                </div>

                {/* Ordered Prescribed Books */}
                <div className="space-y-4">
                  {[...activeRx.items]
                    .sort((a, b) => a.order - b.order)
                    .map((item, idx) => {
                      const inLib = item.library_book_id
                        ? bookMap.get(item.library_book_id)
                        : undefined;
                      const onWishlist = wantedTitles.has(item.title.trim().toLowerCase());
                      return (
                        <div
                          key={`${item.title}-${idx}`}
                          className="rounded-sm border ml-hairline bg-parchment-50 p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-oxblood-700 font-mono text-xs text-parchment-50">
                                  {item.order}
                                </span>
                                {inLib ? (
                                  <span className="ml-chip bg-forest-50 text-forest-700 border-forest-600/30">
                                    ✓ In Your Library
                                  </span>
                                ) : (
                                  <span className="ml-chip ml-chip--gold">
                                    Not Yet in Library
                                  </span>
                                )}
                                <span className="ml-chip">
                                  ~{item.estimated_hours}h · {item.daily_minutes}m/day ·{" "}
                                  {item.recommended_mode}
                                </span>
                                {item.suggested_room && (
                                  <span className="ml-chip">
                                    {roomLabel(item.suggested_room)}
                                  </span>
                                )}
                              </div>

                              <h3 className="mt-2 font-display text-xl text-ink-900">
                                {inLib?.title ?? item.title}
                              </h3>
                              {(inLib?.authors?.length || item.authors?.length) ? (
                                <p className="text-xs text-ink-600">
                                  by {(inLib?.authors ?? item.authors).join(", ")}
                                </p>
                              ) : null}

                              <p className="mt-2.5 text-sm leading-relaxed text-ink-800">
                                {item.why_for_you}
                              </p>

                              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div className="rounded-sm border ml-hairline bg-parchment-100/70 px-3 py-2 text-xs">
                                  <p className="font-mono text-[0.58rem] uppercase tracking-[0.16em] text-oxblood-700">
                                    First Pass Dosage
                                  </p>
                                  <p className="mt-1 text-ink-800">{item.first_pass_dosage}</p>
                                </div>
                                {item.second_pass_dosage && (
                                  <div className="rounded-sm border ml-hairline bg-parchment-100/70 px-3 py-2 text-xs">
                                    <p className="font-mono text-[0.58rem] uppercase tracking-[0.16em] text-forest-700">
                                      Second Pass (Deep Study)
                                    </p>
                                    <p className="mt-1 text-ink-800">
                                      {item.second_pass_dosage}
                                    </p>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              {inLib ? (
                                <>
                                  <Link
                                    href={`/book/${inLib.id}/read?minutes=${item.daily_minutes}`}
                                    className="inline-flex items-center gap-1.5 rounded-sm bg-oxblood-700 px-3 py-1.5 text-xs font-medium text-parchment-50 hover:bg-oxblood-800"
                                  >
                                    <BookOpen size={13} />
                                    Read Now
                                  </Link>
                                  <Link
                                    href={`/book/${inLib.id}`}
                                    className="inline-flex items-center gap-1.5 rounded-sm border border-ink-500/25 px-3 py-1.5 text-xs text-ink-800 hover:bg-parchment-100"
                                  >
                                    <Headphones size={13} />
                                    Details / Listen
                                  </Link>
                                </>
                              ) : (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    disabled={onWishlist || actionBusy === `wish:${item.title}`}
                                    onClick={() => handleAddSingleWishlist(item, activeRx.id)}
                                  >
                                    <BookMarked size={13} />
                                    {onWishlist ? "On Wishlist ✓" : "Add to Wishlist"}
                                  </Button>
                                  {isAdmin && (
                                    <Link
                                      href={`/admin/books/bulk?mode=public_domain&q=${encodeURIComponent(item.title)}`}
                                      className="inline-flex items-center gap-1 rounded-sm border border-ink-500/25 px-2.5 py-1.5 text-xs text-ink-800 hover:bg-parchment-100"
                                      title="Check Project Gutenberg for a free public-domain edition"
                                    >
                                      <Globe size={12} />
                                      Public Domain
                                    </Link>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* Signs of Progress & Follow-up */}
                <div className="grid grid-cols-1 gap-4 border-t ml-hairline pt-4 md:grid-cols-2">
                  {activeRx.signs_of_progress && activeRx.signs_of_progress.length > 0 && (
                    <div>
                      <p className="font-mono text-[0.62rem] uppercase tracking-[0.18em] text-forest-700">
                        Signs the Prescription Is Working
                      </p>
                      <ul className="mt-2 space-y-1.5 text-sm text-ink-700">
                        {activeRx.signs_of_progress.map((sign, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <CheckCircle2
                              size={14}
                              className="mt-0.5 flex-shrink-0 text-forest-600"
                            />
                            <span>{sign}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {activeRx.follow_up_note && (
                    <div className="rounded-sm border ml-hairline bg-parchment-100/60 p-3.5 text-sm text-ink-700">
                      <p className="font-mono text-[0.62rem] uppercase tracking-[0.18em] text-oxblood-700">
                        Follow-Up Note
                      </p>
                      <p className="mt-1.5 leading-relaxed">{activeRx.follow_up_note}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Chat Conversation Pane */}
            <div className="ml-card flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b ml-hairline bg-parchment-100/60 px-5 py-3">
                <div className="flex items-center gap-2">
                  {tab === "keeper" ? (
                    <Compass size={15} className="text-oxblood-700" />
                  ) : (
                    <Stethoscope size={15} className="text-oxblood-700" />
                  )}
                  <span className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-ink-700">
                    {tab === "keeper"
                      ? `Library Keeper · ${books.length} books indexed`
                      : "Diagnostic Consultation · Best Books in the World + Your Library"}
                  </span>
                </div>

                {visibleMessages.length >= 1 && !activeRx?.items?.length && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => sendMessage("", true)}
                    className="inline-flex items-center gap-1 rounded-sm border border-oxblood-700/40 bg-oxblood-700/10 px-2.5 py-1 font-mono text-[0.6rem] uppercase tracking-[0.14em] text-oxblood-700 hover:bg-oxblood-700 hover:text-parchment-50 transition-colors disabled:opacity-50"
                  >
                    <Sparkles size={11} />
                    Fast-Track Rx Now
                  </button>
                )}
              </div>

              <div className="min-h-[340px] max-h-[540px] overflow-y-auto p-5 space-y-4">
                {visibleMessages.length === 0 ? (
                  <div className="py-4 space-y-5">
                    <div className="max-w-xl">
                      <h2 className="font-display text-2xl text-ink-900">
                        {tab === "keeper"
                          ? "Ask your Library Keeper anything about your shelves."
                          : "What challenge or turning point are you facing right now?"}
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-ink-600">
                        {tab === "keeper"
                          ? "I know your 11 Rooms, 7 Life Stages, finished books, and book lineages — ask what to read next, where your blind spots are, or how to pair books."
                          : "Tell me in your own words what isn't working or what you want to grow into. Like a thoughtful doctor, I'll ask one crisp question at a time until we nail the true root cause, then prescribe your exact reading course."}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {(tab === "keeper" ? KEEPER_STARTERS : PRESCRIBER_STARTERS).map(
                        (s) => (
                          <button
                            key={s.label}
                            type="button"
                            onClick={() => sendMessage(s.prompt)}
                            className="rounded-sm border ml-hairline bg-parchment-50 p-3.5 text-left transition-colors hover:border-oxblood-700/40 hover:bg-parchment-100"
                          >
                            <p className="font-medium text-sm text-ink-900">{s.label}</p>
                            <p className="mt-1 line-clamp-2 text-xs text-ink-600">
                              {s.prompt}
                            </p>
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                ) : (
                  visibleMessages.map((m, idx) => (
                    <div
                      key={idx}
                      className={
                        "flex " + (m.role === "user" ? "justify-end" : "justify-start")
                      }
                    >
                      <div
                        className={
                          "max-w-[85%] rounded-sm px-4 py-3 text-sm leading-relaxed " +
                          (m.role === "user"
                            ? "bg-oxblood-700 text-parchment-50"
                            : "border ml-hairline bg-parchment-50 text-ink-900")
                        }
                      >
                        <SimpleMarkdown text={m.content} invert={m.role === "user"} />
                      </div>
                    </div>
                  ))
                )}

                {sending && (
                  <div className="flex justify-start">
                    <div className="rounded-sm border ml-hairline bg-parchment-100 px-4 py-2.5 font-mono text-xs text-ink-600">
                      Thinking through your diagnosis &amp; catalogue…
                    </div>
                  </div>
                )}

                {error && (
                  <div className="rounded-sm border border-oxblood-700/40 bg-oxblood-700/10 px-4 py-3 text-xs text-oxblood-700">
                    {error}
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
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
                      sendMessage();
                    }
                  }}
                  placeholder={
                    tab === "keeper"
                      ? "Ask the Library Keeper (e.g. 'What pairs with Atomic Habits?')…"
                      : "Describe what you're facing or answer the Prescriber's question…"
                  }
                  className="flex-1 resize-none rounded-sm border border-ink-500/25 bg-parchment-50 px-3 py-2 text-sm text-ink-900 focus:border-oxblood-700 focus:outline-none"
                />
                <Button
                  type="submit"
                  variant="primary"
                  disabled={sending || !input.trim()}
                  className="h-10"
                >
                  <Send size={14} />
                  Send
                </Button>
              </form>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

/** Lightweight safe Markdown block renderer (headings, bullets, bold/italic). */
function SimpleMarkdown({ text, invert }: { text: string; invert?: boolean }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-2.5">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        const isList = lines.every((l) => /^\s*[-*•]\s+/.test(l) || !l.trim());
        if (isList) {
          return (
            <ul key={i} className="list-disc pl-5 space-y-1">
              {lines
                .filter((l) => l.trim())
                .map((l, j) => (
                  <li key={j}>
                    <InlineRich text={l.replace(/^\s*[-*•]\s+/, "")} invert={invert} />
                  </li>
                ))}
            </ul>
          );
        }
        if (/^#{1,3}\s+/.test(block)) {
          return (
            <p
              key={i}
              className={
                "font-display text-base font-semibold " +
                (invert ? "text-parchment-50" : "text-ink-900")
              }
            >
              <InlineRich text={block.replace(/^#{1,3}\s+/, "")} invert={invert} />
            </p>
          );
        }
        return (
          <p key={i} className="whitespace-pre-line">
            <InlineRich text={block} invert={invert} />
          </p>
        );
      })}
    </div>
  );
}

function InlineRich({ text, invert }: { text: string; invert?: boolean }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong
              key={idx}
              className={invert ? "font-semibold text-white" : "font-semibold text-ink-900"}
            >
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("*") && part.endsWith("*")) {
          return <em key={idx}>{part.slice(1, -1)}</em>;
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}
