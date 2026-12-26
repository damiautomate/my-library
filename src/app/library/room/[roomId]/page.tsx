"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, notFound } from "next/navigation";
import { ArrowUpRight, Compass, Sparkles } from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookGrid } from "@/components/library/BookGrid";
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
import { resolveBookSpiritualClassification } from "@/lib/spiritual-framework";
import { listBooks } from "@/lib/books";
import type { Book } from "@/lib/types";

export default function RoomPage() {
  return (
    <AuthGuard>
      <Header />
      <RoomContent />
    </AuthGuard>
  );
}

function RoomContent() {
  const params = useParams<{ roomId: string }>();
  const roomId = params?.roomId as Room | undefined;

  const room = roomId && roomId in ROOMS ? ROOMS[roomId] : null;
  const isChapel = roomId === "chapel";

  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPillar, setSelectedPillar] = useState<SpiritualPillar | "all">(
    "all",
  );
  const [selectedSub, setSelectedSub] = useState<SpiritualSubcategory | "all">(
    "all",
  );
  const [includeCrossovers, setIncludeCrossovers] = useState(true);

  useEffect(() => {
    if (!roomId) return;
    // For The Chapel, load all published books so Christian crossovers can also appear seamlessly
    const req = isChapel
      ? listBooks({ status: "published" })
      : listBooks({ status: "published", room: roomId });
    req.then(setBooks).finally(() => setLoading(false));
  }, [roomId, isChapel]);

  const spiritualItems = useMemo(() => {
    if (!isChapel) return [];
    return books
      .map((book) => ({
        book,
        resolved: resolveBookSpiritualClassification(book),
      }))
      .filter((item) => item.resolved.isSpiritualBook);
  }, [books, isChapel]);

  const crossoverTotal = useMemo(
    () => spiritualItems.filter((i) => i.resolved.isCrossover).length,
    [spiritualItems],
  );

  const scopedSpiritualItems = useMemo(
    () =>
      includeCrossovers
        ? spiritualItems
        : spiritualItems.filter((i) => !i.resolved.isCrossover),
    [spiritualItems, includeCrossovers],
  );

  const pillarCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of scopedSpiritualItems) {
      for (const p of item.resolved.pillars) {
        counts[p] = (counts[p] ?? 0) + 1;
      }
    }
    return counts;
  }, [scopedSpiritualItems]);

  const subCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of scopedSpiritualItems) {
      for (const s of item.resolved.subcategories) {
        counts[s] = (counts[s] ?? 0) + 1;
      }
    }
    return counts;
  }, [scopedSpiritualItems]);

  const sorted = useMemo(() => {
    if (!isChapel) return books;
    return scopedSpiritualItems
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
        return true;
      })
      .map((item) => item.book);
  }, [isChapel, books, scopedSpiritualItems, selectedPillar, selectedSub]);

  if (!roomId || !room) return notFound();

  const activePillarMeta =
    selectedPillar !== "all" ? SPIRITUAL_PILLARS[selectedPillar] : null;
  const activeSubKeys =
    selectedPillar !== "all" ? subcategoriesForPillar(selectedPillar) : [];

  return (
    <main className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 sm:pb-24">
      {/* Hero band */}
      <section className="border-b ml-hairline py-12 sm:py-14">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
              A room in the library
            </p>
            <h1 className="mt-4 font-display text-3xl leading-[1.05] tracking-tightest sm:text-5xl md:text-6xl">
              {room.label}
            </h1>
            <p className="mt-4 max-w-2xl text-base text-ink-700">
              {isChapel
                ? "Organized across the 7-Pillar Holistic Christian Reading Framework — balancing Head, Heart, Holiness, Power, Resilience, Vocation, and Community."
                : room.desc}
            </p>
          </div>

          {isChapel && (
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/library/plan?tab=balance&focus=spiritual"
                className="inline-flex items-center gap-2 rounded-xl bg-oxblood-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-oxblood-700"
              >
                <Compass size={14} />
                7-Pillar Spiritual Radar
                <ArrowUpRight size={13} />
              </Link>
            </div>
          )}
        </div>

        {/* Chapel 7-Pillar Category Filter Bar */}
        {isChapel && !loading && (
          <div className="mt-8 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                  All 7 Pillars ({scopedSpiritualItems.length})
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
                          ? "bg-amber-500 text-slate-950 font-semibold shadow-2xs"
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

              {crossoverTotal > 0 && (
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border ml-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink-700">
                  <input
                    type="checkbox"
                    checked={includeCrossovers}
                    onChange={(e) => setIncludeCrossovers(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Include Christian crossovers (+{crossoverTotal})
                </label>
              )}
            </div>

            {activePillarMeta && (
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.05] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      <Sparkles size={12} />
                      Pillar {activePillarMeta.order} ·{" "}
                      {activePillarMeta.roleTag}
                    </p>
                    <h2 className="mt-0.5 font-sans text-base font-bold text-ink-900">
                      {activePillarMeta.label}
                    </h2>
                    <p className="mt-0.5 text-xs italic text-ink-600">
                      &ldquo;{activePillarMeta.coreQuestion}&rdquo;
                    </p>
                  </div>
                </div>

                {/* Sub-shelf Filter Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedSub("all")}
                    className={
                      "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors " +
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
                        onClick={() =>
                          setSelectedSub(active ? "all" : sKey)
                        }
                        className={
                          "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors " +
                          (active
                            ? "bg-ink-900 text-surface font-semibold"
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
              </div>
            )}
          </div>
        )}
      </section>

      <section className="pt-10">
        {loading ? (
          <p className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-ink-500">
            Walking to the shelves…
          </p>
        ) : (
          <BookGrid
            books={sorted}
            emptyMessage={
              isChapel && selectedPillar !== "all"
                ? "No books in your library for this Spiritual Pillar yet — check Outside Gap-Fillers on the 7-Pillar Radar!"
                : "This room is still being arranged."
            }
          />
        )}
      </section>
    </main>
  );
}
