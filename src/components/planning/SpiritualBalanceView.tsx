"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Compass,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
} from "lucide-react";
import { BookCover } from "@/components/library/BookCover";
import { Button } from "@/components/ui/Button";
import { SpiritualBalanceRadar } from "./SpiritualBalanceRadar";
import {
  computeSpiritualBalance,
  normSpiritualTitle,
  OUTSIDE_SPIRITUAL_GAP_FILLERS,
  type OutsideGapFiller,
} from "@/lib/spiritual-framework";
import {
  SPIRITUAL_PILLARS,
  SPIRITUAL_PILLAR_KEYS,
  SPIRITUAL_SUBCATEGORIES,
  type SpiritualPillar,
  type SpiritualSubcategory,
} from "@/lib/taxonomy";
import type { Book, BookWishlistItem, ReadingProgressDoc } from "@/lib/types";

interface SpiritualBalanceViewProps {
  books: Book[];
  progressDocs: ReadingProgressDoc[];
  activeSpiritualIndex: number;
  onRotateSpiritualPillar: (nextIndex: number) => void;
  onBackToMainRadar: () => void;
  onScheduleBook: (book: Book) => void;
  wishlist: BookWishlistItem[];
  onAddGapFillerToWishlist: (gf: OutsideGapFiller) => Promise<void>;
  wishlistBusyId: string | null;
}

export function SpiritualBalanceView({
  books,
  progressDocs,
  activeSpiritualIndex,
  onRotateSpiritualPillar,
  onBackToMainRadar,
  onScheduleBook,
  wishlist,
  onAddGapFillerToWishlist,
  wishlistBusyId,
}: SpiritualBalanceViewProps) {
  const [selectedPillar, setSelectedPillar] = useState<SpiritualPillar | null>(
    null,
  );
  const [selectedSubcategory, setSelectedSubcategory] =
    useState<SpiritualSubcategory | null>(null);
  const [recTab, setRecTab] = useState<"owned" | "gap_fillers">("owned");
  const [showAllAlerts, setShowAllAlerts] = useState(false);

  const summary = useMemo(
    () => computeSpiritualBalance(books, progressDocs, activeSpiritualIndex),
    [books, progressDocs, activeSpiritualIndex],
  );

  const wishlistTitleSet = useMemo(
    () => new Set(wishlist.map((w) => normSpiritualTitle(w.title))),
    [wishlist],
  );

  const activeMeta = SPIRITUAL_PILLARS[summary.activePillar];

  function handleSelectPillar(pillar: SpiritualPillar) {
    if (selectedPillar === pillar) {
      setSelectedPillar(null);
      setSelectedSubcategory(null);
    } else {
      setSelectedPillar(pillar);
      setSelectedSubcategory(null);
    }
  }

  const visibleAlerts = showAllAlerts
    ? summary.counterbalanceAlerts
    : summary.counterbalanceAlerts.slice(0, 2);

  const displayedGapFillers = useMemo(() => {
    if (selectedPillar) {
      const forPillar = summary.recommendedGapFillers.filter(
        (gf) => gf.pillar === selectedPillar,
      );
      if (forPillar.length > 0) return forPillar.slice(0, 4);
    }
    return summary.recommendedGapFillers.slice(0, 4);
  }, [summary.recommendedGapFillers, selectedPillar]);

  return (
    <div className="space-y-5">
      {/* ================================================================= */}
      {/* TOP BREADCRUMB + SPIRITUAL OVERVIEW STRIP                         */}
      {/* ================================================================= */}
      <div className="ml-card flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBackToMainRadar}
            className="mt-0.5 inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border ml-hairline bg-parchment-50 text-ink-600 transition-colors hover:bg-parchment-100 hover:text-ink-900"
            title="Back to 10-Area Life Radar"
            aria-label="Back to 10-Area Life Radar"
          >
            <ArrowLeft size={15} />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-sans text-base font-bold text-ink-900 sm:text-lg">
                The Chapel · 7-Pillar Spiritual Balance
              </h2>
              <span className="ml-chip ml-chip--gold">
                {summary.activePillarsCount}/7 active
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-500">
              Holistic Christian reading across Head, Heart, Holiness, Power,
              Resilience, Vocation &amp; Community.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="ml-chip">
            {summary.totalPagesRead.toLocaleString()} pp. read
          </span>
          <span className="ml-chip">
            {summary.chapelCount} Chapel
            {summary.crossoverCount > 0
              ? ` + ${summary.crossoverCount} crossover`
              : ""}
          </span>
          <Link
            href="/library/room/chapel"
            className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-oxblood-700 hover:bg-parchment-100"
          >
            Open The Chapel
            <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>

      {/* ================================================================= */}
      {/* MAIN 12-COL BENTO: 7-AXIS RADAR + ROTATION / INSIGHTS + BREAKDOWN */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT 5 COLS: 7-AXIS RADAR + SEQUENTIAL 1->7 ROTATION ENGINE */}
        <div className="ml-card flex flex-col justify-between gap-5 p-6 lg:col-span-5">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-sans text-lg font-bold text-ink-900">
                  7-Pillar Spiritual Radar
                </h3>
                <p className="mt-0.5 text-xs text-ink-500">
                  Pages and books engaged across all 7 pillars (including
                  Christian crossovers).
                </p>
              </div>
            </div>

            <div className="mt-3">
              <SpiritualBalanceRadar
                metrics={summary.metrics}
                selectedPillar={selectedPillar}
                onSelectPillar={handleSelectPillar}
              />
            </div>
          </div>

          {/* 1 -> 7 Sequential Rotation Card */}
          <div className="rounded-xl bg-parchment-50 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-ink-500">
                7-Book Rotation Cycle (1 → 7)
              </span>
              <span className="ml-chip ml-chip--gold">
                Pillar {activeMeta.order} of 7
              </span>
            </div>

            {/* Interactive 1..7 Stepper */}
            <div className="grid grid-cols-7 gap-1.5">
              {summary.metrics.map((m, idx) => {
                const isCurrent = idx === summary.activePillarIndex;
                return (
                  <button
                    key={m.pillar}
                    type="button"
                    onClick={() => onRotateSpiritualPillar(idx)}
                    title={`Set Rotation to Pillar ${m.order}: ${m.label}`}
                    className={
                      "flex flex-col items-center justify-center rounded-lg py-1.5 text-[11px] font-bold transition-all " +
                      (isCurrent
                        ? "bg-amber-500 text-slate-950 shadow-2xs ring-2 ring-amber-400/50"
                        : !m.isNeglected
                          ? "bg-surface text-ink-800 ring-1 ring-amber-500/35 hover:bg-parchment-100"
                          : "bg-surface/60 text-ink-400 ring-1 ring-black/5 hover:text-ink-700")
                    }
                  >
                    <span>P{m.order}</span>
                    <span
                      className={
                        "mt-0.5 h-1 w-1 rounded-full " +
                        (isCurrent
                          ? "bg-slate-950"
                          : !m.isNeglected
                            ? "bg-amber-500"
                            : "bg-ink-400/35")
                      }
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-start justify-between gap-3 border-t ml-hairline pt-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  Active Spiritual Pillar · {activeMeta.roleTag}
                </p>
                <p className="mt-0.5 font-sans text-sm font-bold text-ink-900">
                  {activeMeta.order}. {activeMeta.label}
                </p>
                <p className="mt-1 text-xs italic leading-relaxed text-ink-500">
                  &ldquo;{activeMeta.coreQuestion}&rdquo;
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  onRotateSpiritualPillar(
                    (summary.activePillarIndex + 1) %
                      SPIRITUAL_PILLAR_KEYS.length,
                  )
                }
              >
                <RefreshCw size={13} />
                Rotate
              </Button>
            </div>
          </div>
        </div>

        {/* RIGHT 7 COLS: UNTOUCHED + COUNTERBALANCE + NEXT READS + BREAKDOWN */}
        <div className="space-y-5 lg:col-span-7">
          {/* Untouched Pillars Callout */}
          {summary.neglectedMetrics.length > 0 ? (
            <div className="rounded-2xl border border-amber-500/30 bg-gold-50 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                <AlertCircle size={16} className="text-amber-600" />
                {summary.neglectedMetrics.length} spiritual pillar
                {summary.neglectedMetrics.length === 1 ? "" : "s"} untouched so
                far
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-600">
                No reading logged yet in{" "}
                <strong className="font-semibold text-ink-800">
                  {summary.neglectedMetrics
                    .map((m) => `${m.order}. ${m.shortLabel}`)
                    .join(", ")}
                </strong>
                . Rotate through your next owned read or add a high-leverage
                gap-filler below.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-forest-600/25 bg-forest-50 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-forest-700">
                <Sparkles size={15} />
                All 7 Spiritual Pillars have reading momentum!
              </p>
              <p className="mt-1 text-xs text-ink-600">
                Keep rotating sequentially 1 → 7 and watch the counterbalance
                rules below so every dimension stays nourished.
              </p>
            </div>
          )}

          {/* Counterbalance Rules Insights (4 Golden Rules) */}
          {summary.counterbalanceAlerts.length > 0 && (
            <div className="ml-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 font-sans text-sm font-bold text-ink-900">
                  <Scale size={15} className="text-amber-600" />
                  Counterbalance Guidance
                </h3>
                {summary.counterbalanceAlerts.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setShowAllAlerts((v) => !v)}
                    className="text-xs font-semibold text-oxblood-700 hover:underline"
                  >
                    {showAllAlerts
                      ? "Show fewer"
                      : `Show all ${summary.counterbalanceAlerts.length}`}
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {visibleAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border ml-hairline bg-parchment-50/75 p-3.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="inline-flex rounded-md bg-amber-500/12 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                        {alert.ruleLabel}
                      </span>
                      <p className="text-xs font-semibold text-ink-900">
                        {alert.title}
                      </p>
                      <p className="text-xs leading-relaxed text-ink-600">
                        {alert.message}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPillar(alert.targetPillar);
                        setSelectedSubcategory(null);
                      }}
                      className="flex-shrink-0 rounded-lg border ml-hairline bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-oxblood-700 hover:bg-parchment-100"
                    >
                      Inspect P{SPIRITUAL_PILLARS[alert.targetPillar].order} →
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recommended Next Spiritual Reads (Owned + Outside Gap-Fillers) */}
          <div className="ml-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-sans text-base font-bold text-ink-900">
                  Recommended Next in The Chapel
                </h3>
                <p className="text-xs text-ink-500">
                  {recTab === "owned"
                    ? "Prioritized by your active rotation, counterbalance rules & untouched pillars"
                    : "High-leverage books from your framework that fill 0-book blind spots"}
                </p>
              </div>

              <div className="inline-flex rounded-xl bg-parchment-100 p-1">
                <button
                  type="button"
                  onClick={() => setRecTab("owned")}
                  className={
                    "rounded-lg px-2.5 py-1 text-xs font-semibold transition-all " +
                    (recTab === "owned"
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  Your Library ({summary.recommendedOwned.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecTab("gap_fillers")}
                  className={
                    "rounded-lg px-2.5 py-1 text-xs font-semibold transition-all " +
                    (recTab === "gap_fillers"
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  Gap-Fillers ({summary.recommendedGapFillers.length})
                </button>
              </div>
            </div>

            {recTab === "owned" ? (
              summary.recommendedOwned.length === 0 ? (
                <div className="rounded-xl bg-parchment-50 p-4 text-xs text-ink-600">
                  No unread spiritual books found for your next rotation slots
                  yet — switch to{" "}
                  <button
                    type="button"
                    onClick={() => setRecTab("gap_fillers")}
                    className="font-semibold text-oxblood-700 hover:underline"
                  >
                    Outside Gap-Fillers
                  </button>{" "}
                  to wishlist top missing classics.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {summary.recommendedOwned.map(
                    ({ book, reason, pillar, resolved }) => (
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
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[10.5px] font-semibold text-amber-600 dark:text-amber-400">
                                {reason}
                              </span>
                              {resolved.isCrossover && (
                                <span className="rounded bg-parchment-200 px-1.5 py-0.2 text-[9.5px] font-medium text-ink-600">
                                  Crossover
                                </span>
                              )}
                            </div>
                            <Link
                              href={`/book/${book.id}`}
                              className="line-clamp-1 font-sans text-sm font-bold text-ink-900 hover:text-oxblood-700"
                            >
                              {book.title}
                            </Link>
                            <p className="line-clamp-1 text-xs text-ink-500">
                              {book.authors?.join(", ") ||
                                SPIRITUAL_PILLARS[pillar].shortLabel}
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
                              onClick={() => onScheduleBook(book)}
                              className="rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-700 hover:bg-parchment-100"
                            >
                              Schedule
                            </button>
                          </div>
                        </div>
                      </div>
                    ),
                  )}
                </div>
              )
            ) : (
              <div className="space-y-3">
                {selectedPillar && (
                  <div className="flex items-center justify-between text-xs text-ink-500">
                    <span>
                      Showing gap-fillers for{" "}
                      <strong className="text-ink-800">
                        Pillar {SPIRITUAL_PILLARS[selectedPillar].order} ·{" "}
                        {SPIRITUAL_PILLARS[selectedPillar].shortLabel}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedPillar(null)}
                      className="font-semibold text-oxblood-700 hover:underline"
                    >
                      Show top overall
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {displayedGapFillers.map((gf) => {
                    const alreadyWishlisted = wishlistTitleSet.has(
                      normSpiritualTitle(gf.title),
                    );
                    const isBusy = wishlistBusyId === gf.id;
                    const pMeta = SPIRITUAL_PILLARS[gf.pillar];
                    return (
                      <div
                        key={gf.id}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border ml-hairline bg-parchment-50/60 p-3.5"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md bg-amber-500/14 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              P{pMeta.order} · {gf.gapTag}
                            </span>
                          </div>
                          <h4 className="font-sans text-sm font-bold leading-snug text-ink-900">
                            {gf.title}
                          </h4>
                          <p className="text-[11px] font-medium text-ink-500">
                            {gf.authors.join(", ")}
                          </p>
                          <p className="text-xs leading-relaxed text-ink-600">
                            {gf.whyNeeded}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t ml-hairline pt-2.5">
                          <span className="text-[10.5px] text-ink-400">
                            {SPIRITUAL_SUBCATEGORIES[gf.subcategory].code} ·{" "}
                            {SPIRITUAL_SUBCATEGORIES[gf.subcategory].shortLabel}
                          </span>
                          {alreadyWishlisted ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-forest-50 px-2.5 py-1 text-[11px] font-semibold text-forest-700">
                              <Check size={12} />
                              On Wishlist
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void onAddGapFillerToWishlist(gf)}
                              className="inline-flex items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700 disabled:opacity-50"
                            >
                              <Plus size={12} />
                              {isBusy ? "Adding…" : "Wishlist"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end">
                  <Link
                    href="/library/prescriber"
                    className="text-xs font-semibold text-oxblood-700 hover:underline"
                  >
                    Manage full Wishlist in Book Prescriber →
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Pillar-by-Pillar Interactive Breakdown */}
          <div className="ml-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-sans text-sm font-bold text-ink-900">
                  Pillar-by-Pillar Breakdown
                </h3>
                <p className="text-[11px] text-ink-500">
                  Click any pillar to inspect its sub-shelves, owned books, and
                  blind spots
                </p>
              </div>
              {selectedPillar && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPillar(null);
                    setSelectedSubcategory(null);
                  }}
                  className="text-xs font-semibold text-oxblood-700 hover:underline"
                >
                  Collapse all
                </button>
              )}
            </div>

            <div className="space-y-2">
              {summary.metrics.map((m) => {
                const isExpanded = selectedPillar === m.pillar;
                const filteredBooks =
                  isExpanded && selectedSubcategory
                    ? m.books.filter((item) =>
                        item.resolved.subcategories.includes(
                          selectedSubcategory,
                        ),
                      )
                    : m.books;
                const pillarGapFillers = OUTSIDE_SPIRITUAL_GAP_FILLERS.filter(
                  (gf) =>
                    gf.pillar === m.pillar &&
                    !books.some(
                      (b) =>
                        normSpiritualTitle(b.title) ===
                        normSpiritualTitle(gf.title),
                    ),
                ).slice(0, 2);

                return (
                  <div
                    key={m.pillar}
                    className={
                      "rounded-xl border transition-colors " +
                      (isExpanded
                        ? "border-amber-500/40 bg-parchment-50/75"
                        : "border-transparent hover:bg-parchment-50/60")
                    }
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectPillar(m.pillar)}
                      className="w-full px-3 py-2.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={
                              "inline-flex h-5 w-6 flex-shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-bold " +
                              (m.isActiveRotation
                                ? "bg-amber-500 text-slate-950"
                                : "bg-parchment-200 text-ink-700")
                            }
                          >
                            P{m.order}
                          </span>
                          <span className="truncate font-semibold text-ink-900">
                            {m.shortLabel}
                          </span>
                          <span className="hidden text-[11px] text-ink-400 sm:inline">
                            · {m.roleTag}
                          </span>
                        </div>

                        <div className="flex flex-shrink-0 items-center gap-2 text-ink-500">
                          <span>
                            {m.pagesRead} pp. · {m.libraryCount} book
                            {m.libraryCount === 1 ? "" : "s"}
                          </span>
                          <ChevronDown
                            size={14}
                            className={
                              "text-ink-400 transition-transform " +
                              (isExpanded ? "rotate-180 text-amber-500" : "")
                            }
                          />
                        </div>
                      </div>

                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-parchment-100">
                        <div
                          className={
                            "h-full rounded-full transition-all " +
                            (m.isActiveRotation
                              ? "bg-amber-500"
                              : "bg-oxblood-600")
                          }
                          style={{ width: `${m.score}%` }}
                        />
                      </div>
                    </button>

                    {/* Expanded Pillar Details: Core Question + Sub-shelves + Books */}
                    {isExpanded && (
                      <div className="space-y-3.5 border-t ml-hairline px-3.5 pb-3.5 pt-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-ink-800">
                              {m.label}
                            </p>
                            <p className="text-xs italic text-ink-500">
                              &ldquo;{m.coreQuestion}&rdquo;
                            </p>
                          </div>
                          <Link
                            href={`/library/browse?pillar=${m.pillar}`}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-oxblood-700 hover:underline"
                          >
                            Filter in All Books
                            <ArrowUpRight size={11} />
                          </Link>
                        </div>

                        {/* Sub-shelf Detail Chips */}
                        <div className="space-y-1.5">
                          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">
                            Sub-shelves (click to filter)
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedSubcategory(null)}
                              className={
                                "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors " +
                                (selectedSubcategory === null
                                  ? "bg-ink-900 text-surface"
                                  : "bg-surface text-ink-600 ring-1 ring-black/10 hover:bg-parchment-100")
                              }
                            >
                              All ({m.libraryCount})
                            </button>
                            {m.subcategories.map((sub) => {
                              const active = selectedSubcategory === sub.key;
                              const isZero = sub.libraryCount === 0;
                              return (
                                <button
                                  key={sub.key}
                                  type="button"
                                  onClick={() =>
                                    setSelectedSubcategory(
                                      active ? null : sub.key,
                                    )
                                  }
                                  className={
                                    "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors " +
                                    (active
                                      ? "bg-amber-500 text-slate-950 font-semibold"
                                      : isZero
                                        ? "border border-dashed border-ink-400/40 bg-transparent text-ink-400 hover:border-ink-500 hover:text-ink-600"
                                        : "bg-surface text-ink-700 ring-1 ring-black/10 hover:bg-parchment-100")
                                  }
                                >
                                  {sub.code} · {sub.shortLabel}{" "}
                                  <span className="opacity-70">
                                    ({sub.libraryCount})
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Books in this Pillar / Sub-shelf */}
                        {filteredBooks.length > 0 ? (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {filteredBooks.slice(0, 6).map(({ book, resolved, pagesRead, status }) => (
                              <div
                                key={book.id}
                                className="flex items-center justify-between gap-2.5 rounded-xl border ml-hairline bg-surface px-2.5 py-2"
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
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-ink-900">
                                      {book.title}
                                    </p>
                                    <p className="truncate text-[10.5px] text-ink-500">
                                      {pagesRead > 0
                                        ? `${pagesRead} pp. read`
                                        : book.authors?.[0] || "Not started"}
                                      {status === "finished"
                                        ? " · Finished"
                                        : status === "currently_reading"
                                          ? " · Reading"
                                          : ""}
                                      {resolved.isCrossover
                                        ? " · Crossover"
                                        : ""}
                                    </p>
                                  </div>
                                </Link>
                                <Link
                                  href={`/book/${book.id}/read`}
                                  className="flex-shrink-0 rounded-lg bg-parchment-100 px-2 py-1 text-[11px] font-semibold text-ink-800 hover:bg-oxblood-600 hover:text-white"
                                >
                                  <BookOpen size={12} />
                                </Link>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-dashed ml-hairline bg-surface/60 p-3 text-xs text-ink-500">
                            No books in your library for this{" "}
                            {selectedSubcategory ? "sub-shelf" : "pillar"} yet.
                          </div>
                        )}

                        {filteredBooks.length > 6 && (
                          <div className="text-right">
                            <Link
                              href={`/library/browse?pillar=${m.pillar}${
                                selectedSubcategory
                                  ? `&sub=${selectedSubcategory}`
                                  : ""
                              }`}
                              className="text-xs font-semibold text-oxblood-700 hover:underline"
                            >
                              See all {filteredBooks.length} books in this{" "}
                              {selectedSubcategory ? "sub-shelf" : "pillar"} →
                            </Link>
                          </div>
                        )}

                        {/* Quick Gap-Filler Strip when Pillar is thin or empty */}
                        {pillarGapFillers.length > 0 &&
                          (m.libraryCount <= 2 ||
                            selectedSubcategory !== null) && (
                            <div className="rounded-xl bg-surface/70 p-3 space-y-2 border ml-hairline">
                              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                                <Compass size={12} />
                                Top Outside Gap-Filler
                                {pillarGapFillers.length > 1 ? "s" : ""} for P
                                {m.order}
                              </p>
                              <div className="space-y-1.5">
                                {pillarGapFillers.map((gf) => {
                                  const onList = wishlistTitleSet.has(
                                    normSpiritualTitle(gf.title),
                                  );
                                  return (
                                    <div
                                      key={gf.id}
                                      className="flex items-center justify-between gap-2 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-semibold text-ink-900">
                                          {gf.title}
                                        </span>{" "}
                                        <span className="text-ink-500">
                                          — {gf.authors.join(", ")}
                                        </span>
                                      </div>
                                      {onList ? (
                                        <span className="flex-shrink-0 text-[11px] font-semibold text-forest-700">
                                          ✓ Wishlisted
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={wishlistBusyId === gf.id}
                                          onClick={() =>
                                            void onAddGapFillerToWishlist(gf)
                                          }
                                          className="flex-shrink-0 rounded-md bg-oxblood-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-oxblood-700 disabled:opacity-50"
                                        >
                                          + Wishlist
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
