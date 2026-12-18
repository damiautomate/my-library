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
    label: "The Book Prescriber & Library Keeper",
    subtitle: "Diagnose a life or business challenge & get a reading Rx",
    href: "/library/prescriber",
    group: "Studio",
  },
  {
    label: "Reading Plan, Timetable & Intense Sprints",
    subtitle: "Daily rhythm, 1–2 day reading projects & Life-Balance Radar",
    href: "/library/plan",
    group: "Studio",
  },
  {
    label: "Accountability Coach, Action Board & Recall",
    subtitle: "Check in, execute book actions & review spaced insights",
    href: "/library/coach",
    group: "Studio",
  },
  {
    label: "My Shelf",
    subtitle: "Currently reading, want to read, finished & paused books",
    href: "/library/shelf",
    group: "Studio",
  },
  {
    label: "Reader's Passport",
    subtitle: "Reading streak, pages read, hours & room breakdowns",
    href: "/library/passport",
    group: "Studio",
  },
  {
    label: "Browse All Books",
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
  const [loaded, setLoaded] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQueryText("");
    setActiveIdx(0);
    setTimeout(() => inputRef.current?.focus(), 20);
    if (!loaded) {
      listBooks({ status: "published" })
        .then((list) => {
          setBooks(list);
          setLoaded(true);
        })
        .catch(() => {});
    }
  }, [open, loaded]);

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
        r.label.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q),
    );
    const roomHits = rooms.filter(
      (r) =>
        r.label.toLowerCase().includes(q) || r.subtitle.toLowerCase().includes(q),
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
      title="Quick Jump"
      subtitle="Search books, 11 Rooms, or Studio tools (Ctrl+K)"
    >
      <div className="space-y-3">
        <div className="relative">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500"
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
            placeholder="Type a book title, author, room, 'sprint', 'prescriber'…"
            className="w-full rounded-sm border border-ink-500/30 bg-parchment-50 py-2.5 pl-9 pr-3 text-sm text-ink-900 focus:border-oxblood-700 focus:outline-none"
          />
        </div>

        <ul className="max-h-80 divide-y divide-ink-500/10 overflow-y-auto rounded-sm border ml-hairline">
          {results.length === 0 ? (
            <li className="p-4 text-center text-xs text-ink-500">
              No matching books or rooms found.
            </li>
          ) : (
            results.map((item, idx) => (
              <li key={`${item.group}-${item.href}`}>
                <button
                  type="button"
                  onClick={() => navigateTo(item)}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={
                    "flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors " +
                    (idx === activeIdx
                      ? "bg-parchment-200 text-ink-900"
                      : "bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                  }
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="text-oxblood-700">
                      {item.group === "Book" ? (
                        <BookOpen size={14} />
                      ) : item.group === "Room" ? (
                        <Compass size={14} />
                      ) : item.href.includes("prescriber") ? (
                        <Stethoscope size={14} />
                      ) : item.href.includes("plan") ? (
                        <Calendar size={14} />
                      ) : item.href.includes("coach") ? (
                        <HeartHandshake size={14} />
                      ) : (
                        <Sparkles size={14} />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.label}</p>
                      <p className="truncate text-xs text-ink-500">{item.subtitle}</p>
                    </div>
                  </div>
                  <span className="flex-shrink-0 font-mono text-[0.58rem] uppercase tracking-[0.14em] text-ink-500">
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
