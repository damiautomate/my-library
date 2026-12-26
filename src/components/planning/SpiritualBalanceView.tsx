"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Check,
  ChevronDown,
  FileUp,
  HardDrive,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Star,
} from "lucide-react";
import { BookCover } from "@/components/library/BookCover";
import { Button } from "@/components/ui/Button";
import { SpiritualBalanceRadar } from "./SpiritualBalanceRadar";
import {
  computeSpiritualBalance,
  normSpiritualTitle,
  OUTSIDE_SPIRITUAL_GAP_FILLERS,
  type BookReadingState,
  type OutsideGapFiller,
} from "@/lib/spiritual-framework";
import type { PcSpiritualBook } from "@/lib/spiritual-pc-catalog";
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
  onScheduleBook: (book: Book) => void;
  onSchedulePcBook: (pcBook: PcSpiritualBook) => void;
  onUploadPcBook: (pcBook: PcSpiritualBook) => void;
  wishlist: BookWishlistItem[];
  onAddGapFillerToWishlist: (gf: OutsideGapFiller) => Promise<void>;
  wishlistBusyId: string | null;
}

type PillarSourceTab = "site" | "pc" | "gap";

export function ReadingStatusPill({
  state,
  label,
  href,
}: {
  state: BookReadingState;
  label: string;
  href?: string;
}) {
  const cls =
    state === "completed"
      ? "bg-forest-50 text-forest-700 border-forest-600/30"
      : state === "reflect"
        ? "bg-gold-50 text-amber-700 border-amber-500/35 dark:text-amber-300"
        : state === "reading"
          ? "bg-oxblood-50 text-oxblood-700 border-oxblood-600/25"
          : state === "paused"
            ? "bg-parchment-100 text-ink-600 border-ink-400/25"
            : "bg-parchment-100/70 text-ink-400 border-transparent";

  if (href) {
    return (
      <Link
        href={href}
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-opacity hover:opacity-85 ${cls}`}
      >
        {state === "completed" && <Check size={10} />}
        {state === "reflect" && <Sparkles size={10} />}
        {label}
      </Link>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${cls}`}
    >
      {state === "completed" && <Check size={10} />}
      {state === "reflect" && <Sparkles size={10} />}
      {label}
    </span>
  );
}

export function SpiritualBalanceView({
  books,
  progressDocs,
  activeSpiritualIndex,
  onRotateSpiritualPillar,
  onScheduleBook,
  onSchedulePcBook,
  onUploadPcBook,
  wishlist,
  onAddGapFillerToWishlist,
  wishlistBusyId,
}: SpiritualBalanceViewProps) {
  const [selectedPillar, setSelectedPillar] = useState<SpiritualPillar | null>(
    null,
  );
  const [selectedSubcategory, setSelectedSubcategory] =
    useState<SpiritualSubcategory | null>(null);
  const [sourceTab, setSourceTab] = useState<PillarSourceTab>("site");
  const [nextTab, setNextTab] = useState<"recommended" | "gap_fillers">(
    "recommended",
  );

  const summary = useMemo(
    () => computeSpiritualBalance(books, progressDocs, activeSpiritualIndex),
    [books, progressDocs, activeSpiritualIndex],
  );

  const wishlistTitleSet = useMemo(
    () => new Set(wishlist.map((w) => normSpiritualTitle(w.title))),
    [wishlist],
  );

  const activeMeta = SPIRITUAL_PILLARS[summary.activePillar];

  function togglePillar(pillar: SpiritualPillar) {
    if (selectedPillar === pillar) {
      setSelectedPillar(null);
      setSelectedSubcategory(null);
    } else {
      const m = summary.metrics.find((x) => x.pillar === pillar);
      setSelectedPillar(pillar);
      setSelectedSubcategory(null);
      // Automatically land on "On Your PC" tab if this pillar has 0 books on the site!
      setSourceTab(m && m.libraryCount === 0 && m.pcOnlyCount > 0 ? "pc" : "site");
    }
  }

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      {/* =================================================================== */}
      {/* LEFT 5 COLS (STICKY, COMPACT, NO DEAD SPACE!): RADAR + 1->7 STEPPER */}
      {/* =================================================================== */}
      <div className="ml-card p-5 space-y-4 lg:sticky lg:top-6 lg:col-span-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-sans text-base font-bold text-ink-900">
              7-Pillar Spiritual Radar
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-500">
              Weighted: <strong className="text-ink-700">Completed</strong> &gt;{" "}
              <strong className="text-ink-700">95% Reflect</strong> &gt;{" "}
              <strong className="text-ink-700">Reading %</strong>
            </p>
          </div>
          <span className="ml-chip ml-chip--gold">
            {summary.activePillarsCount}/7 active
          </span>
        </div>

        <SpiritualBalanceRadar
          metrics={summary.metrics}
          selectedPillar={selectedPillar}
          onSelectPillar={togglePillar}
        />

        {/* Crisp Status Legend */}
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t ml-hairline pt-3 text-[11px] text-ink-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-forest-600" />
            {summary.totalCompletedCount} Completed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            {summary.totalReflectCount} Reflect (95%)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-oxblood-600" />
            {summary.totalReadingCount} Reading
          </span>
          <span className="inline-flex items-center gap-1 text-ink-400">
            <HardDrive size={11} />+{summary.totalPcOnlyBooks} on PC
          </span>
        </div>

        {/* Compact 1 -> 7 Rotation Bar (No giant paragraph!) */}
        <div className="rounded-xl bg-parchment-50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                Active Rotation · P{activeMeta.order}
              </p>
              <p className="truncate font-sans text-xs font-bold text-ink-900">
                {activeMeta.shortLabel}{" "}
                <span className="font-normal text-ink-500">
                  ({activeMeta.roleTag})
                </span>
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
              <RefreshCw size={12} />
              Next
            </Button>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {summary.metrics.map((m, idx) => {
              const isCurrent = idx === summary.activePillarIndex;
              return (
                <button
                  key={m.pillar}
                  type="button"
                  onClick={() => onRotateSpiritualPillar(idx)}
                  title={`P${m.order}: ${m.shortLabel}`}
                  className={
                    "flex flex-col items-center justify-center rounded-lg py-1 text-[10.5px] font-bold transition-all " +
                    (isCurrent
                      ? "bg-amber-500 text-slate-950 shadow-2xs"
                      : !m.isNeglected
                        ? "bg-surface text-ink-800 ring-1 ring-amber-500/30 hover:bg-parchment-100"
                        : "bg-surface/60 text-ink-400 ring-1 ring-black/5 hover:text-ink-700")
                  }
                >
                  P{m.order}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* RIGHT 7 COLS: AT-A-GLANCE 7-PILLAR BREAKDOWN FIRST + NEXT UP        */}
      {/* =================================================================== */}
      <div className="space-y-4 lg:col-span-7">
        {/* Compact 1-line Balance Nudge (only if needed — zero wordy boxes!) */}
        {(summary.counterbalanceAlerts.length > 0 ||
          summary.neglectedMetrics.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-gold-50 px-3.5 py-2.5 text-xs">
            <div className="flex min-w-0 flex-1 items-center gap-2 text-ink-800">
              <Scale size={14} className="flex-shrink-0 text-amber-600" />
              <span className="line-clamp-2">
                {summary.counterbalanceAlerts[0] ? (
                  <>
                    <strong className="font-semibold">
                      {summary.counterbalanceAlerts[0].ruleLabel}:
                    </strong>{" "}
                    {summary.counterbalanceAlerts[0].shortTip}
                  </>
                ) : (
                  <>
                    <strong className="font-semibold">
                      {summary.neglectedMetrics.length} untouched:
                    </strong>{" "}
                    {summary.neglectedMetrics
                      .map((m) => `P${m.order} ${m.shortLabel}`)
                      .join(", ")}
                  </>
                )}
              </span>
            </div>
            {summary.counterbalanceAlerts[0] && (
              <button
                type="button"
                onClick={() =>
                  togglePillar(summary.counterbalanceAlerts[0].targetPillar)
                }
                className="flex-shrink-0 font-semibold text-oxblood-700 hover:underline"
              >
                Open P
                {
                  SPIRITUAL_PILLARS[
                    summary.counterbalanceAlerts[0].targetPillar
                  ].order
                }{" "}
                →
              </button>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* CARD 1 (TOP): 7-PILLAR BREAKDOWN WITH INLINE BOOK PROOF CHIPS     */}
        {/* ================================================================= */}
        <div className="ml-card p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-sans text-sm font-bold text-ink-900">
                7 Pillars — Why Each Pillar Is at Its Level
              </h3>
              <p className="text-[11px] text-ink-500">
                Every pillar shows your read &amp; active books directly; click
                any row for sub-shelves &amp; your PC folder books.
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
                Collapse
              </button>
            )}
          </div>

          <div className="space-y-2">
            {summary.metrics.map((m) => {
              const isExpanded = selectedPillar === m.pillar;
              const engagedBooks = m.books.filter(
                (x) => x.reading.state !== "not_started",
              );
              const unreadBooks = m.books.filter(
                (x) => x.reading.state === "not_started",
              );

              const filteredSiteBooks =
                isExpanded && selectedSubcategory
                  ? m.books.filter((item) =>
                      item.resolved.subcategories.includes(selectedSubcategory),
                    )
                  : m.books;

              const filteredPcBooks =
                isExpanded && selectedSubcategory
                  ? m.pcOnlyBooks.filter(
                      (pb) => pb.subcategory === selectedSubcategory,
                    )
                  : m.pcOnlyBooks;

              const pillarGapFillers = OUTSIDE_SPIRITUAL_GAP_FILLERS.filter(
                (gf) =>
                  gf.pillar === m.pillar &&
                  (!selectedSubcategory ||
                    gf.subcategory === selectedSubcategory),
              );

              return (
                <div
                  key={m.pillar}
                  className={
                    "rounded-xl border transition-colors " +
                    (isExpanded
                      ? "border-amber-500/45 bg-parchment-50/80"
                      : "border-ink-500/10 bg-parchment-50/35 hover:bg-parchment-50/70")
                  }
                >
                  {/* Row Header + Bar + Inline Book Proof (ALWAYS VISIBLE!) */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => togglePillar(m.pillar)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        togglePillar(m.pillar);
                      }
                    }}
                    className="cursor-pointer px-3.5 py-2.5 focus:outline-none"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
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
                        <span className="font-semibold text-ink-900">
                          {m.shortLabel}
                        </span>
                      </div>

                      {/* Exact Status Counts Right on the Row! */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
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
                        {m.readingCount + m.pausedCount > 0 && (
                          <span className="rounded-full bg-oxblood-50 px-2 py-0.5 font-semibold text-oxblood-700">
                            {m.readingCount + m.pausedCount} reading
                          </span>
                        )}
                        {m.unreadSiteCount > 0 && (
                          <span className="text-ink-400">
                            {m.unreadSiteCount} unread
                          </span>
                        )}
                        {m.pcOnlyCount > 0 && (
                          <span
                            className="rounded-md bg-parchment-100 px-1.5 py-0.5 font-mono text-[10px] text-ink-500"
                            title={`${m.pcOnlyCount} more books in this pillar on your PC`}
                          >
                            +{m.pcOnlyCount} PC
                          </span>
                        )}
                        <ChevronDown
                          size={14}
                          className={
                            "ml-0.5 text-ink-400 transition-transform " +
                            (isExpanded ? "rotate-180 text-amber-500" : "")
                          }
                        />
                      </div>
                    </div>

                    {/* Score Bar */}
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-parchment-200/75">
                      <div
                        className={
                          "h-full rounded-full transition-all " +
                          (m.completedCount > 0
                            ? "bg-forest-600"
                            : m.reflectCount > 0
                              ? "bg-amber-500"
                              : "bg-oxblood-600")
                        }
                        style={{ width: `${m.score}%` }}
                      />
                    </div>

                    {/* INLINE PROOF STRIP (Why is this pillar at this level?) */}
                    {!isExpanded && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {engagedBooks.length > 0 ? (
                          <>
                            {engagedBooks.slice(0, 4).map(({ book, reading }) => (
                              <Link
                                key={book.id}
                                href={
                                  reading.state === "reflect"
                                    ? `/book/${book.id}?finish=1`
                                    : `/book/${book.id}/read`
                                }
                                onClick={(e) => e.stopPropagation()}
                                title={reading.detailLabel}
                                className={
                                  "inline-flex max-w-[210px] items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors " +
                                  (reading.state === "completed"
                                    ? "border-forest-600/25 bg-forest-50/70 text-forest-700 hover:bg-forest-100"
                                    : reading.state === "reflect"
                                      ? "border-amber-500/30 bg-gold-50/80 text-amber-800 hover:bg-amber-500/20 dark:text-amber-200"
                                      : "border-ink-500/15 bg-surface text-ink-700 hover:bg-parchment-100")
                                }
                              >
                                <span className="truncate">{book.title}</span>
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
                            {engagedBooks.length > 4 && (
                              <span className="text-[11px] text-ink-400">
                                +{engagedBooks.length - 4} more
                              </span>
                            )}
                          </>
                        ) : unreadBooks.length > 0 ? (
                          <p className="text-[11px] text-ink-500">
                            Not started yet ·{" "}
                            <span className="font-medium text-ink-700">
                              {unreadBooks
                                .slice(0, 2)
                                .map((u) => u.book.title)
                                .join(", ")}
                            </span>
                            {unreadBooks.length > 2
                              ? ` +${unreadBooks.length - 2} more on site`
                              : " ready on site"}
                          </p>
                        ) : m.pcOnlyBooks[0] ? (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
                            <span>
                              0 on site ·{" "}
                              <strong className="font-medium text-ink-700">
                                {m.pcOnlyCount} on your PC
                              </strong>{" "}
                              (e.g. <em>{m.pcOnlyBooks[0].title}</em>)
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUploadPcBook(m.pcOnlyBooks[0]);
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-oxblood-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-oxblood-700"
                            >
                              <FileUp size={10} />
                              Upload
                            </button>
                          </div>
                        ) : (
                          <p className="text-[11px] text-ink-400">
                            No books yet — see To Acquire tab
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ======================================================= */}
                  {/* EXPANDED PILLAR DRAWER: SUB-SHELVES + SITE / PC / BUY   */}
                  {/* ======================================================= */}
                  {isExpanded && (
                    <div className="space-y-3 border-t ml-hairline px-3.5 pb-3.5 pt-3">
                      {/* Sub-shelf Filter Chips */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedSubcategory(null)}
                          className={
                            "rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors " +
                            (selectedSubcategory === null
                              ? "bg-ink-900 text-surface"
                              : "bg-surface text-ink-600 ring-1 ring-black/10 hover:bg-parchment-100")
                          }
                        >
                          All ({m.libraryCount} site · {m.pcOnlyCount} PC)
                        </button>
                        {m.subcategories.map((sub) => {
                          const active = selectedSubcategory === sub.key;
                          const totalHere = sub.siteCount + sub.pcOnlyCount;
                          return (
                            <button
                              key={sub.key}
                              type="button"
                              onClick={() =>
                                setSelectedSubcategory(active ? null : sub.key)
                              }
                              className={
                                "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors " +
                                (active
                                  ? "bg-amber-500 font-semibold text-slate-950"
                                  : totalHere === 0
                                    ? "border border-dashed border-ink-400/40 text-ink-400"
                                    : "bg-surface text-ink-700 ring-1 ring-black/10 hover:bg-parchment-100")
                              }
                            >
                              {sub.code} · {sub.shortLabel}{" "}
                              <span className="opacity-70">
                                ({sub.siteCount}
                                {sub.pcOnlyCount > 0
                                  ? `+${sub.pcOnlyCount} PC`
                                  : ""}
                                )
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* 3-Source Switcher: On Site | On Your PC | To Acquire */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg bg-parchment-100 p-0.5">
                          <button
                            type="button"
                            onClick={() => setSourceTab("site")}
                            className={
                              "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all " +
                              (sourceTab === "site"
                                ? "bg-surface text-ink-900 shadow-2xs"
                                : "text-ink-500 hover:text-ink-800")
                            }
                          >
                            On Site ({filteredSiteBooks.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSourceTab("pc")}
                            className={
                              "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all " +
                              (sourceTab === "pc"
                                ? "bg-surface text-ink-900 shadow-2xs"
                                : "text-ink-500 hover:text-ink-800")
                            }
                          >
                            On Your PC ({filteredPcBooks.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSourceTab("gap")}
                            className={
                              "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all " +
                              (sourceTab === "gap"
                                ? "bg-surface text-ink-900 shadow-2xs"
                                : "text-ink-500 hover:text-ink-800")
                            }
                          >
                            To Acquire ({pillarGapFillers.length})
                          </button>
                        </div>

                        <Link
                          href={`/library/browse?pillar=${m.pillar}`}
                          className="text-[11px] font-semibold text-oxblood-700 hover:underline"
                        >
                          Open in All Books →
                        </Link>
                      </div>

                      {/* TAB A: ON SITE BOOKS (WITH EXACT STATUS BADGES!) */}
                      {sourceTab === "site" && (
                        <>
                          {filteredSiteBooks.length === 0 ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed ml-hairline bg-surface/60 p-3 text-xs text-ink-500">
                              <span>
                                0 books uploaded to site for this{" "}
                                {selectedSubcategory ? "sub-shelf" : "pillar"}{" "}
                                yet.
                              </span>
                              {filteredPcBooks.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setSourceTab("pc")}
                                  className="font-semibold text-oxblood-700 hover:underline"
                                >
                                  View {filteredPcBooks.length} on your PC →
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {filteredSiteBooks.map(
                                ({ book, resolved, reading }) => (
                                  <div
                                    key={book.id}
                                    className="flex items-center justify-between gap-2.5 rounded-xl border ml-hairline bg-surface p-2.5"
                                  >
                                    <Link
                                      href={`/book/${book.id}`}
                                      className="flex min-w-0 flex-1 items-center gap-2.5"
                                    >
                                      <div className="h-12 w-8 flex-shrink-0 overflow-hidden rounded-md bg-parchment-200">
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
                                        <p className="truncate text-[10.5px] text-ink-500">
                                          {book.authors?.[0] ?? ""}
                                          {reading.pagesRead > 0
                                            ? `${book.authors?.[0] ? " · " : ""}${reading.pagesRead}p`
                                            : ""}
                                          {resolved.isCrossover
                                            ? " · Crossover"
                                            : ""}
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
                                              ? `/book/${book.id}?finish=1`
                                              : undefined
                                          }
                                        />
                                      </div>
                                    </Link>

                                    <Link
                                      href={`/book/${book.id}/read`}
                                      title="Open Reader"
                                      className="flex-shrink-0 rounded-lg bg-parchment-100 p-2 text-ink-800 hover:bg-oxblood-600 hover:text-white"
                                    >
                                      <BookOpen size={13} />
                                    </Link>
                                  </div>
                                ),
                              )}
                            </div>
                          )}
                        </>
                      )}

                      {/* TAB B: ON YOUR PC SHELF (READY TO UPLOAD IN 1 CLICK!) */}
                      {sourceTab === "pc" && (
                        <>
                          {filteredPcBooks.length === 0 ? (
                            <p className="rounded-xl bg-surface/60 p-3 text-xs text-ink-500">
                              Every PC book in this{" "}
                              {selectedSubcategory ? "sub-shelf" : "pillar"} is
                              already uploaded to your cloud library!
                            </p>
                          ) : (
                            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                              {filteredPcBooks.map((pcBook) => {
                                const shortFolder = pcBook.folderLabel.replace(
                                  /^Spiritual & Christian Living\s*›?\s*/,
                                  "",
                                );
                                return (
                                  <div
                                    key={pcBook.id}
                                    className="flex items-center justify-between gap-3 rounded-xl border ml-hairline bg-surface px-3 py-2"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {pcBook.isCornerstone && (
                                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                            <Star
                                              size={9}
                                              className="fill-current"
                                            />
                                            Cornerstone
                                          </span>
                                        )}
                                        <p className="truncate text-xs font-semibold text-ink-900">
                                          {pcBook.title}
                                        </p>
                                      </div>
                                      <p className="truncate text-[10.5px] text-ink-500">
                                        {pcBook.authors.join(", ") || "Booklet"}
                                        {shortFolder
                                          ? ` · PC: ${shortFolder}`
                                          : " · PC: Spiritual root"}
                                      </p>
                                    </div>

                                    <div className="flex flex-shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => onUploadPcBook(pcBook)}
                                        className="inline-flex items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                                      >
                                        <FileUp size={11} />
                                        Upload
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onSchedulePcBook(pcBook)}
                                        className="rounded-lg border ml-hairline bg-parchment-50 px-2 py-1 text-[11px] font-medium text-ink-700 hover:bg-parchment-100"
                                      >
                                        Schedule
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}

                      {/* TAB C: TRUE OUTSIDE GAP-FILLERS (NOT OWNED ANYWHERE) */}
                      {sourceTab === "gap" && (
                        <div className="space-y-2">
                          {pillarGapFillers.map((gf) => {
                            const onList = wishlistTitleSet.has(
                              normSpiritualTitle(gf.title),
                            );
                            return (
                              <div
                                key={gf.id}
                                className="flex items-center justify-between gap-3 rounded-xl border ml-hairline bg-surface px-3 py-2.5"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="rounded bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                      {gf.gapTag}
                                    </span>
                                    <p className="truncate text-xs font-bold text-ink-900">
                                      {gf.title}
                                    </p>
                                  </div>
                                  <p className="mt-0.5 line-clamp-1 text-[11px] text-ink-500">
                                    {gf.authors.join(", ")} — {gf.whyNeeded}
                                  </p>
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
                                    className="inline-flex flex-shrink-0 items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700 disabled:opacity-50"
                                  >
                                    <Plus size={11} />
                                    Wishlist
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* ================================================================= */}
        {/* CARD 2: NEXT READS TO BALANCE YOU (SITE + PC SHELF + GAP-FILLERS) */}
        {/* ================================================================= */}
        <div className="ml-card p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-sans text-sm font-bold text-ink-900">
                Next Up to Balance You
              </h3>
              <p className="text-[11px] text-ink-500">
                Picks unread books from your site &amp; PC folder (skips books
                already read or at 95% Reflect)
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-parchment-100 p-0.5">
              <button
                type="button"
                onClick={() => setNextTab("recommended")}
                className={
                  "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all " +
                  (nextTab === "recommended"
                    ? "bg-surface text-ink-900 shadow-2xs"
                    : "text-ink-500 hover:text-ink-800")
                }
              >
                Owned · Site + PC ({summary.recommendedNext.length})
              </button>
              <button
                type="button"
                onClick={() => setNextTab("gap_fillers")}
                className={
                  "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all " +
                  (nextTab === "gap_fillers"
                    ? "bg-surface text-ink-900 shadow-2xs"
                    : "text-ink-500 hover:text-ink-800")
                }
              >
                To Acquire ({summary.recommendedGapFillers.length})
              </button>
            </div>
          </div>

          {nextTab === "recommended" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {summary.recommendedNext.map((item) => {
                if (item.kind === "site") {
                  const { book, reason, reading } = item;
                  return (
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
                          <span className="text-[10.5px] font-semibold text-amber-600 dark:text-amber-400">
                            {reason}
                          </span>
                          <Link
                            href={`/book/${book.id}`}
                            className="block truncate font-sans text-sm font-bold text-ink-900 hover:text-oxblood-700"
                          >
                            {book.title}
                          </Link>
                          <p className="truncate text-xs text-ink-500">
                            {book.authors?.join(", ")}
                            {reading.state === "reading"
                              ? ` · ${reading.percent}%`
                              : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 pt-1.5">
                          <Link
                            href={`/book/${book.id}/read`}
                            className="rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                          >
                            {reading.state === "reading" ? "Resume" : "Read"}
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
                  );
                }

                const { pcBook, reason } = item;
                return (
                  <div
                    key={pcBook.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/[0.04] p-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10.5px] font-semibold text-amber-600 dark:text-amber-400">
                          {reason}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded bg-parchment-200/80 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-ink-700">
                          <HardDrive size={10} />
                          On Your PC
                        </span>
                      </div>
                      <h4 className="mt-0.5 truncate font-sans text-sm font-bold text-ink-900">
                        {pcBook.title}
                      </h4>
                      <p className="truncate text-xs text-ink-500">
                        {pcBook.authors.join(", ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => onUploadPcBook(pcBook)}
                        className="inline-flex items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                      >
                        <FileUp size={11} />
                        Upload &amp; Read
                      </button>
                      <button
                        type="button"
                        onClick={() => onSchedulePcBook(pcBook)}
                        className="rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-700 hover:bg-parchment-100"
                      >
                        Schedule
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {summary.recommendedGapFillers.slice(0, 4).map((gf) => {
                const alreadyWishlisted = wishlistTitleSet.has(
                  normSpiritualTitle(gf.title),
                );
                const pMeta = SPIRITUAL_PILLARS[gf.pillar];
                return (
                  <div
                    key={gf.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border ml-hairline bg-parchment-50/60 p-3"
                  >
                    <div>
                      <span className="text-[10.5px] font-semibold text-amber-600 dark:text-amber-400">
                        P{pMeta.order} · {gf.gapTag}
                      </span>
                      <h4 className="truncate font-sans text-sm font-bold text-ink-900">
                        {gf.title}
                      </h4>
                      <p className="truncate text-[11px] text-ink-500">
                        {gf.authors.join(", ")}
                      </p>
                      <p className="mt-1 line-clamp-2 text-[11px] text-ink-600">
                        {gf.whyNeeded}
                      </p>
                    </div>
                    <div className="flex justify-end pt-1">
                      {alreadyWishlisted ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest-700">
                          <Check size={12} />
                          On Wishlist
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={wishlistBusyId === gf.id}
                          onClick={() => void onAddGapFillerToWishlist(gf)}
                          className="inline-flex items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700 disabled:opacity-50"
                        >
                          <Plus size={11} />
                          Wishlist
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
