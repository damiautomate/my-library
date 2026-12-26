"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { watchUserProgress } from "@/lib/progress";
import type { Book, ReadingProgressDoc } from "@/lib/types";
import { BookCard } from "./BookCard";

interface BookGridProps {
  books: Book[];
  emptyMessage?: string;
}

export function BookGrid({
  books,
  emptyMessage = "No books here yet.",
}: BookGridProps) {
  const { firebaseUser } = useAuth();
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);

  useEffect(() => {
    if (!firebaseUser) return;
    return watchUserProgress(firebaseUser.uid, setProgressDocs);
  }, [firebaseUser]);

  const progressMap = useMemo(
    () => new Map(progressDocs.map((p) => [p.book_id, p])),
    [progressDocs],
  );

  if (books.length === 0) {
    return (
      <div className="ml-card mx-auto max-w-md px-6 py-10 text-center">
        <p className="font-sans text-sm font-semibold text-ink-800">
          {emptyMessage}
        </p>
        <p className="mt-1 text-xs text-ink-500">
          Try clearing a filter or adding a new book to your shelf.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {books.map((b, i) => (
        <BookCard
          key={b.id}
          book={b}
          progress={progressMap.get(b.id)}
          priority={i < 6}
        />
      ))}
    </div>
  );
}
