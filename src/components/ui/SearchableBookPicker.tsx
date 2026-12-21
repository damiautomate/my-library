"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X as XIcon } from "lucide-react";
import { BookCover } from "@/components/library/BookCover";
import type { Book } from "@/lib/types";

/**
 * Clean searchable book selector for Sprints, Timetable blocks, and Actions.
 * Searches instantaneously by title or author and renders mini cover previews.
 */
export function SearchableBookPicker({
  books,
  value,
  onChange,
  placeholder = "Search and choose a book…",
  emptyLabel = "None selected",
  excludeBookId,
}: {
  books: Book[];
  value: string;
  onChange: (bookId: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  excludeBookId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === value) ?? null,
    [books, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return books
      .filter((b) => b.id !== excludeBookId)
      .filter((b) => {
        if (!q) return true;
        const inTitle = b.title.toLowerCase().includes(q);
        const inAuthor = (b.authors ?? []).some((a) =>
          a.toLowerCase().includes(q),
        );
        return inTitle || inAuthor;
      })
      .slice(0, 40);
  }, [books, excludeBookId, query]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  return (
    <div ref={wrapRef} className="relative mt-1">
      <div
        onClick={() => {
          setOpen((v) => !v);
          setTimeout(() => inputRef.current?.focus(), 20);
        }}
        className="ml-input flex cursor-pointer items-center justify-between gap-2 !py-2"
      >
        {selectedBook ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="h-6 w-4 shrink-0 overflow-hidden rounded bg-parchment-200">
              <BookCover
                url={selectedBook.cover_url}
                alt={selectedBook.title}
                title={selectedBook.title}
                authors={selectedBook.authors}
                room={selectedBook.rooms?.[0]}
              />
            </div>
            <span className="truncate text-sm font-medium text-ink-900">
              {selectedBook.title}
            </span>
            {selectedBook.page_count ? (
              <span className="shrink-0 text-[11px] text-ink-400">
                ({selectedBook.page_count} pp.)
              </span>
            ) : null}
          </div>
        ) : (
          <span className="truncate text-sm text-ink-400">{placeholder}</span>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {selectedBook && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
                setQuery("");
              }}
              aria-label="Clear selected book"
              className="rounded p-0.5 text-ink-400 hover:bg-parchment-100 hover:text-ink-900"
            >
              <XIcon size={13} />
            </button>
          )}
          <ChevronDown
            size={14}
            className={`text-ink-400 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border ml-hairline bg-surface shadow-paper-lg">
          <div className="flex items-center gap-2 border-b ml-hairline bg-parchment-50 px-3 py-2">
            <Search size={13} className="shrink-0 text-ink-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type book title or author…"
              className="w-full bg-transparent text-xs text-ink-900 placeholder:text-ink-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-ink-400 hover:text-ink-800"
              >
                <XIcon size={12} />
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                  setQuery("");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-ink-500 hover:bg-parchment-100"
              >
                {emptyLabel}
              </button>
            )}
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-ink-400">
                No matching books found.
              </p>
            ) : (
              filtered.map((b) => {
                const isSel = b.id === value;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      onChange(b.id);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors " +
                      (isSel
                        ? "bg-oxblood-50 text-oxblood-700"
                        : "hover:bg-parchment-100")
                    }
                  >
                    <div className="h-8 w-5 shrink-0 overflow-hidden rounded bg-parchment-200">
                      <BookCover
                        url={b.cover_url}
                        alt={b.title}
                        title={b.title}
                        authors={b.authors}
                        room={b.rooms?.[0]}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-ink-900">
                        {b.title}
                      </p>
                      <p className="truncate text-[11px] text-ink-500">
                        {b.authors?.length ? b.authors.join(", ") : "Library book"}
                        {b.page_count ? ` · ${b.page_count} pp.` : ""}
                      </p>
                    </div>
                    {isSel && <Check size={13} className="shrink-0 text-oxblood-600" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
