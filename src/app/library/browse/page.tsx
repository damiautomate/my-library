"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookGrid } from "@/components/library/BookGrid";
import {
  EMPTY_FILTERS,
  FilterSidebar,
  applyFilters,
  type Filters,
} from "@/components/library/FilterSidebar";
import { SearchBar, matchesQuery } from "@/components/library/SearchBar";
import { listBooks } from "@/lib/books";
import {
  ROOMS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_SUBCATEGORIES,
  type Room,
  type SpiritualPillar,
  type SpiritualSubcategory,
} from "@/lib/taxonomy";
import type { Book } from "@/lib/types";

export default function BrowsePage() {
  return (
    <AuthGuard>
      <Header />
      <Suspense
        fallback={
          <main className="mx-auto max-w-6xl px-6 py-12 text-sm text-ink-500">
            Fetching the catalogue…
          </main>
        }
      >
        <BrowseContent />
      </Suspense>
    </AuthGuard>
  );
}

function BrowseContent() {
  const searchParams = useSearchParams();
  const urlRoom = searchParams.get("room");
  const urlPillar = searchParams.get("pillar");
  const urlSub = searchParams.get("sub");

  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<Filters>(() => {
    const initial: Filters = { ...EMPTY_FILTERS };
    if (urlRoom && urlRoom in ROOMS) {
      initial.rooms = [urlRoom as Room];
    }
    if (urlPillar && urlPillar in SPIRITUAL_PILLARS) {
      initial.spiritualPillars = [urlPillar as SpiritualPillar];
    }
    if (urlSub && urlSub in SPIRITUAL_SUBCATEGORIES) {
      const subKey = urlSub as SpiritualSubcategory;
      initial.spiritualSubcategories = [subKey];
      const parentPillar = SPIRITUAL_SUBCATEGORIES[subKey].pillar;
      if (!initial.spiritualPillars.includes(parentPillar)) {
        initial.spiritualPillars = [...initial.spiritualPillars, parentPillar];
      }
    }
    return initial;
  });
  const [q, setQ] = useState("");

  useEffect(() => {
    listBooks({ status: "published" })
      .then(setBooks)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(
    () => applyFilters(books, filters).filter((b) => matchesQuery(b, q)),
    [books, filters, q],
  );

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6 lg:pt-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-sans text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            All Books
          </h1>
          <p className="mt-0.5 text-sm text-ink-500">
            Search and filter across rooms, spiritual pillars, life domains,
            stages, and reading modes.
          </p>
        </div>
        <div className="rounded-full bg-parchment-100 px-3 py-1 text-xs font-semibold text-ink-600">
          {filtered.length} of {books.length}
        </div>
      </header>

      <div className="flex flex-col gap-10 lg:flex-row">
        <FilterSidebar filters={filters} onChange={setFilters} />

        <div className="min-w-0 flex-1">
          <div className="mb-6 max-w-md">
            <SearchBar value={q} onChange={setQ} />
          </div>

          {loading ? (
            <p className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-ink-500">
              Fetching the catalogue…
            </p>
          ) : (
            <BookGrid
              books={filtered}
              emptyMessage={
                books.length === 0
                  ? "The shelves are empty. The first book is on its way."
                  : "No books match these filters yet."
              }
            />
          )}
        </div>
      </div>
    </main>
  );
}
