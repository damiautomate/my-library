"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Calendar,
  Compass,
  HeartHandshake,
  Search,
  Sparkles,
  Stethoscope,
} from "lucide-react";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { listBooks } from "@/lib/books";
import { ROOMS, ROOM_KEYS } from "@/lib/taxonomy";
import type { Book } from "@/lib/types";

interface QuickDestination {
  label: string;
  subtitle: string;
  href: string;
  group: "Studio" | "Room" | "Book";
}

const STUDIO_ROUTES: QuickDestination[] = [
  {
    label: "Today's Desk",
    subtitle: "Resume active books, neural voice & daily rhythm",
    href: "/library",
    group: "Studio",
  },
  {
    label: "Book Prescriber & Library Keeper",
    subtitle: "Diagnose a life or business challenge & get a book Rx",
    href: "/library/prescriber",
    group: "Studio",
  },
  {
    label: "Plan, Timetable & 1–2 Day Sprints",
    subtitle: "Daily rhythm, weekend reading sprints & Life-Balance Radar",
    href: "/library/plan",
    group: "Studio",
  },
  {
    label: "Coach, Action Checklist & Recall",
    subtitle: "Zero-guilt check-ins, book tasks & spaced flashcards",
    href: "/library/coach",
    group: "Studio",
  },
  {
    label: "My Shelf",
    subtitle: "Currently reading, want to read, finished & paused",
    href: "/library/shelf",
    group: "Studio",
  },
  {
    label: "All Books Catalogue",
    subtitle: "Filter across rooms, life domains, stages & reading modes",
    href: "/library/browse",
    group: "Studio",
  },
];

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [queryText, setQueryText] = useState("");
  const [books, setBooks] = useState<Book[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setQueryText("");
    setActiveIdx(0);
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 20);
    // Uses user-scoped memory cache so reopening stays fresh across uploads & account switches
    listBooks({ status: "published" })
      .then((list) => {
        if (!cancelled) setBooks(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      clearTimeout(focusTimer);
    };
  }, [open]);

  const results = useMemo<QuickDestination[]>(() => {
    const q = queryText.trim().toLowerCase();
    const rooms: QuickDestination[] = ROOM_KEYS.map((key) => ({
      label: ROOMS[key].label,
      subtitle: ROOMS[key].desc,
      href: `/library/room/${key}`,
      group: "Room",
    }));

    const bookHits: QuickDestination[] = books
      .filter((b) => {
        if (!q) return false;
        const hay = [
          b.title,
          ...(b.authors ?? []),
          b.course_tag ?? "",
          ...(b.outcomes ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 10)
      .map((b) => ({
        label: b.title,
        subtitle: (b.authors ?? []).join(", ") || "Open book",
        href: `/book/${b.id}`,
        group: "Book",
      }));

    if (!q) {
      return [...STUDIO_ROUTES, ...rooms.slice(0, 5)];
    }

    const studioHits = STUDIO_ROUTES.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q),
    );
    const roomHits = rooms.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q),
    );

    return [...bookHits, ...studioHits, ...roomHits].slice(0, 14);
  }, [queryText, books]);

  function navigateTo(dest: QuickDestination) {
    onClose();
    router.push(dest.href);
  }

  return (
    <StudioDialog
      open={open}
      onClose={onClose}
      title="Quick Find"
      subtitle="Jump to any book, life room, or Studio workspace (⌘K)"
    >
      <div className="space-y-3">
        <div className="relative">
          <Search
            size={15}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400"
          />
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && results[activeIdx]) {
                e.preventDefault();
                navigateTo(results[activeIdx]);
              }
            }}
            placeholder="Search books, authors, rooms, 'sprint', 'prescriber'…"
            className="ml-input !pl-9 !py-2.5"
          />
        </div>

        <ul className="max-h-80 space-y-1 overflow-y-auto">
          {results.length === 0 ? (
            <li className="py-6 text-center text-xs text-ink-500">
              No matching books or workspaces found.
            </li>
          ) : (
            results.map((item, idx) => (
              <li key={`${item.group}-${item.href}`}>
                <button
                  type="button"
                  onClick={() => navigateTo(item)}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={
                    "flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors " +
                    (idx === activeIdx
                      ? "bg-oxblood-50 text-ink-900"
                      : "text-ink-800 hover:bg-parchment-100/70")
                  }
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-parchment-100 text-oxblood-600">
                      {item.group === "Book" ? (
                        <BookOpen size={15} />
                      ) : item.group === "Room" ? (
                        <Compass size={15} />
                      ) : item.href.includes("prescriber") ? (
                        <Stethoscope size={15} />
                      ) : item.href.includes("plan") ? (
                        <Calendar size={15} />
                      ) : item.href.includes("coach") ? (
                        <HeartHandshake size={15} />
                      ) : (
                        <Sparkles size={15} />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {item.label}
                      </p>
                      <p className="truncate text-xs text-ink-500">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="flex-shrink-0 rounded-full bg-parchment-100 px-2 py-0.5 text-[10.5px] font-medium text-ink-500">
                    {item.group}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </StudioDialog>
  );
}
