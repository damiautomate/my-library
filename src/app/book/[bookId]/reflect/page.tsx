"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, notFound } from "next/navigation";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Highlighter,
  Lightbulb,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Plus,
  Save,
  Search,
  Sparkles,
  Star,
  Target,
} from "lucide-react";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookCover } from "@/components/library/BookCover";
import { useAuth } from "@/contexts/AuthContext";
import { getBook, getCachedBook } from "@/lib/books";
import {
  createNote,
  emptyAnchor,
  updateNote,
  watchBookNotes,
} from "@/lib/notes";
import {
  saveProgress,
  submitCompletionReflection,
  watchProgress,
} from "@/lib/progress";
import { ROOMS } from "@/lib/taxonomy";
import type {
  Book,
  CompletionReflection,
  Note,
  ReadingProgressDoc,
} from "@/lib/types";

const MIN_LESSONS_CHARS = 40;

const REFLECTION_STARTERS = [
  { label: "Key Truth", insert: "\n\nKey truth that stood out:\n" },
  { label: "What Challenged Me", insert: "\n\nWhat challenged my thinking:\n" },
  { label: "What Shifted", insert: "\n\nWhat shifted in me:\n" },
  { label: "Scripture / Quote", insert: "\n\nQuote / passage I want to remember:\n" },
  { label: "Open Question", insert: "\n\nQuestion I'm still pondering:\n" },
];

function localDraftKey(userId: string, bookId: string): string {
  return `ml.reflectionDraft.${userId}.${bookId}`;
}

function readLocalDraft(
  userId: string,
  bookId: string,
): CompletionReflection | null {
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

function writeLocalDraft(
  userId: string,
  bookId: string,
  refl: CompletionReflection,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      localDraftKey(userId, bookId),
      JSON.stringify(refl),
    );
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

/** Auto-growing editorial textarea — smooth, distraction-free writing without trapped inner scrollbars. */
function AutoTextarea({
  value,
  onChange,
  minHeight = 100,
  textareaRef,
  ...rest
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange"> & {
  value: string;
  onChange: (value: string) => void;
  minHeight?: number;
  textareaRef?: React.RefObject<HTMLTextAreaElement>;
}) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? internalRef;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(minHeight, el.scrollHeight + 2)}px`;
  }, [value, minHeight, ref]);

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{ minHeight }}
      {...rest}
    />
  );
}

export default function BookReflectPage() {
  return (
    <AuthGuard>
      <BookReflectStudio />
    </AuthGuard>
  );
}

function BookReflectStudio() {
  const params = useParams<{ bookId: string }>();
  const router = useRouter();
  const bookId = params?.bookId ?? "";
  const { firebaseUser } = useAuth();
  const userId = firebaseUser?.uid ?? "";

  const [book, setBook] = useState<Book | null | undefined>(() =>
    bookId ? (getCachedBook(bookId) ?? undefined) : undefined,
  );
  const [progress, setProgress] = useState<ReadingProgressDoc | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);

  // Studio layout state
  const [mobileTab, setMobileTab] = useState<"write" | "vault">("write");
  const [desktopVaultOpen, setDesktopVaultOpen] = useState(true);

  // Vault search, filter & sort
  const [search, setSearch] = useState("");
  const [filterKind, setFilterKind] = useState<
    "all" | "starred" | "highlights" | "box" | "notes" | "actions"
  >("all");
  const [sortOrder, setSortOrder] = useState<"page" | "newest">("page");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);

  // Reflection fields
  const [coreThesis, setCoreThesis] = useState("");
  const [lessonsLearned, setLessonsLearned] = useState("");
  const [actionCommitments, setActionCommitments] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [pushActionsToCoach, setPushActionsToCoach] = useState(true);

  // Persistence & feedback
  const [draftStatus, setDraftStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [savingExplicit, setSavingExplicit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dirtyRef = useRef(false);
  const appliedTsRef = useRef<number>(-1);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestStateRef = useRef({
    coreThesis: "",
    lessonsLearned: "",
    actionCommitments: "",
    rating: null as number | null,
    completedAt: null as number | null,
  });

  const thesisRef = useRef<HTMLTextAreaElement>(null);
  const lessonsRef = useRef<HTMLTextAreaElement>(null);
  const actionsRef = useRef<HTMLTextAreaElement>(null);

  // Keep latestStateRef updated for reliable pagehide/visibilitychange flush
  useEffect(() => {
    latestStateRef.current = {
      coreThesis,
      lessonsLearned,
      actionCommitments,
      rating,
      completedAt: progress?.completion_reflection?.completed_at ?? null,
    };
  }, [
    coreThesis,
    lessonsLearned,
    actionCommitments,
    rating,
    progress?.completion_reflection?.completed_at,
  ]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  // Load book, progress & book notes
  useEffect(() => {
    if (!bookId) return;
    getBook(bookId).then(setBook);
  }, [bookId]);

  useEffect(() => {
    if (!userId || !bookId) return;
    const u1 = watchProgress(userId, bookId, setProgress);
    const u2 = watchBookNotes(userId, bookId, setNotes);
    return () => {
      u1();
      u2();
    };
  }, [userId, bookId]);

  // Hydrate safely from Firestore OR localStorage (whichever is newer & non-empty)
  useEffect(() => {
    if (!userId || !bookId || dirtyRef.current) return;
    const cloudRefl = progress?.completion_reflection ?? null;
    const localRefl = readLocalDraft(userId, bookId);

    const cloudTs = Math.max(
      cloudRefl?.draft_updated_at ?? 0,
      cloudRefl?.completed_at ?? 0,
    );
    const localTs = Math.max(
      localRefl?.draft_updated_at ?? 0,
      localRefl?.completed_at ?? 0,
    );

    let chosen: CompletionReflection | null = null;
    if (hasAnyReflectionText(cloudRefl) && hasAnyReflectionText(localRefl)) {
      chosen = localTs > cloudTs ? localRefl : cloudRefl;
    } else if (hasAnyReflectionText(cloudRefl)) {
      chosen = cloudRefl;
    } else if (hasAnyReflectionText(localRefl)) {
      chosen = localRefl;
    }

    const chosenTs = Math.max(
      chosen?.draft_updated_at ?? 0,
      chosen?.completed_at ?? 0,
    );
    if (chosen && chosenTs !== appliedTsRef.current) {
      appliedTsRef.current = chosenTs;
      setCoreThesis(chosen.core_thesis ?? "");
      setLessonsLearned(chosen.lessons_learned ?? "");
      setActionCommitments(chosen.action_commitments ?? "");
      setRating(chosen.rating ?? progress?.rating ?? null);
      setDraftStatus("saved");
      if (chosenTs > 0) setLastSavedAt(chosenTs);
    } else if (appliedTsRef.current === -1 && progress) {
      appliedTsRef.current = 0;
      setRating(progress.rating ?? null);
    }
  }, [progress, userId, bookId]);

  const flushCloudDraft = useCallback(async () => {
    if (!userId || !bookId) return;
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    const cur = latestStateRef.current;
    const payload: CompletionReflection = {
      core_thesis: cur.coreThesis,
      lessons_learned: cur.lessonsLearned,
      action_commitments: cur.actionCommitments,
      rating: cur.rating,
      draft_updated_at: Date.now(),
      completed_at: cur.completedAt,
    };
    if (hasAnyReflectionText(payload)) {
      writeLocalDraft(userId, bookId, payload);
    }
    setDraftStatus("saving");
    try {
      await saveProgress(userId, bookId, { completion_reflection: payload });
      setDraftStatus("saved");
      setLastSavedAt(payload.draft_updated_at ?? Date.now());
      return true;
    } catch (err) {
      console.error("[reflect] cloud save failed:", err);
      setDraftStatus("error");
      return false;
    }
  }, [userId, bookId]);

  // Flush pending draft automatically if user switches apps/tabs on phone!
  useEffect(() => {
    const onVisChange = () => {
      if (document.visibilityState === "hidden" && dirtyRef.current) {
        void flushCloudDraft();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisChange);
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    };
  }, [flushCloudDraft]);

  const scheduleAutoSave = useCallback(
    (next: {
      coreThesis: string;
      lessonsLearned: string;
      actionCommitments: string;
      rating: number | null;
    }) => {
      if (!userId || !bookId) return;
      dirtyRef.current = true;
      const payload: CompletionReflection = {
        core_thesis: next.coreThesis,
        lessons_learned: next.lessonsLearned,
        action_commitments: next.actionCommitments,
        rating: next.rating,
        draft_updated_at: Date.now(),
        completed_at: latestStateRef.current.completedAt,
      };
      writeLocalDraft(userId, bookId, payload);
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
      setDraftStatus("saving");
      draftTimerRef.current = setTimeout(() => {
        draftTimerRef.current = null;
        void saveProgress(userId, bookId, { completion_reflection: payload })
          .then(() => {
            setDraftStatus("saved");
            setLastSavedAt(payload.draft_updated_at ?? Date.now());
          })
          .catch((err) => {
            console.error("[reflect] auto-save failed:", err);
            setDraftStatus("error");
          });
      }, 1200);
    },
    [userId, bookId],
  );

  // Unified vault items (Book Notes + legacy reading_progress.highlights)
  const legacyHighlights = useMemo(
    () => progress?.highlights ?? [],
    [progress?.highlights],
  );

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes
      .filter((n) => {
        if (filterKind === "starred") return Boolean(n.starred);
        if (filterKind === "box") return Boolean(n.box);
        if (filterKind === "highlights")
          return (
            n.type === "highlight" || Boolean(n.box) || Boolean(n.underline)
          );
        if (filterKind === "notes")
          return Boolean(n.body?.trim()) && n.type !== "action";
        if (filterKind === "actions")
          return n.type === "action" || n.type === "exercise";
        return true;
      })
      .filter((n) => {
        if (!q) return true;
        return (
          (n.quote ?? "").toLowerCase().includes(q) ||
          (n.body ?? "").toLowerCase().includes(q) ||
          (n.anchor?.chapter_title ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortOrder === "newest") {
          const at =
            (a.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ??
            (a.order ?? 0);
          const bt =
            (b.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ??
            (b.order ?? 0);
          return bt - at;
        }
        return (a.anchor?.page ?? 0) - (b.anchor?.page ?? 0);
      });
  }, [notes, search, filterKind, sortOrder]);

  // Detect which vault items have already been woven into the user's reflection!
  const combinedReflectionLower = useMemo(
    () =>
      `${coreThesis}\n${lessonsLearned}\n${actionCommitments}`.toLowerCase(),
    [coreThesis, lessonsLearned, actionCommitments],
  );

  const isTextCaptured = useCallback(
    (quote?: string | null, body?: string | null) => {
      const probe = (quote?.trim() || body?.trim() || "").slice(0, 36).toLowerCase();
      return probe.length >= 12 && combinedReflectionLower.includes(probe);
    },
    [combinedReflectionLower],
  );

  const totalVaultCount = notes.length + legacyHighlights.length;
  const capturedCount = useMemo(() => {
    let c = 0;
    for (const n of notes) {
      if (isTextCaptured(n.quote, n.body)) c++;
    }
    for (const h of legacyHighlights) {
      if (isTextCaptured(h.text, h.note)) c++;
    }
    return c;
  }, [notes, legacyHighlights, isTextCaptured]);

  const highlightCount = useMemo(
    () =>
      notes.filter(
        (n) =>
          n.type === "highlight" ||
          n.box ||
          n.underline ||
          Boolean(n.quote?.trim()),
      ).length + legacyHighlights.length,
    [notes, legacyHighlights.length],
  );
  const personalNoteCount = useMemo(
    () => notes.filter((n) => Boolean(n.body?.trim())).length,
    [notes],
  );

  const totalChars = lessonsLearned.trim().length;
  const wordCount = lessonsLearned.trim()
    ? lessonsLearned.trim().split(/\s+/).length
    : 0;
  const unlockPct = Math.min(100, Math.round((totalChars / MIN_LESSONS_CHARS) * 100));
  const isAlreadyCompleted = Boolean(progress?.completion_reflection?.completed_at);
  const canSubmit = totalChars >= MIN_LESSONS_CHARS;
  const totalMinutes = Math.round(progress?.total_minutes_spent ?? 0);

  // Quick-capture helpers from Vault -> Write Canvas
  const captureToSection = (
    target: "thesis" | "lessons" | "actions",
    text: string,
    page?: number | null,
  ) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const prefix = page ? `[p.${page}] ` : "";
    if (target === "thesis") {
      const next = coreThesis.trim()
        ? `${coreThesis.trim()}\n${cleaned}`
        : cleaned;
      setCoreThesis(next);
      scheduleAutoSave({
        coreThesis: next,
        lessonsLearned,
        actionCommitments,
        rating,
      });
      showToast("Added to Core Thesis ✓");
    } else if (target === "actions") {
      const line = `• ${cleaned}`;
      const next = actionCommitments.trim()
        ? `${actionCommitments.trim()}\n${line}`
        : line;
      setActionCommitments(next);
      scheduleAutoSave({
        coreThesis,
        lessonsLearned,
        actionCommitments: next,
        rating,
      });
      showToast("Added to Action Commitments ✓");
    } else {
      const line = `• ${prefix}${cleaned}`;
      const next = lessonsLearned.trim()
        ? `${lessonsLearned.trim()}\n${line}`
        : line;
      setLessonsLearned(next);
      if (errorMsg) setErrorMsg(null);
      scheduleAutoSave({
        coreThesis,
        lessonsLearned: next,
        actionCommitments,
        rating,
      });
      showToast("Added to Everything You Learned ✓");
    }
  };

  const insertStarter = (snippet: string) => {
    const next = lessonsLearned.trim()
      ? `${lessonsLearned.trimEnd()}${snippet}`
      : snippet.trimStart();
    setLessonsLearned(next);
    if (errorMsg) setErrorMsg(null);
    scheduleAutoSave({
      coreThesis,
      lessonsLearned: next,
      actionCommitments,
      rating,
    });
    setTimeout(() => {
      const el = lessonsRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.length, next.length);
      }
    }, 30);
  };

  const handleSaveDraftClick = async () => {
    if (savingExplicit) return;
    setSavingExplicit(true);
    const ok = await flushCloudDraft();
    setSavingExplicit(false);
    if (ok) {
      showToast("Reflection draft saved to cloud & device ✓");
    } else {
      setErrorMsg(
        "Saved on this device, but cloud sync hit a brief hiccup — try Save Draft again.",
      );
    }
  };

  const handleToggleStar = async (note: Note) => {
    try {
      await updateNote(note.id, { starred: !note.starred });
    } catch {}
  };

  const handleCopyMarkdown = async () => {
    if (!book) return;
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
      `## Highlights & Notes (${totalVaultCount})`,
    ];
    for (const n of notes) {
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
      setCopiedAll(true);
      showToast("Copied full synthesis + highlights as Markdown ✓");
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {}
  };

  const handleSubmit = async () => {
    if (!book || !userId || submitting) return;
    if (!canSubmit) {
      setMobileTab("write");
      setErrorMsg(
        `Write at least ${MIN_LESSONS_CHARS} characters under "Everything You Learned" to unlock 100% completion.`,
      );
      lessonsRef.current?.focus();
      return;
    }
    if (draftTimerRef.current) {
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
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
      dirtyRef.current = false;
      showToast("🏆 Book mastered & unlocked at 100%!");
      setTimeout(() => {
        router.push(`/book/${book.id}`);
      }, 650);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not complete reflection.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (book === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-parchment-50">
        <div className="flex items-center gap-2.5 text-sm text-ink-500">
          <Loader2 size={18} className="animate-spin text-oxblood-600" />
          Preparing your reflection studio…
        </div>
      </div>
    );
  }
  if (book === null) return notFound();

  const saveLabel =
    draftStatus === "saving"
      ? "Saving…"
      : draftStatus === "saved"
        ? lastSavedAt
          ? `Saved ${new Date(lastSavedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
          : "Saved"
        : draftStatus === "error"
          ? "Saved on device"
          : "Draft ready";

  return (
    <div className="flex min-h-screen flex-col bg-parchment-50 text-ink-900">
      {/* ================================================================= */}
      {/* STICKY STUDIO TOP BAR                                             */}
      {/* ================================================================= */}
      <header className="sticky top-0 z-30 border-b ml-hairline bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left: Back + Book Title */}
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href={`/book/${book.id}`}
              onClick={() => {
                if (dirtyRef.current) void flushCloudDraft();
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100"
            >
              <ArrowLeft size={14} />
              <span className="hidden sm:inline">Book</span>
            </Link>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-sm font-semibold text-ink-900 sm:text-base">
                  {book.title}
                </h1>
                <span
                  className={
                    "hidden shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold sm:inline-flex " +
                    (isAlreadyCompleted
                      ? "bg-forest-50 text-forest-700"
                      : "bg-amber-500/15 text-amber-800 dark:text-amber-300")
                  }
                >
                  {isAlreadyCompleted ? "🏆 100% Mastered" : "95% · Reflection"}
                </span>
              </div>
              <p className="flex items-center gap-1.5 text-[10.5px] text-ink-500">
                <span
                  className={
                    "inline-block h-1.5 w-1.5 rounded-full " +
                    (draftStatus === "saving"
                      ? "animate-pulse bg-amber-500"
                      : draftStatus === "saved"
                        ? "bg-emerald-500"
                        : draftStatus === "error"
                          ? "bg-rose-500"
                          : "bg-ink-300")
                  }
                />
                <span>{saveLabel}</span>
                <span className="hidden sm:inline">
                  · {wordCount} {wordCount === 1 ? "word" : "words"}
                </span>
              </p>
            </div>
          </div>

          {/* Right: Studio Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setDesktopVaultOpen((v) => !v)}
              className="hidden items-center gap-1.5 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100 lg:inline-flex"
              title={desktopVaultOpen ? "Hide Highlights Vault (Zen Mode)" : "Show Highlights Vault"}
            >
              {desktopVaultOpen ? (
                <>
                  <PanelLeftClose size={14} />
                  Zen Mode
                </>
              ) : (
                <>
                  <PanelLeftOpen size={14} />
                  Vault ({totalVaultCount})
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              title="Copy Reflection + Highlights as Markdown"
              className="inline-flex items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100"
            >
              {copiedAll ? (
                <Check size={14} className="text-forest-600" />
              ) : (
                <Copy size={14} />
              )}
              <span className="hidden md:inline">
                {copiedAll ? "Copied" : "Export"}
              </span>
            </button>

            <button
              type="button"
              disabled={savingExplicit}
              onClick={() => void handleSaveDraftClick()}
              className="hidden items-center gap-1.5 rounded-xl border ml-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink-800 hover:bg-parchment-100 disabled:opacity-50 lg:inline-flex"
            >
              <Save size={13} />
              {savingExplicit ? "Saving…" : "Save Draft"}
            </button>

            <button
              type="button"
              disabled={submitting || !canSubmit}
              onClick={() => void handleSubmit()}
              className={
                "hidden items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-colors lg:inline-flex " +
                (canSubmit && !submitting
                  ? "bg-forest-600 hover:bg-forest-700"
                  : "cursor-not-allowed bg-ink-400/60")
              }
            >
              <Award size={14} />
              {submitting
                ? "Completing…"
                : isAlreadyCompleted
                  ? "Update (100%)"
                  : "Complete Book (100%)"}
            </button>
          </div>
        </div>

        {/* =============================================================== */}
        {/* MOBILE SEGMENTED SWITCHER (ZERO ENDLESS SCROLLING!)             */}
        {/* =============================================================== */}
        <div className="border-t ml-hairline bg-parchment-50/90 px-3 py-2 lg:hidden">
          <div className="mx-auto grid max-w-xl grid-cols-2 gap-1 rounded-xl bg-parchment-200/70 p-1">
            <button
              type="button"
              onClick={() => setMobileTab("write")}
              className={
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all " +
                (mobileTab === "write"
                  ? "bg-surface text-ink-900 shadow-sm"
                  : "text-ink-600")
              }
            >
              <PenLine size={13} className="text-oxblood-600" />
              Write Reflection
              {wordCount > 0 && (
                <span className="rounded-full bg-oxblood-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-oxblood-700">
                  {wordCount}w
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("vault")}
              className={
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all " +
                (mobileTab === "vault"
                  ? "bg-surface text-ink-900 shadow-sm"
                  : "text-ink-600")
              }
            >
              <Highlighter size={13} className="text-amber-600" />
              Notes &amp; Highlights ({totalVaultCount})
            </button>
          </div>
        </div>
      </header>

      {/* Subtle Floating Toast */}
      {toast && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 lg:bottom-6">
          <div className="flex items-center gap-2 rounded-full border border-forest-600/30 bg-ink-900 px-4 py-2 text-xs font-semibold text-white shadow-paper-lg">
            <CheckCircle2 size={14} className="text-emerald-400" />
            {toast}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MAIN WORKSPACE: SPLIT STUDIO (DESKTOP) / TABBED CANVAS (MOBILE)   */}
      {/* ================================================================= */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col lg:grid lg:h-[calc(100vh-56px)] lg:grid-cols-12 lg:overflow-hidden">
        {/* =============================================================== */}
        {/* LEFT PANE: BOOK HIGHLIGHTS, BOXES & NOTES VAULT                 */}
        {/* =============================================================== */}
        <aside
          className={
            "flex-col border-r ml-hairline bg-parchment-50/70 lg:h-full lg:overflow-hidden " +
            (mobileTab === "vault" ? "flex pb-24 lg:pb-0 " : "hidden ") +
            (desktopVaultOpen ? "lg:col-span-5 lg:flex" : "lg:hidden")
          }
        >
          {/* Sticky Vault Controls */}
          <div className="shrink-0 space-y-3 border-b ml-hairline bg-surface/80 p-4 backdrop-blur-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-ink-800">
                  Your Book Vault
                </h2>
                <p className="text-[11px] text-ink-500">
                  Tap <strong>+ Lesson</strong> or <strong>+ Action</strong> to pull ideas straight into your reflection.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setSortOrder((s) => (s === "page" ? "newest" : "page"))
                }
                className="shrink-0 rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
              >
                {sortOrder === "page" ? "Sort: Page" : "Sort: Newest"}
              </button>
            </div>

            {/* Compact 3-Metric Strip */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-2 text-center">
                <p className="font-mono text-sm font-bold text-ink-900">
                  {highlightCount}
                </p>
                <p className="text-[10px] text-ink-500">Highlights</p>
              </div>
              <div className="rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-2 text-center">
                <p className="font-mono text-sm font-bold text-ink-900">
                  {personalNoteCount}
                </p>
                <p className="text-[10px] text-ink-500">Notes</p>
              </div>
              <div className="rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-2 text-center">
                <p className="font-mono text-sm font-bold text-forest-700">
                  {capturedCount}/{totalVaultCount}
                </p>
                <p className="text-[10px] text-ink-500">Captured</p>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-2.5 text-ink-400"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search quotes, notes, chapters…"
                className="w-full rounded-xl border ml-hairline bg-parchment-50 py-2 pl-9 pr-3 text-xs text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:bg-surface focus:outline-none"
              />
            </div>

            {/* Filter Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: "all", label: `All (${totalVaultCount})` },
                  { id: "starred", label: "★ Starred" },
                  { id: "highlights", label: "Highlights" },
                  { id: "box", label: "Boxes" },
                  { id: "notes", label: "Notes" },
                  { id: "actions", label: "Actions" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterKind(f.id)}
                  className={
                    "shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors " +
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

          {/* Scrollable Vault Cards */}
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {filteredNotes.length === 0 &&
            (filterKind !== "all" || legacyHighlights.length === 0) ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed ml-hairline bg-surface/60 px-6 py-12 text-center">
                <Highlighter size={24} className="mb-2 text-ink-400 opacity-50" />
                <p className="text-sm font-semibold text-ink-700">
                  No matching highlights or notes
                </p>
                <p className="mt-1 text-xs text-ink-500">
                  Try clearing your search or switching filters, or write freely on your Reflection Canvas.
                </p>
              </div>
            ) : (
              <>
                {filteredNotes.map((n) => {
                  const captured = isTextCaptured(n.quote, n.body);
                  const isLong =
                    (n.quote?.length ?? 0) > 280 || (n.body?.length ?? 0) > 280;
                  const expanded = expandedIds.has(n.id);
                  const captureText = n.body?.trim()
                    ? `${n.quote?.trim() ? `"${n.quote.trim()}" — ` : ""}${n.body.trim()}`
                    : (n.quote ?? "");

                  return (
                    <article
                      key={n.id}
                      className={
                        "relative overflow-hidden rounded-2xl border bg-surface p-3.5 shadow-2xs transition-all " +
                        (captured
                          ? "border-forest-600/35 bg-forest-50/25"
                          : "ml-hairline hover:border-oxblood-600/25")
                      }
                    >
                      {/* Highlight Color Bar */}
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 top-0 w-1"
                        style={{ backgroundColor: n.color || "#E8C766" }}
                      />

                      <div className="pl-2">
                        {/* Card Top Meta */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="rounded-md bg-parchment-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-ink-600">
                              {n.box
                                ? "Box"
                                : n.underline
                                  ? "Underline"
                                  : n.type}
                            </span>
                            {n.anchor?.page && (
                              <span className="font-mono text-[10.5px] font-medium text-ink-500">
                                p.{n.anchor.page}
                              </span>
                            )}
                            {n.anchor?.chapter_title && (
                              <span className="truncate text-[10.5px] text-ink-400">
                                · {n.anchor.chapter_title}
                              </span>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {captured && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-forest-50 px-2 py-0.5 text-[10px] font-bold text-forest-700">
                                <Check size={10} /> Used
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleToggleStar(n)}
                              aria-label={n.starred ? "Unstar quote" : "Star quote"}
                              className="rounded-lg p-1 text-ink-400 hover:bg-parchment-100 hover:text-amber-500"
                            >
                              <Star
                                size={13}
                                className={
                                  n.starred
                                    ? "fill-amber-400 text-amber-400"
                                    : ""
                                }
                              />
                            </button>
                          </div>
                        </div>

                        {/* Quote & Personal Note */}
                        {n.quote?.trim() && (
                          <blockquote
                            className={
                              "mt-2 font-display text-[15px] italic leading-relaxed text-ink-800 " +
                              (!expanded && isLong ? "line-clamp-4" : "")
                            }
                          >
                            “{n.quote.trim()}”
                          </blockquote>
                        )}

                        {n.body?.trim() && (
                          <p
                            className={
                              "mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-900 " +
                              (!expanded && isLong ? "line-clamp-4" : "")
                            }
                          >
                            {n.body.trim()}
                          </p>
                        )}

                        {isLong && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(n.id)) next.delete(n.id);
                                else next.add(n.id);
                                return next;
                              })
                            }
                            className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-oxblood-700 hover:underline"
                          >
                            {expanded ? (
                              <>
                                Show less <ChevronUp size={12} />
                              </>
                            ) : (
                              <>
                                Read full <ChevronDown size={12} />
                              </>
                            )}
                          </button>
                        )}

                        {/* One-Tap Idea Capture Strip */}
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t ml-hairline pt-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              captureToSection("lessons", captureText, n.anchor?.page)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-oxblood-600/25 bg-oxblood-50/70 px-2.5 py-1 text-[11px] font-semibold text-oxblood-700 hover:bg-oxblood-50"
                          >
                            <Plus size={11} /> Lesson
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              captureToSection("actions", captureText, n.anchor?.page)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-forest-600/25 bg-forest-50/70 px-2.5 py-1 text-[11px] font-semibold text-forest-700 hover:bg-forest-50"
                          >
                            <Plus size={11} /> Action
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              captureToSection("thesis", captureText, n.anchor?.page)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                          >
                            <Plus size={11} /> Thesis
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(captureText);
                              setCopiedCardId(n.id);
                              setTimeout(() => setCopiedCardId(null), 1400);
                            }}
                            className="ml-auto rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
                            title="Copy quote"
                          >
                            {copiedCardId === n.id ? (
                              <Check size={12} className="text-forest-600" />
                            ) : (
                              <Copy size={12} />
                            )}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}

                {filterKind === "all" &&
                  legacyHighlights.map((h) => {
                    const captured = isTextCaptured(h.text, h.note);
                    return (
                      <article
                        key={h.id}
                        className="relative overflow-hidden rounded-2xl border ml-hairline bg-surface p-3.5"
                      >
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-0 top-0 w-1 bg-gold-500"
                        />
                        <div className="pl-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] uppercase text-ink-500">
                              Highlight{h.page ? ` · p.${h.page}` : ""}
                            </span>
                            {captured && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-forest-50 px-2 py-0.5 text-[10px] font-bold text-forest-700">
                                <Check size={10} /> Used
                              </span>
                            )}
                          </div>
                          <blockquote className="mt-2 font-display text-[15px] italic leading-relaxed text-ink-800">
                            “{h.text}”
                          </blockquote>
                          <div className="mt-3 flex items-center gap-1.5 border-t ml-hairline pt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                captureToSection("lessons", h.text, h.page)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-oxblood-600/25 bg-oxblood-50/70 px-2.5 py-1 text-[11px] font-semibold text-oxblood-700 hover:bg-oxblood-50"
                            >
                              <Plus size={11} /> Lesson
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                captureToSection("actions", h.text, h.page)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-forest-600/25 bg-forest-50/70 px-2.5 py-1 text-[11px] font-semibold text-forest-700 hover:bg-forest-50"
                            >
                              <Plus size={11} /> Action
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
              </>
            )}
          </div>
        </aside>

        {/* =============================================================== */}
        {/* RIGHT PANE: CALM EDITORIAL REFLECTION WRITING CANVAS            */}
        {/* =============================================================== */}
        <main
          className={
            "flex-1 overflow-y-auto px-4 pb-32 pt-5 sm:px-7 lg:h-full lg:pb-16 lg:pt-7 " +
            (mobileTab === "write" ? "block " : "hidden lg:block ") +
            (desktopVaultOpen ? "lg:col-span-7" : "lg:col-span-12")
          }
        >
          <div className="mx-auto max-w-3xl space-y-6">
            {/* Calm Book Intro Card */}
            <section className="flex items-start gap-4 rounded-2xl border ml-hairline bg-surface p-4 sm:p-5">
              <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border ml-hairline bg-parchment-200 shadow-sm sm:h-24 sm:w-16">
                <BookCover
                  url={book.cover_url}
                  alt={book.title}
                  title={book.title}
                  authors={book.authors}
                  room={book.rooms?.[0]}
                />
              </div>
              <div className="min-w-0 flex-1">
                {book.rooms?.[0] && ROOMS[book.rooms[0]] && (
                  <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-oxblood-700">
                    {ROOMS[book.rooms[0]].label}
                  </p>
                )}
                <h2 className="mt-0.5 font-display text-xl font-medium leading-tight text-ink-900 sm:text-2xl">
                  {isAlreadyCompleted
                    ? "Your Book Mastery Synthesis"
                    : "Reflect & Capture What Stayed With You"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-500">
                  {book.authors?.join(", ")}
                  {totalMinutes > 0 ? ` · ${totalMinutes} min read` : ""}
                  {book.page_count ? ` · ${book.page_count} pages` : ""}
                  {totalVaultCount > 0
                    ? ` · ${totalVaultCount} highlights & notes`
                    : ""}
                </p>

                {/* Mastery Gate Progress Bar */}
                <div className="mt-3 flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-parchment-200">
                    <div
                      className={
                        "h-full rounded-full transition-all duration-300 " +
                        (canSubmit ? "bg-forest-600" : "bg-amber-500")
                      }
                      style={{ width: `${isAlreadyCompleted ? 100 : unlockPct}%` }}
                    />
                  </div>
                  <span
                    className={
                      "shrink-0 font-mono text-[11px] font-semibold " +
                      (canSubmit ? "text-forest-700" : "text-ink-500")
                    }
                  >
                    {isAlreadyCompleted
                      ? "100% Completed ✓"
                      : canSubmit
                        ? "Ready to unlock 100% ✓"
                        : `${totalChars}/${MIN_LESSONS_CHARS} chars`}
                  </span>
                </div>
              </div>
            </section>

            {/* Mobile Quick Jump to Highlights Vault */}
            {totalVaultCount > 0 && (
              <button
                type="button"
                onClick={() => setMobileTab("vault")}
                className="flex w-full items-center justify-between rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-left text-xs font-semibold text-amber-900 dark:text-amber-200 lg:hidden"
              >
                <span className="flex items-center gap-2">
                  <Bookmark size={14} className="text-amber-600" />
                  Browse your {totalVaultCount} highlights &amp; notes ({capturedCount} captured)
                </span>
                <span>Open →</span>
              </button>
            )}

            {errorMsg && (
              <div className="rounded-2xl border border-oxblood-600/30 bg-oxblood-50 px-4 py-3 text-xs font-medium text-oxblood-700">
                {errorMsg}
              </div>
            )}

            {/* =========================================================== */}
            {/* SECTION 1: CORE THESIS / BIG IDEA                           */}
            {/* =========================================================== */}
            <section className="rounded-2xl border ml-hairline bg-surface p-5 shadow-2xs sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <label
                    htmlFor="reflect-thesis"
                    className="flex items-center gap-2 font-display text-lg font-medium text-ink-900"
                  >
                    <Lightbulb size={17} className="text-amber-500" />
                    1. Core Thesis &amp; Big Idea
                  </label>
                  <p className="mt-0.5 text-xs text-ink-500">
                    In 1–2 sentences, what is the central message of this book in your own words?
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-parchment-100 px-2 py-0.5 text-[10px] font-medium text-ink-500">
                  Optional
                </span>
              </div>

              <AutoTextarea
                id="reflect-thesis"
                textareaRef={thesisRef}
                minHeight={84}
                value={coreThesis}
                onChange={(v) => {
                  setCoreThesis(v);
                  scheduleAutoSave({
                    coreThesis: v,
                    lessonsLearned,
                    actionCommitments,
                    rating,
                  });
                }}
                placeholder="If a friend asked what this book is really about, how would you summarize it?"
                className="mt-3.5 w-full resize-none rounded-xl border ml-hairline bg-parchment-50/70 px-4 py-3 text-[15px] leading-relaxed text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600/60 focus:bg-surface focus:outline-none"
              />
            </section>

            {/* =========================================================== */}
            {/* SECTION 2: EVERYTHING YOU LEARNED (MAIN WRITING CANVAS)     */}
            {/* =========================================================== */}
            <section className="rounded-2xl border ml-hairline bg-surface p-5 shadow-2xs sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <label
                    htmlFor="reflect-lessons"
                    className="flex items-center gap-2 font-display text-lg font-medium text-ink-900"
                  >
                    <FileText size={17} className="text-oxblood-600" />
                    2. Everything You Learned
                  </label>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Capture the truths, mental models, scriptures, and revelations you don&apos;t want to forget.
                  </p>
                </div>
                <span className="rounded-full bg-oxblood-50 px-2.5 py-0.5 text-[10.5px] font-bold text-oxblood-700">
                  Required for 100%
                </span>
              </div>

              {/* One-Tap Reflection Prompt Starters */}
              <div className="mt-3.5 flex gap-1.5 overflow-x-auto pb-1">
                {REFLECTION_STARTERS.map((st) => (
                  <button
                    key={st.label}
                    type="button"
                    onClick={() => insertStarter(st.insert)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border ml-hairline bg-parchment-50 px-3 py-1 text-[11px] font-semibold text-ink-700 transition-colors hover:border-oxblood-600/35 hover:bg-oxblood-50/60 hover:text-oxblood-700"
                  >
                    <Sparkles size={10} className="text-oxblood-600" />
                    {st.label}
                  </button>
                ))}
              </div>

              <AutoTextarea
                id="reflect-lessons"
                textareaRef={lessonsRef}
                minHeight={260}
                value={lessonsLearned}
                onChange={(v) => {
                  setLessonsLearned(v);
                  if (errorMsg) setErrorMsg(null);
                  scheduleAutoSave({
                    coreThesis,
                    lessonsLearned: v,
                    actionCommitments,
                    rating,
                  });
                }}
                placeholder="Write freely here… What landed deepest? What challenged your habits or worldview? Tap '+ Lesson' on any highlight in your Vault to weave it right in."
                className="mt-2.5 w-full resize-none rounded-xl border ml-hairline bg-parchment-50/70 px-4 py-3.5 text-[15.5px] leading-7 text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600/60 focus:bg-surface focus:outline-none"
              />

              <div className="mt-2 flex items-center justify-between text-[11px] text-ink-500">
                <span>
                  {wordCount} {wordCount === 1 ? "word" : "words"} · {totalChars} characters
                </span>
                <span className={canSubmit ? "font-semibold text-forest-700" : ""}>
                  {canSubmit
                    ? "✓ Meets 100% completion requirement"
                    : `${Math.max(0, MIN_LESSONS_CHARS - totalChars)} more chars to unlock 100%`}
                </span>
              </div>
            </section>

            {/* =========================================================== */}
            {/* SECTION 3: CONCRETE ACTION COMMITMENTS                      */}
            {/* =========================================================== */}
            <section className="rounded-2xl border ml-hairline bg-surface p-5 shadow-2xs sm:p-6">
              <div>
                <label
                  htmlFor="reflect-actions"
                  className="flex items-center gap-2 font-display text-lg font-medium text-ink-900"
                >
                  <Target size={17} className="text-forest-600" />
                  3. Concrete Action Commitments
                </label>
                <p className="mt-0.5 text-xs text-ink-500">
                  Put one actionable commitment per line — habits, decisions, or changes you&apos;ll actually live out.
                </p>
              </div>

              <AutoTextarea
                id="reflect-actions"
                textareaRef={actionsRef}
                minHeight={120}
                value={actionCommitments}
                onChange={(v) => {
                  setActionCommitments(v);
                  scheduleAutoSave({
                    coreThesis,
                    lessonsLearned,
                    actionCommitments: v,
                    rating,
                  });
                }}
                placeholder="• One specific habit or change I will start this week…&#10;• A decision I will act on…"
                className="mt-3.5 w-full resize-none rounded-xl border ml-hairline bg-parchment-50/70 px-4 py-3 text-[15px] leading-relaxed text-ink-900 placeholder:text-ink-400 focus:border-forest-600/60 focus:bg-surface focus:outline-none"
              />

              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-600">
                <input
                  type="checkbox"
                  checked={pushActionsToCoach}
                  onChange={(e) => setPushActionsToCoach(e.target.checked)}
                  className="h-3.5 w-3.5 accent-forest-600"
                />
                Automatically add each action line to my Coach &amp; Actions checklist when I complete this book
              </label>
            </section>

            {/* =========================================================== */}
            {/* SECTION 4: RATING & MASTERY SEAL                            */}
            {/* =========================================================== */}
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border ml-hairline bg-surface p-5 shadow-2xs sm:p-6">
              <div>
                <p className="font-display text-base font-medium text-ink-900">
                  4. How impactful was this book?
                </p>
                <div className="mt-2 flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        const next = rating === n ? null : n;
                        setRating(next);
                        scheduleAutoSave({
                          coreThesis,
                          lessonsLearned,
                          actionCommitments,
                          rating: next,
                        });
                      }}
                      className="rounded-lg p-1 text-gold-500 transition-transform hover:scale-110"
                      aria-label={`${n} stars`}
                    >
                      <Star
                        size={24}
                        fill={rating && n <= rating ? "currentColor" : "transparent"}
                        className={rating && n <= rating ? "" : "opacity-30"}
                      />
                    </button>
                  ))}
                  {rating && (
                    <span className="ml-2 font-mono text-xs font-semibold text-ink-600">
                      {rating}/5
                    </span>
                  )}
                </div>
              </div>

              <div className="hidden items-center gap-2.5 lg:flex">
                <button
                  type="button"
                  disabled={savingExplicit}
                  onClick={() => void handleSaveDraftClick()}
                  className="inline-flex items-center gap-1.5 rounded-xl border ml-hairline bg-parchment-50 px-4 py-2.5 text-xs font-semibold text-ink-800 hover:bg-parchment-100 disabled:opacity-50"
                >
                  <Save size={14} />
                  {savingExplicit ? "Saving…" : "Save Draft"}
                </button>
                <button
                  type="button"
                  disabled={submitting || !canSubmit}
                  onClick={() => void handleSubmit()}
                  className={
                    "inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors " +
                    (canSubmit && !submitting
                      ? "bg-forest-600 hover:bg-forest-700"
                      : "cursor-not-allowed bg-ink-400/60")
                  }
                >
                  <Award size={15} />
                  {submitting
                    ? "Completing…"
                    : isAlreadyCompleted
                      ? "Update Mastery Reflection"
                      : "Complete Book & Unlock 100%"}
                </button>
              </div>
            </section>

            {/* Quick Link back to Reader */}
            <div className="flex items-center justify-between text-xs text-ink-500">
              <Link
                href={`/book/${book.id}/read`}
                onClick={() => {
                  if (dirtyRef.current) void flushCloudDraft();
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-oxblood-700 hover:underline"
              >
                <BookOpen size={13} />
                Re-open book reader
              </Link>
              <Link
                href={`/book/${book.id}/notes`}
                onClick={() => {
                  if (dirtyRef.current) void flushCloudDraft();
                }}
                className="font-semibold text-ink-600 hover:text-ink-900 hover:underline"
              >
                View full book notebook →
              </Link>
            </div>
          </div>
        </main>
      </div>

      {/* ================================================================= */}
      {/* MOBILE STICKY BOTTOM ACTION BAR (THUMB-FRIENDLY!)                 */}
      {/* ================================================================= */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t ml-hairline bg-surface/95 px-3 py-2.5 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <button
            type="button"
            disabled={savingExplicit}
            onClick={() => void handleSaveDraftClick()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border ml-hairline bg-parchment-50 py-2.5 text-xs font-semibold text-ink-800 active:scale-[0.99] disabled:opacity-50"
          >
            <Save size={14} />
            {savingExplicit ? "Saving…" : "Save Draft"}
          </button>
          <button
            type="button"
            disabled={submitting || !canSubmit}
            onClick={() => void handleSubmit()}
            className={
              "inline-flex flex-[1.4] items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold text-white shadow-sm active:scale-[0.99] " +
              (canSubmit && !submitting
                ? "bg-forest-600 hover:bg-forest-700"
                : "cursor-not-allowed bg-ink-400/60")
            }
          >
            <Award size={14} />
            {submitting
              ? "Completing…"
              : isAlreadyCompleted
                ? "Update (100%)"
                : "Complete (100%)"}
          </button>
        </div>
      </div>
    </div>
  );
}
