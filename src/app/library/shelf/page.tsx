"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  MoreHorizontal,
  Pause,
  Trash2,
  X as XIcon,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookCover } from "@/components/library/BookCover";
import { useAuth } from "@/contexts/AuthContext";
import { listBooks } from "@/lib/books";
import {
  effectiveProgressPercent,
  needsCompletionReflection,
  removeFromShelf,
  setStatus,
  watchUserProgress,
} from "@/lib/progress";
import { roomLabel } from "@/lib/taxonomy";
import type { Book, ReadingProgressDoc, ReadingStatus } from "@/lib/types";

const TABS: {
  key: ReadingStatus;
  label: string;
  Icon: typeof BookOpen;
}[] = [
  { key: "currently_reading", label: "Currently reading", Icon: BookOpen },
  { key: "want_to_read", label: "Want to read", Icon: Bookmark },
  { key: "finished", label: "Finished", Icon: Check },
  { key: "paused", label: "Paused", Icon: Pause },
  { key: "abandoned", label: "Abandoned", Icon: XIcon },
];

export default function ShelfPage() {
  return (
    <AuthGuard>
      <Header />
      <ShelfContent />
    </AuthGuard>
  );
}

function ShelfContent() {
  const { firebaseUser } = useAuth();
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [books, setBooks] = useState<Map<string, Book>>(new Map());
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ReadingStatus>("currently_reading");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }

  // Load book catalogue once + watch live reading progress cleanly
  useEffect(() => {
    if (!firebaseUser) return;
    let cancelled = false;
    setLoading(true);
    listBooks({ status: "published" })
      .then((all) => {
        if (!cancelled) setBooks(new Map(all.map((b) => [b.id, b])));
      })
      .catch(() => {});
    const unsub = watchUserProgress(firebaseUser.uid, (docs) => {
      if (!cancelled) {
        setProgressDocs(docs);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [firebaseUser]);

  // Close action menu on outside click
  useEffect(() => {
    if (!openMenuId) return;
    const onClick = () => setOpenMenuId(null);
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, [openMenuId]);

  // Group progress docs by status
  const byStatus = useMemo(() => {
    const m = new Map<ReadingStatus, ReadingProgressDoc[]>();
    for (const p of progressDocs) {
      if (!m.has(p.status)) m.set(p.status, []);
      m.get(p.status)!.push(p);
    }
    for (const arr of m.values()) {
      arr.sort((a, b) => {
        const at =
          (a.last_read_at as { toMillis?: () => number } | undefined)?.toMillis?.() ??
          0;
        const bt =
          (b.last_read_at as { toMillis?: () => number } | undefined)?.toMillis?.() ??
          0;
        return bt - at;
      });
    }
    return m;
  }, [progressDocs]);

  const tabItems = (byStatus.get(tab) ?? [])
    .map((p) => {
      const b = books.get(p.book_id);
      return b ? { book: b, progress: p } : null;
    })
    .filter(
      (x): x is { book: Book; progress: ReadingProgressDoc } => x !== null,
    );

  // Stats
  const stats = useMemo(() => {
    const now = new Date();
    const thisYearStart = new Date(now.getFullYear(), 0, 1).getTime();
    const finished = progressDocs.filter((p) => p.status === "finished");
    const finishedThisYear = finished.filter((p) => {
      const t = (
        p.finished_at as { toMillis?: () => number } | undefined
      )?.toMillis?.();
      return t !== undefined && t >= thisYearStart;
    });
    return {
      currentlyReading: byStatus.get("currently_reading")?.length ?? 0,
      wantToRead: byStatus.get("want_to_read")?.length ?? 0,
      finished: finished.length,
      finishedThisYear: finishedThisYear.length,
    };
  }, [progressDocs, byStatus]);

  async function handleMoveStatus(book: Book, nextStatus: ReadingStatus) {
    if (!firebaseUser) return;
    setOpenMenuId(null);
    try {
      await setStatus(firebaseUser.uid, book.id, nextStatus);
      const label = TABS.find((t) => t.key === nextStatus)?.label ?? nextStatus;
      flash(`Moved "${book.title}" to ${label}.`);
    } catch {
      flash("Could not update shelf status — try again.");
    }
  }

  async function handleRemove(book: Book) {
    if (!firebaseUser) return;
    setOpenMenuId(null);
    try {
      await removeFromShelf(firebaseUser.uid, book.id);
      flash(`Removed "${book.title}" from your shelf.`);
    } catch {
      flash("Could not remove book — try again.");
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6 lg:pt-8">
      <header className="mb-6">
        <h1 className="font-sans text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          My Shelf
        </h1>
        <p className="mt-0.5 text-sm text-ink-500">
          Track books you are actively reading, saving for next, or have completed.
          Remove or move any book anytime.
        </p>
      </header>

      {toast && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-forest-600/25 bg-forest-50 px-4 py-2.5 text-xs font-medium text-forest-700">
          <CheckCircle2 size={14} />
          {toast}
        </div>
      )}

      {/* Stats row */}
      <section className="mb-8 grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Stat label="Currently reading" value={stats.currentlyReading} />
        <Stat label="Want to read" value={stats.wantToRead} />
        <Stat
          label={`Finished in ${new Date().getFullYear()}`}
          value={stats.finishedThisYear}
        />
        <Stat label="Finished total" value={stats.finished} />
      </section>

      {/* Segmented Tabs */}
      <nav className="mb-6 flex w-fit flex-wrap items-center gap-1 rounded-xl bg-parchment-100 p-1">
        {TABS.map(({ key, label, Icon }) => {
          const count = byStatus.get(key)?.length ?? 0;
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={
                "flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
                (active
                  ? "bg-surface text-ink-900 shadow-2xs"
                  : "text-ink-500 hover:text-ink-800")
              }
            >
              <Icon size={13} className={active ? "text-oxblood-600" : ""} />
              {label}
              <span className={active ? "text-oxblood-700" : "text-ink-400"}>
                {count}
              </span>
            </button>
          );
        })}
      </nav>

      {loading ? (
        <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
          Walking the aisles…
        </p>
      ) : tabItems.length === 0 ? (
        <EmptyState tab={tab} />
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {tabItems.map(({ book, progress }, i) => {
            const room = book.rooms?.[0];
            const pct = effectiveProgressPercent(progress);
            const needsRefl = needsCompletionReflection(progress);
            const menuOpen = openMenuId === book.id;
            return (
              <div
                key={book.id}
                className="group relative flex flex-col gap-2 rounded-xl p-1.5 transition-colors hover:bg-parchment-100/50"
              >
                {/* Cover + Floating Quick Actions */}
                <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-parchment-100 shadow-book-cover ring-1 ring-black/[0.07] transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-paper-lg">
                  <Link href={`/book/${book.id}/read`} className="block h-full w-full">
                    <BookCover
                      url={book.cover_url}
                      alt={book.title}
                      title={book.title}
                      authors={book.authors}
                      room={room}
                      priority={i < 6}
                    />
                  </Link>

                  {/* Progress pill at bottom-left (links directly to Reflection Studio when 95% · Reflect!) */}
                  {(pct > 0 || progress.current_page) &&
                    (needsRefl ? (
                      <Link
                        href={`/book/${book.id}/reflect`}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute bottom-2 left-2 rounded-full bg-amber-600/95 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm backdrop-blur-xs hover:bg-amber-700"
                      >
                        {progress.completion_reflection?.lessons_learned?.trim()
                          ? "95% · Draft →"
                          : "95% · Reflect →"}
                      </Link>
                    ) : (
                      <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-slate-950/75 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                        {pct > 0 ? `${pct}%` : `p.${progress.current_page}`}
                      </span>
                    ))}

                  {/* Quick Remove & Shelf Status Menu Trigger */}
                  <div
                    className="absolute right-1.5 top-1.5 flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenMenuId(menuOpen ? null : book.id)}
                      title="Move or remove from shelf"
                      aria-label={`Manage ${book.title} on shelf`}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/70 text-white shadow-sm backdrop-blur-xs transition-colors hover:bg-slate-950"
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                </div>

                {/* Dropdown Shelf Actions Menu */}
                {menuOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-2 top-10 z-30 w-44 rounded-xl border ml-hairline bg-surface p-1.5 text-xs shadow-paper-lg"
                  >
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                      Move shelf
                    </p>
                    {TABS.filter((t) => t.key !== tab).map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => void handleMoveStatus(book, t.key)}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium text-ink-700 hover:bg-parchment-100 hover:text-ink-900"
                      >
                        <t.Icon size={12} className="text-ink-500" />
                        {t.label}
                      </button>
                    ))}
                    <div className="my-1 border-t ml-hairline" />
                    <button
                      type="button"
                      onClick={() => void handleRemove(book)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-semibold text-red-600 hover:bg-red-500/10"
                    >
                      <Trash2 size={12} />
                      Remove from Shelf
                    </button>
                  </div>
                )}

                {/* Clean Metadata */}
                <Link
                  href={`/book/${book.id}`}
                  className="flex flex-col gap-0.5 px-0.5"
                >
                  <h3 className="line-clamp-2 font-sans text-[13.5px] font-semibold leading-snug text-ink-900 transition-colors group-hover:text-oxblood-700">
                    {book.title}
                  </h3>
                  {book.authors && book.authors.length > 0 && (
                    <p className="line-clamp-1 text-xs text-ink-500">
                      {book.authors.join(", ")}
                    </p>
                  )}
                  {room && (
                    <p className="mt-0.5 text-[11px] font-medium text-ink-400">
                      {roomLabel(room).replace(/^The /, "")}
                    </p>
                  )}
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="ml-card p-4">
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="mt-1 font-sans text-2xl font-bold tracking-tight text-ink-900">
        {value}
      </p>
    </div>
  );
}

function EmptyState({ tab }: { tab: ReadingStatus }) {
  const msg: Record<ReadingStatus, { title: string; body: React.ReactNode }> = {
    currently_reading: {
      title: "Nothing on the table.",
      body: (
        <>
          When you start reading a book, it appears here. Try{" "}
          <Link
            href="/library/browse"
            className="text-oxblood-700 underline-offset-4 hover:underline"
          >
            browsing the catalogue
          </Link>
          .
        </>
      ),
    },
    want_to_read: {
      title: "No bookmarks yet.",
      body: (
        <>
          Marking a book as &ldquo;Want to read&rdquo; on its detail page adds
          it here for later.
        </>
      ),
    },
    finished: {
      title: "Nothing finished yet.",
      body: "Finished books appear here with your rating and closing note.",
    },
    paused: {
      title: "Nothing paused.",
      body: "Books you've set aside but might return to live here.",
    },
    abandoned: {
      title: "Nothing abandoned.",
      body: "Books you've decided not to finish — set the status from a book's detail page.",
    },
  };
  return (
    <div className="ml-rule-double mx-auto max-w-md px-6 py-10 text-center">
      <p className="font-display text-lg text-ink-700">{msg[tab].title}</p>
      <p className="mt-2 text-sm text-ink-500">{msg[tab].body}</p>
    </div>
  );
}
