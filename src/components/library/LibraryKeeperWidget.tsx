"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUp,
  BookMarked,
  CheckCircle2,
  Circle,
  Compass,
  HeartHandshake,
  Loader2,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Stethoscope,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import type {
  KeeperActionLink,
  KeeperOnboardingSummary,
} from "@/lib/ai/library-keeper";

interface KeeperChatMsg {
  role: "user" | "keeper";
  content: string;
  actions?: KeeperActionLink[];
  suggestedFollowUps?: string[];
  ts: number;
}

type KeeperTab = "chat" | "guide";

const HIDDEN_EXACT_PATHS = new Set(["/", "/login", "/privacy"]);

function shouldHideWidget(pathname: string | null): boolean {
  if (!pathname) return true;
  if (HIDDEN_EXACT_PATHS.has(pathname)) return true;
  if (pathname.startsWith("/share/")) return true;
  // Keep distraction-free PDF/EPUB reading & reflection canvases completely unobstructed!
  if (/^\/book\/[^/]+\/(read|reflect)/.test(pathname)) return true;
  return false;
}

function renderKeeperProse(text: string) {
  const blocks = text.trim().split(/\n{2,}/);
  return blocks.map((block, bi) => {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const isList = lines.length > 0 && lines.every((l) => /^([-•*]|\d+\.)\s+/.test(l));
    if (isList) {
      return (
        <ul key={bi} className="space-y-1 pl-3.5 text-[12.5px] leading-relaxed">
          {lines.map((l, li) => (
            <li key={li} className="list-disc">
              {renderInlineBold(l.replace(/^([-•*]|\d+\.)\s+/, ""))}
            </li>
          ))}
        </ul>
      );
    }
    return (
      <p key={bi} className="text-[12.5px] leading-relaxed">
        {lines.map((l, li) => (
          <span key={li}>
            {li > 0 && <br />}
            {renderInlineBold(l)}
          </span>
        ))}
      </p>
    );
  });
}

function renderInlineBold(line: string) {
  const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-parchment-100 px-1 py-0.5 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function LibraryKeeperWidget() {
  const { firebaseUser, userDoc, loading, isAdmin, canAddBooks } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<KeeperTab>("chat");
  const [showWelcomeCard, setShowWelcomeCard] = useState(false);
  const [summary, setSummary] = useState<KeeperOnboardingSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const [messages, setMessages] = useState<KeeperChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedUidRef = useRef<string | null>(null);
  const lastSummaryFetchRef = useRef<{ uid: string; at: number } | null>(null);

  const isActiveMember = Boolean(
    !loading && firebaseUser && userDoc && !userDoc.disabled,
  );
  const hidden = !isActiveMember || shouldHideWidget(pathname);

  const uid = firebaseUser?.uid ?? null;
  const storageChatKey = uid ? `ml.keeper.chat.v1.${uid}` : null;
  const storageWelcomeKey = uid ? `ml.keeper.welcomed.v1.${uid}` : null;

  // Hydrate saved Keeper conversation per UID
  useEffect(() => {
    if (!uid || !storageChatKey) {
      setMessages([]);
      setSummary(null);
      setShowWelcomeCard(false);
      loadedUidRef.current = null;
      return;
    }
    if (loadedUidRef.current === uid) return;
    loadedUidRef.current = uid;

    try {
      const raw = window.localStorage.getItem(storageChatKey);
      if (raw) {
        const parsed = JSON.parse(raw) as KeeperChatMsg[];
        if (Array.isArray(parsed)) setMessages(parsed.slice(-24));
      }
    } catch {}
  }, [uid, storageChatKey]);

  // Persist Keeper conversation cleanly per UID
  useEffect(() => {
    if (!storageChatKey || messages.length === 0) return;
    try {
      window.localStorage.setItem(
        storageChatKey,
        JSON.stringify(messages.slice(-24)),
      );
    } catch {}
  }, [storageChatKey, messages]);

  const fetchSummary = useCallback(
    async (opts?: { force?: boolean; minAgeMs?: number }) => {
      if (!firebaseUser) return null;
      const minAgeMs = opts?.minAgeMs ?? 10 * 60 * 1000;
      const last = lastSummaryFetchRef.current;
      if (
        !opts?.force &&
        last &&
        last.uid === firebaseUser.uid &&
        Date.now() - last.at < minAgeMs
      ) {
        return summary;
      }
      setSummaryLoading(true);
      try {
        const token = await firebaseUser.getIdToken();
        const res = await fetch("/api/ai/library-keeper", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          ok?: boolean;
          summary?: KeeperOnboardingSummary;
        };
        if (data.ok && data.summary) {
          lastSummaryFetchRef.current = { uid: firebaseUser.uid, at: Date.now() };
          setSummary(data.summary);
          return data.summary;
        }
      } catch {
      } finally {
        setSummaryLoading(false);
      }
      return null;
    },
    [firebaseUser, summary],
  );

  // Proactive first-time welcome check ONLY when needed (once per 10-min session window,
  // NEVER re-fetching 13 Firestore queries on every route navigation!)
  useEffect(() => {
    if (!isActiveMember || !uid || !storageWelcomeKey || hidden) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const alreadyWelcomed = (() => {
      try {
        return Boolean(window.localStorage.getItem(storageWelcomeKey));
      } catch {
        return true;
      }
    })();

    // If user was already welcomed, defer summary fetch until they actually open the Guide tab!
    if (alreadyWelcomed || pathname !== "/library") return;

    void fetchSummary({ minAgeMs: 10 * 60 * 1000 }).then((sum) => {
      if (cancelled || !sum) return;
      timer = setTimeout(() => {
        if (!cancelled) setShowWelcomeCard(true);
      }, 1100);
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isActiveMember, uid, storageWelcomeKey, hidden, pathname, fetchSummary]);

  // Refresh live checklist whenever the user opens the Guide tab (throttled to 60s)
  useEffect(() => {
    if (open && tab === "guide" && isActiveMember) {
      void fetchSummary({ minAgeMs: 60 * 1000 });
    }
  }, [open, tab, isActiveMember, fetchSummary]);

  useEffect(() => {
    if (open && tab === "chat") {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, sending, open, tab]);

  function markWelcomed() {
    setShowWelcomeCard(false);
    if (!storageWelcomeKey) return;
    try {
      window.localStorage.setItem(storageWelcomeKey, String(Date.now()));
    } catch {}
  }

  // Page-aware & permission-aware quick starter prompts
  const contextualStarters = useMemo(() => {
    const p = pathname || "/library";
    if (p.startsWith("/library/upload")) {
      return [
        "How does AI Auto-Fill & cover extraction work?",
        "How do I share my uploaded book with someone?",
        "What file sizes & formats are supported?",
      ];
    }
    if (p.startsWith("/library/plan")) {
      return [
        "Help me set up a simple daily reading rhythm",
        "How do 1–2 day Reading Sprints work?",
        "What is the Growth Checkup Radar?",
      ];
    }
    if (p.startsWith("/library/coach")) {
      return [
        "How is Coach different from Library Keeper?",
        "How do I connect my WhatsApp AI Coach?",
        "How does Daily Recall work?",
      ];
    }
    if (p.startsWith("/library/prescriber")) {
      return [
        "How does the Book Prescriber work?",
        "What should I read next from my shelf?",
        "How does the Wishlist work?",
      ];
    }
    if (/^\/book\/[^/]+/.test(p)) {
      return [
        "How do Neural Voices, Duo & Podcasts work on this book?",
        "How do Box Highlights & Completion Reflections work?",
        "How can I share this book with another member?",
      ];
    }
    if (summary && summary.visibleBooksCount === 0 && (canAddBooks || isAdmin)) {
      return [
        "Give me a 30-second tour of My Library Studio",
        "Walk me through uploading my first book",
        "What should I set up first?",
      ];
    }
    return [
      "Give me a 30-second tour of My Library Studio",
      "What should I do next?",
      "Recommend what I should read next",
      "How do Neural Voices, Podcasts & AI Soundscapes work?",
    ];
  }, [pathname, summary, canAddBooks, isAdmin]);

  async function sendToKeeper(textOverride?: string) {
    if (!firebaseUser || sending) return;
    const text = (textOverride ?? input).trim();
    if (!text) return;

    markWelcomed();
    setOpen(true);
    setTab("chat");
    setError(null);
    setInput("");
    setSending(true);

    const nextMsgs: KeeperChatMsg[] = [
      ...messages,
      { role: "user", content: text, ts: Date.now() },
    ];
    setMessages(nextMsgs);

    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/ai/library-keeper", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPath: pathname || "/library",
          messages: nextMsgs.slice(-14).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reply?: string;
        actions?: KeeperActionLink[];
        suggestedFollowUps?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      setMessages((prev) => [
        ...prev,
        {
          role: "keeper",
          content: String(data.reply || "").trim(),
          actions: Array.isArray(data.actions) ? data.actions : [],
          suggestedFollowUps: Array.isArray(data.suggestedFollowUps)
            ? data.suggestedFollowUps
            : [],
          ts: Date.now(),
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not reach Library Keeper",
      );
    } finally {
      setSending(false);
    }
  }

  function handleNavigate(href: string) {
    markWelcomed();
    setOpen(false);
    router.push(href);
  }

  function handleResetChat() {
    setMessages([]);
    setError(null);
    if (storageChatKey) {
      try {
        window.localStorage.removeItem(storageChatKey);
      } catch {}
    }
  }

  if (hidden) return null;

  const firstName =
    summary?.firstName ||
    userDoc?.display_name?.split(/\s+/)[0] ||
    "Reader";
  const hasIncompleteGuide = Boolean(
    summary && summary.completedSteps < summary.totalSteps,
  );
  const latestKeeperMsg = [...messages].reverse().find((m) => m.role === "keeper");
  const hasMobileComposer = Boolean(
    pathname?.startsWith("/library/coach") ||
      pathname?.startsWith("/library/prescriber"),
  );
  const mobileBottomCls = hasMobileComposer ? "bottom-40" : "bottom-20";

  return (
    <>
      {/* ================================================================= */}
      {/* PROACTIVE FIRST-TIME WELCOME POPOVER (Non-intrusive, dismissible) */}
      {/* ================================================================= */}
      {showWelcomeCard && !open && (
        <div
          role="dialog"
          aria-label="Welcome from The Library Keeper"
          className="fixed bottom-36 right-3 z-40 w-[min(92vw,344px)] rounded-2xl border border-oxblood-600/25 bg-surface p-4 shadow-paper-lg lg:bottom-20 lg:right-5"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-oxblood-600 text-white shadow-sm">
                <Compass size={17} />
              </span>
              <div>
                <p className="text-xs font-bold text-ink-900">
                  Welcome, {firstName}
                </p>
                <p className="text-[11px] font-medium text-oxblood-700">
                  The Library Keeper
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={markWelcomed}
              aria-label="Minimize welcome"
              className="rounded-lg p-1 text-ink-400 hover:bg-parchment-100 hover:text-ink-700"
            >
              <X size={14} />
            </button>
          </div>

          <p className="mt-2.5 text-xs leading-relaxed text-ink-700">
            {summary && summary.visibleBooksCount === 0 && (canAddBooks || isAdmin)
              ? "I'm your studio guide and curator. Ready to upload your first book (with automatic AI cover & chapters) or take a quick 30-second tour?"
              : summary && summary.visibleBooksCount === 0
                ? "I'm your studio guide and curator. Books shared with you will appear right on your desk — want a quick 30-second tour of what you can do here?"
                : "I'm your studio guide and curator — here to show you around, explain neural voices & interactive podcasts, and point you to your best next step."}
          </p>

          {summary?.nextStep && (
            <button
              type="button"
              onClick={() => handleNavigate(summary.nextStep!.href)}
              className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 text-left transition-colors hover:border-oxblood-600/35 hover:bg-oxblood-50/50"
            >
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-oxblood-700">
                  Suggested Next Step
                </p>
                <p className="truncate text-xs font-semibold text-ink-900">
                  {summary.nextStep.title}
                </p>
              </div>
              <ArrowRight size={14} className="shrink-0 text-oxblood-600" />
            </button>
          )}

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void sendToKeeper(
                  "Welcome me to My Library Studio and give me a crisp, personalized 30-second tour + tell me the best next thing to do right now.",
                )
              }
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-oxblood-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-oxblood-700"
            >
              <Sparkles size={13} />
              Quick 30s Tour
            </button>
            <button
              type="button"
              onClick={() => {
                markWelcomed();
                setTab("guide");
                setOpen(true);
              }}
              className="rounded-xl border ml-hairline bg-surface px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-parchment-100"
            >
              Checklist
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* FLOATING LIBRARY KEEPER LAUNCHER BUTTON                           */}
      {/* ================================================================= */}
      {!open && (
        <button
          type="button"
          onClick={() => {
            markWelcomed();
            setOpen(true);
            setTimeout(() => inputRef.current?.focus(), 120);
          }}
          aria-label="Open Library Keeper Guide"
          title="Ask The Library Keeper — Studio Guide & Book Curator"
          className={`fixed ${mobileBottomCls} right-4 z-40 inline-flex items-center gap-2 rounded-full border border-oxblood-600/30 bg-surface/95 px-3.5 py-2.5 text-xs font-semibold text-ink-900 shadow-paper-lg backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-oxblood-600/60 hover:bg-oxblood-50/90 lg:bottom-5 lg:right-5`}
        >
          <span className="relative flex h-6 w-6 items-center justify-center rounded-full bg-oxblood-600 text-white">
            <Compass size={13} />
            {(showWelcomeCard || hasIncompleteGuide) && (
              <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-amber-400" />
            )}
          </span>
          <span className="hidden sm:inline">Library Keeper</span>
        </button>
      )}

      {/* ================================================================= */}
      {/* EXPANDED LIBRARY KEEPER CONCIERGE DRAWER                          */}
      {/* ================================================================= */}
      {open && (
        <section
          role="dialog"
          aria-label="The Library Keeper"
          className="fixed bottom-20 right-3 z-50 flex h-[min(76vh,590px)] w-[min(94vw,405px)] flex-col overflow-hidden rounded-2xl border ml-hairline bg-surface shadow-paper-lg lg:bottom-5 lg:right-5"
        >
          {/* Drawer Header */}
          <header className="flex items-center justify-between gap-2 border-b ml-hairline bg-parchment-50/85 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-oxblood-600 text-white shadow-sm">
                <Compass size={16} />
              </span>
              <div className="min-w-0 leading-tight">
                <h2 className="truncate text-sm font-bold text-ink-900">
                  The Library Keeper
                </h2>
                <p className="truncate text-[11px] text-ink-500">
                  Studio Guide &amp; Book Curator
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <div className="mr-1 inline-flex rounded-lg bg-parchment-100 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setTab("chat")}
                  className={
                    "inline-flex items-center gap-1 rounded-md px-2 py-1 transition-all " +
                    (tab === "chat"
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  <MessageSquare size={11} />
                  Chat
                </button>
                <button
                  type="button"
                  onClick={() => setTab("guide")}
                  className={
                    "inline-flex items-center gap-1 rounded-md px-2 py-1 transition-all " +
                    (tab === "guide"
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  <BookMarked size={11} />
                  Guide
                  {summary && (
                    <span className="text-[10px] text-oxblood-700">
                      {summary.completedSteps}/{summary.totalSteps}
                    </span>
                  )}
                </button>
              </div>
              {tab === "chat" && messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  title="Start fresh Keeper conversation"
                  aria-label="Reset conversation"
                  className="rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
                >
                  <RotateCcw size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Minimize"
                aria-label="Close Library Keeper"
                className="rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-ink-800"
              >
                <X size={15} />
              </button>
            </div>
          </header>

          {/* TAB 1: LIVE FULL-CONTEXT KEEPER CHAT */}
          {tab === "chat" ? (
            <>
              <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
                {messages.length === 0 ? (
                  <div className="space-y-4">
                    <div className="rounded-2xl border ml-hairline bg-parchment-50 p-3.5 space-y-2">
                      <p className="text-xs font-semibold text-ink-900">
                        Welcome in, {firstName} 👋
                      </p>
                      <p className="text-xs leading-relaxed text-ink-600">
                        I&apos;m your <strong>Library Keeper</strong> — ask me how any studio feature works, what to do next, or what to read from your shelf.
                      </p>
                      <p className="text-[11px] leading-relaxed text-ink-500">
                        <em>Tip:</em> I handle tours, features &amp; book curation. Your{" "}
                        <button
                          type="button"
                          onClick={() => handleNavigate("/library/coach")}
                          className="font-semibold text-oxblood-700 hover:underline"
                        >
                          Accountability Coach
                        </button>{" "}
                        handles daily check-ins &amp; WhatsApp mentoring.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                        Ask me right now
                      </p>
                      <div className="flex flex-col gap-1.5">
                        {contextualStarters.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void sendToKeeper(q)}
                            className="flex items-center justify-between gap-2 rounded-xl border ml-hairline bg-surface px-3 py-2 text-left text-xs font-medium text-ink-800 transition-colors hover:border-oxblood-600/35 hover:bg-oxblood-50/50 hover:text-oxblood-800"
                          >
                            <span>{q}</span>
                            <ArrowRight size={12} className="shrink-0 opacity-60" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {messages.map((m, idx) => (
                      <div
                        key={idx}
                        className={
                          m.role === "user"
                            ? "flex justify-end"
                            : "flex flex-col items-start gap-2"
                        }
                      >
                        {m.role === "user" ? (
                          <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-oxblood-600 px-3.5 py-2 text-xs leading-relaxed text-white shadow-2xs">
                            {m.content}
                          </div>
                        ) : (
                          <>
                            <div className="max-w-[95%] space-y-2 rounded-2xl rounded-bl-sm border ml-hairline bg-parchment-50 px-3.5 py-2.5 text-ink-800">
                              {renderKeeperProse(m.content)}
                            </div>

                            {m.actions && m.actions.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pl-0.5">
                                {m.actions.map((act) => (
                                  <button
                                    key={act.href + act.label}
                                    type="button"
                                    onClick={() => handleNavigate(act.href)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-oxblood-600/30 bg-oxblood-50 px-2.5 py-1 text-[11px] font-semibold text-oxblood-700 transition-colors hover:bg-oxblood-600 hover:text-white"
                                  >
                                    <span>{act.label}</span>
                                    <ArrowRight size={11} />
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    ))}

                    {!sending &&
                      latestKeeperMsg?.suggestedFollowUps &&
                      latestKeeperMsg.suggestedFollowUps.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {latestKeeperMsg.suggestedFollowUps.map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => void sendToKeeper(f)}
                              className="rounded-full border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-600 transition-colors hover:border-oxblood-600/35 hover:bg-parchment-100 hover:text-ink-900"
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      )}
                  </>
                )}

                {sending && (
                  <div className="inline-flex items-center gap-2 rounded-2xl border ml-hairline bg-parchment-50 px-3.5 py-2 text-xs text-ink-500">
                    <Loader2 size={13} className="animate-spin text-oxblood-600" />
                    <span>Checking your shelves…</span>
                  </div>
                )}

                {error && (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600">
                    {error}
                  </div>
                )}
                <div ref={endRef} />
              </div>

              {/* Chat Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendToKeeper();
                }}
                className="border-t ml-hairline bg-surface p-2.5"
              >
                <div className="flex items-center gap-2 rounded-xl border ml-hairline bg-parchment-50 px-3 py-1.5 focus-within:border-oxblood-600/50">
                  <input
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask Keeper how to use anything or what to read…"
                    className="flex-1 bg-transparent py-1 text-xs text-ink-900 placeholder:text-ink-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label="Send message to Library Keeper"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-oxblood-600 text-white transition-colors hover:bg-oxblood-700 disabled:opacity-35"
                  >
                    <ArrowUp size={14} />
                  </button>
                </div>
              </form>
            </>
          ) : (
            /* TAB 2: LIVE PERSONALIZED STUDIO GUIDE CHECKLIST */
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {summaryLoading && !summary ? (
                <div className="flex items-center gap-2 py-8 text-xs text-ink-500 justify-center">
                  <Loader2 size={14} className="animate-spin text-oxblood-600" />
                  Loading your studio guide…
                </div>
              ) : summary ? (
                <>
                  {/* Progress Header */}
                  <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink-900">
                        Your Studio Quick Start
                      </span>
                      <span className="font-mono text-[11px] font-bold text-oxblood-700">
                        {summary.completedSteps}/{summary.totalSteps} done
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-parchment-200">
                      <div
                        className="h-full rounded-full bg-oxblood-600 transition-all"
                        style={{
                          width: `${Math.round(
                            (summary.completedSteps / Math.max(1, summary.totalSteps)) * 100,
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="text-[11px] text-ink-500">
                      {summary.visibleBooksCount} book{summary.visibleBooksCount === 1 ? "" : "s"} on your shelf
                      {summary.sharedWithMeCount > 0
                        ? ` · ${summary.sharedWithMeCount} shared with you`
                        : ""}
                      {summary.canAddBooks ? " · Uploads enabled" : ""}
                    </p>
                  </div>

                  {/* Live Steps */}
                  <div className="space-y-2">
                    {summary.steps.map((step) => (
                      <div
                        key={step.id}
                        className={
                          "rounded-xl border p-3 transition-colors " +
                          (step.done
                            ? "border-forest-600/25 bg-forest-50/50"
                            : "ml-hairline bg-surface")
                        }
                      >
                        <div className="flex items-start gap-2.5">
                          {step.done ? (
                            <CheckCircle2
                              size={16}
                              className="mt-0.5 shrink-0 text-forest-600"
                            />
                          ) : (
                            <Circle
                              size={16}
                              className="mt-0.5 shrink-0 text-ink-400"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p
                              className={
                                "text-xs font-semibold " +
                                (step.done
                                  ? "text-forest-800 line-through opacity-80"
                                  : "text-ink-900")
                              }
                            >
                              {step.title}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-ink-600">
                              {step.subtitle}
                            </p>
                            {!step.done && (
                              <button
                                type="button"
                                onClick={() => handleNavigate(step.href)}
                                className="mt-2 inline-flex items-center gap-1 rounded-lg bg-oxblood-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-oxblood-700"
                              >
                                {step.cta}
                                <ArrowRight size={11} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Who Helps With What (Clear 3-AI Role Map) */}
                  <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5 space-y-2 text-[11px] text-ink-600">
                    <p className="font-semibold text-ink-900">
                      Your 3 Studio Companions
                    </p>
                    <div className="flex items-start gap-2">
                      <Compass size={13} className="mt-0.5 shrink-0 text-oxblood-600" />
                      <span>
                        <strong>Library Keeper (here):</strong> Studio guide, feature walkthroughs &amp; shelf curation.
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <HeartHandshake size={13} className="mt-0.5 shrink-0 text-oxblood-600" />
                      <span>
                        <button
                          type="button"
                          onClick={() => handleNavigate("/library/coach")}
                          className="font-semibold text-oxblood-700 hover:underline"
                        >
                          Accountability Coach:
                        </button>{" "}
                        Daily rhythm check-ins, Action Board &amp; 2-way WhatsApp coaching.
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <Stethoscope size={13} className="mt-0.5 shrink-0 text-oxblood-600" />
                      <span>
                        <button
                          type="button"
                          onClick={() => handleNavigate("/library/prescriber")}
                          className="font-semibold text-oxblood-700 hover:underline"
                        >
                          Book Prescriber:
                        </button>{" "}
                        Deep life/spiritual/business diagnosis → structured reading Rx.
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-center text-xs text-ink-500 py-8">
                  Switch to Chat to ask your Library Keeper anything!
                </p>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
