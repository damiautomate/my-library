"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Edit,
  Archive,
  Plus,
  Eye,
  Layers,
  Send,
  Loader2,
  Image as ImageIcon,
  Sparkles,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { SearchBar, matchesQuery } from "@/components/library/SearchBar";
import { Button } from "@/components/ui/Button";
import { archiveBook, clearPublishedBooksCache, listBooks } from "@/lib/books";
import {
  ROOMS,
  SPIRITUAL_PILLARS,
  spiritualPillarShortLabel,
} from "@/lib/taxonomy";
import { resolveBookSpiritualClassification } from "@/lib/spiritual-framework";
import type { Book, BookStatus } from "@/lib/types";

export default function AdminBooksPage() {
  return (
    <AuthGuard requireAdmin>
      <Header />
      <AdminBooksContent />
    </AuthGuard>
  );
}

function AdminBooksContent() {
  const [books, setBooks] = useState<Book[]>([]);
  const [statusFilter, setStatusFilter] = useState<BookStatus | "all">("all");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [coverFixBusy, setCoverFixBusy] = useState(false);
  const [coverFixProgress, setCoverFixProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [coverFixErrors, setCoverFixErrors] = useState<string[]>([]);
  const [deadCovers, setDeadCovers] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [spiritualTagBusy, setSpiritualTagBusy] = useState(false);
  const [spiritualTagNote, setSpiritualTagNote] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  /**
   * Probe every PDF-backed book's cover to find the ones whose art is a dead
   * link or a placeholder. Re-runs after a backfill, so freshly generated
   * covers drop out of the candidate list.
   */
  useEffect(() => {
    if (books.length === 0) return;
    let cancelled = false;

    (async () => {
      setScanning(true);
      try {
        const { findUnusableCovers } = await import("@/lib/cover-health");
        const candidates = books
          .filter((b) => b.pdf_url && b.cover_url)
          .map((b) => ({ id: b.id, coverUrl: b.cover_url }));
        const dead = await findUnusableCovers(candidates);
        if (!cancelled) setDeadCovers(dead);
      } finally {
        if (!cancelled) setScanning(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [books]);

  async function load() {
    setLoading(true);
    setLoadError(null);
    try {
      const all = await listBooks();
      setBooks(all);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load catalogue.");
    } finally {
      setLoading(false);
    }
  }

  /**
   * Books we can rescue: they have a PDF to render, and either no cover set
   * or a cover_url pointing at art that doesn't actually exist.
   *
   * That second case is the common one and is invisible from Firestore alone.
   * ISBN autofill writes an OpenLibrary URL whenever the book has an ISBN,
   * without checking that OpenLibrary holds a cover for it — and a miss there
   * returns a 1x1 placeholder with HTTP 200, so the field looks populated
   * while the shelf shows a blank. Only actually loading the image tells them
   * apart, hence the scan below.
   */
  const coverless = books.filter(
    (b) => b.pdf_url && (!b.cover_url || deadCovers.has(b.id)),
  );

  const untaggedSpiritual = books.filter((b) => {
    const hasExplicit = (b.spiritual_pillars ?? []).length > 0;
    if (hasExplicit) return false;
    return resolveBookSpiritualClassification(b).isSpiritualBook;
  });

  async function backfillSpiritualPillars() {
    setSpiritualTagBusy(true);
    setSpiritualTagNote(null);
    try {
      const u = (await import("@/lib/firebase/client")).auth.currentUser;
      if (!u) throw new Error("Not signed in");
      const token = await u.getIdToken();
      const res = await fetch("/api/books/spiritual-backfill", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Spiritual tagging failed");
      clearPublishedBooksCache();
      setSpiritualTagNote(
        `Tagged ${data.updated} spiritual & crossover book${
          data.updated === 1 ? "" : "s"
        } into the 7-Pillar framework.`,
      );
      await load();
    } catch (err) {
      setSpiritualTagNote(
        `Error: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSpiritualTagBusy(false);
    }
  }

  async function backfillCovers() {
    setCoverFixBusy(true);
    setCoverFixErrors([]);
    const targets = coverless;
    const failures: string[] = [];

    const { generateCoverFromPdf } = await import("@/lib/pdf-cover");

    for (let i = 0; i < targets.length; i++) {
      setCoverFixProgress({ done: i, total: targets.length });
      try {
        await generateCoverFromPdf(targets[i].id);
      } catch (e) {
        failures.push(
          `${targets[i].title}: ${e instanceof Error ? e.message : "failed"}`,
        );
      }
    }

    setCoverFixProgress({ done: targets.length, total: targets.length });
    setCoverFixErrors(failures);
    setCoverFixBusy(false);
    await load();
  }

  async function handleArchive(id: string) {
    if (!confirm("Archive this book? Members will no longer see it.")) return;
    await archiveBook(id);
    await load();
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const filtered = books
    .filter((b) => (statusFilter === "all" ? true : b.status === statusFilter))
    .filter((b) => matchesQuery(b, q));

  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      const allSelected = filtered.every((b) => next.has(b.id));
      if (allSelected) {
        for (const b of filtered) next.delete(b.id);
      } else {
        for (const b of filtered) next.add(b.id);
      }
      return next;
    });
  }

  async function bulkSet(status: BookStatus) {
    const ids = [...selected];
    if (ids.length === 0) return;
    const verb =
      status === "published"
        ? "Publish"
        : status === "archived"
          ? "Archive"
          : "Set to draft";
    if (!confirm(`${verb} ${ids.length} book${ids.length === 1 ? "" : "s"}?`)) return;
    setBulkBusy(true);
    try {
      const u = (await import("@/lib/firebase/client")).auth.currentUser;
      if (!u) throw new Error("Not signed in");
      const token = await u.getIdToken();
      const res = await fetch("/api/books/bulk-update", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ book_ids: ids, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Bulk update failed");
      clearPublishedBooksCache();
      setSelected(new Set());
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6 sm:pb-24 sm:pt-12">
      <header className="mb-8 flex flex-col gap-3 border-b ml-hairline pb-4 sm:flex-row sm:items-baseline sm:justify-between">
        <div>
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
            Admin · Books
          </p>
          <h1 className="mt-2 font-display text-3xl tracking-tightest sm:text-4xl">
            The Catalogue
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/admin/books/bulk">
            <Button variant="outline">
              <Layers size={14} /> Bulk
            </Button>
          </Link>
          <Link href="/admin/books/new">
            <Button variant="primary">
              <Plus size={14} /> Add book
            </Button>
          </Link>
        </div>
      </header>

      {loadError && (
        <div className="mb-5 rounded-sm border border-oxblood-600/40 bg-oxblood-50 px-4 py-3 text-sm text-oxblood-700">
          {loadError}
        </div>
      )}

      {/* Filter row */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-sm flex-1">
          <SearchBar value={q} onChange={setQ} placeholder="Search title, author, subtitle…" />
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[0.65rem] uppercase tracking-[0.15em]">
          {(["all", "published", "draft", "archived"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`rounded-full border px-3 py-1 transition-colors ${
                statusFilter === s
                  ? "border-oxblood-600/60 bg-oxblood-50 text-oxblood-700"
                  : "border-ink-500/25 bg-parchment-50 text-ink-700 hover:bg-parchment-100"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Spiritual 7-Pillar backfill — saves deterministic framework tags into Firestore */}
      {(untaggedSpiritual.length > 0 || spiritualTagNote) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-gold-50 px-4 py-3">
          <div className="min-w-0">
            <p className="font-sans text-sm font-semibold text-ink-900">
              {untaggedSpiritual.length > 0
                ? `${untaggedSpiritual.length} spiritual / crossover book${
                    untaggedSpiritual.length === 1 ? "" : "s"
                  } ready for 7-Pillar tagging`
                : "Spiritual 7-Pillar catalog synced"}
            </p>
            <p className="mt-0.5 text-xs text-ink-600">
              {spiritualTagNote ??
                "Writes curated Spiritual Pillars & sub-shelf tags into Firestore (zero AI cost; keeps any manually tagged books intact)."}
            </p>
          </div>
          {untaggedSpiritual.length > 0 && (
            <Button
              variant="outline"
              onClick={backfillSpiritualPillars}
              disabled={spiritualTagBusy}
            >
              {spiritualTagBusy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Sparkles size={14} />
              )}
              {spiritualTagBusy ? "Tagging…" : "Auto-tag 7 Pillars"}
            </Button>
          )}
        </div>
      )}

      {/* Cover backfill — only shown when there's something to fix. */}
      {(coverless.length > 0 || coverFixProgress || scanning) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-gold-600/40 bg-[#F0EBD8]/60 px-4 py-3">
          <div className="min-w-0">
            <p className="font-display text-base text-ink-900">
              {coverless.length > 0
                ? `${coverless.length} book${coverless.length === 1 ? "" : "s"} with a PDF but no usable cover`
                : scanning
                  ? "Checking cover art…"
                  : "Every PDF has a working cover"}
            </p>
            <p className="mt-0.5 text-xs text-ink-600">
              {coverFixBusy && coverFixProgress
                ? `Rendering ${coverFixProgress.done + 1} of ${coverFixProgress.total}…`
                : scanning
                  ? "Loading each cover to find broken links and placeholder images."
                  : "Renders each PDF's first page and sets it as the cover. Includes books whose stored cover art is missing or a placeholder."}
            </p>
            {coverFixErrors.length > 0 && (
              <ul className="mt-1.5 space-y-0.5">
                {coverFixErrors.map((e) => (
                  <li key={e} className="text-xs text-oxblood-700">
                    {e}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {coverless.length > 0 && (
            <Button
              variant="outline"
              onClick={backfillCovers}
              disabled={coverFixBusy}
            >
              {coverFixBusy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <ImageIcon size={14} />
              )}
              Generate covers
            </Button>
          )}
        </div>
      )}

      {/* Bulk action bar — appears when 1+ books selected */}
      {selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-oxblood-600/40 bg-oxblood-50 px-4 py-3 shadow-paper">
          <div className="flex items-center gap-3">
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-oxblood-700">
              {selected.size} selected
            </p>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="font-mono text-[0.6rem] uppercase tracking-[0.15em] text-ink-500 hover:text-oxblood-700"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void bulkSet("published")}
              disabled={bulkBusy}
              className="inline-flex items-center gap-1.5 rounded-sm border border-forest-600/60 bg-forest-50 px-3 py-1.5 text-xs text-forest-600 hover:bg-forest-50/70 disabled:opacity-50"
            >
              <Send size={12} /> Publish
            </button>
            <button
              type="button"
              onClick={() => void bulkSet("draft")}
              disabled={bulkBusy}
              className="inline-flex items-center gap-1.5 rounded-sm border border-ink-500/30 bg-parchment-50 px-3 py-1.5 text-xs text-ink-700 hover:bg-parchment-100 disabled:opacity-50"
            >
              Unpublish
            </button>
            <button
              type="button"
              onClick={() => void bulkSet("archived")}
              disabled={bulkBusy}
              className="inline-flex items-center gap-1.5 rounded-sm border border-ink-500/30 bg-parchment-50 px-3 py-1.5 text-xs text-oxblood-700 hover:bg-oxblood-50 disabled:opacity-50"
            >
              <Archive size={12} /> Archive
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="ml-card overflow-hidden">
        {loading ? (
          <p className="px-5 py-8 font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
            Loading the shelves…
          </p>
        ) : filtered.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <p className="font-display text-lg text-ink-700">
              {books.length === 0
                ? "No books in the catalogue yet."
                : "No books match this filter."}
            </p>
            {books.length === 0 && (
              <Link href="/admin/books/new">
                <Button className="mt-5" variant="primary">
                  <Plus size={14} /> Add the first book
                </Button>
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm">
            <thead className="border-b ml-hairline bg-parchment-100 font-mono text-[0.6rem] uppercase tracking-[0.18em] text-ink-600">
              <tr>
                <th className="w-8 px-3 py-3 text-left">
                  <input
                    type="checkbox"
                    checked={
                      filtered.length > 0 &&
                      filtered.every((b) => selected.has(b.id))
                    }
                    onChange={toggleAllVisible}
                    className="cursor-pointer accent-oxblood-600"
                    aria-label="Select all visible"
                  />
                </th>
                <th className="px-4 py-3 text-left">Title</th>
                <th className="px-4 py-3 text-left">Authors</th>
                <th className="px-4 py-3 text-left">Room</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((b) => (
                <tr
                  key={b.id}
                  className={
                    "border-b ml-hairline last:border-b-0 hover:bg-parchment-100/60 " +
                    (selected.has(b.id) ? "bg-oxblood-50/40" : "")
                  }
                >
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      checked={selected.has(b.id)}
                      onChange={() => toggleOne(b.id)}
                      className="cursor-pointer accent-oxblood-600"
                      aria-label={`Select ${b.title}`}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-display text-base leading-tight">
                      {b.title}
                    </div>
                    {b.subtitle && (
                      <div className="text-xs italic text-ink-600">
                        {b.subtitle}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink-700">
                    {b.authors?.join(", ")}
                  </td>
                  <td className="px-4 py-3 font-mono text-[0.7rem] text-oxblood-700">
                    <div>
                      {b.rooms?.[0] ? ROOMS[b.rooms[0]]?.label ?? b.rooms[0] : "—"}
                    </div>
                    {(() => {
                      const sp = resolveBookSpiritualClassification(b);
                      if (!sp.isSpiritualBook || sp.pillars.length === 0) return null;
                      const first = sp.pillars[0];
                      return (
                        <div className="mt-0.5 font-sans text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          P{SPIRITUAL_PILLARS[first].order} ·{" "}
                          {spiritualPillarShortLabel(first)}
                          {sp.source !== "explicit" ? " (auto)" : ""}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={b.status} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        href={`/book/${b.id}`}
                        className="rounded-sm p-1.5 text-ink-600 hover:bg-parchment-200 hover:text-ink-900"
                        title="View"
                      >
                        <Eye size={14} />
                      </Link>
                      <Link
                        href={`/admin/books/${b.id}/edit`}
                        className="rounded-sm p-1.5 text-ink-600 hover:bg-parchment-200 hover:text-ink-900"
                        title="Edit"
                      >
                        <Edit size={14} />
                      </Link>
                      {b.status !== "archived" && (
                        <button
                          onClick={() => handleArchive(b.id)}
                          className="rounded-sm p-1.5 text-oxblood-700 hover:bg-oxblood-50"
                          title="Archive"
                        >
                          <Archive size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </main>
  );
}

function StatusPill({ status }: { status: BookStatus }) {
  const map: Record<BookStatus, string> = {
    published: "ml-chip ml-chip--forest",
    draft: "ml-chip ml-chip--gold",
    archived: "ml-chip",
    personal: "ml-chip ml-chip--accent",
  };
  return <span className={map[status]}>{status}</span>;
}
