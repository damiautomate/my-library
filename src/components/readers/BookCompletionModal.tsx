"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  BookOpen,
  Check,
  Copy,
  FileText,
  Highlighter,
  Plus,
  Search,
  Star,
  X,
} from "lucide-react";
import { createNote, emptyAnchor, normalizeHighlightHex, watchBookNotes } from "@/lib/notes";
import { saveCompletionReflectionDraft, submitCompletionReflection } from "@/lib/progress";
import type {
  Book,
  CompletionReflection,
  Note,
  ReadingProgressDoc,
} from "@/lib/types";

const MIN_LESSONS_CHARS = 40;

interface BookCompletionModalProps {
  open: boolean;
  onClose: () => void;
  book: Book;
  userId: string;
  progress: ReadingProgressDoc | null;
  onDraftSaved?: (reflection: CompletionReflection) => void;
  onCompleted?: (reflection: CompletionReflection) => void;
}

function localDraftKey(userId: string, bookId: string): string {
  return `ml.reflectionDraft.${userId}.${bookId}`;
}

function readLocalDraft(userId: string, bookId: string): CompletionReflection | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(localDraftKey(userId, bookId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CompletionReflection;
    if (
      parsed &&
      (parsed.core_thesis?.trim() ||
        parsed.lessons_learned?.trim() ||
        parsed.action_commitments?.trim())
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

function writeLocalDraft(userId: string, bookId: string, refl: CompletionReflection): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(localDraftKey(userId, bookId), JSON.stringify(refl));
  } catch {}
}

function clearLocalDraft(userId: string, bookId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(localDraftKey(userId, bookId));
  } catch {}
}

function hasAnyReflectionText(r?: CompletionReflection | null): boolean {
  if (!r) return false;
  return Boolean(
    r.core_thesis?.trim() ||
      r.lessons_learned?.trim() ||
      r.action_commitments?.trim(),
  );
}

export function BookCompletionModal({
  open,
  onClose,
  book,
  userId,
  progress,
  onDraftSaved,
  onCompleted,
}: BookCompletionModalProps) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [search, setSearch] = useState("");
  const [filterKind, setFilterKind] = useState<"all" | "highlights" | "notes" | "actions">("all");

  const [coreThesis, setCoreThesis] = useState("");
  const [lessonsLearned, setLessonsLearned] = useState("");
  const [actionCommitments, setActionCommitments] = useState("");
  const [pushActionsToCoach, setPushActionsToCoach] = useState(true);
  const [rating, setRating] = useState<number | null>(null);
  const [draftStatus, setDraftStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [closingDraft, setClosingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dirtyRef = useRef(false);
  const draftSeqRef = useRef(0);
  const appliedTimestampRef = useRef<number>(-1);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraftRef = useRef({
    coreThesis,
    lessonsLearned,
    actionCommitments,
    rating,
    completedAt: progress?.completion_reflection?.completed_at ?? null,
    userId,
    bookId: book.id,
  });
  latestDraftRef.current = {
    coreThesis,
    lessonsLearned,
    actionCommitments,
    rating,
    completedAt: progress?.completion_reflection?.completed_at ?? null,
    userId,
    bookId: book.id,
  };

  // Subscribe to all highlights, boxes, notes & action items for this book while modal is open
  useEffect(() => {
    if (!open || !userId || !book.id) return;
    return watchBookNotes(userId, book.id, setNotes);
  }, [open, userId, book.id]);

  // Reset tracking flags whenever the modal closes or switches books
  useEffect(() => {
    if (!open) {
      dirtyRef.current = false;
      appliedTimestampRef.current = -1;
      setClosingDraft(false);
    }
  }, [open, book.id]);

  // Hydrate cleanly from Firestore OR localStorage backup — NEVER locks onto empty while `progress` is still loading!
  useEffect(() => {
    if (!open || dirtyRef.current) return;
    const cloudRefl = progress?.completion_reflection ?? null;
    const localRefl = readLocalDraft(userId, book.id);

    const cloudTs = Math.max(cloudRefl?.draft_updated_at ?? 0, cloudRefl?.completed_at ?? 0);
    const localTs = Math.max(localRefl?.draft_updated_at ?? 0, localRefl?.completed_at ?? 0);

    let chosen: CompletionReflection | null = null;
    if (hasAnyReflectionText(cloudRefl) && hasAnyReflectionText(localRefl)) {
      chosen = localTs > cloudTs ? localRefl : cloudRefl;
    } else if (hasAnyReflectionText(cloudRefl)) {
      chosen = cloudRefl;
    } else if (hasAnyReflectionText(localRefl)) {
      chosen = localRefl;
    }

    const chosenTs = Math.max(chosen?.draft_updated_at ?? 0, chosen?.completed_at ?? 0);
    if (chosen && chosenTs !== appliedTimestampRef.current) {
      appliedTimestampRef.current = chosenTs;
      setCoreThesis(chosen.core_thesis ?? "");
      setLessonsLearned(chosen.lessons_learned ?? "");
      setActionCommitments(chosen.action_commitments ?? "");
      setRating(chosen.rating ?? progress?.rating ?? null);
      setDraftStatus("saved");
      setErrorMsg(null);
    } else if (appliedTimestampRef.current === -1) {
      appliedTimestampRef.current = 0;
      setCoreThesis("");
      setLessonsLearned("");
      setActionCommitments("");
      setRating(progress?.rating ?? null);
      setDraftStatus("idle");
      setErrorMsg(null);
    }
  }, [open, progress, userId, book.id]);

  const buildDraftPayload = (next: {
    coreThesis: string;
    lessonsLearned: string;
    actionCommitments: string;
    rating: number | null;
  }): CompletionReflection => ({
    core_thesis: next.coreThesis,
    lessons_learned: next.lessonsLearned,
    action_commitments: next.actionCommitments,
    rating: next.rating,
    draft_updated_at: Date.now(),
    completed_at: progress?.completion_reflection?.completed_at ?? null,
  });

  // Auto-save draft: instant localStorage backup on every keystroke + debounced 1.2s Firestore cloud save
  const scheduleDraftSave = (next: {
    coreThesis: string;
    lessonsLearned: string;
    actionCommitments: string;
    rating: number | null;
  }) => {
    dirtyRef.current = true;
    const mySeq = ++draftSeqRef.current;
    const payload = buildDraftPayload(next);
    writeLocalDraft(userId, book.id, payload);
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    setDraftStatus("saving");
    draftTimerRef.current = setTimeout(() => {
      draftTimerRef.current = null;
      void saveCompletionReflectionDraft(userId, book.id, payload)
        .then(() => {
          if (draftSeqRef.current === mySeq) {
            dirtyRef.current = false;
            setDraftStatus("saved");
          }
          onDraftSaved?.(payload);
        })
        .catch((err) => {
          console.error("[reflection] draft auto-save failed:", err);
          if (draftSeqRef.current === mySeq) {
            setDraftStatus("error");
          }
        });
    }, 1200);
  };

  // Explicit flush before closing so "Save Draft & Close" NEVER loses a single character!
  const handleSaveDraftAndClose = async () => {
    if (closingDraft || submitting) return;
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    const hasContent = Boolean(
      coreThesis.trim() || lessonsLearned.trim() || actionCommitments.trim(),
    );
    if (!dirtyRef.current && !hasContent) {
      onClose();
      return;
    }
    const saveSeq = draftSeqRef.current;
    const payload = buildDraftPayload({
      coreThesis,
      lessonsLearned,
      actionCommitments,
      rating,
    });
    if (hasContent) writeLocalDraft(userId, book.id, payload);
    setClosingDraft(true);
    setDraftStatus("saving");
    try {
      await saveCompletionReflectionDraft(userId, book.id, payload);
      if (draftSeqRef.current === saveSeq) {
        dirtyRef.current = false;
        setDraftStatus("saved");
      }
      onDraftSaved?.(payload);
      onClose();
    } catch (err) {
      console.error("[reflection] Save Draft & Close failed:", err);
      setDraftStatus("error");
      setErrorMsg(
        "Saved locally on this device, but cloud sync hit a brief hiccup — click Save Draft & Close again to retry.",
      );
    } finally {
      setClosingDraft(false);
    }
  };

  useEffect(() => {
    return () => {
      const hadPending = Boolean(draftTimerRef.current);
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      if (dirtyRef.current || hadPending) {
        const cur = latestDraftRef.current;
        if (cur.userId && cur.bookId) {
          const payload: CompletionReflection = {
            core_thesis: cur.coreThesis,
            lessons_learned: cur.lessonsLearned,
            action_commitments: cur.actionCommitments,
            rating: cur.rating,
            draft_updated_at: Date.now(),
            completed_at: cur.completedAt,
          };
          if (hasAnyReflectionText(payload)) {
            writeLocalDraft(cur.userId, cur.bookId, payload);
          }
          void saveCompletionReflectionDraft(cur.userId, cur.bookId, payload).catch(() => {});
        }
      }
    };
  }, []);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes
      .filter((n) => {
        if (filterKind === "highlights") return n.type === "highlight" || Boolean(n.box) || Boolean(n.underline);
        if (filterKind === "notes") return Boolean(n.body?.trim()) && n.type !== "action";
        if (filterKind === "actions") return n.type === "action";
        return true;
      })
      .filter((n) => {
        if (!q) return true;
        return (
          (n.quote ?? "").toLowerCase().includes(q) ||
          (n.body ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.anchor?.page ?? 0) - (b.anchor?.page ?? 0));
  }, [notes, search, filterKind]);

  const highlightCount = useMemo(
    () => notes.filter((n) => n.type === "highlight" || n.box || n.underline || Boolean(n.quote?.trim())).length,
    [notes],
  );
  const noteCount = useMemo(
    () => notes.filter((n) => Boolean(n.body?.trim())).length,
    [notes],
  );
  const totalMinutes = Math.round(progress?.total_minutes_spent ?? 0);
  const legacyHighlights = progress?.highlights ?? [];
  const totalChars = lessonsLearned.trim().length;
  const wordCount = lessonsLearned.trim() ? lessonsLearned.trim().split(/\s+/).length : 0;
  const isAlreadyCompleted = Boolean(progress?.completion_reflection?.completed_at);
  const canSubmit = totalChars >= MIN_LESSONS_CHARS;

  const insertIntoLessons = (text: string, page?: number | null) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const prefix = page ? `[p.${page}] ` : "";
    const line = `• ${prefix}${cleaned}`;
    const next = lessonsLearned.trim() ? `${lessonsLearned.trim()}\n${line}` : line;
    setLessonsLearned(next);
    scheduleDraftSave({ coreThesis, lessonsLearned: next, actionCommitments, rating });
  };

  const handleCopyMarkdown = async () => {
    const lines: string[] = [
      `# ${book.title}`,
      book.authors?.length ? `*By ${book.authors.join(", ")}*` : "",
      "",
      "## Core Thesis",
      coreThesis.trim() || "—",
      "",
      "## Everything I Learned",
      lessonsLearned.trim() || "—",
      "",
      "## Action Commitments",
      actionCommitments.trim() || "—",
      "",
      `## Highlights & Notes (${notes.length + legacyHighlights.length})`,
    ];
    for (const n of filteredNotes) {
      const pg = n.anchor?.page ? ` (p.${n.anchor.page})` : "";
      if (n.quote?.trim()) lines.push(`> ${n.quote.trim()}${pg}`);
      if (n.body?.trim()) lines.push(`- **Note${pg}:** ${n.body.trim()}`);
      lines.push("");
    }
    for (const h of legacyHighlights) {
      const pg = h.page ? ` (p.${h.page})` : "";
      lines.push(`> ${h.text}${pg}`);
      if (h.note) lines.push(`- ${h.note}`);
      lines.push("");
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleSubmit = async () => {
    if (!canSubmit) {
      setErrorMsg(`Write at least ${MIN_LESSONS_CHARS} characters under "Everything I Learned" to unlock 100% completion.`);
      return;
    }
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    setSubmitting(true);
    setErrorMsg(null);
    const payload: CompletionReflection = {
      core_thesis: coreThesis.trim(),
      lessons_learned: lessonsLearned.trim(),
      action_commitments: actionCommitments.trim(),
      rating,
      draft_updated_at: Date.now(),
      completed_at: Date.now(),
    };
    try {
      await submitCompletionReflection(userId, book.id, payload);

      // Push concrete Action Commitments straight into Coach & Actions checklist (deduped)
      if (pushActionsToCoach && actionCommitments.trim()) {
        const existingBodies = new Set(
          notes
            .filter((n) => n.type === "action" || n.type === "exercise")
            .map((n) => n.body.trim().toLowerCase()),
        );
        const lines = actionCommitments
          .split(/\r?\n/)
          .map((l) => l.replace(/^[\s•\-*\d.)]+/, "").trim())
          .filter((l) => l.length >= 6);

        for (const line of lines.slice(0, 8)) {
          if (existingBodies.has(line.toLowerCase())) continue;
          existingBodies.add(line.toLowerCase());
          await createNote(userId, book.id, {
            type: "action",
            body: line,
            done: false,
            life_domain: book.life_domains?.[0] ?? null,
            anchor: emptyAnchor("manual"),
          }).catch(() => {});
        }
      }

      clearLocalDraft(userId, book.id);
      onCompleted?.(payload);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save reflection.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="completion-modal-title"
      onClick={() => void handleSaveDraftAndClose()}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border ml-hairline bg-surface shadow-paper-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b ml-hairline px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Award size={18} className="shrink-0 text-oxblood-600" />
              <h2
                id="completion-modal-title"
                className="truncate text-base font-bold text-ink-900 sm:text-lg"
              >
                {isAlreadyCompleted
                  ? "Book Mastery Synthesis (100% Completed)"
                  : "Complete Book — Write What You Learned"}
              </h2>
              <span
                className={
                  "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold " +
                  (isAlreadyCompleted
                    ? "bg-forest-50 text-forest-700"
                    : "bg-amber-500/15 text-amber-700 dark:text-amber-300")
                }
              >
                {isAlreadyCompleted ? "100% Mastered" : "95% · Reflection Required"}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-ink-500">
              {book.title} — Review your highlights &amp; notes on the left, then synthesize your key takeaways to unlock 100%.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveDraftAndClose()}
            disabled={closingDraft}
            aria-label="Save draft and close"
            className="shrink-0 rounded-lg p-1.5 text-ink-500 hover:bg-parchment-100 hover:text-ink-900"
          >
            <X size={18} />
          </button>
        </header>

        {/* Split-Pane Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12 lg:overflow-hidden">
          {/* Left Pane: Book Notes, Highlights & Stats */}
          <aside className="flex min-h-0 flex-col border-b ml-hairline bg-parchment-50/50 p-4 lg:col-span-5 lg:border-b-0 lg:border-r">
            <div className="grid shrink-0 grid-cols-3 gap-2">
              <div className="rounded-xl border ml-hairline bg-surface p-2 text-center">
                <p className="font-mono text-sm font-bold text-ink-900">{highlightCount + legacyHighlights.length}</p>
                <p className="text-[10px] text-ink-500">Highlights</p>
              </div>
              <div className="rounded-xl border ml-hairline bg-surface p-2 text-center">
                <p className="font-mono text-sm font-bold text-ink-900">{noteCount}</p>
                <p className="text-[10px] text-ink-500">Notes</p>
              </div>
              <div className="rounded-xl border ml-hairline bg-surface p-2 text-center">
                <p className="font-mono text-sm font-bold text-ink-900">
                  {totalMinutes > 0 ? `${totalMinutes}m` : `${book.page_count ?? progress?.max_page_reached ?? "—"}p`}
                </p>
                <p className="text-[10px] text-ink-500">{totalMinutes > 0 ? "Time Read" : "Pages"}</p>
              </div>
            </div>

            {/* Search & Filter */}
            <div className="mt-3 shrink-0 space-y-2">
              <div className="relative">
                <Search size={13} className="pointer-events-none absolute left-2.5 top-2.5 text-ink-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your highlights & notes…"
                  className="w-full rounded-xl border ml-hairline bg-surface py-1.5 pl-8 pr-3 text-xs text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "highlights", label: "Highlights" },
                    { id: "notes", label: "Notes" },
                    { id: "actions", label: "Actions" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterKind(f.id)}
                    className={
                      "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors " +
                      (filterKind === f.id
                        ? "border-transparent bg-oxblood-600 text-white"
                        : "ml-hairline bg-surface text-ink-700 hover:bg-parchment-100")
                    }
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable Highlights & Notes Vault */}
            <div className="mt-3 min-h-[160px] flex-1 space-y-2 overflow-y-auto pr-1">
              {filteredNotes.length === 0 && legacyHighlights.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed ml-hairline p-6 text-center text-xs text-ink-500">
                  <Highlighter size={20} className="mb-2 opacity-40" />
                  <p>No matching highlights or notes found.</p>
                </div>
              ) : (
                <>
                  {filteredNotes.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-xl border ml-hairline bg-surface p-2.5 text-xs shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: normalizeHighlightHex(n.color, "#E8C766") }}
                          />
                          <span className="font-mono text-[10px] font-semibold uppercase text-ink-500">
                            {n.box ? "Box" : n.underline ? "Underline" : n.type}
                            {n.anchor?.page ? ` · p.${n.anchor.page}` : ""}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            insertIntoLessons(
                              n.body?.trim()
                                ? `${n.quote?.trim() ? `"${n.quote.trim()}" — ` : ""}${n.body.trim()}`
                                : n.quote ?? "",
                              n.anchor?.page,
                            )
                          }
                          className="inline-flex items-center gap-0.5 rounded-md border ml-hairline bg-parchment-50 px-1.5 py-0.5 text-[10px] font-semibold text-oxblood-700 hover:bg-oxblood-50"
                          title="Insert into your Lessons Learned"
                        >
                          <Plus size={10} /> Insert
                        </button>
                      </div>
                      {n.quote?.trim() && (
                        <blockquote className="mt-1.5 border-l-2 border-gold-500/70 pl-2 italic leading-relaxed text-ink-700">
                          “{n.quote.trim()}”
                        </blockquote>
                      )}
                      {n.body?.trim() && (
                        <p className="mt-1.5 leading-relaxed text-ink-900">
                          {n.body.trim()}
                        </p>
                      )}
                    </div>
                  ))}
                  {filterKind === "all" &&
                    legacyHighlights.map((h) => (
                      <div
                        key={h.id}
                        className="rounded-xl border ml-hairline bg-surface p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] uppercase text-ink-500">
                            Highlight{h.page ? ` · p.${h.page}` : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => insertIntoLessons(h.text, h.page)}
                            className="inline-flex items-center gap-0.5 rounded-md border ml-hairline bg-parchment-50 px-1.5 py-0.5 text-[10px] font-semibold text-oxblood-700 hover:bg-oxblood-50"
                          >
                            <Plus size={10} /> Insert
                          </button>
                        </div>
                        <blockquote className="mt-1 italic text-ink-700">“{h.text}”</blockquote>
                      </div>
                    ))}
                </>
              )}
            </div>
          </aside>

          {/* Right Pane: Reflection & Mastery Synthesis Form */}
          <section className="flex min-h-0 flex-col gap-3.5 overflow-y-auto p-5 lg:col-span-7">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink-800">
                <BookOpen size={13} className="text-oxblood-600" />
                1. Core Thesis / Big Idea
              </label>
              <textarea
                rows={2}
                value={coreThesis}
                onChange={(e) => {
                  const v = e.target.value;
                  setCoreThesis(v);
                  scheduleDraftSave({ coreThesis: v, lessonsLearned, actionCommitments, rating });
                }}
                placeholder="In 1–2 sentences, what is the central message of this book in your own words?"
                className="w-full rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-1 flex-col">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-800">
                  <FileText size={13} className="text-oxblood-600" />
                  2. Everything You Learned (Key Lessons &amp; Insights)
                  <span className="rounded bg-oxblood-50 px-1.5 py-0.5 text-[10px] font-bold text-oxblood-700">
                    Required
                  </span>
                </label>
                <span
                  className={
                    "font-mono text-[11px] font-semibold " +
                    (canSubmit ? "text-forest-700" : "text-ink-500")
                  }
                >
                  {wordCount} words · {totalChars}/{MIN_LESSONS_CHARS} min chars
                </span>
              </div>
              <textarea
                rows={7}
                value={lessonsLearned}
                onChange={(e) => {
                  const v = e.target.value;
                  setLessonsLearned(v);
                  if (errorMsg) setErrorMsg(null);
                  scheduleDraftSave({ coreThesis, lessonsLearned: v, actionCommitments, rating });
                }}
                placeholder="Write everything you learned, key truths, frameworks, scripture references, mental models, and personal revelations… (Click '+ Insert' on any highlight on the left to pull it right in!)"
                className="min-h-[160px] w-full flex-1 rounded-xl border ml-hairline bg-parchment-50 px-3 py-2.5 text-sm leading-relaxed text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-800">
                3. Concrete Action Commitments
              </label>
              <textarea
                rows={3}
                value={actionCommitments}
                onChange={(e) => {
                  const v = e.target.value;
                  setActionCommitments(v);
                  scheduleDraftSave({ coreThesis, lessonsLearned, actionCommitments: v, rating });
                }}
                placeholder="What habits, decisions, or changes will you actually apply because you read this book?"
                className="w-full rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1">
                <span className="mr-1.5 text-xs font-medium text-ink-600">Rating:</span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      const next = rating === n ? null : n;
                      setRating(next);
                      scheduleDraftSave({ coreThesis, lessonsLearned, actionCommitments, rating: next });
                    }}
                    className="p-0.5 text-gold-500 transition-transform hover:scale-110"
                    aria-label={`${n} stars`}
                  >
                    <Star
                      size={20}
                      fill={rating && n <= rating ? "currentColor" : "transparent"}
                      className={rating && n <= rating ? "" : "opacity-35"}
                    />
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-ink-500">
                {draftStatus === "saving"
                  ? "Saving draft…"
                  : draftStatus === "saved"
                    ? "✓ Draft saved to cloud & device"
                    : draftStatus === "error"
                      ? "Saved on device · cloud retry needed"
                      : ""}
              </span>
            </div>

            {errorMsg && (
              <p className="rounded-xl border border-oxblood-600/30 bg-oxblood-50 px-3 py-2 text-xs font-medium text-oxblood-700">
                {errorMsg}
              </p>
            )}
          </section>
        </div>

        {/* Footer */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t ml-hairline bg-parchment-50/60 px-5 py-3">
          <button
            type="button"
            onClick={() => void handleCopyMarkdown()}
            className="inline-flex items-center gap-1.5 rounded-xl border ml-hairline bg-surface px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-parchment-100"
          >
            {copied ? <Check size={13} className="text-forest-600" /> : <Copy size={13} />}
            {copied ? "Copied Markdown!" : "Copy Synthesis + Highlights"}
          </button>

          <div className="flex flex-wrap items-center gap-3">
            {actionCommitments.trim().length > 0 && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-600">
                <input
                  type="checkbox"
                  checked={pushActionsToCoach}
                  onChange={(e) => setPushActionsToCoach(e.target.checked)}
                  className="accent-forest-600"
                />
                Send actions to Coach checklist
              </label>
            )}
            <button
              type="button"
              disabled={closingDraft || submitting}
              onClick={() => void handleSaveDraftAndClose()}
              className="rounded-xl border ml-hairline bg-surface px-3.5 py-2 text-xs font-semibold text-ink-700 hover:bg-parchment-100 disabled:opacity-50"
            >
              {closingDraft ? "Saving Draft…" : "Save Draft & Close"}
            </button>
            <button
              type="button"
              disabled={submitting || !canSubmit}
              onClick={() => void handleSubmit()}
              className={
                "inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors " +
                (canSubmit && !submitting
                  ? "bg-forest-600 hover:bg-forest-700"
                  : "cursor-not-allowed bg-ink-400/60")
              }
            >
              <Award size={14} />
              {submitting
                ? "Completing…"
                : isAlreadyCompleted
                  ? "Update Synthesis (100%)"
                  : "Complete Book (Unlock 100%)"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
