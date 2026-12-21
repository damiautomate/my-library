"use client";

import { useEffect, useMemo, useState } from "react";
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
import type { Book } from "@/lib/types";

export default function BrowsePage() {
  return (
    <AuthGuard>
      <Header />
      <BrowseContent />
    </AuthGuard>
  );
}

function BrowseContent() {
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [q, setQ] = useState("");

  useEffect(() => {
    listBooks({ status: "published" })
      .then(setBooks)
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
            Search and filter across rooms, life domains, stages, and reading modes.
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
