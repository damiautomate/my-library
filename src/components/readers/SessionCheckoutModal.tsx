"use client";

import { useState } from "react";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { CheckCircle2, Sparkles } from "lucide-react";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { Button } from "@/components/ui/Button";
import { db } from "@/lib/firebase/client";
import { chapterForPageIndex, createNote, emptyAnchor } from "@/lib/notes";
import { localYmd } from "@/lib/passport";
import { saveProgress } from "@/lib/progress";
import type { Book } from "@/lib/types";

export function SessionCheckoutModal({
  open,
  onClose,
  book,
  userId,
  startPage,
  currentPage,
  elapsedMinutes,
  onCompleted,
}: {
  open: boolean;
  onClose: () => void;
  book: Book;
  userId: string;
  startPage: number;
  currentPage: number;
  elapsedMinutes: number;
  onCompleted?: () => void;
}) {
  const [takeaway, setTakeaway] = useState("");
  const [actionItem, setActionItem] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pagesCovered = Math.max(1, Math.abs(currentPage - startPage) + 1);
  // Firestore rules enforce minutes_read <= 1440 (24h cap)
  const mins = Math.max(1, Math.min(1440, Math.round(elapsedMinutes || 15)));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const chap = chapterForPageIndex(book.epub_chapter_map, currentPage);

    try {
      // 1. Log accountability session proof
      await addDoc(collection(db, "accountability_logs"), {
        user_id: userId,
        kind: "session_checkout",
        date_ymd: localYmd(new Date()),
        book_id: book.id,
        book_title: book.title,
        minutes_read: mins,
        pages_read: pagesCovered,
        page_start: Math.min(startPage, currentPage),
        page_end: Math.max(startPage, currentPage),
        takeaway: takeaway.trim(),
        action_item: actionItem.trim(),
        created_at: serverTimestamp(),
      });

      // 2. Credit reading time to Passport / Progress
      await saveProgress(userId, book.id, {
        current_page: currentPage,
        minutes_delta: mins,
      });

      // 3. Save Takeaway as a Reflection Note in the book's Notebook
      if (takeaway.trim()) {
        await createNote(userId, book.id, {
          type: "reflection",
          body: takeaway.trim(),
          starred: true,
          anchor: {
            ...emptyAnchor("pdf"),
            chapter_index: chap.index,
            chapter_title: chap.title,
            page: currentPage,
          },
        });
      }

      // 4. Save Action Item directly to the central Action & Exercise Implementation Board
      if (actionItem.trim()) {
        await createNote(userId, book.id, {
          type: "action",
          body: actionItem.trim(),
          done: false,
          life_domain: book.life_domains?.[0] ?? null,
          anchor: {
            ...emptyAnchor("pdf"),
            chapter_index: chap.index,
            chapter_title: chap.title,
            page: currentPage,
          },
        });
      }

      setTakeaway("");
      setActionItem("");
      onCompleted?.();
      onClose();
    } catch (err) {
      console.error("[checkout] failed to save session check-out", err);
      setError(
        err instanceof Error
          ? err.message
          : "Couldn't log your check-out right now. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <StudioDialog
      open={open}
      onClose={onClose}
      title="30-Second Session Check-Out"
      subtitle={`${book.title} · ~${mins} min · ${pagesCovered} page${pagesCovered === 1 ? "" : "s"}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-sm border border-forest-600/30 bg-forest-50 px-3.5 py-2.5 text-xs text-forest-700">
          <p className="flex items-center gap-1.5 font-medium">
            <Sparkles size={13} />
            Active consolidation locks in what you read and updates your Accountability Coach.
          </p>
        </div>

        <div>
          <label className="block font-mono text-[0.65rem] uppercase tracking-[0.16em] text-ink-700">
            1. What one insight or sentence stayed with you?
          </label>
          <textarea
            required
            rows={3}
            value={takeaway}
            onChange={(e) => setTakeaway(e.target.value)}
            placeholder="Write in your own words — saved to your Notebook & Daily Recall…"
            className="mt-1.5 w-full rounded-sm border border-ink-500/30 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
          />
        </div>

        <div>
          <label className="block font-mono text-[0.65rem] uppercase tracking-[0.16em] text-ink-700">
            2. One concrete action to execute? (Optional → goes to Action Board)
          </label>
          <input
            type="text"
            value={actionItem}
            onChange={(e) => setActionItem(e.target.value)}
            placeholder="e.g. Rewrite my core offer headline before 5pm tomorrow…"
            className="mt-1.5 w-full rounded-sm border border-ink-500/30 bg-parchment-50 px-3 py-2 text-sm text-ink-900"
          />
        </div>

        {error && (
          <div className="rounded-sm border border-oxblood-600/40 bg-oxblood-50 px-3 py-2 text-xs text-oxblood-700">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Keep reading
          </Button>
          <Button type="submit" variant="primary" disabled={saving || !takeaway.trim()}>
            <CheckCircle2 size={14} />
            {saving ? "Logging session…" : "Complete Session"}
          </Button>
        </div>
      </form>
    </StudioDialog>
  );
}
