"use client";

import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import type { Book, ReadingProgressDoc } from "@/lib/types";
import { SPIRITUAL_PILLARS, roomLabel } from "@/lib/taxonomy";
import {
  classifyBookReadingState,
  resolveBookSpiritualClassification,
} from "@/lib/spiritual-framework";
import { BookCover } from "./BookCover";

interface BookCardProps {
  book: Book;
  progress?: ReadingProgressDoc;
  priority?: boolean;
}

export function BookCard({ book, progress, priority = false }: BookCardProps) {
  const room = book.rooms?.[0];
  const sp =
    (book.rooms ?? []).includes("chapel") ||
    (book.spiritual_pillars?.length ?? 0) > 0
      ? resolveBookSpiritualClassification(book)
      : null;
  const primaryPillar = sp?.pillars?.[0];
  const reading = progress ? classifyBookReadingState(book, progress) : null;

  return (
    <Link
      href={`/book/${book.id}`}
      className="group flex flex-col gap-2.5 rounded-xl p-1.5 transition-colors hover:bg-parchment-100/50"
    >
      {/* Tactile Floating Physical Book Cover */}
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-parchment-100 shadow-book-cover ring-1 ring-black/[0.07] transition-all duration-200 group-hover:-translate-y-1 group-hover:shadow-paper-lg">
        <BookCover
          url={book.cover_url}
          alt={book.title}
          title={book.title}
          authors={book.authors}
          room={room}
          priority={priority}
          imgClassName="transition-transform duration-300 group-hover:scale-[1.015]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/12 via-white/15 to-transparent"
        />

        {book.status === "draft" && (
          <div className="absolute right-2 top-2 rounded-md bg-slate-900/80 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
            Draft
          </div>
        )}

        {/* Reading Status Pill on Cover (only when started / read / completed!) */}
        {reading && reading.state !== "not_started" && (
          <div
            className={
              "absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold shadow-sm backdrop-blur-md " +
              (reading.state === "completed"
                ? "bg-emerald-600/95 text-white"
                : reading.state === "reflect"
                  ? "bg-amber-500/95 text-slate-950"
                  : reading.state === "reading"
                    ? "bg-slate-900/85 text-white"
                    : "bg-slate-800/80 text-slate-200")
            }
          >
            {reading.state === "completed" && <Check size={10} />}
            {reading.state === "reflect" && <Sparkles size={10} />}
            {reading.state === "completed"
              ? "Completed"
              : reading.state === "reflect"
                ? "95% · Reflect"
                : reading.percent > 0
                  ? `Reading · ${reading.percent}%`
                  : "Reading"}
          </div>
        )}

        {/* Subtle Bottom Progress Strip */}
        {reading && reading.percent > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/25">
            <div
              className={
                "h-full " +
                (reading.state === "completed"
                  ? "bg-emerald-400"
                  : reading.state === "reflect"
                    ? "bg-amber-400"
                    : "bg-blue-400")
              }
              style={{ width: `${reading.percent}%` }}
            />
          </div>
        )}
      </div>

      {/* Clean Metadata Below Cover */}
      <div className="flex flex-col gap-0.5 px-0.5">
        <h3 className="line-clamp-2 font-sans text-[13.5px] font-semibold leading-snug text-ink-900 transition-colors group-hover:text-oxblood-700">
          {book.title}
        </h3>
        {book.authors && book.authors.length > 0 && (
          <p className="line-clamp-1 text-xs text-ink-500">
            {book.authors.join(", ")}
          </p>
        )}
        {room && (
          <p className="mt-0.5 truncate text-[11px] font-medium text-ink-400">
            {roomLabel(room).replace(/^The /, "")}
            {primaryPillar
              ? ` · P${SPIRITUAL_PILLARS[primaryPillar].order} ${SPIRITUAL_PILLARS[primaryPillar].shortLabel}`
              : ""}
          </p>
        )}
      </div>
    </Link>
  );
}
