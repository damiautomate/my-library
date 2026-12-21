"use client";

import { useEffect, useState } from "react";
import {
  Check,
  CheckSquare,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  X as XIcon,
} from "lucide-react";
import { Markdown } from "@/components/notes/Markdown";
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
  const [savedIdx, setSavedIdx] = useState<string | null>(null);
  const [passageContext, setPassageContext] = useState<string>(
    selectedPassage ?? "",
  );

  useEffect(() => {
    if (selectedPassage && selectedPassage.trim()) {
      setPassageContext(selectedPassage.trim());
    }
  }, [selectedPassage]);

  if (!open) return null;

  const chap = chapterForPageIndex(book.epub_chapter_map, currentPage);

  async function askQuestion(qText: string) {
    const q = qText.trim();
    if (!q || busy) return;
    setError(null);
    const nextTurns: ChatTurn[] = [...turns, { role: "user", content: q }];
    setTurns(nextTurns);
    setInput("");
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
          bookTitle: book.title,
          authors: book.authors,
          chapterTitle: chap.title ?? undefined,
          page: currentPage,
          selectedPassage: passageContext || undefined,
          question: q,
          history: turns,
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }
      setTurns([...nextTurns, { role: "assistant", content: data.answer }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Study Companion unavailable");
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
    <>
      <div
        className="fixed inset-0 z-40 bg-ink-900/35 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l ml-hairline bg-surface shadow-paper-lg">
        <header className="flex items-center justify-between border-b ml-hairline px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-oxblood-50 text-oxblood-600">
              <Sparkles size={16} />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight text-ink-900">
                Ask This Book
              </h2>
              <p className="text-xs text-ink-500">
                Page {currentPage}
                {chap.title ? ` · ${chap.title}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Study Companion"
            className="rounded-lg p-1.5 text-ink-500 hover:bg-parchment-100"
          >
            <XIcon size={16} />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {passageContext ? (
            <div className="rounded-sm border border-gold-500/40 bg-parchment-100/80 p-3">
              <div className="mb-1 flex items-center justify-between font-mono text-[0.58rem] uppercase tracking-[0.15em] text-ink-600">
                <span>Anchored Passage</span>
                <button
                  type="button"
                  onClick={() => setPassageContext("")}
                  className="text-oxblood-700 hover:underline"
                >
                  Clear
                </button>
              </div>
              <p className="line-clamp-4 font-serif text-xs italic text-ink-800">
                “{passageContext}”
              </p>
            </div>
          ) : (
            <p className="rounded-sm border ml-hairline bg-parchment-100/50 px-3 py-2 text-xs text-ink-600">
              Tip: Select any text on the page and tap <strong>✨ Ask Book</strong> to anchor your question to an exact passage.
            </p>
          )}

          {turns.length === 0 && (
            <div className="space-y-1.5">
              <p className="font-mono text-[0.6rem] uppercase tracking-[0.16em] text-ink-500">
                Quick Study Prompts
              </p>
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => void askQuestion(qp)}
                  className="block w-full rounded-sm border ml-hairline bg-parchment-50 px-3 py-2 text-left text-xs text-ink-800 transition-colors hover:border-oxblood-600/40 hover:bg-parchment-100"
                >
                  {qp}
                </button>
              ))}
            </div>
          )}

          {turns.map((t, idx) => (
            <div
              key={idx}
              className={
                t.role === "user"
                  ? "ml-8 rounded-sm bg-oxblood-50 px-3.5 py-2.5 text-sm text-ink-900"
                  : "mr-3 rounded-sm border ml-hairline bg-parchment-100/50 p-3.5 text-sm text-ink-900"
              }
            >
              {t.role === "assistant" ? (
                <>
                  <Markdown text={t.content} />
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t ml-hairline pt-2">
                    <button
                      type="button"
                      onClick={() => void saveTurnToNotebook(t.content, "insight", idx)}
                      className="inline-flex items-center gap-1 rounded-full border border-ink-500/25 bg-parchment-50 px-2.5 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.12em] text-ink-700 hover:bg-parchment-100"
                    >
                      {savedIdx === `${idx}-insight` ? (
                        <Check size={10} className="text-forest-600" />
                      ) : (
                        <Lightbulb size={10} className="text-oxblood-700" />
                      )}
                      Save Insight
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveTurnToNotebook(t.content, "action", idx)}
                      className="inline-flex items-center gap-1 rounded-full border border-forest-600/35 bg-forest-50 px-2.5 py-0.5 font-mono text-[0.58rem] uppercase tracking-[0.12em] text-forest-700 hover:bg-forest-400/15"
                    >
                      {savedIdx === `${idx}-action` ? (
                        <Check size={10} />
                      ) : (
                        <CheckSquare size={10} />
                      )}
                      Add to Action Board
                    </button>
                  </div>
                </>
              ) : (
                <p>{t.content}</p>
              )}
            </div>
          ))}

          {busy && (
            <div className="flex items-center gap-2 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
              <Loader2 size={13} className="animate-spin" />
              Studying passage…
            </div>
          )}

          {error && (
            <p className="rounded-sm border border-oxblood-600/30 bg-oxblood-50 px-3 py-2 text-xs text-oxblood-700">
              {error}
            </p>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askQuestion(input);
          }}
          className="border-t ml-hairline bg-surface p-3"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask anything about this chapter or passage…"
              className="flex-1 rounded-xl border ml-hairline bg-parchment-50 px-3.5 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send question"
              className="inline-flex items-center justify-center rounded-xl bg-oxblood-600 px-3.5 py-2 text-white hover:bg-oxblood-700 disabled:opacity-40"
            >
              <Send size={15} />
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
