"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  CheckSquare,
  Lightbulb,
  Sparkles,
  X as XIcon,
} from "lucide-react";
import {
  AiChatMessage,
  AiErrorBanner,
  AiThinkingRow,
} from "@/components/ui/AiChatMessage";
import { chapterForPageIndex, createNote, emptyAnchor } from "@/lib/notes";
import type { Book } from "@/lib/types";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

const QUICK_PROMPTS = [
  "Explain this passage clearly with a real-life example",
  "Give me 3 concrete actions I can apply today from this",
  "What underlying mental model or principle is the author teaching?",
  "Connect this truth to Scripture and timeless wisdom",
];

export function AskBookDrawer({
  open,
  onClose,
  book,
  userId,
  currentPage,
  selectedPassage,
  idTokenGetter,
}: {
  open: boolean;
  onClose: () => void;
  book: Book;
  userId: string;
  currentPage: number;
  selectedPassage?: string | null;
  idTokenGetter: () => Promise<string | null>;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [savedIdx, setSavedIdx] = useState<string | null>(null);
  const [passageContext, setPassageContext] = useState<string>(
    selectedPassage ?? "",
  );
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedPassage && selectedPassage.trim()) {
      setPassageContext(selectedPassage.trim());
    }
  }, [selectedPassage]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, busy]);

  if (!open) return null;

  const chap = chapterForPageIndex(book.epub_chapter_map, currentPage);

  async function askQuestion(qText: string, isRetry = false) {
    const q = qText.trim();
    if (!q || busy) return;
    setError(null);
    setLastPrompt(q);

    const baseTurns = isRetry ? turns.slice(0, -1) : turns;
    const nextTurns: ChatTurn[] = [...baseTurns, { role: "user", content: q }];
    setTurns(nextTurns);
    if (!isRetry) setInput("");
    setBusy(true);

    try {
      const token = await idTokenGetter();
      const res = await fetch("/api/study-companion", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          bookId: book.id,
          bookTitle: book.title,
          authors: book.authors,
          chapterTitle: chap.title ?? undefined,
          page: currentPage,
          selectedPassage: passageContext || undefined,
          question: q,
          history: baseTurns,
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }
      setTurns([...nextTurns, { role: "assistant", content: data.answer }]);
      setLastPrompt(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network interrupted — tap Retry to try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveTurnToNotebook(
    content: string,
    kind: "insight" | "action",
    idx: number,
  ) {
    try {
      await createNote(userId, book.id, {
        type: kind,
        quote: passageContext.slice(0, 600),
        body: content,
        done: kind === "action" ? false : null,
        life_domain: book.life_domains?.[0] ?? null,
        anchor: {
          ...emptyAnchor("pdf"),
          chapter_index: chap.index,
          chapter_title: chap.title,
          page: currentPage,
        },
      });
      setSavedIdx(`${idx}-${kind}`);
      setTimeout(() => setSavedIdx(null), 2000);
    } catch {}
  }

  return (
    <aside
      aria-label="Ask This Book AI Companion"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l ml-hairline bg-surface shadow-[0_0_40px_rgba(15,23,42,0.18)]"
    >
      <header className="flex items-center justify-between border-b ml-hairline px-5 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-oxblood-50 text-oxblood-600">
            <Sparkles size={15} />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold leading-tight text-ink-900">
              Ask This Book
            </h2>
            <p className="truncate text-xs text-ink-500">
              Page {currentPage}
              {chap.title ? ` · ${chap.title}` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setTurns([]);
                setError(null);
              }}
              className="rounded-lg px-2 py-1 text-xs font-medium text-ink-500 hover:bg-parchment-100 hover:text-ink-900"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Study Companion"
            className="rounded-lg p-1.5 text-ink-500 hover:bg-parchment-100 hover:text-ink-900"
          >
            <XIcon size={16} />
          </button>
        </div>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {passageContext ? (
          <div className="rounded-2xl border border-gold-500/35 bg-parchment-50 px-3.5 py-3">
            <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-ink-500">
              <span>Anchored Passage · p.{currentPage}</span>
              <button
                type="button"
                onClick={() => setPassageContext("")}
                className="text-oxblood-700 hover:underline"
              >
                Clear
              </button>
            </div>
            <p className="line-clamp-4 font-serif text-xs italic leading-relaxed text-ink-800">
              “{passageContext}”
            </p>
          </div>
        ) : (
          turns.length === 0 && (
            <div className="space-y-3 pt-2">
              <p className="text-sm font-semibold text-ink-900">
                Study alongside <span className="text-oxblood-700">{book.title}</span>
              </p>
              <p className="text-xs leading-relaxed text-ink-500">
                Ask any question about this chapter, or highlight text on the page
                and tap <strong>Ask</strong> to anchor a specific quote.
              </p>
              <div className="space-y-1.5 pt-1">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => void askQuestion(qp)}
                    className="block w-full rounded-2xl border ml-hairline bg-parchment-50 px-3.5 py-2.5 text-left text-xs font-medium text-ink-800 transition-colors hover:border-oxblood-600/35 hover:bg-parchment-100"
                  >
                    {qp}
                  </button>
                ))}
              </div>
            </div>
          )
        )}

        {turns.map((t, idx) => (
          <AiChatMessage
            key={idx}
            role={t.role}
            content={t.content}
            assistantName="Book Companion"
            assistantIcon={<Sparkles size={13} />}
            actions={
              t.role === "assistant" ? (
                <>
                  <button
                    type="button"
                    onClick={() => void saveTurnToNotebook(t.content, "insight", idx)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-500 hover:bg-parchment-100 hover:text-ink-900"
                  >
                    {savedIdx === `${idx}-insight` ? (
                      <Check size={11} className="text-forest-600" />
                    ) : (
                      <Lightbulb size={11} />
                    )}
                    {savedIdx === `${idx}-insight` ? "Saved" : "Save Insight"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveTurnToNotebook(t.content, "action", idx)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-500 hover:bg-forest-50 hover:text-forest-700"
                  >
                    {savedIdx === `${idx}-action` ? (
                      <Check size={11} className="text-forest-600" />
                    ) : (
                      <CheckSquare size={11} />
                    )}
                    {savedIdx === `${idx}-action` ? "Added" : "Add Action"}
                  </button>
                </>
              ) : undefined
            }
          />
        ))}

        {busy && (
          <AiThinkingRow
            icon={<Sparkles size={13} className="animate-pulse" />}
            label="Studying passage…"
          />
        )}

        {error && (
          <AiErrorBanner
            message={error}
            onRetry={lastPrompt ? () => void askQuestion(lastPrompt, true) : undefined}
          />
        )}

        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void askQuestion(input);
        }}
        className="border-t ml-hairline bg-surface p-3"
      >
        <div className="flex items-end gap-2 rounded-3xl border ml-hairline bg-parchment-50 px-3.5 py-2 focus-within:border-oxblood-600/50">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void askQuestion(input);
              }
            }}
            placeholder="Message Book Companion…"
            className="max-h-28 flex-1 resize-none bg-transparent py-1 text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send question"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-oxblood-600 text-white transition-colors hover:bg-oxblood-700 disabled:opacity-35"
          >
            <ArrowUp size={15} />
          </button>
        </div>
      </form>
    </aside>
  );
}
