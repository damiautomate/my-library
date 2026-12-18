"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Brain,
  Calendar,
  HeartHandshake,
  Sparkles,
  Stethoscope,
  Zap,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { RoomCard } from "@/components/library/RoomCard";
import { BookGrid } from "@/components/library/BookGrid";
import { useAuth } from "@/contexts/AuthContext";
import { listBooks } from "@/lib/books";
import { watchUserProgress } from "@/lib/progress";
import { watchAllUserNotes } from "@/lib/notes";
import { watchReadingSprints, watchTimetableSlots } from "@/lib/planning";
import type { Room } from "@/lib/taxonomy";
import type {
  Book,
  Note,
  ReadingProgressDoc,
  ReadingSprint,
  TimetableSlot,
} from "@/lib/types";

// Asymmetric layout — varied card sizes for visual rhythm (spec §10)
const ROOM_LAYOUT: { key: Room; size: "1x1" | "2x1" | "1x2" }[] = [
  { key: "hall_of_awakening", size: "2x1" },
  { key: "foundation_room", size: "1x1" },
  { key: "workshop", size: "1x1" },
  { key: "counting_room", size: "1x1" },
  { key: "chapel", size: "2x1" },
  { key: "drawing_room", size: "1x1" },
  { key: "war_room", size: "1x1" },
  { key: "observatory", size: "1x1" },
  { key: "garden", size: "1x1" },
  { key: "hall_of_elders", size: "2x1" },
  { key: "childrens_wing", size: "1x1" },
];

export default function LibraryHomePage() {
  return (
    <AuthGuard>
      <Header />
      <LibraryHomeContent />
    </AuthGuard>
  );
}

function LibraryHomeContent() {
  const { firebaseUser, userDoc } = useAuth();
  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [sprints, setSprints] = useState<ReadingSprint[]>([]);
  const [allNotes, setAllNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listBooks({ status: "published" })
      .then(setBooks)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      watchUserProgress(firebaseUser.uid, setProgressDocs),
      watchTimetableSlots(firebaseUser.uid, setSlots),
      watchReadingSprints(firebaseUser.uid, setSprints),
      watchAllUserNotes(firebaseUser.uid, setAllNotes),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const counts: Record<string, number> = {};
  for (const b of books)
    for (const r of b.rooms ?? []) counts[r] = (counts[r] ?? 0) + 1;

  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const recent = books.slice(0, 8);
  const greeting = useMemo(() => greetingFor(new Date()), []);
  const firstName = useMemo(() => {
    const raw = userDoc?.display_name?.split(/[\s|]/)[0]?.trim();
    if (!raw || raw.includes("@")) return "Reader";
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [userDoc?.display_name]);

  // Today's active timetable slots
  const todayDow = new Date().getDay();
  const todaySlots = useMemo(
    () => slots.filter((s) => s.active && s.days_of_week.includes(todayDow)),
    [slots, todayDow],
  );
  const activeSprint = useMemo(
    () => sprints.find((s) => s.status === "active") ?? null,
    [sprints],
  );
  const openActionsCount = useMemo(
    () =>
      allNotes.filter((n) => (n.type === "action" || n.type === "exercise") && !n.done)
        .length,
    [allNotes],
  );
  const dailyRecallGem = useMemo(() => {
    const types = new Set(["insight", "highlight", "meditation", "reflection"]);
    const candidates = allNotes.filter(
      (n) => types.has(n.type) && (n.quote?.trim() || n.body?.trim()),
    );
    candidates.sort((a, b) => (a.last_recalled_ms ?? 0) - (b.last_recalled_ms ?? 0));
    return candidates[0] ?? null;
  }, [allNotes]);

  // "Continue reading" — books with currently_reading status, newest first.
  const continueReading = useMemo<Book[]>(() => {
    return progressDocs
      .filter((p) => p.status === "currently_reading")
      .sort((a, b) => {
        const at = (a.last_read_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        const bt = (b.last_read_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        return bt - at;
      })
      .map((p) => bookMap.get(p.book_id))
      .filter((b): b is Book => !!b)
      .slice(0, 5);
  }, [progressDocs, bookMap]);

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6 sm:pb-24 sm:pt-10">
      {/* Editorial hero */}
      <section className="pb-10">
        <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
          {greeting}, {firstName}
        </p>
        <h1 className="mt-4 font-display text-3xl leading-[1.05] tracking-tightest sm:text-4xl md:text-6xl">
          Eleven rooms. <span className="text-ink-600">Choose where to read.</span>
        </h1>
      </section>

      {/* Today's Reading Mission & Growth Studio Strip */}
      <section className="mb-14 grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Card 1: Today's Timetable / Active Sprint */}
        <div className="ml-card flex flex-col justify-between p-5 space-y-3">
          <div>
            <p className="flex items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.2em] text-oxblood-700">
              {activeSprint ? <Zap size={12} /> : <Calendar size={12} />}
              {activeSprint ? "Active Intense Sprint" : "Today's Reading Mission"}
            </p>
            {activeSprint ? (
              <div className="mt-2 space-y-1.5">
                <h2 className="font-display text-xl leading-snug text-ink-900">
                  {activeSprint.title}
                </h2>
                <p className="text-xs text-ink-600">
                  {activeSprint.blocks.filter((b) => b.completed).length} of{" "}
                  {activeSprint.blocks.length} blocks finished ({activeSprint.start_date} →{" "}
                  {activeSprint.end_date})
                </p>
              </div>
            ) : todaySlots.length > 0 ? (
              <ul className="mt-2.5 space-y-2">
                {todaySlots.slice(0, 2).map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-sm border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-oxblood-700">
                        {s.start_time}
                      </span>{" "}
                      <span className="truncate text-ink-900">{s.label}</span>
                    </div>
                    {s.book_id && (
                      <Link
                        href={`/book/${s.book_id}/read?minutes=${s.duration_minutes}`}
                        className="flex-shrink-0 font-mono text-[0.6rem] uppercase text-oxblood-700 hover:underline"
                      >
                        Start →
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-2">
                <h2 className="font-display text-xl text-ink-900">
                  Set your daily reading rhythm
                </h2>
                <p className="mt-1 text-xs text-ink-600">
                  Anchor your spiritual, career, and life-growth reading into daily blocks or 1–2 day immersion sprints.
                </p>
              </div>
            )}
          </div>
          <Link
            href="/library/plan"
            className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-oxblood-700 hover:underline"
          >
            Open Plan, Timetable &amp; Sprints →
          </Link>
        </div>

        {/* Card 2: The Book Prescriber CTA */}
        <div className="ml-card flex flex-col justify-between p-5 space-y-3">
          <div>
            <p className="flex items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.2em] text-oxblood-700">
              <Stethoscope size={12} />
              The Book Prescriber
            </p>
            <h2 className="mt-2 font-display text-xl leading-snug text-ink-900">
              Facing a business, spiritual, or life challenge?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-600">
              Diagnose the real root cause and receive a doctor-grade reading prescription — linking your library and tracking missing must-reads.
            </p>
          </div>
          <Link
            href="/library/prescriber"
            className="inline-flex w-fit items-center gap-1.5 rounded-sm bg-oxblood-700 px-3 py-1.5 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-parchment-50 hover:bg-oxblood-800"
          >
            <Sparkles size={12} />
            Start Consultation
          </Link>
        </div>

        {/* Card 3: Daily Recall Gem & Accountability Coach */}
        <div className="ml-card flex flex-col justify-between p-5 space-y-3">
          <div>
            <p className="flex items-center gap-1.5 font-mono text-[0.62rem] uppercase tracking-[0.2em] text-forest-700">
              {dailyRecallGem ? <Brain size={12} /> : <HeartHandshake size={12} />}
              {dailyRecallGem ? "Daily Recall Gem" : "Accountability & Actions"}
            </p>
            {dailyRecallGem ? (
              <div className="mt-2 space-y-1.5">
                <p className="line-clamp-3 font-display text-base leading-snug text-ink-900">
                  &ldquo;{dailyRecallGem.quote || dailyRecallGem.body}&rdquo;
                </p>
                <p className="truncate font-mono text-[0.6rem] text-ink-500">
                  {bookMap.get(dailyRecallGem.book_id)?.title ?? "From your Notebook"}
                  {openActionsCount > 0 ? ` · ${openActionsCount} open action${openActionsCount === 1 ? "" : "s"}` : ""}
                </p>
              </div>
            ) : (
              <div className="mt-2">
                <h2 className="font-display text-xl text-ink-900">
                  Check in &amp; execute what you read
                </h2>
                <p className="mt-1 text-xs text-ink-600">
                  Zero-guilt coaching, cross-book Action Board ({openActionsCount} open), and spaced recall for your best highlights.
                </p>
              </div>
            )}
          </div>
          <Link
            href="/library/coach"
            className="font-mono text-[0.65rem] uppercase tracking-[0.16em] text-oxblood-700 hover:underline"
          >
            Open Coach, Actions &amp; Recall →
          </Link>
        </div>
      </section>

      {/* Continue reading — only when something is active */}
      {continueReading.length > 0 && (
        <section className="mb-14">
          <header className="mb-5 flex items-baseline justify-between border-b ml-hairline pb-3">
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-ink-500">
                Continue reading
              </p>
              <h2 className="mt-1 font-display text-2xl tracking-tight">
                Where you left off
              </h2>
            </div>
            <Link
              href="/library/shelf"
              className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-oxblood-700 hover:underline"
            >
              All shelves →
            </Link>
          </header>
          <BookGrid books={continueReading} />
        </section>
      )}

      {/* Rooms grid */}
      <section>
        <header className="mb-5 flex items-baseline justify-between border-b ml-hairline pb-3">
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-ink-500">
            The architecture
          </p>
          <p className="hidden font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500 md:block">
            {books.length} book{books.length === 1 ? "" : "s"} across 11 rooms
          </p>
        </header>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {ROOM_LAYOUT.map(({ key, size }) => (
            <RoomCard key={key} roomKey={key} count={counts[key] ?? 0} size={size} />
          ))}
        </div>
      </section>

      {/* Recently added strip */}
      <section className="mt-20">
        <header className="mb-6 flex items-baseline justify-between border-b ml-hairline pb-3">
          <div>
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-ink-500">
              Recently added
            </p>
            <h2 className="mt-1 font-display text-2xl tracking-tight">
              On the new-arrivals table
            </h2>
          </div>
        </header>

        {loading ? (
          <p className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-ink-500">
            <BookOpen className="mr-1 inline" size={12} />
            Fetching the catalogue…
          </p>
        ) : (
          <BookGrid books={recent} emptyMessage="The shelves are awaiting the first book." />
        )}
      </section>
    </main>
  );
}

/** Time-of-day greeting that respects the user's wall-clock. */
function greetingFor(d: Date): string {
  const h = d.getHours();
  if (h < 5) return "Still up";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  if (h < 22) return "Good evening";
  return "Late hour";
}
