"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { doc, onSnapshot } from "firebase/firestore";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Calendar,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Flame,
  Headphones,
  LayoutGrid,
  Library,
  Maximize2,
  Pause,
  Play,
  Sparkles,
  Stethoscope,
  X as XIcon,
  Zap,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookCover } from "@/components/library/BookCover";
import { BookGrid } from "@/components/library/BookGrid";
import { RoomCard } from "@/components/library/RoomCard";
import { Button } from "@/components/ui/Button";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/firebase/client";
import { getCachedPublishedBooks, listBooks } from "@/lib/books";
import {
  effectiveProgressPercent,
  needsCompletionReflection,
  removeFromShelf,
  watchUserProgress,
} from "@/lib/progress";
import {
  isRecallDismissed,
  RECALL_DISMISSED_MS,
  recallSortHash,
  updateNote,
  watchAllUserNotes,
} from "@/lib/notes";
import { computeStreaks } from "@/lib/passport";
import { watchReadingSprints, watchTimetableSlots } from "@/lib/planning";
import {
  ROOM_KEYS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_PILLAR_KEYS,
  roomLabel,
  type Room,
  type SpiritualPillar,
} from "@/lib/taxonomy";
import { resolveBookSpiritualClassification } from "@/lib/spiritual-framework";
import type {
  Book,
  Note,
  ReadingProgressDoc,
  ReadingSprint,
  TimetableSlot,
  UserDoc,
} from "@/lib/types";

const QUICK_ROOM_PILLS: Array<{ key: Room | "all"; label: string }> = [
  { key: "all", label: "All Books" },
  { key: "chapel", label: "Spiritual" },
  { key: "counting_room", label: "Finance & Business" },
  { key: "workshop", label: "Skills & Craft" },
  { key: "foundation_room", label: "Habits & Health" },
  { key: "war_room", label: "Leadership" },
  { key: "hall_of_awakening", label: "Purpose" },
  { key: "drawing_room", label: "Relationships" },
  { key: "observatory", label: "Strategy & Future" },
  { key: "hall_of_elders", label: "Biographies" },
  { key: "garden", label: "Rest & Stories" },
];

export default function LibraryHomePage() {
  return (
    <AuthGuard>
      <Header />
      <TodayDeskWorkspace />
    </AuthGuard>
  );
}

function cleanFirstName(raw?: string | null): string {
  if (!raw) return "Reader";
  const part = raw
    .split(/[\s|@]/)[0]
    ?.replace(/\.(biz|com|org|net)$/i, "")
    .trim();
  if (!part) return "Reader";
  return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
}

function greetingFor(d: Date): string {
  const h = d.getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function TodayDeskWorkspace() {
  const { firebaseUser, userDoc, isAdmin, canSeeLibrary, canAddBooks } = useAuth();
  const [books, setBooks] = useState<Book[]>(() => getCachedPublishedBooks());
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [progressLoaded, setProgressLoaded] = useState<boolean>(false);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [sprints, setSprints] = useState<ReadingSprint[]>([]);
  const [allNotes, setAllNotes] = useState<Note[]>([]);
  const [liveUser, setLiveUser] = useState<UserDoc | null>(null);
  const [loading, setLoading] = useState(() => getCachedPublishedBooks().length === 0);

  // Shelf interactive controls right on Today's Desk
  const [selectedRoom, setSelectedRoom] = useState<Room | "all">("all");
  const [selectedSpiritualPillar, setSelectedSpiritualPillar] = useState<
    SpiritualPillar | "all"
  >("all");
  const [shelfView, setShelfView] = useState<"books" | "rooms">("books");
  const [recalledIds, setRecalledIds] = useState<Set<string>>(() => new Set());
  const [recallIndex, setRecallIndex] = useState<number>(0);
  const [recallSlideDir, setRecallSlideDir] = useState<"next" | "prev">("next");
  const [recallAutoPlay, setRecallAutoPlay] = useState<boolean>(true);
  const [recallHoverPaused, setRecallHoverPaused] = useState<boolean>(false);
  const [expandedRecallNote, setExpandedRecallNote] = useState<Note | null>(null);
  const [recallDaySeed] = useState<number>(() => {
    const d = new Date();
    // Rotates naturally every 4 hours AND every day so Today's Daily Recall always stays fresh!
    return (
      d.getFullYear() * 100000 +
      (d.getMonth() + 1) * 1000 +
      d.getDate() * 10 +
      Math.floor(d.getHours() / 4)
    );
  });

  // Hydrate instant local snapshot of user's reading progress + notes for 0ms Continue Reading!
  useEffect(() => {
    if (!firebaseUser) return;
    try {
      const rawProg = window.localStorage.getItem(
        `ml.todayProg.${firebaseUser.uid}`,
      );
      if (rawProg) {
        const parsed = JSON.parse(rawProg) as ReadingProgressDoc[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setProgressDocs(parsed);
          setProgressLoaded(true);
        }
      }
      const rawNotes = window.localStorage.getItem(
        `ml.todayNotes.${firebaseUser.uid}`,
      );
      if (rawNotes) {
        const parsed = JSON.parse(rawNotes) as Note[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setAllNotes(parsed);
        }
      }
    } catch {}
  }, [firebaseUser]);

  useEffect(() => {
    if (!firebaseUser) return;
    listBooks({ status: "published", forceRefresh: true })
      .then(setBooks)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [firebaseUser, canSeeLibrary]);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      watchUserProgress(firebaseUser.uid, (docs) => {
        setProgressDocs(docs);
        setProgressLoaded(true);
        try {
          // Cache lightweight progress snapshot with numeric last_read_at_ms preserved
          const slim = docs.map((d) => ({
            ...d,
            last_read_at: {
              _ms:
                (
                  d.last_read_at as { toMillis?: () => number; _ms?: number } | undefined
                )?.toMillis?.() ?? 0,
            },
          }));
          window.localStorage.setItem(
            `ml.todayProg.${firebaseUser.uid}`,
            JSON.stringify(slim),
          );
        } catch {}
      }),
      watchTimetableSlots(firebaseUser.uid, setSlots),
      watchReadingSprints(firebaseUser.uid, setSprints),
      watchAllUserNotes(firebaseUser.uid, (notes) => {
        setAllNotes(notes);
        try {
          window.localStorage.setItem(
            `ml.todayNotes.${firebaseUser.uid}`,
            JSON.stringify(notes.slice(0, 60)),
          );
        } catch {}
      }),
      onSnapshot(
        doc(db, "users", firebaseUser.uid),
        (snap) => {
          if (snap.exists()) setLiveUser(snap.data() as UserDoc);
        },
        (err) => console.warn("[library] user snapshot error:", err),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const progressMap = useMemo(
    () => new Map(progressDocs.map((p) => [p.book_id, p])),
    [progressDocs],
  );

  const firstName = useMemo(
    () => cleanFirstName(userDoc?.display_name ?? firebaseUser?.email),
    [userDoc?.display_name, firebaseUser?.email],
  );
  const greeting = useMemo(() => greetingFor(new Date()), []);
  const streaks = useMemo(
    () => computeStreaks(liveUser?.reading_days ?? userDoc?.reading_days),
    [liveUser, userDoc],
  );

  // Active reading list (most recently read first — supports both live Timestamp and cached _ms)
  const activeReads = useMemo(() => {
    const msOf = (p: ReadingProgressDoc) => {
      const lr = p.last_read_at as
        | { toMillis?: () => number; _ms?: number }
        | undefined;
      return lr?.toMillis?.() ?? lr?._ms ?? 0;
    };
    return progressDocs
      .filter((p) => p.status === "currently_reading")
      .sort((a, b) => msOf(b) - msOf(a))
      .map((p) => {
        const b = bookMap.get(p.book_id);
        return b ? { book: b, progress: p } : null;
      })
      .filter(
        (x): x is { book: Book; progress: ReadingProgressDoc } => x !== null,
      );
  }, [progressDocs, bookMap]);

  const todayDow = new Date().getDay();
  const todaySlots = useMemo(
    () => slots.filter((s) => s.active && s.days_of_week.includes(todayDow)),
    [slots, todayDow],
  );
  const activeSprint = useMemo(
    () => sprints.find((s) => s.status === "active") ?? null,
    [sprints],
  );

  // Primary spotlight book on desk: top currently_reading, else today's scheduled book, else newest book
  const spotlight = useMemo(() => {
    if (activeReads[0]) {
      return {
        book: activeReads[0].book,
        progress: activeReads[0].progress,
        badge: "Continue Reading",
      };
    }
    const scheduledId = todaySlots.find((s) => s.book_id)?.book_id;
    if (scheduledId && bookMap.get(scheduledId)) {
      const b = bookMap.get(scheduledId)!;
      return {
        book: b,
        progress: progressMap.get(b.id) ?? null,
        badge: "Scheduled Today",
      };
    }
    if (books[0]) {
      return {
        book: books[0],
        progress: progressMap.get(books[0].id) ?? null,
        badge: "Ready on Your Shelf",
      };
    }
    return null;
  }, [activeReads, todaySlots, bookMap, books, progressMap]);

  const otherActiveReads = useMemo(
    () =>
      activeReads
        .filter((x) => x.book.id !== spotlight?.book.id)
        .slice(0, 3),
    [activeReads, spotlight],
  );

  const openActionsCount = useMemo(
    () =>
      allNotes.filter(
        (n) => (n.type === "action" || n.type === "exercise") && !n.done,
      ).length,
    [allNotes],
  );

  const recallCandidates = useMemo(() => {
    const types = new Set([
      "insight",
      "highlight",
      "meditation",
      "reflection",
      "summary",
    ]);
    const twelveHoursAgo = Date.now() - 12 * 60 * 60 * 1000;
    const candidates = allNotes.filter(
      (n) =>
        types.has(n.type) &&
        !isRecallDismissed(n) &&
        !recalledIds.has(n.id) &&
        (n.quote?.trim() || n.body?.trim()),
    );
    candidates.sort((a, b) => {
      const aRecent = (a.last_recalled_ms ?? 0) > twelveHoursAgo ? 1 : 0;
      const bRecent = (b.last_recalled_ms ?? 0) > twelveHoursAgo ? 1 : 0;
      if (aRecent !== bRecent) return aRecent - bRecent;
      return (
        recallSortHash(a.id, recallDaySeed) - recallSortHash(b.id, recallDaySeed)
      );
    });
    return candidates;
  }, [allNotes, recalledIds, recallDaySeed]);

  const dailyRecallGem =
    recallCandidates.length > 0
      ? recallCandidates[
          ((recallIndex % recallCandidates.length) + recallCandidates.length) %
            recallCandidates.length
        ]
      : null;

  // Auto-advance Daily Recall calmly every 20 seconds (pauses on hover, pause toggle, or expanded modal)
  useEffect(() => {
    if (
      !recallAutoPlay ||
      recallHoverPaused ||
      expandedRecallNote !== null ||
      recallCandidates.length <= 1
    ) {
      return;
    }
    const id = window.setTimeout(() => {
      setRecallSlideDir("next");
      setRecallIndex((i) => i + 1);
    }, 20000);
    return () => window.clearTimeout(id);
  }, [
    recallAutoPlay,
    recallHoverPaused,
    expandedRecallNote,
    recallCandidates.length,
    recallIndex,
  ]);

  const spiritualResolvedMap = useMemo(() => {
    const m = new Map<
      string,
      ReturnType<typeof resolveBookSpiritualClassification>
    >();
    for (const b of books) {
      m.set(b.id, resolveBookSpiritualClassification(b));
    }
    return m;
  }, [books]);

  const spiritualPillarCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let total = 0;
    for (const b of books) {
      const sp = spiritualResolvedMap.get(b.id);
      if (!sp?.isSpiritualBook || sp.pillars.length === 0) continue;
      total += 1;
      for (const p of sp.pillars) {
        counts[p] = (counts[p] ?? 0) + 1;
      }
    }
    return { counts, total };
  }, [books, spiritualResolvedMap]);

  const roomCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const b of books) {
      for (const r of b.rooms ?? []) m[r] = (m[r] ?? 0) + 1;
    }
    return m;
  }, [books]);

  const displayedBooks = useMemo(() => {
    if (selectedRoom === "all") return books.slice(0, 18);
    if (selectedRoom === "chapel") {
      const list = books.filter((b) => {
        const sp = spiritualResolvedMap.get(b.id);
        if (!sp?.isSpiritualBook) return false;
        if (selectedSpiritualPillar === "all") return true;
        return sp.pillars.includes(selectedSpiritualPillar);
      });
      return list.slice(0, 18);
    }
    return books
      .filter((b) => (b.rooms ?? []).includes(selectedRoom))
      .slice(0, 18);
  }, [books, selectedRoom, selectedSpiritualPillar, spiritualResolvedMap]);

  async function handleQuickRecall(note: Note) {
    setRecalledIds((prev) => new Set(prev).add(note.id));
    try {
      await updateNote(note.id, {
        last_recalled_ms: Date.now(),
        recall_count: (note.recall_count ?? 0) + 1,
      });
    } catch {}
  }

  async function handleDismissRecall(note: Note) {
    setRecalledIds((prev) => new Set(prev).add(note.id));
    try {
      await updateNote(note.id, {
        last_recalled_ms: RECALL_DISMISSED_MS,
      });
    } catch {}
  }

  async function handleRemoveDeskBook(bookId: string) {
    if (!firebaseUser) return;
    try {
      await removeFromShelf(firebaseUser.uid, bookId);
    } catch {}
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6 lg:pt-8">
      {/* ================================================================= */}
      {/* CLEAN COMPACT WORKSPACE HEADER                                    */}
      {/* ================================================================= */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-sans text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            {greeting}, {firstName}
          </h1>
          <p className="mt-0.5 text-sm text-ink-500">
            {activeReads.length > 0
              ? `You have ${activeReads.length} book${activeReads.length === 1 ? "" : "s"} in progress`
              : "Pick a book below or diagnose a challenge to start reading"}
            {todaySlots.length > 0
              ? ` · ${todaySlots.length} reading block${todaySlots.length === 1 ? "" : "s"} today`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {streaks.current > 0 && (
            <Link
              href="/library/passport"
              className="inline-flex items-center gap-1.5 rounded-full border ml-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink-800 shadow-2xs hover:bg-parchment-100"
              title="Reading streak"
            >
              <Flame size={14} className="text-amber-500" />
              {streaks.current}d streak
            </Link>
          )}
          <Link
            href="/library/prescriber"
            className="inline-flex items-center gap-1.5 rounded-xl border ml-hairline bg-surface px-3.5 py-2 text-xs font-semibold text-ink-800 shadow-2xs transition-colors hover:border-oxblood-600/30 hover:bg-oxblood-50 hover:text-oxblood-700"
          >
            <Stethoscope size={14} className="text-oxblood-600" />
            Solve a Challenge
          </Link>
          <Link
            href="/library/plan"
            className="inline-flex items-center gap-1.5 rounded-xl bg-oxblood-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-oxblood-700"
          >
            <Zap size={13} />
            Plan &amp; Sprints
          </Link>
        </div>
      </header>

      {/* ================================================================= */}
      {/* TOP BENTO DESK: ACTIVE BOOK SPOTLIGHT + TODAY'S GAME PLAN         */}
      {/* ================================================================= */}
      <section className="mb-10 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 7 Cols: Active Book Spotlight */}
        <div className="ml-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-7">
          {!spotlight && (loading || !progressLoaded) ? (
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              <div className="mx-auto aspect-[2/3] w-28 flex-shrink-0 animate-pulse rounded-xl bg-parchment-100 sm:mx-0 sm:w-32" />
              <div className="flex-1 space-y-3 pt-1">
                <div className="h-5 w-36 animate-pulse rounded-full bg-parchment-100" />
                <div className="h-7 w-2/3 animate-pulse rounded-lg bg-parchment-100" />
                <div className="h-4 w-1/3 animate-pulse rounded-lg bg-parchment-100" />
                <div className="h-2 w-full animate-pulse rounded-full bg-parchment-100 pt-2" />
                <div className="flex gap-2 pt-2">
                  <div className="h-9 w-32 animate-pulse rounded-xl bg-parchment-100" />
                  <div className="h-9 w-36 animate-pulse rounded-xl bg-parchment-100" />
                </div>
              </div>
            </div>
          ) : spotlight ? (
            <>
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                <Link
                  href={`/book/${spotlight.book.id}/read`}
                  className="mx-auto w-28 flex-shrink-0 sm:mx-0 sm:w-32"
                >
                  <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-parchment-100 shadow-book-cover ring-1 ring-black/[0.08] transition-transform duration-200 hover:-translate-y-0.5">
                    <BookCover
                      url={spotlight.book.cover_url}
                      alt={spotlight.book.title}
                      title={spotlight.book.title}
                      authors={spotlight.book.authors}
                      room={spotlight.book.rooms?.[0]}
                      priority
                    />
                  </div>
                </Link>

                <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
                  <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <span className="ml-chip ml-chip--accent">
                      {spotlight.badge}
                    </span>
                    {spotlight.book.rooms?.[0] && (
                      <span className="ml-chip">
                        {roomLabel(spotlight.book.rooms[0]).replace(/^The /, "")}
                      </span>
                    )}
                  </div>

                  <div>
                    <Link
                      href={`/book/${spotlight.book.id}`}
                      className="font-display text-2xl font-medium leading-tight text-ink-900 hover:text-oxblood-700"
                    >
                      {spotlight.book.title}
                    </Link>
                    {spotlight.book.authors?.length ? (
                      <p className="mt-0.5 text-sm text-ink-500">
                        {spotlight.book.authors.join(", ")}
                      </p>
                    ) : null}
                  </div>

                  {/* Clean Progress Bar */}
                  <div className="pt-1">
                    <div className="mb-1 flex items-center justify-between text-xs text-ink-500">
                      <span>
                        {spotlight.progress?.current_page
                          ? `Page ${spotlight.progress.current_page}${
                              spotlight.book.page_count
                                ? ` of ${spotlight.book.page_count}`
                                : ""
                            }`
                          : spotlight.book.page_count
                            ? `${spotlight.book.page_count} pages`
                            : "Ready to open"}
                      </span>
                      <span className="font-semibold text-ink-700">
                        {effectiveProgressPercent(spotlight.progress)}%
                        {needsCompletionReflection(spotlight.progress)
                          ? " · Reflect"
                          : ""}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-parchment-100">
                      <div
                        className="h-full rounded-full bg-oxblood-600 transition-all"
                        style={{
                          width: `${Math.max(
                            3,
                            effectiveProgressPercent(spotlight.progress),
                          )}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* 1-Click Primary Actions */}
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2 sm:justify-start">
                    <Link
                      href={`/book/${spotlight.book.id}/read`}
                      className="inline-flex items-center gap-2 rounded-xl bg-oxblood-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-oxblood-700"
                    >
                      <Play size={13} className="fill-current" />
                      {spotlight.progress?.current_page
                        ? "Continue Reading"
                        : "Start Reading"}
                    </Link>
                    {(spotlight.book.pdf_url || spotlight.book.epub_url) && (
                      <Link
                        href={`/book/${spotlight.book.id}/read?${
                          spotlight.book.pdf_url
                            ? "mode=pdf&voice=1"
                            : "mode=epub"
                        }`}
                        className="inline-flex items-center gap-1.5 rounded-xl border ml-hairline bg-parchment-50 px-3.5 py-2.5 text-xs font-semibold text-ink-800 transition-colors hover:bg-parchment-100"
                      >
                        <Headphones size={14} className="text-oxblood-600" />
                        Listen (Neural Voice)
                      </Link>
                    )}
                    {needsCompletionReflection(spotlight.progress) && (
                      <Link
                        href={`/book/${spotlight.book.id}/reflect`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/25 dark:text-emerald-300"
                      >
                        <Sparkles size={14} />
                        Write Lessons → 100%
                      </Link>
                    )}
                  </div>
                </div>
              </div>

              {/* Other books currently in progress */}
              {otherActiveReads.length > 0 && (
                <div className="mt-5 border-t ml-hairline pt-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink-500">
                      Also on your desk
                    </span>
                    <Link
                      href="/library/shelf"
                      className="text-xs font-medium text-oxblood-700 hover:underline"
                    >
                      My Shelf →
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {otherActiveReads.map(({ book, progress }) => (
                      <div
                        key={book.id}
                        className="group relative flex items-center gap-2.5 rounded-xl border ml-hairline bg-parchment-50/70 p-2 transition-colors hover:bg-parchment-100"
                      >
                        <Link
                          href={
                            needsCompletionReflection(progress)
                              ? `/book/${book.id}/reflect`
                              : `/book/${book.id}/read`
                          }
                          className="flex min-w-0 flex-1 items-center gap-2.5"
                        >
                          <div className="h-11 w-8 flex-shrink-0 overflow-hidden rounded-md bg-parchment-200 shadow-2xs">
                            <BookCover
                              url={book.cover_url}
                              alt={book.title}
                              title={book.title}
                              authors={book.authors}
                              room={book.rooms?.[0]}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-ink-900">
                              {book.title}
                            </p>
                            <p className="text-[11px] text-ink-500">
                              {effectiveProgressPercent(progress)}%
                              {needsCompletionReflection(progress)
                                ? progress.completion_reflection?.lessons_learned?.trim()
                                  ? " · Draft saved"
                                  : " · Reflect"
                                : " read"}
                            </p>
                          </div>
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleRemoveDeskBook(book.id)}
                          title="Remove from My Shelf"
                          aria-label={`Remove ${book.title} from shelf`}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-ink-400 opacity-0 transition-opacity hover:bg-surface hover:text-red-600 group-hover:opacity-100"
                        >
                          <XIcon size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
              <BookOpen size={28} className="text-ink-400" />
              <h2 className="mt-3 font-sans text-base font-semibold text-ink-900">
                Your reading desk is ready
              </h2>
              <p className="mt-1 max-w-sm text-xs text-ink-500">
                {books.length === 0
                  ? "Books shared with you will appear right here — ready for neural voice narration, highlights, and notes."
                  : "Open any book below or start a reading plan to begin reading with free neural voices."}
              </p>
              {canAddBooks && !isAdmin && (
                <Link
                  href="/library/upload"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-oxblood-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-oxblood-700"
                >
                  + Upload Your First Book
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Right 5 Cols: Today's Rhythm + Quick Recall / Actions */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* Today's Plan / Active Sprint Card */}
          <div className="ml-card flex-1 p-5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-700">
                {activeSprint ? (
                  <>
                    <Zap size={14} className="text-amber-500" />
                    Active Sprint
                  </>
                ) : (
                  <>
                    <Calendar size={14} className="text-oxblood-600" />
                    Today&apos;s Rhythm
                  </>
                )}
              </span>
              <Link
                href="/library/plan"
                className="text-xs font-medium text-oxblood-700 hover:underline"
              >
                {todaySlots.length > 0 || activeSprint ? "Manage →" : "Set up →"}
              </Link>
            </div>

            {activeSprint ? (
              <div className="mt-3 space-y-2.5">
                <p className="font-sans text-sm font-bold text-ink-900">
                  {activeSprint.title}
                </p>
                <div className="flex items-center justify-between text-xs text-ink-500">
                  <span>
                    {activeSprint.blocks.filter((b) => b.completed).length} of{" "}
                    {activeSprint.blocks.length} blocks done
                  </span>
                  <span>
                    {Math.round(
                      (activeSprint.blocks.filter((b) => b.completed).length /
                        Math.max(1, activeSprint.blocks.length)) *
                        100,
                    )}
                    %
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-parchment-100">
                  <div
                    className="h-full rounded-full bg-oxblood-600"
                    style={{
                      width: `${Math.round(
                        (activeSprint.blocks.filter((b) => b.completed).length /
                          Math.max(1, activeSprint.blocks.length)) *
                          100,
                      )}%`,
                    }}
                  />
                </div>
              </div>
            ) : todaySlots.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {todaySlots.slice(0, 3).map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-parchment-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-oxblood-700">
                        {s.start_time}
                      </span>{" "}
                      <span className="font-medium text-ink-800">{s.label}</span>
                      <span className="ml-1 text-ink-400">
                        · {s.duration_minutes}m
                      </span>
                    </div>
                    {s.book_id ? (
                      <Link
                        href={`/book/${s.book_id}/read?minutes=${s.duration_minutes}`}
                        className="flex-shrink-0 rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                      >
                        Start
                      </Link>
                    ) : (
                      <Link
                        href="/library/browse"
                        className="flex-shrink-0 text-[11px] font-semibold text-oxblood-700 hover:underline"
                      >
                        Pick book
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-parchment-50 p-3">
                <p className="text-xs leading-relaxed text-ink-600">
                  Lock in a 25-min morning anchor + evening growth block so
                  reading happens automatically.
                </p>
                <Link
                  href="/library/plan"
                  className="flex-shrink-0 rounded-lg bg-surface px-3 py-1.5 text-xs font-semibold text-ink-800 shadow-2xs ring-1 ring-black/5 hover:bg-parchment-100"
                >
                  Create
                </Link>
              </div>
            )}
          </div>

          {/* Animated Auto-Sliding Daily Recall Card */}
          <div
            className="ml-card relative overflow-hidden p-5"
            onMouseEnter={() => setRecallHoverPaused(true)}
            onMouseLeave={() => setRecallHoverPaused(false)}
          >
            {dailyRecallGem ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700">
                    <Brain size={14} />
                    Daily Recall
                    {recallCandidates.length > 1 && (
                      <span className="font-normal text-ink-400">
                        ({(((recallIndex % recallCandidates.length) + recallCandidates.length) % recallCandidates.length) + 1}/{recallCandidates.length})
                      </span>
                    )}
                    {recallCandidates.length > 1 &&
                      (!recallAutoPlay || recallHoverPaused) && (
                        <span className="rounded-full bg-parchment-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-500">
                          Paused
                        </span>
                      )}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {recallCandidates.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setRecallAutoPlay((v) => !v)}
                          aria-label={
                            recallAutoPlay
                              ? "Pause auto-slide"
                              : "Resume auto-slide"
                          }
                          title={
                            recallAutoPlay
                              ? "Pause auto-advance"
                              : "Resume auto-advance"
                          }
                          className="rounded-lg p-1 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
                        >
                          {recallAutoPlay ? <Pause size={12} /> : <Play size={12} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRecallSlideDir("prev");
                            setRecallIndex((i) => i - 1);
                          }}
                          aria-label="Previous recall quote"
                          title="Previous quote"
                          className="rounded-lg p-1 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
                        >
                          <ChevronLeft size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRecallSlideDir("next");
                            setRecallIndex((i) => i + 1);
                          }}
                          aria-label="Next recall quote"
                          title="Next quote"
                          className="rounded-lg p-1 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
                        >
                          <ChevronRight size={13} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDismissRecall(dailyRecallGem)}
                      aria-label="Hide from Daily Recall"
                      title="Remove from Daily Recall"
                      className="rounded-lg p-1 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
                    >
                      <EyeOff size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRecallSlideDir("next");
                        void handleQuickRecall(dailyRecallGem);
                      }}
                      className="ml-1 inline-flex items-center gap-1 rounded-full bg-forest-50 px-2.5 py-0.5 text-[11px] font-semibold text-forest-700 hover:bg-forest-100"
                    >
                      <Check size={11} />
                      Got it
                    </button>
                  </div>
                </div>

                {/* Smooth Directional Sliding Quote Content */}
                {(() => {
                  const fullText = (
                    dailyRecallGem.quote ||
                    dailyRecallGem.body ||
                    ""
                  ).trim();
                  const extraNote =
                    dailyRecallGem.quote && dailyRecallGem.body
                      ? dailyRecallGem.body.trim()
                      : "";
                  const isLong = fullText.length > 145 || Boolean(extraNote);
                  return (
                    <div
                      key={`${dailyRecallGem.id}-${recallIndex}`}
                      className={
                        recallSlideDir === "prev"
                          ? "animate-recall-prev space-y-1.5"
                          : "animate-recall-next space-y-1.5"
                      }
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedRecallNote(dailyRecallGem)}
                        className="block w-full text-left"
                        title="Click to read full highlight & note"
                      >
                        <p className="line-clamp-3 font-display text-[15px] italic leading-snug text-ink-900">
                          &ldquo;{fullText}&rdquo;
                        </p>
                      </button>
                      {isLong && (
                        <button
                          type="button"
                          onClick={() => setExpandedRecallNote(dailyRecallGem)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-oxblood-700 hover:underline"
                        >
                          <Maximize2 size={10} />
                          Show full{extraNote ? " + your note" : ""}
                        </button>
                      )}
                    </div>
                  );
                })()}

                <div className="flex items-center justify-between pt-0.5 text-[11px] text-ink-500">
                  <span className="truncate">
                    {bookMap.get(dailyRecallGem.book_id)?.title ?? "Your Notes"}
                    {dailyRecallGem.anchor?.page
                      ? ` · p.${dailyRecallGem.anchor.page}`
                      : ""}
                  </span>
                  <Link
                    href="/library/coach"
                    className="flex-shrink-0 font-medium text-oxblood-700 hover:underline"
                  >
                    {openActionsCount > 0
                      ? `${openActionsCount} open action${openActionsCount === 1 ? "" : "s"} →`
                      : "All Recall →"}
                  </Link>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-700">
                    <CheckSquare size={14} className="text-forest-600" />
                    Coach &amp; Action Checklist
                  </span>
                  <p className="text-xs text-ink-500">
                    {openActionsCount > 0
                      ? `You have ${openActionsCount} book action item${openActionsCount === 1 ? "" : "s"} ready to apply.`
                      : "Check in with your zero-guilt reading coach anytime."}
                  </p>
                </div>
                <Link
                  href="/library/coach"
                  className="inline-flex flex-shrink-0 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 text-xs font-semibold text-ink-800 hover:bg-parchment-100"
                >
                  Open
                  <ArrowRight size={12} />
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* INTERACTIVE LIBRARY SHELF — BOOKS RIGHT IN FRONT OF YOU!          */}
      {/* ================================================================= */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="font-sans text-lg font-bold tracking-tight text-ink-900">
              {shelfView === "books" ? "Your Bookshelf" : "Life Rooms"}
            </h2>
            <span className="rounded-full bg-parchment-100 px-2.5 py-0.5 text-xs font-medium text-ink-600">
              {books.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-parchment-100 p-1">
              <button
                type="button"
                onClick={() => setShelfView("books")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-all " +
                  (shelfView === "books"
                    ? "bg-surface text-ink-900 shadow-2xs"
                    : "text-ink-500 hover:text-ink-800")
                }
              >
                <Library size={13} />
                Books
              </button>
              <button
                type="button"
                onClick={() => setShelfView("rooms")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-all " +
                  (shelfView === "rooms"
                    ? "bg-surface text-ink-900 shadow-2xs"
                    : "text-ink-500 hover:text-ink-800")
                }
              >
                <LayoutGrid size={13} />
                11 Rooms
              </button>
            </div>

            <Link
              href="/library/browse"
              className="hidden items-center gap-1 text-xs font-semibold text-oxblood-700 hover:underline sm:inline-flex"
            >
              Filter all
              <ArrowRight size={12} />
            </Link>
          </div>
        </div>

        {shelfView === "books" ? (
          <>
            {/* Instant Life-Area Filter Pills */}
            <div className="space-y-2.5">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {QUICK_ROOM_PILLS.map((pill) => {
                  const count =
                    pill.key === "all"
                      ? books.length
                      : pill.key === "chapel"
                        ? Math.max(
                            roomCounts.chapel ?? 0,
                            spiritualPillarCounts.total,
                          )
                        : (roomCounts[pill.key] ?? 0);
                  if (pill.key !== "all" && count === 0) return null;
                  const active = selectedRoom === pill.key;
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => {
                        setSelectedRoom(pill.key);
                        if (pill.key !== "chapel") {
                          setSelectedSpiritualPillar("all");
                        }
                      }}
                      className={
                        "flex-shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all " +
                        (active
                          ? "bg-ink-900 text-surface shadow-2xs"
                          : "bg-surface text-ink-600 ring-1 ring-black/[0.06] hover:bg-parchment-100 hover:text-ink-900")
                      }
                    >
                      {pill.label}
                      <span
                        className={
                          "ml-1.5 text-[11px] " +
                          (active ? "opacity-75" : "text-ink-400")
                        }
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 7 Spiritual Pillar Sub-Filter Strip when Spiritual is selected */}
              {selectedRoom === "chapel" && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.05] px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedSpiritualPillar("all")}
                    className={
                      "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors " +
                      (selectedSpiritualPillar === "all"
                        ? "bg-amber-500 text-slate-950 shadow-2xs"
                        : "bg-surface text-ink-600 ring-1 ring-black/10 hover:text-ink-900")
                    }
                  >
                    All Spiritual ({spiritualPillarCounts.total})
                  </button>
                  {SPIRITUAL_PILLAR_KEYS.map((pKey) => {
                    const p = SPIRITUAL_PILLARS[pKey];
                    const count = spiritualPillarCounts.counts[pKey] ?? 0;
                    const active = selectedSpiritualPillar === pKey;
                    return (
                      <button
                        key={pKey}
                        type="button"
                        onClick={() => setSelectedSpiritualPillar(pKey)}
                        className={
                          "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors " +
                          (active
                            ? "bg-amber-500 text-slate-950 font-semibold shadow-2xs"
                            : count === 0
                              ? "border border-dashed border-ink-400/35 text-ink-400 hover:text-ink-700"
                              : "bg-surface text-ink-700 ring-1 ring-black/10 hover:bg-parchment-100")
                        }
                      >
                        {p.order}. {p.shortLabel}
                        <span className="ml-1 opacity-70">{count}</span>
                      </button>
                    );
                  })}
                  <Link
                    href="/library/plan?tab=balance&focus=spiritual"
                    className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:underline dark:text-amber-300"
                  >
                    <Sparkles size={11} />
                    7-Pillar Radar →
                  </Link>
                </div>
              )}
            </div>

            {loading ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] animate-pulse rounded-xl bg-parchment-100"
                  />
                ))}
              </div>
            ) : (
              <>
                <BookGrid
                  books={displayedBooks}
                  emptyMessage="No books in this area yet — ask the Book Prescriber for the best titles to add!"
                />
                {books.length > displayedBooks.length && (
                  <div className="pt-2 text-center">
                    <Link
                      href={
                        selectedRoom === "all"
                          ? "/library/browse"
                          : selectedRoom === "chapel" &&
                              selectedSpiritualPillar !== "all"
                            ? `/library/browse?pillar=${selectedSpiritualPillar}`
                            : `/library/room/${selectedRoom}`
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border ml-hairline bg-surface px-4 py-2 text-xs font-semibold text-ink-800 shadow-2xs hover:bg-parchment-100"
                    >
                      <Sparkles size={13} className="text-oxblood-600" />
                      See all{" "}
                      {selectedRoom === "all"
                        ? books.length
                        : selectedRoom === "chapel"
                          ? selectedSpiritualPillar === "all"
                            ? spiritualPillarCounts.total
                            : (spiritualPillarCounts.counts[
                                selectedSpiritualPillar
                              ] ?? 0)
                          : roomCounts[selectedRoom]}{" "}
                      books →
                    </Link>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ROOM_KEYS.map((key) => (
              <RoomCard key={key} roomKey={key} count={roomCounts[key] ?? 0} />
            ))}
          </div>
        )}
      </section>
      {/* Full Daily Recall Reader Modal */}
      <StudioDialog
        open={expandedRecallNote !== null}
        onClose={() => setExpandedRecallNote(null)}
        title={
          expandedRecallNote
            ? (bookMap.get(expandedRecallNote.book_id)?.title ?? "Daily Recall")
            : "Daily Recall"
        }
        subtitle={
          expandedRecallNote?.anchor?.page
            ? `Page ${expandedRecallNote.anchor.page} · Full Highlight & Note`
            : "Full Highlight & Reflection"
        }
        maxWidthClass="max-w-lg"
      >
        {expandedRecallNote && (
          <div className="space-y-4">
            {expandedRecallNote.quote && (
              <blockquote className="border-l-2 border-oxblood-600/45 pl-4 font-display text-lg italic leading-relaxed text-ink-900">
                &ldquo;{expandedRecallNote.quote}&rdquo;
              </blockquote>
            )}
            {expandedRecallNote.body && (
              <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5 text-sm leading-relaxed text-ink-800 whitespace-pre-wrap">
                {expandedRecallNote.body}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t ml-hairline pt-3">
              {bookMap.get(expandedRecallNote.book_id) ? (
                <Link
                  href={`/book/${expandedRecallNote.book_id}/read${
                    expandedRecallNote.anchor?.page
                      ? `?page=${expandedRecallNote.anchor.page}`
                      : ""
                  }`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-oxblood-700 hover:underline"
                >
                  <BookOpen size={13} />
                  Open in Book
                  {expandedRecallNote.anchor?.page
                    ? ` (p.${expandedRecallNote.anchor.page})`
                    : ""}
                </Link>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void handleDismissRecall(expandedRecallNote);
                    setExpandedRecallNote(null);
                  }}
                >
                  <EyeOff size={12} />
                  Hide
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    void handleQuickRecall(expandedRecallNote);
                    setExpandedRecallNote(null);
                  }}
                >
                  <Check size={12} />
                  Got it
                </Button>
              </div>
            </div>
          </div>
        )}
      </StudioDialog>
    </main>
  );
}
