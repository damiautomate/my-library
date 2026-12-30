"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams, notFound } from "next/navigation";
import Link from "next/link";
import {
  BookOpen,
  Headphones,
  ExternalLink,
  Edit,
  FileText,
  Download,
  Bookmark,
  Pause,
  Play,
  CheckCircle2,
  Mic,
  NotebookPen,
  CalendarClock,
  CloudDownload,
  CloudOff,
  Share2,
  Trash2,
  Users,
  X as XIcon,
  Star,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookCover } from "@/components/library/BookCover";
import { Tag } from "@/components/ui/Tag";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Input";
import { ReadingProgress } from "@/components/library/ReadingProgress";
import { BookCompletionModal } from "@/components/readers/BookCompletionModal";
import { clearPublishedBooksCache, getBook, getCachedBook } from "@/lib/books";
import { useAuth } from "@/contexts/AuthContext";
import {
  setStatus,
  setRatingAndNotes,
  watchProgress,
  saveNotes,
  removeHighlight,
} from "@/lib/progress";
import { downloadUrl, proxyFileUrl } from "@/lib/cloudinary";
import {
  isBookSavedOffline,
  removeOfflineBook,
  saveBookForOffline,
} from "@/lib/offline-cache";
import {
  LIFE_DOMAINS,
  LIFE_STAGES,
  READER_LEVELS,
  READING_MODES,
  CULTURAL_CONTEXTS,
  LANGUAGES,
  ROOMS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_SUBCATEGORIES,
} from "@/lib/taxonomy";
import { resolveBookSpiritualClassification } from "@/lib/spiritual-framework";
import type {
  Book,
  Highlight,
  ReadingProgressDoc,
  ReadingStatus,
} from "@/lib/types";

export default function BookDetailPage() {
  return (
    <AuthGuard>
      <Header />
      <Suspense
        fallback={
          <main className="mx-auto max-w-5xl px-6 py-16">
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
              Pulling the volume…
            </p>
          </main>
        }
      >
        <BookDetailContent />
      </Suspense>
    </AuthGuard>
  );
}

function BookDetailContent() {
  const params = useParams<{ bookId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const bookId = params?.bookId;
  const { isAdmin, firebaseUser } = useAuth();

  const [book, setBook] = useState<Book | null | undefined>(() =>
    bookId ? (getCachedBook(bookId) ?? undefined) : undefined,
  );
  const [progress, setProgress] = useState<ReadingProgressDoc | null>(null);
  const [showFinish, setShowFinish] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);

  // Mutual member-to-member book sharing state
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirMembers, setDirMembers] = useState<
    Array<{ uid: string; display_name: string; role: "admin" | "member" }>
  >([]);
  const [shareDraft, setShareDraft] = useState<Set<string>>(() => new Set());
  const [shareSaving, setShareSaving] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [deletingBook, setDeletingBook] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!book) return;
    const kind = book.pdf_url ? "pdf" : book.epub_url ? "epub" : null;
    if (!kind) return;
    isBookSavedOffline(book.id, kind).then(setSavedOffline).catch(() => {});
  }, [book]);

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
    if (!firebaseUser || !bookId) return;
    return watchProgress(firebaseUser.uid, bookId, setProgress);
  }, [firebaseUser, bookId]);

  // ?finish=1 legacy links redirect seamlessly to the dedicated Reflection Studio page
  useEffect(() => {
    if (search.get("finish") === "1" && bookId) {
      router.replace(`/book/${bookId}/reflect`);
    }
  }, [search, bookId, router]);

  const handleShelf = useCallback(
    async (next: ReadingStatus) => {
      if (!firebaseUser || !bookId) return;
      if (next === "finished") {
        router.push(`/book/${bookId}/reflect`);
        return;
      }
      setActionError(null);
      try {
        await setStatus(firebaseUser.uid, bookId, next);
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : "Could not update shelf status.",
        );
      }
    },
    [firebaseUser, bookId, router],
  );

  if (book === undefined) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-16">
        <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
          Pulling the volume…
        </p>
      </main>
    );
  }
  if (book === null) return notFound();

  const hasReadable = !!(book.pdf_url || book.epub_url);
  const hasVoice = !!(
    book.pdf_url ||
    (book.voice_segments && book.voice_segments.length > 0)
  );
  const hasAudio = !!book.audio_summary_url;
  const isPersonalOwner = Boolean(
    firebaseUser && book.owner_uid && book.owner_uid === firebaseUser.uid,
  );
  const canManageSharing = isAdmin || isPersonalOwner;
  const isSharedWithMe = Boolean(
    firebaseUser &&
      !isPersonalOwner &&
      Array.isArray(book.shared_with) &&
      book.shared_with.includes(firebaseUser.uid),
  );
  const sharedCount = Array.isArray(book.shared_with) ? book.shared_with.length : 0;

  async function openShareModal() {
    if (!firebaseUser || !book) return;
    setShareModalOpen(true);
    setShareMsg(null);
    setShareDraft(new Set(Array.isArray(book.shared_with) ? book.shared_with : []));
    setDirLoading(true);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/members/directory", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        members?: Array<{ uid: string; display_name: string; role: "admin" | "member" }>;
      };
      setDirMembers(data.members ?? []);
    } catch {
      setShareMsg("Could not load members list.");
    } finally {
      setDirLoading(false);
    }
  }

  async function handleSaveSharing() {
    if (!firebaseUser || !book || shareSaving) return;
    setShareSaving(true);
    setShareMsg(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`/api/books/${encodeURIComponent(book.id)}/member-share`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ sharedWith: Array.from(shareDraft) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update sharing");
      setBook((prev) => (prev ? { ...prev, shared_with: data.sharedWith ?? [] } : prev));
      clearPublishedBooksCache();
      setShareMsg(
        data.sharedWith?.length
          ? `Shared with ${data.sharedWith.length} member${data.sharedWith.length === 1 ? "" : "s"}!`
          : "Sharing cleared — only you can see this book now.",
      );
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setShareSaving(false);
    }
  }

  async function handleLeaveSharedBook() {
    if (!firebaseUser || !book) return;
    if (!confirm(`Remove "${book.title}" from your shared books?`)) return;
    setActionError(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`/api/books/${encodeURIComponent(book.id)}/member-share`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ leaveShare: true }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Could not remove shared book.");
      }
      clearPublishedBooksCache();
      router.push("/library");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not remove shared book.",
      );
    }
  }

  async function handleDeletePersonalBook() {
    if (!firebaseUser || !book || deletingBook) return;
    if (!confirm(`Delete "${book.title}" permanently? Anyone you shared it with will also lose access.`)) {
      return;
    }
    setActionError(null);
    setDeletingBook(true);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`/api/books/member-upload?bookId=${encodeURIComponent(book.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Could not delete this book.");
      }
      clearPublishedBooksCache();
      router.push("/library");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete this book.",
      );
    } finally {
      setDeletingBook(false);
    }
  }
  const offlineKind: "pdf" | "epub" | null = book.pdf_url
    ? "pdf"
    : book.epub_url
      ? "epub"
      : null;

  async function toggleOfflineSave() {
    if (!book || !offlineKind || savingOffline) return;
    setActionError(null);
    setSavingOffline(true);
    try {
      if (savedOffline) {
        await removeOfflineBook(book.id, offlineKind);
        setSavedOffline(false);
      } else {
        const proxyUrl = await proxyFileUrl(book.id, offlineKind);
        await saveBookForOffline({
          bookId: book.id,
          kind: offlineKind,
          url: proxyUrl,
          title: book.title,
          authors: book.authors ?? [],
          coverUrl: book.cover_url,
        });
        setSavedOffline(true);
      }
    } catch (err) {
      console.error("[offline] save failed", err);
      setActionError(
        err instanceof Error
          ? err.message
          : "Offline download failed — check connection or device storage and retry.",
      );
    } finally {
      setSavingOffline(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pb-24 sm:pt-12">
      {actionError && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-sm border border-oxblood-600/40 bg-oxblood-50 px-4 py-2.5 text-sm text-oxblood-700">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}
      {/* Header band */}
      <header className="grid grid-cols-1 gap-6 border-b ml-hairline pb-8 sm:gap-10 sm:pb-10 md:grid-cols-12">
        {/* Cover + progress + shelf actions */}
        <div className="md:col-span-4">
          {/* On mobile the cover is centered and width-capped so it doesn't
           * eat the entire first screen; on md+ it fills its column. */}
          <div className="mx-auto aspect-[2/3] w-40 overflow-hidden rounded-sm border ml-hairline bg-parchment-200 shadow-paper-lg sm:w-48 md:mx-0 md:w-auto">
            <BookCover
              url={book.cover_url}
              alt={book.title}
              title={book.title}
              authors={book.authors}
              room={book.rooms?.[0]}
              variant="hero"
              priority
            />
          </div>

          {/* Reading progress card */}
          {progress && (
            <div className="mt-4">
              <ReadingProgress progress={progress} />
            </div>
          )}

          {/* Shelf controls */}
          <div className="mt-4 grid grid-cols-2 gap-1.5">
            <ShelfBtn
              label="Want to read"
              icon={<Bookmark size={11} />}
              active={progress?.status === "want_to_read"}
              onClick={() => handleShelf("want_to_read")}
            />
            <ShelfBtn
              label="Currently reading"
              icon={<BookOpen size={11} />}
              active={progress?.status === "currently_reading"}
              onClick={() => handleShelf("currently_reading")}
            />
            <ShelfBtn
              label="Pause"
              icon={<Pause size={11} />}
              active={progress?.status === "paused"}
              onClick={() => handleShelf("paused")}
            />
            <ShelfBtn
              label={
                progress?.completion_reflection?.completed_at
                  ? "Mastered ✓"
                  : progress?.completion_reflection?.lessons_learned?.trim() ||
                      progress?.completion_reflection?.core_thesis?.trim() ||
                      progress?.completion_reflection?.action_commitments?.trim()
                    ? "Reflection Draft"
                    : "Finish…"
              }
              icon={<CheckCircle2 size={11} />}
              active={
                progress?.status === "finished" ||
                Boolean(progress?.completion_reflection?.completed_at)
              }
              onClick={() => router.push(`/book/${book.id}/reflect`)}
              tone="forest"
            />
          </div>
        </div>

        {/* Title block + actions */}
        <div className="md:col-span-8">
          {book.rooms?.[0] && ROOMS[book.rooms[0]] && (
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
              {ROOMS[book.rooms[0]].label}
            </p>
          )}
          <h1 className="mt-3 font-display text-3xl leading-[1.05] tracking-tightest sm:text-4xl md:text-5xl">
            {book.title}
          </h1>
          {book.subtitle && (
            <p className="mt-2 font-display text-xl italic text-ink-600">
              {book.subtitle}
            </p>
          )}
          <p className="mt-4 text-sm text-ink-700">
            By {book.authors?.join(", ")}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
            {book.publisher && <span>{book.publisher}</span>}
            {book.publication_year && <span>{book.publication_year}</span>}
            {book.page_count && <span>{book.page_count} pages</span>}
            {book.estimated_reading_time_hours && (
              <span>~{book.estimated_reading_time_hours} hr read</span>
            )}
            {book.language && (
              <span>{LANGUAGES[book.language] ?? book.language}</span>
            )}
          </div>

          {/* Action row */}
          <div className="mt-7 flex flex-wrap items-center gap-3">
            {hasReadable && (
              <Link
                href={`/book/${book.id}/read${book.pdf_url ? "?mode=pdf" : "?mode=epub"}`}
              >
                <Button variant="primary">
                  <BookOpen size={14} />
                  {progress?.current_page || progress?.current_cfi
                    ? "Resume reading"
                    : "Read inside"}
                </Button>
              </Link>
            )}
            {hasVoice && (
              <Link
                href={`/book/${book.id}/read?mode=${book.pdf_url ? "pdf&voice=1" : "voice"}`}
              >
                <Button variant="outline">
                  <Mic size={14} />
                  Listen (Neural Voice)
                </Button>
              </Link>
            )}
            {hasAudio && (
              <Link href={`/book/${book.id}/read?mode=audio`}>
                <Button variant="outline">
                  <Headphones size={14} />
                  {progress?.current_audio_seconds ? "Resume summary" : "Audio summary"}
                </Button>
              </Link>
            )}
            <Link href={`/book/${book.id}/notes`}>
              <Button variant="outline">
                <NotebookPen size={14} />
                Notebook
              </Button>
            </Link>
            <Link href={`/library/plan?bookId=${book.id}`}>
              <Button variant="outline">
                <CalendarClock size={14} />
                Schedule / Sprint
              </Button>
            </Link>
            {offlineKind && (
              <Button
                variant="outline"
                onClick={toggleOfflineSave}
                disabled={savingOffline}
              >
                {savedOffline ? (
                  <>
                    <CloudOff size={14} />
                    Saved Offline ✓
                  </>
                ) : (
                  <>
                    <CloudDownload size={14} />
                    {savingOffline ? "Saving…" : "Save Offline"}
                  </>
                )}
              </Button>
            )}
            {book.pdf_url && (
              <DownloadLink bookId={book.id} kind="pdf" label="PDF" />
            )}
            {book.epub_url && (
              <DownloadLink bookId={book.id} kind="epub" label="EPUB" />
            )}
            {book.amazon_url && (
              <a
                href={book.amazon_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-2 py-2 text-sm text-ink-700 underline-offset-4 hover:underline"
              >
                <ExternalLink size={13} />
                Amazon
              </a>
            )}
            {canManageSharing && (
              <Button variant="outline" onClick={() => void openShareModal()}>
                <Share2 size={14} />
                {sharedCount > 0 ? `Shared (${sharedCount})` : "Share with Member"}
              </Button>
            )}
            {isPersonalOwner && !isAdmin && (
              <Button
                variant="outline"
                onClick={() => void handleDeletePersonalBook()}
                disabled={deletingBook}
              >
                <Trash2 size={13} />
                {deletingBook ? "Deleting…" : "Delete"}
              </Button>
            )}
            {isAdmin && (
              <Link
                href={`/admin/books/${book.id}/edit`}
                className="ml-auto inline-flex items-center gap-1.5 rounded-sm border border-forest-600/40 bg-forest-50 px-3 py-2 text-sm text-forest-600 hover:bg-forest-50/80"
              >
                <Edit size={13} />
                Edit
              </Link>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {book.status === "draft" && (
              <span className="inline-block rounded-sm bg-ink-900/80 px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.2em] text-parchment-50">
                Draft — not yet visible to members
              </span>
            )}
            {isPersonalOwner && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                My Uploaded Book
                {sharedCount > 0 ? ` · Shared with ${sharedCount}` : " · Private"}
              </span>
            )}
            {isSharedWithMe && (
              <span className="inline-flex items-center gap-2 rounded-full border border-forest-600/30 bg-forest-50 px-2.5 py-0.5 text-xs font-medium text-forest-700">
                <Users size={12} />
                Shared with you{book.owner_name ? ` by ${book.owner_name}` : ""}
                <button
                  type="button"
                  onClick={() => void handleLeaveSharedBook()}
                  className="ml-1 underline opacity-75 hover:opacity-100"
                >
                  Remove
                </button>
              </span>
            )}
          </div>

          {/* Mutual Member Sharing Modal */}
          <Modal
            open={shareModalOpen}
            onClose={() => setShareModalOpen(false)}
            title={`Share "${book.title}"`}
          >
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-ink-600">
                Choose which members can see and read this book in their library. Their reading progress, highlights, and notes stay completely private to them.
              </p>

              {dirLoading ? (
                <p className="text-xs text-ink-500">Loading members…</p>
              ) : dirMembers.length === 0 ? (
                <p className="rounded-xl border ml-hairline bg-parchment-50 p-3.5 text-xs text-ink-600">
                  No other active members yet. Invite someone in{" "}
                  <strong>Admin Desk → Invitations</strong> first!
                </p>
              ) : (
                <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border ml-hairline bg-parchment-50 p-2.5">
                  {dirMembers.map((m) => {
                    const checked = shareDraft.has(m.uid);
                    return (
                      <label
                        key={m.uid}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-surface"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setShareDraft((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(m.uid);
                                else next.delete(m.uid);
                                return next;
                              });
                            }}
                            className="h-4 w-4 rounded border-ink-400 accent-oxblood-600"
                          />
                          <span className="font-medium text-ink-900">
                            {m.display_name}
                          </span>
                        </div>
                        <span className="text-[11px] capitalize text-ink-500">
                          {m.role === "admin" ? "Librarian" : "Member"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              {shareMsg && (
                <p className="rounded-lg border border-forest-600/25 bg-forest-50 px-3 py-2 text-xs font-medium text-forest-700">
                  {shareMsg}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShareModalOpen(false)}
                >
                  Close
                </Button>
                {dirMembers.length > 0 && (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={shareSaving}
                    onClick={() => void handleSaveSharing()}
                  >
                    <Share2 size={13} />
                    {shareSaving ? "Saving…" : "Save Sharing"}
                  </Button>
                )}
              </div>
            </div>
          </Modal>
        </div>
      </header>

      {/* Description */}
      {book.description && (
        <section className="grid grid-cols-1 gap-8 border-b ml-hairline py-10 md:grid-cols-12">
          <div className="md:col-span-3">
            <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-ink-600">
              About the book
            </h2>
          </div>
          <div className="md:col-span-9">
            <p className="ml-dropcap whitespace-pre-line text-base leading-relaxed text-ink-800">
              {book.description}
            </p>
          </div>
        </section>
      )}

      {/* Why this book */}
      {book.why_this_book && (
        <section className="grid grid-cols-1 gap-8 border-b ml-hairline py-10 md:grid-cols-12">
          <div className="md:col-span-3">
            <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
              Why this book
            </h2>
            <p className="mt-1 text-xs text-ink-500">— the curator</p>
          </div>
          <div className="md:col-span-9">
            <blockquote className="border-l-2 border-oxblood-600/50 pl-5 font-display text-xl leading-relaxed italic text-ink-800">
              {book.why_this_book}
            </blockquote>
          </div>
        </section>
      )}

      {/* Classification */}
      <section className="grid grid-cols-1 gap-8 border-b ml-hairline py-10 md:grid-cols-12">
        <div className="md:col-span-3">
          <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-ink-600">
            Classification
          </h2>
        </div>
        <div className="md:col-span-9 space-y-5">
          <ClassRow label="Rooms">
            {book.rooms?.map((r) => (
              <Tag key={r} tone="accent">
                {ROOMS[r]?.label ?? r}
              </Tag>
            ))}
          </ClassRow>
          {(() => {
            const sp = resolveBookSpiritualClassification(book);
            if (!sp.isSpiritualBook || sp.pillars.length === 0) return null;
            return (
              <>
                <ClassRow label="Spiritual Pillar (7-Pillar Framework)">
                  {sp.pillars.map((pKey) => {
                    const p = SPIRITUAL_PILLARS[pKey];
                    return (
                      <Link
                        key={pKey}
                        href={`/library/browse?pillar=${pKey}`}
                        className="inline-flex"
                      >
                        <Tag tone="gold">
                          P{p.order} · {p.label}
                        </Tag>
                      </Link>
                    );
                  })}
                  {sp.isCrossover && (
                    <Tag tone="neutral">Christian Crossover</Tag>
                  )}
                </ClassRow>
                {sp.subcategories.length > 0 && (
                  <ClassRow label="Spiritual Sub-shelf">
                    {sp.subcategories.map((sKey) => {
                      const sub = SPIRITUAL_SUBCATEGORIES[sKey];
                      return (
                        <Link
                          key={sKey}
                          href={`/library/browse?pillar=${sub.pillar}&sub=${sKey}`}
                          className="inline-flex"
                        >
                          <Tag>
                            {sub.code} · {sub.label}
                          </Tag>
                        </Link>
                      );
                    })}
                  </ClassRow>
                )}
              </>
            );
          })()}
          <ClassRow label="Life Domains">
            {book.life_domains?.map((d) => (
              <Tag key={d}>{LIFE_DOMAINS[d] ?? d}</Tag>
            ))}
          </ClassRow>
          <ClassRow label="Life Stages">
            {book.life_stages?.map((s) => (
              <Tag key={s} tone="forest">
                {LIFE_STAGES[s] ?? s}
              </Tag>
            ))}
          </ClassRow>
          <ClassRow label="Reader Level">
            {book.reader_level && (
              <Tag tone="gold">
                {READER_LEVELS[book.reader_level] ?? book.reader_level}
              </Tag>
            )}
          </ClassRow>
          <ClassRow label="Reading Modes">
            {book.reading_modes?.map((m) => (
              <Tag key={m}>{READING_MODES[m] ?? m}</Tag>
            ))}
          </ClassRow>
          <ClassRow label="Cultural Contexts">
            {book.cultural_contexts?.map((c) => (
              <Tag key={c}>{CULTURAL_CONTEXTS[c] ?? c}</Tag>
            ))}
          </ClassRow>
          {book.outcomes && book.outcomes.length > 0 && (
            <ClassRow label="Outcomes">
              {book.outcomes.map((o) => (
                <Tag key={o} tone="gold">
                  {o}
                </Tag>
              ))}
            </ClassRow>
          )}
          {book.fields && book.fields.length > 0 && (
            <ClassRow label="Fields">
              {book.fields.map((f) => (
                <Tag key={f}>{f}</Tag>
              ))}
            </ClassRow>
          )}
        </div>
      </section>

      {/* Saved Completion Reflection (Draft or Completed Mastery Synthesis!) */}
      {firebaseUser &&
        progress?.completion_reflection &&
        Boolean(
          progress.completion_reflection.core_thesis?.trim() ||
            progress.completion_reflection.lessons_learned?.trim() ||
            progress.completion_reflection.action_commitments?.trim(),
        ) && (
          <section className="grid grid-cols-1 gap-8 border-b ml-hairline py-10 md:grid-cols-12">
            <div className="md:col-span-3">
              <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
                {progress.completion_reflection.completed_at
                  ? "Mastery Reflection"
                  : "Reflection Draft"}
              </h2>
              <p className="mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-200">
                {progress.completion_reflection.completed_at
                  ? "🏆 100% Completed"
                  : "📝 Draft Saved"}
              </p>
              <div className="mt-3">
                <Link href={`/book/${book.id}/reflect`}>
                  <Button type="button" size="sm" variant="primary">
                    {progress.completion_reflection.completed_at
                      ? "Open Reflection Studio"
                      : "Continue Reflection →"}
                  </Button>
                </Link>
              </div>
            </div>
            <div className="md:col-span-9 space-y-4">
              {progress.completion_reflection.core_thesis?.trim() && (
                <div>
                  <h3 className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-ink-500">
                    Core Thesis
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-900">
                    {progress.completion_reflection.core_thesis.trim()}
                  </p>
                </div>
              )}
              {progress.completion_reflection.lessons_learned?.trim() && (
                <div>
                  <h3 className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-ink-500">
                    Everything You Learned
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-900">
                    {progress.completion_reflection.lessons_learned.trim()}
                  </p>
                </div>
              )}
              {progress.completion_reflection.action_commitments?.trim() && (
                <div>
                  <h3 className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-ink-500">
                    Action Commitments
                  </h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-800">
                    {progress.completion_reflection.action_commitments.trim()}
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

      {/* Reader's notes + highlights (member-private) */}
      {firebaseUser && (
        <ReaderNotesSection
          userId={firebaseUser.uid}
          bookId={book.id}
          progress={progress}
        />
      )}

      {/* Identifiers */}
      <section className="grid grid-cols-1 gap-8 py-10 md:grid-cols-12">
        <div className="md:col-span-3">
          <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-ink-600">
            Identifiers
          </h2>
        </div>
        <div className="md:col-span-9 font-mono text-xs text-ink-700">
          <dl className="grid grid-cols-2 gap-y-2">
            {book.isbn_13 && (
              <>
                <dt className="text-ink-500">ISBN-13</dt>
                <dd>{book.isbn_13}</dd>
              </>
            )}
            {book.isbn_10 && (
              <>
                <dt className="text-ink-500">ISBN-10</dt>
                <dd>{book.isbn_10}</dd>
              </>
            )}
            <dt className="text-ink-500">Status</dt>
            <dd>
              <span className="inline-flex items-center gap-1.5">
                <FileText size={12} />
                {book.status}
              </span>
            </dd>
          </dl>
        </div>
      </section>

      {/* Book Completion Mastery Exercise Modal (Required for 100% Finished Status) */}
      {firebaseUser && (
        <BookCompletionModal
          open={showFinish}
          onClose={() => {
            setShowFinish(false);
            if (search.get("finish")) router.replace(`/book/${bookId}`);
          }}
          book={book}
          userId={firebaseUser.uid}
          progress={progress}
          onDraftSaved={(reflection) => {
            setProgress((prev) => ({
              ...(prev ?? {
                user_id: firebaseUser.uid,
                book_id: book.id,
                status: "currently_reading",
              }),
              completion_reflection: reflection,
            }));
          }}
          onCompleted={(reflection) => {
            setProgress((prev) => ({
              ...(prev ?? { user_id: firebaseUser.uid, book_id: book.id, status: "finished" }),
              status: "finished",
              current_percent: 100,
              completion_reflection: reflection,
            }));
          }}
        />
      )}
    </main>
  );
}

function ClassRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const arr = Array.isArray(children) ? children : [children];
  if (arr.filter(Boolean).length === 0) return null;
  return (
    <div>
      <p className="mb-1.5 text-[0.7rem] text-ink-500">{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function ShelfBtn({
  label,
  icon,
  active,
  onClick,
  tone = "neutral",
}: {
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  onClick: () => void;
  tone?: "neutral" | "forest";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "flex items-center justify-center gap-1.5 rounded-sm border px-2 py-1.5 text-xs transition-colors " +
        (active
          ? tone === "forest"
            ? "border-forest-600/50 bg-forest-50 text-forest-600"
            : "border-oxblood-600/50 bg-oxblood-50 text-oxblood-700"
          : "border-ink-500/25 bg-parchment-50 text-ink-700 hover:bg-parchment-100")
      }
    >
      {icon}
      {label}
    </button>
  );
}

function FinishModal({
  open,
  onClose,
  existing,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  existing: ReadingProgressDoc | null;
  onSubmit: (rating: number | null, notes: string | null) => Promise<void>;
}) {
  const [rating, setRating] = useState<number | null>(existing?.rating ?? null);
  const [notes, setNotes] = useState<string>(existing?.notes ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setRating(existing?.rating ?? null);
      setNotes(existing?.notes ?? "");
    }
  }, [open, existing]);

  async function handleSave() {
    setSaving(true);
    try {
      await onSubmit(rating, notes.trim() || null);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Close the book">
      <div className="space-y-5">
        <p className="text-sm text-ink-700">
          You've finished this book. Leave a rating and a brief closing note for
          your future self.
        </p>

        <div>
          <p className="mb-2 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-600">
            Rating (optional)
          </p>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(rating === n ? null : n)}
                className="p-1 text-gold-500 hover:text-gold-600"
                aria-label={`${n} stars`}
              >
                <Star
                  size={22}
                  fill={rating && n <= rating ? "currentColor" : "transparent"}
                  className={rating && n <= rating ? "" : "opacity-40"}
                />
              </button>
            ))}
            {rating !== null && (
              <button
                type="button"
                onClick={() => setRating(null)}
                className="ml-2 text-ink-500 hover:text-ink-900"
                aria-label="Clear rating"
              >
                <XIcon size={14} />
              </button>
            )}
          </div>
        </div>

        <Textarea
          label="Closing note"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={4}
          placeholder="What did this book change in you?"
        />

        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Mark finished"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ----------------------------------------------------------------------------
// ReaderNotesSection — private notes + highlights for the signed-in member
// ----------------------------------------------------------------------------

function ReaderNotesSection({
  userId,
  bookId,
  progress,
}: {
  userId: string;
  bookId: string;
  progress: ReadingProgressDoc | null;
}) {
  const [notes, setNotesState] = useState(progress?.notes ?? "");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep local notes in sync if a different tab updates them
  useEffect(() => {
    setNotesState(progress?.notes ?? "");
  }, [progress?.notes]);

  function onNotesChange(v: string) {
    setNotesState(v);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setSaving(true);
      try {
        await saveNotes(userId, bookId, v);
        setSavedAt(Date.now());
      } finally {
        setSaving(false);
      }
    }, 800);
  }

  async function handleRemoveHighlight(h: Highlight) {
    if (!confirm("Remove this highlight?")) return;
    await removeHighlight(userId, bookId, h);
  }

  const highlights = progress?.highlights ?? [];

  return (
    <section className="grid grid-cols-1 gap-8 border-b ml-hairline py-10 md:grid-cols-12">
      <div className="md:col-span-3">
        <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
          Reader's notes
        </h2>
        <p className="mt-1 text-xs text-ink-500">Private to you</p>
        <Link
          href={`/book/${bookId}/notes`}
          className="mt-3 inline-flex items-center gap-1.5 text-xs text-oxblood-700 underline-offset-4 hover:underline"
        >
          <NotebookPen size={12} />
          Open full notebook
        </Link>
      </div>
      <div className="md:col-span-9 space-y-6">
        {/* Notes */}
        <div>
          <Textarea
            label="Notes"
            value={notes}
            onChange={(e) => onNotesChange(e.target.value)}
            rows={5}
            placeholder="What is this book teaching you? Quotes you want to revisit? Action items?"
          />
          <p className="mt-1 h-4 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
            {saving
              ? "Saving…"
              : savedAt
                ? `Saved · ${new Date(savedAt).toLocaleTimeString()}`
                : ""}
          </p>
        </div>

        {/* Highlights */}
        <div>
          <div className="flex items-baseline justify-between">
            <h3 className="font-mono text-[0.65rem] uppercase tracking-[0.18em] text-ink-700">
              Highlights ({highlights.length})
            </h3>
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
              Capture from the reader
            </p>
          </div>

          {highlights.length === 0 ? (
            <p className="mt-3 text-sm text-ink-500">
              No highlights yet. Open the reader, select text, and choose
              "Save highlight" to collect quotes here.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {highlights
                .slice()
                .sort((a, b) => {
                  const at = (a.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
                  const bt = (b.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
                  return bt - at;
                })
                .map((h) => (
                  <li
                    key={h.id}
                    className="group rounded-sm border-l-2 border-gold-500 bg-parchment-100/60 px-4 py-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <blockquote className="font-display text-base italic leading-relaxed text-ink-800">
                        “{h.text}”
                      </blockquote>
                      <button
                        type="button"
                        onClick={() => handleRemoveHighlight(h)}
                        className="rounded-sm p-1 text-ink-500 opacity-0 transition-opacity hover:bg-parchment-200 hover:text-oxblood-700 group-hover:opacity-100"
                        aria-label="Remove highlight"
                      >
                        <XIcon size={13} />
                      </button>
                    </div>
                    <p className="mt-1 font-mono text-[0.6rem] uppercase tracking-[0.15em] text-ink-500">
                      {h.page !== undefined && `Page ${h.page} · `}
                      {(h.created_at as { toDate?: () => Date } | undefined)?.toDate?.().toLocaleDateString()}
                    </p>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------
// DownloadLink — resolves a same-origin proxy URL with ?dl=1 set on click.
// We can't pre-resolve the URL on render because the auth token rotates.
// ----------------------------------------------------------------------------

function DownloadLink({
  bookId,
  kind,
  label,
}: {
  bookId: string;
  kind: "pdf" | "epub" | "audio";
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  async function handleClick(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const url = await proxyFileUrl(bookId, kind, { download: true });
      window.location.href = url;
    } catch (err) {
      console.error("[download]", err);
      setBusy(false);
    }
  }
  return (
    <a
      href="#"
      onClick={handleClick}
      className="inline-flex items-center gap-1.5 rounded-sm px-3 py-2 text-sm text-ink-700 underline-offset-4 hover:underline"
    >
      <Download size={13} />
      {busy ? "Preparing…" : label}
    </a>
  );
}
