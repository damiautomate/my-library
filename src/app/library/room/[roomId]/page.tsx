"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, notFound } from "next/navigation";
import {
  ArrowUpRight,
  Compass,
  FileUp,
  HardDrive,
  Star,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookGrid } from "@/components/library/BookGrid";
import { SearchBar } from "@/components/library/SearchBar";
import { QuickPcBookUploadModal } from "@/components/planning/QuickPcBookUploadModal";
import { useAuth } from "@/contexts/AuthContext";
import {
  ROOMS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_PILLAR_KEYS,
  SPIRITUAL_SUBCATEGORIES,
  subcategoriesForPillar,
  type Room,
  type SpiritualPillar,
  type SpiritualSubcategory,
} from "@/lib/taxonomy";
import {
  classifyBookReadingState,
  findMatchingSiteBook,
  normSpiritualTitle,
  resolveBookSpiritualClassification,
  type BookReadingState,
} from "@/lib/spiritual-framework";
import {
  PC_SPIRITUAL_CATALOG,
  type PcSpiritualBook,
} from "@/lib/spiritual-pc-catalog";
import { listBooks } from "@/lib/books";
import { watchUserProgress } from "@/lib/progress";
import type { Book, ReadingProgressDoc } from "@/lib/types";

export default function RoomPage() {
  return (
    <AuthGuard>
      <Header />
      <RoomContent />
    </AuthGuard>
  );
}

function RoomContent() {
  const { firebaseUser } = useAuth();
  const params = useParams<{ roomId: string }>();
  const roomId = params?.roomId as Room | undefined;

  const room = roomId && roomId in ROOMS ? ROOMS[roomId] : null;
  const isChapel = roomId === "chapel";

  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const [sourceMode, setSourceMode] = useState<"site" | "pc">("site");
  const [selectedPillar, setSelectedPillar] = useState<SpiritualPillar | "all">(
    "all",
  );
  const [selectedSub, setSelectedSub] = useState<SpiritualSubcategory | "all">(
    "all",
  );
  const [statusFilter, setStatusFilter] = useState<BookReadingState | "all">(
    "all",
  );
  const [q, setQ] = useState("");
  const [uploadPcBook, setUploadPcBook] = useState<PcSpiritualBook | null>(
    null,
  );

  function loadCatalog(forceRefresh = false) {
    if (!roomId) return;
    const req = isChapel
      ? listBooks({ status: "published", forceRefresh })
      : listBooks({ status: "published", room: roomId, forceRefresh });
    req
      .then(setBooks)
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadCatalog(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isChapel]);

  useEffect(() => {
    if (!firebaseUser || !isChapel) return;
    return watchUserProgress(firebaseUser.uid, setProgressDocs);
  }, [firebaseUser, isChapel]);

  const progressMap = useMemo(
    () => new Map(progressDocs.map((p) => [p.book_id, p])),
    [progressDocs],
  );

  const spiritualSiteItems = useMemo(() => {
    if (!isChapel) return [];
    return books
      .map((book) => ({
        book,
        resolved: resolveBookSpiritualClassification(book),
        reading: classifyBookReadingState(book, progressMap.get(book.id)),
      }))
      .filter((item) => item.resolved.isSpiritualBook);
  }, [books, isChapel, progressMap]);

  const pcOnlyItems = useMemo(() => {
    if (!isChapel) return [];
    const siteNormMap = new Map<string, Book>();
    for (const b of books) {
      const k = normSpiritualTitle(b.title);
      if (k && !siteNormMap.has(k)) siteNormMap.set(k, b);
      const base = normSpiritualTitle(
        b.title.split(/\s*[:—–]\s*|\s+-\s+/)[0] ?? "",
      );
      if (base && base.includes(" ") && !siteNormMap.has(base)) {
        siteNormMap.set(base, b);
      }
    }
    const seen = new Set<string>();
    const out: PcSpiritualBook[] = [];
    for (const pc of PC_SPIRITUAL_CATALOG) {
      const k = normSpiritualTitle(pc.title);
      if (seen.has(k)) continue;
      seen.add(k);
      if (findMatchingSiteBook(pc, siteNormMap)) continue;
      out.push(pc);
    }
    out.sort((a, b) => {
      if (a.isCornerstone !== b.isCornerstone) return a.isCornerstone ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
    return out;
  }, [books, isChapel]);

  const pillarCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (sourceMode === "site") {
      for (const item of spiritualSiteItems) {
        for (const p of item.resolved.pillars) {
          counts[p] = (counts[p] ?? 0) + 1;
        }
      }
    } else {
      for (const pc of pcOnlyItems) {
        counts[pc.pillar] = (counts[pc.pillar] ?? 0) + 1;
      }
    }
    return counts;
  }, [sourceMode, spiritualSiteItems, pcOnlyItems]);

  const subCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (sourceMode === "site") {
      for (const item of spiritualSiteItems) {
        for (const s of item.resolved.subcategories) {
          counts[s] = (counts[s] ?? 0) + 1;
        }
      }
    } else {
      for (const pc of pcOnlyItems) {
        counts[pc.subcategory] = (counts[pc.subcategory] ?? 0) + 1;
      }
    }
    return counts;
  }, [sourceMode, spiritualSiteItems, pcOnlyItems]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      completed: 0,
      reflect: 0,
      reading: 0,
      paused: 0,
      not_started: 0,
    };
    for (const item of spiritualSiteItems) {
      if (
        selectedPillar !== "all" &&
        !item.resolved.pillars.includes(selectedPillar)
      ) {
        continue;
      }
      counts[item.reading.state] = (counts[item.reading.state] ?? 0) + 1;
    }
    return counts;
  }, [spiritualSiteItems, selectedPillar]);

  const filteredSiteBooks = useMemo(() => {
    if (!isChapel) return books;
    const needle = q.trim().toLowerCase();
    return spiritualSiteItems
      .filter((item) => {
        if (
          selectedPillar !== "all" &&
          !item.resolved.pillars.includes(selectedPillar)
        ) {
          return false;
        }
        if (
          selectedSub !== "all" &&
          !item.resolved.subcategories.includes(selectedSub)
        ) {
          return false;
        }
        if (statusFilter !== "all" && item.reading.state !== statusFilter) {
          return false;
        }
        if (needle) {
          const hay =
            `${item.book.title} ${item.book.authors?.join(" ") ?? ""}`.toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .map((item) => item.book);
  }, [
    isChapel,
    books,
    spiritualSiteItems,
    selectedPillar,
    selectedSub,
    statusFilter,
    q,
  ]);

  const filteredPcBooks = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return pcOnlyItems.filter((pc) => {
      if (selectedPillar !== "all" && pc.pillar !== selectedPillar) return false;
      if (selectedSub !== "all" && pc.subcategory !== selectedSub) return false;
      if (needle) {
        const hay =
          `${pc.title} ${pc.authors.join(" ")} ${pc.folderLabel}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [pcOnlyItems, selectedPillar, selectedSub, q]);

  if (!roomId || !room) return notFound();

  const activeSubKeys =
    selectedPillar !== "all" ? subcategoriesForPillar(selectedPillar) : [];

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 sm:pb-24">
      {/* Compact Hero Band */}
      <section className="border-b ml-hairline py-10 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
              A room in the library
            </p>
            <h1 className="mt-3 font-display text-3xl leading-[1.05] tracking-tightest sm:text-5xl">
              {room.label}
            </h1>
            <p className="mt-3 max-w-2xl text-sm text-ink-600 sm:text-base">
              {isChapel
                ? "7-Pillar Christian library across your uploaded cloud books and your PC Books folder."
                : room.desc}
            </p>
          </div>

          {isChapel && (
            <Link
              href="/library/plan?tab=balance&focus=spiritual"
              className="inline-flex items-center gap-2 rounded-xl bg-oxblood-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-oxblood-700"
            >
              <Compass size={14} />
              7-Pillar Spiritual Radar
              <ArrowUpRight size={13} />
            </Link>
          )}
        </div>

        {/* Chapel Controls: Source Toggle (On Site vs On PC) + 7 Pillars + Status Filter */}
        {isChapel && !loading && (
          <div className="mt-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Source Switcher */}
              <div className="inline-flex rounded-xl bg-parchment-100 p-1">
                <button
                  type="button"
                  onClick={() => setSourceMode("site")}
                  className={
                    "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
                    (sourceMode === "site"
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  On Site ({spiritualSiteItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("pc")}
                  className={
                    "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
                    (sourceMode === "pc"
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  <HardDrive size={13} className="text-amber-500" />
                  On Your PC ({pcOnlyItems.length})
                </button>
              </div>

              <div className="w-full max-w-xs">
                <SearchBar
                  value={q}
                  onChange={setQ}
                  placeholder={
                    sourceMode === "pc"
                      ? "Search your PC spiritual shelf…"
                      : "Search Chapel titles, authors…"
                  }
                />
              </div>
            </div>

            {/* 7-Pillar Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedPillar("all");
                  setSelectedSub("all");
                }}
                className={
                  "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all " +
                  (selectedPillar === "all"
                    ? "bg-amber-500 text-slate-950 shadow-2xs"
                    : "bg-surface text-ink-600 ring-1 ring-black/10 hover:bg-parchment-100")
                }
              >
                All 7 Pillars (
                {sourceMode === "site"
                  ? spiritualSiteItems.length
                  : pcOnlyItems.length}
                )
              </button>
              {SPIRITUAL_PILLAR_KEYS.map((pKey) => {
                const p = SPIRITUAL_PILLARS[pKey];
                const count = pillarCounts[pKey] ?? 0;
                const active = selectedPillar === pKey;
                return (
                  <button
                    key={pKey}
                    type="button"
                    onClick={() => {
                      setSelectedPillar(pKey);
                      setSelectedSub("all");
                    }}
                    className={
                      "rounded-full px-3 py-1.5 text-xs font-medium transition-all " +
                      (active
                        ? "bg-amber-500 font-semibold text-slate-950 shadow-2xs"
                        : count === 0
                          ? "border border-dashed border-ink-400/40 text-ink-400 hover:text-ink-700"
                          : "bg-surface text-ink-700 ring-1 ring-black/10 hover:bg-parchment-100")
                    }
                  >
                    {p.order}. {p.shortLabel}
                    <span className="ml-1.5 text-[11px] opacity-70">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Sub-shelves when a Pillar is active */}
            {selectedPillar !== "all" && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedSub("all")}
                  className={
                    "rounded-full px-2.5 py-1 text-[11px] font-semibold " +
                    (selectedSub === "all"
                      ? "bg-ink-900 text-surface"
                      : "bg-surface text-ink-600 ring-1 ring-black/10 hover:bg-parchment-100")
                  }
                >
                  All sub-shelves ({pillarCounts[selectedPillar] ?? 0})
                </button>
                {activeSubKeys.map((sKey) => {
                  const sub = SPIRITUAL_SUBCATEGORIES[sKey];
                  const count = subCounts[sKey] ?? 0;
                  const active = selectedSub === sKey;
                  return (
                    <button
                      key={sKey}
                      type="button"
                      onClick={() => setSelectedSub(active ? "all" : sKey)}
                      className={
                        "rounded-full px-2.5 py-1 text-[11px] font-medium " +
                        (active
                          ? "bg-ink-900 font-semibold text-surface"
                          : count === 0
                            ? "border border-dashed border-ink-400/40 text-ink-400"
                            : "bg-surface text-ink-700 ring-1 ring-black/10 hover:bg-parchment-100")
                      }
                    >
                      {sub.code} · {sub.shortLabel} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Reading Status Filter (for On-Site Books) */}
            {sourceMode === "site" && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-ink-400">
                  Status:
                </span>
                {(
                  [
                    { key: "all", label: "All" },
                    {
                      key: "completed",
                      label: `✓ Completed (${statusCounts.completed ?? 0})`,
                    },
                    {
                      key: "reflect",
                      label: `✦ Reflect 95% (${statusCounts.reflect ?? 0})`,
                    },
                    {
                      key: "reading",
                      label: `Reading (${statusCounts.reading ?? 0})`,
                    },
                    {
                      key: "not_started",
                      label: `Not started (${statusCounts.not_started ?? 0})`,
                    },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setStatusFilter(st.key)}
                    className={
                      "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors " +
                      (statusFilter === st.key
                        ? "bg-oxblood-600 font-semibold text-white"
                        : "bg-parchment-100 text-ink-600 hover:bg-parchment-200")
                    }
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="pt-8">
        {loading ? (
          <p className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-ink-500">
            Walking to the shelves…
          </p>
        ) : isChapel && sourceMode === "pc" ? (
          filteredPcBooks.length === 0 ? (
            <div className="ml-card p-8 text-center text-sm text-ink-500">
              No matching PC-only books in this filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPcBooks.map((pcBook) => {
                const pMeta = SPIRITUAL_PILLARS[pcBook.pillar];
                const subMeta = SPIRITUAL_SUBCATEGORIES[pcBook.subcategory];
                const shortFolder = pcBook.folderLabel.replace(
                  /^Spiritual & Christian Living\s*›?\s*/,
                  "",
                );
                return (
                  <div
                    key={pcBook.id}
                    className="ml-card flex flex-col justify-between gap-3 p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold text-amber-700 dark:text-amber-300">
                          P{pMeta.order} · {subMeta.code} {subMeta.shortLabel}
                        </span>
                        {pcBook.isCornerstone && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-gold-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            <Star size={10} className="fill-current" />
                            Cornerstone
                          </span>
                        )}
                      </div>
                      <h3 className="font-sans text-sm font-bold leading-snug text-ink-900">
                        {pcBook.title}
                      </h3>
                      <p className="text-xs text-ink-500">
                        {pcBook.authors.join(", ") || "Booklet"}
                      </p>
                      <p className="truncate font-mono text-[10.5px] text-ink-400">
                        PC: {shortFolder || "Spiritual & Christian Living"}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t ml-hairline pt-2.5">
                      <button
                        type="button"
                        onClick={() => setUploadPcBook(pcBook)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
                      >
                        <FileUp size={13} />
                        Upload &amp; Read
                      </button>
                      <Link
                        href={`/library/plan?tab=timetable`}
                        className="text-xs font-medium text-ink-500 hover:text-ink-800"
                      >
                        Plan →
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <BookGrid
            books={filteredSiteBooks}
            emptyMessage={
              isChapel && pcOnlyItems.length > 0
                ? `No uploaded books match this filter yet — switch to "On Your PC (${pcOnlyItems.length})" above to upload one in 1 click!`
                : "This room is still being arranged."
            }
          />
        )}
      </section>

      <QuickPcBookUploadModal
        pcBook={uploadPcBook}
        onClose={() => setUploadPcBook(null)}
        onUploaded={() => loadCatalog(true)}
      />
    </main>
  );
}
