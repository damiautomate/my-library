"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useParams, useRouter, notFound } from "next/navigation";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Highlighter,
  List,
  Loader2,
  MessageSquarePlus,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Plus,
  Quote,
  Save,
  Search,
  Sparkles,
  Star,
  Target,
  X,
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
  saveCompletionReflectionDraft,
  submitCompletionReflection,
  watchProgress,
} from "@/lib/progress";
import { ROOMS } from "@/lib/taxonomy";
import type {
  Book,
  CompletionReflection,
  Highlight,
  Note,
  ReadingProgressDoc,
} from "@/lib/types";

const MIN_LESSONS_CHARS = 40;

const REFLECTION_STARTERS = [
  {
    label: "Key Truth",
    prompt: "Key truth that stood out:",
  },
  {
    label: "What Challenged Me",
    prompt: "What challenged my thinking:",
  },
  {
    label: "What Shifted In Me",
    prompt: "What shifted in me:",
  },
  {
    label: "Don't Forget",
    prompt: "Truth I must not forget:",
  },
  {
    label: "Open Question",
    prompt: "Question I'm still pondering:",
  },
];

function localDraftKey(userId: string, bookId: string): string {
  return `ml.reflectionDraft.${userId}.${bookId}`;
}

function localScrollKey(userId: string, bookId: string): string {
  return `ml.reflectScroll.${userId || "anon"}.${bookId}`;
}

interface SavedReflectScroll {
  write: number;
  vault: number;
  tab: "write" | "vault";
}

function readSavedScroll(userId: string, bookId: string): SavedReflectScroll {
  if (typeof window === "undefined" || !bookId) {
    return { write: 0, vault: 0, tab: "write" };
  }
  try {
    const raw = window.localStorage.getItem(localScrollKey(userId, bookId));
    if (raw) {
      const p = JSON.parse(raw) as Partial<SavedReflectScroll>;
      return {
        write: typeof p.write === "number" && p.write >= 0 ? p.write : 0,
        vault: typeof p.vault === "number" && p.vault >= 0 ? p.vault : 0,
        tab: p.tab === "vault" ? "vault" : "write",
      };
    }
  } catch {}
  return { write: 0, vault: 0, tab: "write" };
}

function writeSavedScroll(
  userId: string,
  bookId: string,
  state: SavedReflectScroll,
): void {
  if (typeof window === "undefined" || !bookId) return;
  try {
    window.localStorage.setItem(
      localScrollKey(userId, bookId),
      JSON.stringify(state),
    );
  } catch {}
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

/**
 * Zero-scroll-jump auto-expanding editorial textarea.
 * Uses a CSS Grid invisible mirror in the exact same grid cell so height grows
 * natively without EVER resetting `style.height = "auto"` (which causes browser
 * scroll containers to jump upward while typing!).
 */
function EditorialTextarea({
  id,
  value,
  onChange,
  placeholder,
  minHeight = 120,
  textareaRef,
  className = "",
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minHeight?: number;
  textareaRef?: React.RefObject<HTMLTextAreaElement>;
  className?: string;
}) {
  return (
    <div className="grid w-full">
      <div
        aria-hidden="true"
        style={{ minHeight }}
        className={`pointer-events-none invisible col-start-1 row-start-1 whitespace-pre-wrap break-words ${className}`}
      >
        {value ? `${value}\n ` : `${placeholder ?? ""}\n `}
      </div>
      <textarea
        id={id}
        ref={textareaRef}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ minHeight }}
        className={`col-start-1 row-start-1 w-full resize-none overflow-hidden ${className}`}
      />
    </div>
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

  // Studio layout & preserved independent scroll positions
  const [mobileTab, setMobileTab] = useState<"write" | "vault">("write");
  const [desktopVaultOpen, setDesktopVaultOpen] = useState(true);
  const [promptsOpen, setPromptsOpen] = useState(false);

  const writeScrollContainerRef = useRef<HTMLDivElement>(null);
  const vaultScrollContainerRef = useRef<HTMLDivElement>(null);
  const savedWriteScrollRef = useRef<number>(0);
  const savedVaultScrollRef = useRef<number>(0);
  const writeScrollRestoredRef = useRef<boolean>(false);
  const vaultScrollRestoredRef = useRef<boolean>(false);
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mobileTabRef = useRef<"write" | "vault">("write");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Vault controls
  const [search, setSearch] = useState("");
  const [filterKind, setFilterKind] = useState<
    "all" | "starred" | "highlights" | "box" | "notes" | "actions"
  >("all");
  const [sortOrder, setSortOrder] = useState<"page" | "newest">("page");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);

  // Inline note editing on ANY highlight card in Vault!
  const [editingCardKey, setEditingCardKey] = useState<string | null>(null);
  const [editingCardDraft, setEditingCardDraft] = useState("");
  const [savingCardNote, setSavingCardNote] = useState(false);

  // Standalone quick note creator inside Vault
  const [newVaultNoteOpen, setNewVaultNoteOpen] = useState(false);
  const [newVaultNoteBody, setNewVaultNoteBody] = useState("");
  const [newVaultNotePage, setNewVaultNotePage] = useState("");
  const [savingNewVaultNote, setSavingNewVaultNote] = useState(false);

  // Quick-add single action commitment input
  const [quickActionLine, setQuickActionLine] = useState("");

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
  const [justSavedFlash, setJustSavedFlash] = useState(false);
  const [exitingHref, setExitingHref] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dirtyRef = useRef(false);
  const draftSeqRef = useRef(0);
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
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  const persistScrollState = useCallback(
    (immediate = false) => {
      if (!bookId) return;
      const snapshot: SavedReflectScroll = {
        write: savedWriteScrollRef.current,
        vault: savedVaultScrollRef.current,
        tab: mobileTabRef.current,
      };
      if (immediate) {
        if (scrollSaveTimerRef.current) {
          clearTimeout(scrollSaveTimerRef.current);
          scrollSaveTimerRef.current = null;
        }
        writeSavedScroll(userId, bookId, snapshot);
        return;
      }
      if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = setTimeout(() => {
        scrollSaveTimerRef.current = null;
        writeSavedScroll(userId, bookId, {
          write: savedWriteScrollRef.current,
          vault: savedVaultScrollRef.current,
          tab: mobileTabRef.current,
        });
      }, 150);
    },
    [userId, bookId],
  );

  // Load saved scroll positions + active tab on mount / refresh!
  useEffect(() => {
    if (!bookId) return;
    const saved = readSavedScroll(userId, bookId);
    savedWriteScrollRef.current = saved.write;
    savedVaultScrollRef.current = saved.vault;
    writeScrollRestoredRef.current = saved.write <= 0;
    vaultScrollRestoredRef.current = saved.vault <= 0;
    mobileTabRef.current = saved.tab;
    setMobileTab(saved.tab);
  }, [userId, bookId]);

  // Switch mobile tabs while preserving EXACT scroll position in BOTH panes (in-memory + localStorage)!
  const switchMobileTab = useCallback(
    (next: "write" | "vault") => {
      if (next === mobileTab) return;
      if (mobileTab === "write" && writeScrollContainerRef.current) {
        savedWriteScrollRef.current = writeScrollContainerRef.current.scrollTop;
      } else if (mobileTab === "vault" && vaultScrollContainerRef.current) {
        savedVaultScrollRef.current = vaultScrollContainerRef.current.scrollTop;
      }
      mobileTabRef.current = next;
      persistScrollState(true);
      setMobileTab(next);
    },
    [mobileTab, persistScrollState],
  );

  // Restore scrollTop synchronously before paint whenever mobileTab changes!
  useLayoutEffect(() => {
    const restore = () => {
      if (mobileTab === "write" && writeScrollContainerRef.current) {
        writeScrollContainerRef.current.scrollTop = savedWriteScrollRef.current;
      } else if (mobileTab === "vault" && vaultScrollContainerRef.current) {
        vaultScrollContainerRef.current.scrollTop = savedVaultScrollRef.current;
      }
    };
    restore();
    const raf = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(raf);
  }, [mobileTab]);

  // Reload-proof Write Pane scroll restore (fires once pane is visible & reflection content actually hydrates!)
  useEffect(() => {
    if (!book || writeScrollRestoredRef.current) return;
    const target = savedWriteScrollRef.current;
    if (target <= 0) {
      writeScrollRestoredRef.current = true;
      return;
    }
    const contentReady = Boolean(
      progress !== null ||
        appliedTsRef.current >= 0 ||
        coreThesis ||
        lessonsLearned ||
        actionCommitments,
    );
    const apply = (finalizeIfReady: boolean) => {
      const el = writeScrollContainerRef.current;
      if (!el || el.clientHeight <= 0) return; // Hidden tab on mobile — wait until visible!
      if (el.scrollHeight > el.clientHeight + 20) {
        el.scrollTop = target;
        const maxScrollable = el.scrollHeight - el.clientHeight;
        if (Math.abs(el.scrollTop - target) <= 40 || maxScrollable >= target - 20) {
          writeScrollRestoredRef.current = true;
          return;
        }
      }
      if (finalizeIfReady && contentReady) {
        writeScrollRestoredRef.current = true;
      }
    };
    const raf = requestAnimationFrame(() => apply(false));
    const t1 = setTimeout(() => apply(false), 140);
    const t2 = setTimeout(() => apply(true), 520);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [book, progress, coreThesis, lessonsLearned, actionCommitments, mobileTab]);

  // Reload-proof Vault Pane scroll restore (fires once pane is visible & highlights/notes hydrate from Firestore!)
  useEffect(() => {
    if (!book || vaultScrollRestoredRef.current) return;
    const target = savedVaultScrollRef.current;
    if (target <= 0) {
      vaultScrollRestoredRef.current = true;
      return;
    }
    if (notes.length === 0 && (progress?.highlights?.length ?? 0) === 0) return;
    const apply = (finalize: boolean) => {
      const el = vaultScrollContainerRef.current;
      if (!el || el.clientHeight <= 0) return; // Hidden tab on mobile — wait until visible!
      if (el.scrollHeight > el.clientHeight + 20) {
        el.scrollTop = target;
        const maxScrollable = el.scrollHeight - el.clientHeight;
        if (Math.abs(el.scrollTop - target) <= 40 || maxScrollable >= target - 20) {
          vaultScrollRestoredRef.current = true;
          return;
        }
      }
      if (finalize) {
        vaultScrollRestoredRef.current = true;
      }
    };
    const raf = requestAnimationFrame(() => apply(false));
    const t1 = setTimeout(() => apply(false), 140);
    const t2 = setTimeout(() => apply(true), 520);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [book, notes.length, progress?.highlights?.length, mobileTab]);

  // Load book, progress & book notes
  useEffect(() => {
    if (!bookId) return;
    let cancelled = false;
    getBook(bookId)
      .then((b) => {
        if (!cancelled) setBook(b);
      })
      .catch(() => {
        if (!cancelled) setBook(null);
      });
    return () => {
      cancelled = true;
    };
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

  const flushCloudDraft = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!userId || !bookId) return { ok: false, error: "Not signed in" };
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
    const saveSeq = draftSeqRef.current;
    if (hasAnyReflectionText(payload)) {
      writeLocalDraft(userId, bookId, payload);
    }
    setDraftStatus("saving");
    try {
      await Promise.race([
        saveCompletionReflectionDraft(userId, bookId, payload),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Cloud save timed out — draft kept safely on this device")), 8000),
        ),
      ]);
      // Only clear dirtyRef if no newer keystrokes happened while this cloud write was in flight!
      if (draftSeqRef.current === saveSeq) {
        dirtyRef.current = false;
        setDraftStatus("saved");
        setLastSavedAt(payload.draft_updated_at ?? Date.now());
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[reflect] cloud save failed:", msg);
      setDraftStatus("error");
      return { ok: false, error: msg };
    }
  }, [userId, bookId]);

  useEffect(() => {
    const onVisChange = () => {
      if (document.visibilityState === "hidden") {
        persistScrollState(true);
        if (dirtyRef.current) void flushCloudDraft();
      }
    };
    const onBeforeUnload = () => {
      persistScrollState(true);
    };
    document.addEventListener("visibilitychange", onVisChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onBeforeUnload);
      const hadPending = Boolean(draftTimerRef.current);
      if (draftTimerRef.current) {
        clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      // If the user navigated back within the 1.2s debounce window, flush the unsaved cloud draft immediately
      if ((dirtyRef.current || hadPending) && userId && bookId) {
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
        void saveCompletionReflectionDraft(userId, bookId, payload).catch(() => {});
      }
    };
  }, [flushCloudDraft, persistScrollState, userId, bookId]);

  const scheduleAutoSave = useCallback(
    (next: {
      coreThesis: string;
      lessonsLearned: string;
      actionCommitments: string;
      rating: number | null;
    }) => {
      if (!userId || !bookId) return;
      dirtyRef.current = true;
      const mySeq = ++draftSeqRef.current;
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
        void saveCompletionReflectionDraft(userId, bookId, payload)
          .then(() => {
            if (draftSeqRef.current === mySeq) {
              dirtyRef.current = false;
              setDraftStatus("saved");
              setLastSavedAt(payload.draft_updated_at ?? Date.now());
            }
          })
          .catch((err) => {
            console.error("[reflect] auto-save failed:", err);
            if (draftSeqRef.current === mySeq) setDraftStatus("error");
          });
      }, 1200);
    },
    [userId, bookId],
  );

  // Unified vault data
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

  const combinedReflectionLower = useMemo(
    () =>
      `${coreThesis}\n${lessonsLearned}\n${actionCommitments}`.toLowerCase(),
    [coreThesis, lessonsLearned, actionCommitments],
  );

  const isTextCaptured = useCallback(
    (quote?: string | null, body?: string | null) => {
      const qProbe = (quote?.trim() || "").slice(0, 32).toLowerCase();
      const bProbe = (body?.trim() || "").slice(0, 32).toLowerCase();
      return (
        (qProbe.length >= 12 && combinedReflectionLower.includes(qProbe)) ||
        (bProbe.length >= 12 && combinedReflectionLower.includes(bProbe))
      );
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

  const totalChars = lessonsLearned.trim().length;
  const wordCount = lessonsLearned.trim()
    ? lessonsLearned.trim().split(/\s+/).length
    : 0;
  const unlockPct = Math.min(
    100,
    Math.round((totalChars / MIN_LESSONS_CHARS) * 100),
  );
  const isAlreadyCompleted = Boolean(progress?.completion_reflection?.completed_at);
  const canSubmit = totalChars >= MIN_LESSONS_CHARS;
  const totalMinutes = Math.round(progress?.total_minutes_spent ?? 0);

  // Capture text cleanly from Vault -> Writing Canvas
  const captureToSection = useCallback(
    (
      target: "thesis" | "lessons" | "actions",
      text: string,
      page?: number | null,
      toastOverride?: string,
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
        showToast(toastOverride ?? "Added to Core Idea ✓");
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
        showToast(toastOverride ?? "Added to Action Commitments ✓");
      } else {
        const block = `${prefix}${cleaned}`;
        const next = lessonsLearned.trim()
          ? `${lessonsLearned.trimEnd()}\n\n${block}`
          : block;
        setLessonsLearned(next);
        if (errorMsg) setErrorMsg(null);
        scheduleAutoSave({
          coreThesis,
          lessonsLearned: next,
          actionCommitments,
          rating,
        });
        showToast(toastOverride ?? "Added to Everything You Learned ✓");
      }
    },
    [
      coreThesis,
      lessonsLearned,
      actionCommitments,
      rating,
      errorMsg,
      scheduleAutoSave,
      showToast,
    ],
  );

  // Insert formatting token cleanly at cursor inside Lessons editor (NO scroll jump!)
  const insertAtLessonsCursor = (snippet: string) => {
    const el = lessonsRef.current;
    if (!el) {
      const next = lessonsLearned.trim()
        ? `${lessonsLearned.trimEnd()}${snippet}`
        : snippet.trimStart();
      setLessonsLearned(next);
      scheduleAutoSave({
        coreThesis,
        lessonsLearned: next,
        actionCommitments,
        rating,
      });
      return;
    }
    const start = el.selectionStart ?? lessonsLearned.length;
    const end = el.selectionEnd ?? lessonsLearned.length;
    const before = lessonsLearned.slice(0, start);
    const after = lessonsLearned.slice(end);
    const next = `${before}${snippet}${after}`;
    setLessonsLearned(next);
    if (errorMsg) setErrorMsg(null);
    scheduleAutoSave({
      coreThesis,
      lessonsLearned: next,
      actionCommitments,
      rating,
    });
    const nextPos = start + snippet.length;
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  // Save inline note directly on a `book_notes` highlight card (optionally also send to Writing!)
  const handleSaveCardNote = async (
    note: Note,
    alsoSendToWriting: boolean,
  ) => {
    const trimmed = editingCardDraft.trim();
    setSavingCardNote(true);
    try {
      await updateNote(note.id, { body: trimmed });
      setEditingCardKey(null);
      setEditingCardDraft("");
      if (alsoSendToWriting) {
        const combined = note.quote?.trim()
          ? `“${note.quote.trim()}”\n→ ${trimmed}`
          : trimmed;
        captureToSection(
          "lessons",
          combined,
          note.anchor?.page,
          "Note saved & added to your writing ✓",
        );
      } else {
        showToast("Note saved on highlight ✓");
      }
    } catch {
      showToast("Could not save note — please try again.");
    } finally {
      setSavingCardNote(false);
    }
  };

  // Save inline note on a legacy highlight (promotes into `book_notes` so it lives permanently!)
  const handleSaveLegacyHighlightNote = async (
    hl: Highlight,
    alsoSendToWriting: boolean,
  ) => {
    if (!userId || !book) return;
    const trimmed = editingCardDraft.trim();
    if (!trimmed) return;
    setSavingCardNote(true);
    try {
      await createNote(userId, book.id, {
        type: "insight",
        color: "#E8C766",
        quote: hl.text,
        body: trimmed,
        done: null,
        life_domain: book.life_domains?.[0] ?? null,
        anchor: { ...emptyAnchor("pdf"), page: hl.page ?? null },
      });
      setEditingCardKey(null);
      setEditingCardDraft("");
      if (alsoSendToWriting) {
        captureToSection(
          "lessons",
          `“${hl.text.trim()}”\n→ ${trimmed}`,
          hl.page,
          "Note saved & added to your writing ✓",
        );
      } else {
        showToast("Note saved to book notebook ✓");
      }
    } catch {
      showToast("Could not save note — please try again.");
    } finally {
      setSavingCardNote(false);
    }
  };

  // Create standalone note directly from Vault header
  const handleCreateVaultNote = async (alsoSendToWriting: boolean) => {
    if (!userId || !book || !newVaultNoteBody.trim() || savingNewVaultNote) {
      return;
    }
    const body = newVaultNoteBody.trim();
    const pg = Number(newVaultNotePage) > 0 ? Number(newVaultNotePage) : null;
    setSavingNewVaultNote(true);
    try {
      await createNote(userId, book.id, {
        type: "reflection",
        color: "#E8C766",
        quote: "",
        body,
        done: null,
        life_domain: book.life_domains?.[0] ?? null,
        anchor: { ...emptyAnchor("manual"), page: pg },
      });
      setNewVaultNoteBody("");
      setNewVaultNotePage("");
      setNewVaultNoteOpen(false);
      if (alsoSendToWriting) {
        captureToSection(
          "lessons",
          body,
          pg,
          "Note saved & added to your writing ✓",
        );
      } else {
        showToast("Note added to book vault ✓");
      }
    } catch {
      showToast("Could not add note.");
    } finally {
      setSavingNewVaultNote(false);
    }
  };

  const handleAddQuickAction = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickActionLine.trim();
    if (!cleaned) return;
    const next = actionCommitments.trim()
      ? `${actionCommitments.trimEnd()}\n• ${cleaned}`
      : `• ${cleaned}`;
    setActionCommitments(next);
    setQuickActionLine("");
    scheduleAutoSave({
      coreThesis,
      lessonsLearned,
      actionCommitments: next,
      rating,
    });
    showToast("Commitment added ✓");
  };

  const handleSaveDraftClick = async () => {
    if (savingExplicit || exitingHref) return;
    setErrorMsg(null);
    setSavingExplicit(true);
    const res = await flushCloudDraft();
    setSavingExplicit(false);
    if (res.ok) {
      setJustSavedFlash(true);
      showToast("Draft saved to cloud & device ✓");
      setTimeout(() => setJustSavedFlash(false), 2400);
    } else {
      setErrorMsg(
        `Saved safely on this device, but cloud sync reported: ${res.error || "network error"} — tap Save Draft to retry.`,
      );
    }
  };

  /** Always flushes any pending draft to Firestore & device BEFORE exiting so nothing is ever lost! */
  const handleExitTo = async (href: string) => {
    if (exitingHref || submitting) return;
    const hasDraft = hasAnyReflectionText({
      core_thesis: latestStateRef.current.coreThesis,
      lessons_learned: latestStateRef.current.lessonsLearned,
      action_commitments: latestStateRef.current.actionCommitments,
    });
    if (dirtyRef.current || draftStatus === "saving" || (hasDraft && draftStatus !== "saved")) {
      setExitingHref(href);
      await flushCloudDraft();
      setExitingHref(null);
    }
    router.push(href);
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
      "## Core Idea",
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
      showToast("Copied Markdown synthesis + highlights ✓");
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {}
  };

  const handleSubmit = async () => {
    if (!book || !userId || submitting) return;
    if (!canSubmit) {
      switchMobileTab("write");
      setErrorMsg(
        `Write at least ${MIN_LESSONS_CHARS} characters under "Everything You Learned" to unlock 100% completion.`,
      );
      requestAnimationFrame(() => lessonsRef.current?.focus());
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
      <div className="flex h-[100dvh] items-center justify-center bg-parchment-50">
        <div className="flex items-center gap-2.5 text-sm text-ink-500">
          <Loader2 size={18} className="animate-spin text-oxblood-600" />
          Opening Reflection Studio…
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
          : "Ready";

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-parchment-50 text-ink-900">
      {/* ================================================================= */}
      {/* CALM EDITORIAL TOP BAR                                            */}
      {/* ================================================================= */}
      <header className="z-30 shrink-0 border-b ml-hairline bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left: Back (Awaits Save Before Exiting!) + Title + Save State */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              disabled={exitingHref !== null}
              onClick={() => void handleExitTo(`/book/${book.id}`)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100 disabled:opacity-50"
            >
              <ArrowLeft size={14} />
              <span>{exitingHref ? "Saving…" : "Exit"}</span>
            </button>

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
                  {isAlreadyCompleted ? "100% Mastered" : "Reflection Studio"}
                </span>
              </div>
              <p className="flex items-center gap-1.5 text-[11px] text-ink-500">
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
                <span>· {wordCount}w</span>
              </p>
            </div>
          </div>

          {/* Right: Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setDesktopVaultOpen((v) => !v)}
              className="hidden items-center gap-1.5 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-parchment-100 lg:inline-flex"
            >
              {desktopVaultOpen ? (
                <>
                  <PanelLeftClose size={14} />
                  Zen Writing
                </>
              ) : (
                <>
                  <PanelLeftOpen size={14} />
                  Highlights ({totalVaultCount})
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              title="Copy reflection + highlights as Markdown"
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
              disabled={savingExplicit || exitingHref !== null}
              onClick={() => void handleSaveDraftClick()}
              className={
                "hidden items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 lg:inline-flex " +
                (justSavedFlash
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "ml-hairline bg-surface text-ink-800 hover:bg-parchment-100")
              }
            >
              {justSavedFlash ? <Check size={13} /> : <Save size={13} />}
              {savingExplicit ? "Saving…" : justSavedFlash ? "Saved!" : "Save Draft"}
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
        {/* MOBILE 2-TAB SEGMENTED SWITCHER (SCROLL-MEMORY PRESERVED!)      */}
        {/* =============================================================== */}
        <div className="border-t ml-hairline bg-parchment-50/90 px-3 py-2 lg:hidden">
          <div className="mx-auto grid max-w-xl grid-cols-2 gap-1 rounded-xl bg-parchment-200/75 p-1">
            <button
              type="button"
              onClick={() => switchMobileTab("write")}
              className={
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all " +
                (mobileTab === "write"
                  ? "bg-surface text-ink-900 shadow-sm"
                  : "text-ink-600")
              }
            >
              <PenLine size={13} className="text-oxblood-600" />
              Write
              {wordCount > 0 && (
                <span className="rounded-full bg-oxblood-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-oxblood-700">
                  {wordCount}w
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => switchMobileTab("vault")}
              className={
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all " +
                (mobileTab === "vault"
                  ? "bg-surface text-ink-900 shadow-sm"
                  : "text-ink-600")
              }
            >
              <Highlighter size={13} className="text-amber-600" />
              Highlights &amp; Notes ({totalVaultCount})
            </button>
          </div>
        </div>
      </header>

      {/* High-Contrast Top-Anchored Toast (visible in Light, Warm & Dark modes, never behind tabs or keyboard!) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-[116px] z-[80] w-max max-w-[calc(100vw-24px)] -translate-x-1/2 lg:top-[68px]"
        >
          <div className="flex items-center gap-2 rounded-full border border-emerald-400/50 bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-[0_10px_28px_rgba(0,0,0,0.35)]">
            <CheckCircle2 size={15} className="shrink-0 text-emerald-200" />
            <span className="truncate">{toast}</span>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* INDEPENDENT SCROLLING DUAL-PANE STUDIO                            */}
      {/* ================================================================= */}
      <div className="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 lg:grid lg:grid-cols-12">
        {/* =============================================================== */}
        {/* LEFT PANE: BOOK HIGHLIGHTS & NOTES VAULT                        */}
        {/* =============================================================== */}
        <aside
          className={
            "min-h-0 flex-1 flex-col border-r ml-hairline bg-parchment-50/80 " +
            (mobileTab === "vault" ? "flex " : "hidden ") +
            (desktopVaultOpen ? "lg:col-span-5 lg:flex" : "lg:hidden")
          }
        >
          {/* Compact, High-Density Vault Toolbar (leaves 80%+ screen for actual highlights!) */}
          <div className="shrink-0 space-y-2.5 border-b ml-hairline bg-surface/90 px-3.5 py-3 backdrop-blur-sm sm:px-4">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-2.5 text-ink-400"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search highlights, notes, chapters…"
                  className="w-full rounded-xl border ml-hairline bg-parchment-50 py-2 pl-9 pr-3 text-xs text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:bg-surface focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() =>
                  setSortOrder((s) => (s === "page" ? "newest" : "page"))
                }
                className="shrink-0 rounded-xl border ml-hairline bg-parchment-50 px-2.5 py-2 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                title="Change sort order"
              >
                {sortOrder === "page" ? "Page" : "Newest"}
              </button>

              <button
                type="button"
                onClick={() => setNewVaultNoteOpen((v) => !v)}
                className={
                  "inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition-colors " +
                  (newVaultNoteOpen
                    ? "border-oxblood-600 bg-oxblood-600 text-white"
                    : "border-oxblood-600/30 bg-oxblood-50 text-oxblood-700 hover:bg-oxblood-100")
                }
              >
                <Plus size={12} />
                Note
              </button>
            </div>

            {/* Inline Quick-Create Note Drawer inside Vault */}
            {newVaultNoteOpen && (
              <div className="space-y-2 rounded-xl border border-oxblood-600/25 bg-parchment-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-ink-800">
                    New Note for {book.title}
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={newVaultNotePage}
                    onChange={(e) => setNewVaultNotePage(e.target.value)}
                    placeholder="Page #"
                    className="w-20 rounded-lg border ml-hairline bg-surface px-2 py-1 text-[11px] text-ink-800 focus:border-oxblood-600 focus:outline-none"
                  />
                </div>
                <textarea
                  rows={2}
                  value={newVaultNoteBody}
                  onChange={(e) => setNewVaultNoteBody(e.target.value)}
                  placeholder="Write an insight, thought, or question about this book…"
                  className="w-full resize-none rounded-xl border ml-hairline bg-surface px-3 py-2 text-[14px] leading-relaxed text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewVaultNoteOpen(false)}
                    className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-ink-500 hover:bg-parchment-200/60"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingNewVaultNote || !newVaultNoteBody.trim()}
                    onClick={() => void handleCreateVaultNote(false)}
                    className="rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-800 hover:bg-parchment-100 disabled:opacity-45"
                  >
                    Save to Vault
                  </button>
                  <button
                    type="button"
                    disabled={savingNewVaultNote || !newVaultNoteBody.trim()}
                    onClick={() => void handleCreateVaultNote(true)}
                    className="rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700 disabled:opacity-45"
                  >
                    Save &amp; Add to Writing →
                  </button>
                </div>
              </div>
            )}

            {/* Filter Chips + Captured Counter */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    { id: "all", label: `All (${totalVaultCount})` },
                    { id: "starred", label: "★ Starred" },
                    { id: "highlights", label: "Highlights" },
                    { id: "box", label: "Boxes" },
                    { id: "notes", label: "My Notes" },
                    { id: "actions", label: "Actions" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterKind(f.id)}
                    className={
                      "shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors " +
                      (filterKind === f.id
                        ? "border-transparent bg-ink-900 text-surface"
                        : "ml-hairline bg-surface text-ink-600 hover:bg-parchment-100")
                    }
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {capturedCount > 0 && (
                <span className="hidden shrink-0 font-mono text-[10.5px] font-semibold text-forest-700 sm:inline">
                  {capturedCount} used
                </span>
              )}
            </div>
          </div>

          {/* Independently Scrollable Vault List (Scroll Position Preserved Across Tabs & Reloads!) */}
          <div
            ref={vaultScrollContainerRef}
            onTouchStart={() => {
              vaultScrollRestoredRef.current = true;
            }}
            onWheel={() => {
              vaultScrollRestoredRef.current = true;
            }}
            onScroll={(e) => {
              if (!vaultScrollRestoredRef.current) return;
              savedVaultScrollRef.current = e.currentTarget.scrollTop;
              persistScrollState(false);
            }}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3.5 pb-28 sm:p-4 lg:pb-10"
          >
            {filteredNotes.length === 0 &&
            (filterKind !== "all" || legacyHighlights.length === 0) ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed ml-hairline bg-surface/60 px-6 py-12 text-center">
                <Highlighter
                  size={24}
                  className="mb-2 text-ink-400 opacity-50"
                />
                <p className="text-sm font-semibold text-ink-700">
                  No matching highlights or notes
                </p>
                <p className="mt-1 text-xs text-ink-500">
                  Clear your filter or tap <strong>+ Note</strong> above to capture a fresh thought.
                </p>
              </div>
            ) : (
              <>
                {filteredNotes.map((n) => {
                  const cardKey = `note:${n.id}`;
                  const isEditingThis = editingCardKey === cardKey;
                  const captured = isTextCaptured(n.quote, n.body);
                  const isLong =
                    (n.quote?.length ?? 0) > 280 || (n.body?.length ?? 0) > 280;
                  const expanded = expandedIds.has(n.id);
                  const captureText = n.body?.trim()
                    ? n.quote?.trim()
                      ? `“${n.quote.trim()}”\n→ ${n.body.trim()}`
                      : n.body.trim()
                    : `“${(n.quote ?? "").trim()}”`;

                  return (
                    <article
                      key={n.id}
                      className={
                        "relative overflow-hidden rounded-2xl border bg-surface p-3.5 shadow-2xs transition-colors " +
                        (captured
                          ? "border-forest-600/35 bg-forest-50/20"
                          : "ml-hairline")
                      }
                    >
                      {/* Highlight Color Accent Stripe */}
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 top-0 w-1"
                        style={{ backgroundColor: n.color || "#E8C766" }}
                      />

                      <div className="pl-2.5">
                        {/* Meta Header */}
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

                          <div className="flex shrink-0 items-center gap-1">
                            {captured && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-forest-50 px-2 py-0.5 text-[10px] font-bold text-forest-700">
                                <Check size={10} /> In writing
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

                        {/* Author's Quote */}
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

                        {/* Reader's Attached Personal Note */}
                        {!isEditingThis && n.body?.trim() && (
                          <div className="mt-2.5 rounded-r-xl border-l-2 border-oxblood-600/45 bg-parchment-50/90 px-3 py-2">
                            <p className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-oxblood-700">
                              Your Note
                            </p>
                            <p
                              className={
                                "mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-900 " +
                                (!expanded && isLong ? "line-clamp-4" : "")
                              }
                            >
                              {n.body.trim()}
                            </p>
                          </div>
                        )}

                        {isLong && !isEditingThis && (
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
                            className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-oxblood-700 hover:underline"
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

                        {/* Inline Add / Edit Note Composer right on the Highlight Card! */}
                        {isEditingThis && (
                          <div className="mt-2.5 space-y-2 rounded-xl border border-oxblood-600/30 bg-parchment-50 p-2.5">
                            <textarea
                              autoFocus
                              rows={3}
                              value={editingCardDraft}
                              onChange={(e) => setEditingCardDraft(e.target.value)}
                              placeholder="Add your thought, reflection, or application on this highlight…"
                              className="w-full resize-none rounded-lg border ml-hairline bg-surface px-3 py-2 text-[15px] leading-relaxed text-ink-900 placeholder:text-ink-400 focus:border-oxblood-600 focus:outline-none"
                            />
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCardKey(null);
                                  setEditingCardDraft("");
                                }}
                                className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-ink-500 hover:bg-parchment-200/70"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingCardNote}
                                onClick={() => void handleSaveCardNote(n, false)}
                                className="rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-800 hover:bg-parchment-100 disabled:opacity-45"
                              >
                                {savingCardNote ? "Saving…" : "Save Note"}
                              </button>
                              <button
                                type="button"
                                disabled={savingCardNote || !editingCardDraft.trim()}
                                onClick={() => void handleSaveCardNote(n, true)}
                                className="rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700 disabled:opacity-45"
                              >
                                Save &amp; Add to Writing →
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Clean Action Strip */}
                        {!isEditingThis && (
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t ml-hairline pt-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCardKey(cardKey);
                                setEditingCardDraft(n.body ?? "");
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                            >
                              <MessageSquarePlus size={11} />
                              {n.body?.trim() ? "Edit Note" : "Add Note"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                captureToSection(
                                  "lessons",
                                  captureText,
                                  n.anchor?.page,
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-oxblood-600/25 bg-oxblood-50/75 px-2.5 py-1 text-[11px] font-semibold text-oxblood-700 hover:bg-oxblood-50"
                            >
                              <Plus size={11} /> Writing
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                captureToSection(
                                  "actions",
                                  n.body?.trim() || n.quote?.trim() || "",
                                  n.anchor?.page,
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-forest-600/25 bg-forest-50/75 px-2.5 py-1 text-[11px] font-semibold text-forest-700 hover:bg-forest-50"
                            >
                              <Plus size={11} /> Action
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(captureText);
                                setCopiedCardId(n.id);
                                setTimeout(() => setCopiedCardId(null), 1400);
                              }}
                              className="ml-auto rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
                              title="Copy"
                            >
                              {copiedCardId === n.id ? (
                                <Check size={12} className="text-forest-600" />
                              ) : (
                                <Copy size={12} />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}

                {/* Legacy reading_progress.highlights (also supports Add Note & Send to Writing!) */}
                {filterKind === "all" &&
                  legacyHighlights.map((h) => {
                    const cardKey = `legacy:${h.id}`;
                    const isEditingThis = editingCardKey === cardKey;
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
                        <div className="pl-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] uppercase text-ink-500">
                              Highlight{h.page ? ` · p.${h.page}` : ""}
                            </span>
                            {captured && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-forest-50 px-2 py-0.5 text-[10px] font-bold text-forest-700">
                                <Check size={10} /> In writing
                              </span>
                            )}
                          </div>
                          <blockquote className="mt-2 font-display text-[15px] italic leading-relaxed text-ink-800">
                            “{h.text}”
                          </blockquote>

                          {isEditingThis ? (
                            <div className="mt-2.5 space-y-2 rounded-xl border border-oxblood-600/30 bg-parchment-50 p-2.5">
                              <textarea
                                autoFocus
                                rows={3}
                                value={editingCardDraft}
                                onChange={(e) =>
                                  setEditingCardDraft(e.target.value)
                                }
                                placeholder="Write your personal note on this highlight…"
                                className="w-full resize-none rounded-lg border ml-hairline bg-surface px-3 py-2 text-[15px] leading-relaxed text-ink-900 focus:border-oxblood-600 focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCardKey(null);
                                    setEditingCardDraft("");
                                  }}
                                  className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-ink-500"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    savingCardNote || !editingCardDraft.trim()
                                  }
                                  onClick={() =>
                                    void handleSaveLegacyHighlightNote(h, false)
                                  }
                                  className="rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-800"
                                >
                                  Save Note
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    savingCardNote || !editingCardDraft.trim()
                                  }
                                  onClick={() =>
                                    void handleSaveLegacyHighlightNote(h, true)
                                  }
                                  className="rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                                >
                                  Save &amp; Add to Writing →
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t ml-hairline pt-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCardKey(cardKey);
                                  setEditingCardDraft(h.note ?? "");
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                              >
                                <MessageSquarePlus size={11} /> Add Note
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  captureToSection(
                                    "lessons",
                                    `“${h.text.trim()}”`,
                                    h.page,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-oxblood-600/25 bg-oxblood-50/75 px-2.5 py-1 text-[11px] font-semibold text-oxblood-700"
                              >
                                <Plus size={11} /> Writing
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  captureToSection("actions", h.text, h.page)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-forest-600/25 bg-forest-50/75 px-2.5 py-1 text-[11px] font-semibold text-forest-700"
                              >
                                <Plus size={11} /> Action
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
              </>
            )}
          </div>
        </aside>

        {/* =============================================================== */}
        {/* RIGHT PANE: CALM LITERARY REFLECTION JOURNAL SHEET              */}
        {/* =============================================================== */}
        <main
          ref={writeScrollContainerRef}
          onTouchStart={() => {
            writeScrollRestoredRef.current = true;
          }}
          onWheel={() => {
            writeScrollRestoredRef.current = true;
          }}
          onScroll={(e) => {
            if (!writeScrollRestoredRef.current) return;
            savedWriteScrollRef.current = e.currentTarget.scrollTop;
            persistScrollState(false);
          }}
          className={
            "min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 pb-44 pt-4 sm:px-7 sm:pt-7 lg:pb-24 " +
            (mobileTab === "write" ? "block " : "hidden lg:block ") +
            (desktopVaultOpen ? "lg:col-span-7" : "lg:col-span-12")
          }
        >
          <div className="mx-auto max-w-[740px]">
            {/* Unified Editorial Paper Document Sheet */}
            <div className="rounded-3xl border ml-hairline bg-surface shadow-paper-sm">
              {/* Compact Book Masthead */}
              <div className="flex items-center gap-3.5 border-b ml-hairline px-5 py-4 sm:px-8 sm:py-5">
                <div className="h-14 w-10 shrink-0 overflow-hidden rounded-md border ml-hairline bg-parchment-200 shadow-xs sm:h-16 sm:w-11">
                  <BookCover
                    url={book.cover_url}
                    alt={book.title}
                    title={book.title}
                    authors={book.authors}
                    room={book.rooms?.[0]}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {book.rooms?.[0] && ROOMS[book.rooms[0]] && (
                      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-oxblood-700">
                        {ROOMS[book.rooms[0]].label}
                      </span>
                    )}
                    <span className="text-[11px] text-ink-400">
                      {book.authors?.join(", ")}
                    </span>
                  </div>
                  <h2 className="mt-0.5 font-display text-lg font-medium leading-snug text-ink-900 sm:text-2xl">
                    {isAlreadyCompleted
                      ? "Book Mastery Synthesis"
                      : "Reflection & Takeaways"}
                  </h2>
                  <div className="mt-1.5 flex items-center gap-2.5">
                    <div className="h-1.5 max-w-[160px] flex-1 overflow-hidden rounded-full bg-parchment-200">
                      <div
                        className={
                          "h-full rounded-full transition-all duration-300 " +
                          (canSubmit ? "bg-forest-600" : "bg-amber-500")
                        }
                        style={{
                          width: `${isAlreadyCompleted ? 100 : unlockPct}%`,
                        }}
                      />
                    </div>
                    <span
                      className={
                        "font-mono text-[10.5px] font-semibold " +
                        (canSubmit ? "text-forest-700" : "text-ink-500")
                      }
                    >
                      {isAlreadyCompleted
                        ? "100% Mastered ✓"
                        : canSubmit
                          ? "Ready to unlock 100% ✓"
                          : `${totalChars}/${MIN_LESSONS_CHARS} chars`}
                    </span>
                    {totalMinutes > 0 && (
                      <span className="hidden font-mono text-[10.5px] text-ink-400 sm:inline">
                        · {totalMinutes}m read
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {errorMsg && (
                <div className="mx-5 mt-4 rounded-xl border border-oxblood-600/30 bg-oxblood-50 px-4 py-2.5 text-xs font-medium text-oxblood-700 sm:mx-8">
                  {errorMsg}
                </div>
              )}

              {/* ========================================================= */}
              {/* 01 · CORE THESIS / BIG IDEA                               */}
              {/* ========================================================= */}
              <section className="border-b ml-hairline px-5 py-6 sm:px-8 sm:py-7">
                <div className="flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="reflect-thesis"
                    className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-ink-500"
                  >
                    01 · Core Idea
                  </label>
                  <span className="text-[11px] text-ink-400">Optional</span>
                </div>
                <p className="mt-1 text-xs text-ink-500">
                  In 1–2 sentences, what is the central message of this book in your own words?
                </p>

                <div className="mt-3 rounded-2xl border ml-hairline bg-parchment-50/60 transition-colors focus-within:border-oxblood-600/45 focus-within:bg-surface">
                  <EditorialTextarea
                    id="reflect-thesis"
                    textareaRef={thesisRef}
                    minHeight={76}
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
                    placeholder="What is the big idea you'd tell a friend?"
                    className="bg-transparent px-4 py-3 text-[16px] leading-[1.65] text-ink-900 placeholder:text-ink-400 focus:outline-none"
                  />
                </div>
              </section>

              {/* ========================================================= */}
              {/* 02 · EVERYTHING YOU LEARNED (CENTERPIECE CANVAS)          */}
              {/* ========================================================= */}
              <section className="border-b ml-hairline px-5 py-6 sm:px-8 sm:py-7">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label
                    htmlFor="reflect-lessons"
                    className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-oxblood-700"
                  >
                    02 · Everything You Learned
                  </label>
                  <span className="font-mono text-[11px] text-ink-500">
                    {wordCount} {wordCount === 1 ? "word" : "words"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-500">
                  Write freely — truths, mental models, scriptures, and revelations you want to keep. All your Studio AIs can also reflect on this with you.
                </p>

                {/* Clean Writing Format & Prompt Toolbar */}
                <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => insertAtLessonsCursor("\n• ")}
                    className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                    title="Insert bullet point"
                  >
                    <List size={12} /> Bullet
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtLessonsCursor("\n“”")}
                    className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                    title="Insert quote marks"
                  >
                    <Quote size={11} /> Quote
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtLessonsCursor("\n\n———\n\n")}
                    className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                    title="Insert section break"
                  >
                    <Minus size={12} /> Break
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromptsOpen((v) => !v)}
                    className={
                      "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors " +
                      (promptsOpen
                        ? "border-oxblood-600/40 bg-oxblood-50 text-oxblood-700"
                        : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                    }
                  >
                    <Sparkles size={11} className="text-oxblood-600" />
                    Prompts
                  </button>
                  {totalVaultCount > 0 && (
                    <button
                      type="button"
                      onClick={() => switchMobileTab("vault")}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 lg:hidden"
                    >
                      <Highlighter size={11} /> Vault ({totalVaultCount})
                    </button>
                  )}
                </div>

                {promptsOpen && (
                  <div className="mt-2 flex flex-wrap gap-1.5 rounded-xl border ml-hairline bg-parchment-50/80 p-2.5">
                    {REFLECTION_STARTERS.map((st) => (
                      <button
                        key={st.label}
                        type="button"
                        onClick={() => {
                          insertAtLessonsCursor(`\n\n${st.prompt}\n`);
                          setPromptsOpen(false);
                        }}
                        className="rounded-full border ml-hairline bg-surface px-3 py-1 text-[11px] font-semibold text-ink-700 hover:border-oxblood-600/40 hover:text-oxblood-700"
                      >
                        + {st.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPromptsOpen(false)}
                      aria-label="Close prompts"
                      className="ml-auto rounded-full p-1 text-ink-400 hover:text-ink-700"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}

                {/* Calm, Zero-Scroll-Jump Editorial Paper */}
                <div className="mt-3 rounded-2xl border ml-hairline bg-parchment-50/50 transition-colors focus-within:border-oxblood-600/45 focus-within:bg-surface">
                  <EditorialTextarea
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
                    placeholder="Begin writing what landed deepest from this book…&#10;&#10;Tip: Open Highlights & Notes to add personal thoughts to any quote and pull them straight into your writing."
                    className="bg-transparent px-4 py-4 text-[16px] leading-[1.78] text-ink-900 placeholder:text-ink-400 focus:outline-none sm:px-5"
                  />
                </div>
              </section>

              {/* ========================================================= */}
              {/* 03 · CONCRETE ACTION COMMITMENTS                          */}
              {/* ========================================================= */}
              <section className="border-b ml-hairline px-5 py-6 sm:px-8 sm:py-7">
                <div className="flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="reflect-actions"
                    className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-forest-700"
                  >
                    <Target size={13} />
                    03 · Action Commitments
                  </label>
                </div>
                <p className="mt-1 text-xs text-ink-500">
                  Turn reading into execution — add concrete habits, decisions, or changes you&apos;ll actually live out.
                </p>

                {/* Quick Single-Line Action Adder */}
                <form
                  onSubmit={handleAddQuickAction}
                  className="mt-3 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={quickActionLine}
                    onChange={(e) => setQuickActionLine(e.target.value)}
                    placeholder="Quick-add one concrete commitment & press Enter…"
                    className="min-w-0 flex-1 rounded-xl border ml-hairline bg-parchment-50 px-3.5 py-2 text-[14px] text-ink-900 placeholder:text-ink-400 focus:border-forest-600/60 focus:bg-surface focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!quickActionLine.trim()}
                    className="shrink-0 rounded-xl bg-forest-600 px-3 py-2 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-40"
                  >
                    + Add
                  </button>
                </form>

                <div className="mt-2.5 rounded-2xl border ml-hairline bg-parchment-50/50 transition-colors focus-within:border-forest-600/45 focus-within:bg-surface">
                  <EditorialTextarea
                    id="reflect-actions"
                    textareaRef={actionsRef}
                    minHeight={116}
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
                    placeholder="• One habit or change I will practice this week…&#10;• A skill or decision I will follow through on…"
                    className="bg-transparent px-4 py-3 text-[16px] leading-[1.68] text-ink-900 placeholder:text-ink-400 focus:outline-none"
                  />
                </div>

                <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-600">
                  <input
                    type="checkbox"
                    checked={pushActionsToCoach}
                    onChange={(e) => setPushActionsToCoach(e.target.checked)}
                    className="h-3.5 w-3.5 accent-forest-600"
                  />
                  Sync each action line to my Coach &amp; Actions checklist on completion
                </label>
              </section>

              {/* ========================================================= */}
              {/* 04 · RATING & COMPLETION FOOTER                           */}
              {/* ========================================================= */}
              <section className="flex flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-8">
                <div>
                  <p className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-ink-500">
                    04 · Book Impact Rating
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
                          fill={
                            rating && n <= rating ? "currentColor" : "transparent"
                          }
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
                    disabled={savingExplicit || exitingHref !== null}
                    onClick={() => void handleSaveDraftClick()}
                    className={
                      "inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-50 " +
                      (justSavedFlash
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "ml-hairline bg-parchment-50 text-ink-800 hover:bg-parchment-100")
                    }
                  >
                    {justSavedFlash ? <Check size={14} /> : <Save size={14} />}
                    {savingExplicit ? "Saving…" : justSavedFlash ? "Saved!" : "Save Draft"}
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
            </div>

            {/* Subtle Navigation Footer (Awaits Save Before Navigating!) */}
            <div className="mt-4 flex items-center justify-between px-2 text-xs text-ink-500">
              <button
                type="button"
                disabled={exitingHref !== null}
                onClick={() => void handleExitTo(`/book/${book.id}/read`)}
                className="inline-flex items-center gap-1.5 font-semibold text-oxblood-700 hover:underline disabled:opacity-50"
              >
                <BookOpen size={13} />
                Re-open book reader
              </button>
              <button
                type="button"
                disabled={exitingHref !== null}
                onClick={() => void handleExitTo(`/book/${book.id}/notes`)}
                className="font-semibold text-ink-600 hover:text-ink-900 hover:underline disabled:opacity-50"
              >
                Full book notebook →
              </button>
            </div>
          </div>
        </main>
      </div>

      {/* ================================================================= */}
      {/* MOBILE STICKY BOTTOM ACTION BAR                                   */}
      {/* ================================================================= */}
      <div className="z-30 shrink-0 border-t ml-hairline bg-surface/95 px-3 py-2.5 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-2">
          <button
            type="button"
            disabled={savingExplicit || exitingHref !== null}
            onClick={() => void handleSaveDraftClick()}
            className={
              "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-semibold transition-colors active:scale-[0.99] disabled:opacity-50 " +
              (justSavedFlash
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "ml-hairline bg-parchment-50 text-ink-800")
            }
          >
            {justSavedFlash ? <Check size={14} /> : <Save size={14} />}
            {savingExplicit ? "Saving…" : justSavedFlash ? "Saved!" : "Save Draft"}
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
