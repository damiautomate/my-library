"use client";

import { useEffect, useRef, useState } from "react";
import {
  Search as SearchIcon,
  Sparkles,
  Wand2,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { Input, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { FileUploader } from "./FileUploader";
import {
  ClassificationPicker,
  EMPTY_CLASSIFICATION,
  type ClassificationValue,
} from "./ClassificationPicker";
import { LANGUAGES } from "@/lib/taxonomy";
import { auth as firebaseAuth } from "@/lib/firebase/client";
import type { Book, BookDoc, BookStatus } from "@/lib/types";

export interface BookFormValue extends ClassificationValue {
  title: string;
  subtitle: string;
  authors: string; // comma-separated input
  description: string;
  cover_url: string;
  cover_public_id: string;
  isbn_10: string;
  isbn_13: string;
  publisher: string;
  publication_year: string;
  language: string;
  page_count: string;
  estimated_reading_time_hours: string;
  why_this_book: string;
  amazon_url: string;
  external_url: string;
  status: BookStatus;
  // File slots — set when uploads complete
  pdf_url: string;
  pdf_public_id: string;
  epub_url: string;
  epub_public_id: string;
  audio_summary_url: string;
  audio_summary_public_id: string;
  audio_summary_duration_seconds: number | null;
}

export const EMPTY_BOOK_FORM: BookFormValue = {
  title: "",
  subtitle: "",
  authors: "",
  description: "",
  cover_url: "",
  cover_public_id: "",
  isbn_10: "",
  isbn_13: "",
  publisher: "",
  publication_year: "",
  language: "en",
  page_count: "",
  estimated_reading_time_hours: "",
  why_this_book: "",
  amazon_url: "",
  external_url: "",
  status: "draft",
  pdf_url: "",
  pdf_public_id: "",
  epub_url: "",
  epub_public_id: "",
  audio_summary_url: "",
  audio_summary_public_id: "",
  audio_summary_duration_seconds: null,
  ...EMPTY_CLASSIFICATION,
};

export function fromBook(book: Book): BookFormValue {
  return {
    title: book.title ?? "",
    subtitle: book.subtitle ?? "",
    authors: (book.authors ?? []).join(", "),
    description: book.description ?? "",
    cover_url: book.cover_url ?? "",
    cover_public_id: "", // not stored separately in Phase 1; ok if blank
    isbn_10: book.isbn_10 ?? "",
    isbn_13: book.isbn_13 ?? "",
    publisher: book.publisher ?? "",
    publication_year: book.publication_year?.toString() ?? "",
    language: book.language ?? "en",
    page_count: book.page_count?.toString() ?? "",
    estimated_reading_time_hours:
      book.estimated_reading_time_hours?.toString() ?? "",
    why_this_book: book.why_this_book ?? "",
    amazon_url: book.amazon_url ?? "",
    external_url: book.external_url ?? "",
    status: book.status ?? "draft",
    pdf_url: book.pdf_url ?? "",
    pdf_public_id: book.pdf_public_id ?? "",
    epub_url: book.epub_url ?? "",
    epub_public_id: book.epub_public_id ?? "",
    audio_summary_url: book.audio_summary_url ?? "",
    audio_summary_public_id: book.audio_summary_public_id ?? "",
    audio_summary_duration_seconds: book.audio_summary_duration_seconds ?? null,
    life_domains: book.life_domains ?? [],
    life_stages: book.life_stages ?? [],
    rooms: book.rooms ?? [],
    spiritual_pillars: book.spiritual_pillars ?? [],
    spiritual_subcategories: book.spiritual_subcategories ?? [],
    reader_level: book.reader_level ?? "intermediate",
    reading_modes: book.reading_modes ?? [],
    cultural_contexts: book.cultural_contexts ?? [],
    outcomes: book.outcomes ?? [],
    fields: book.fields ?? [],
  };
}

/** Convert form value into a partial BookDoc ready to persist. */
export function toBookDoc(
  v: BookFormValue,
  existing?: Pick<
    Book,
    | "spiritual_pillars"
    | "spiritual_subcategories"
    | "pairs_with"
    | "parent_books"
    | "child_books"
  > | null,
): Partial<BookDoc> {
  const authors = v.authors
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

  const includeSpiritual =
    v.spiritual_pillars.length > 0 ||
    v.spiritual_subcategories.length > 0 ||
    (existing?.spiritual_pillars?.length ?? 0) > 0 ||
    (existing?.spiritual_subcategories?.length ?? 0) > 0;

  const parseBoundedNum = (
    raw: string,
    min: number,
    max: number,
  ): number | undefined => {
    if (!raw.trim()) return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) return undefined;
    return n;
  };

  const partial: Partial<BookDoc> = {
    title: v.title.trim(),
    subtitle: v.subtitle.trim() || undefined,
    authors,
    description: v.description.trim() || undefined,
    cover_url: v.cover_url.trim() || undefined,
    isbn_10: v.isbn_10.replace(/[^0-9Xx]/g, "").toUpperCase() || undefined,
    isbn_13: v.isbn_13.replace(/\D/g, "") || undefined,
    publisher: v.publisher.trim() || undefined,
    publication_year: parseBoundedNum(v.publication_year, 0, 3000),
    language: v.language || "en",
    page_count: parseBoundedNum(v.page_count, 0, 100000),
    estimated_reading_time_hours: parseBoundedNum(
      v.estimated_reading_time_hours,
      0,
      10000,
    ),
    why_this_book: v.why_this_book.trim() || undefined,
    amazon_url: v.amazon_url.trim() || undefined,
    external_url: v.external_url.trim() || undefined,
    pdf_url: v.pdf_url || undefined,
    pdf_public_id: v.pdf_public_id || undefined,
    epub_url: v.epub_url || undefined,
    epub_public_id: v.epub_public_id || undefined,
    audio_summary_url: v.audio_summary_url || undefined,
    audio_summary_public_id: v.audio_summary_public_id || undefined,
    audio_summary_duration_seconds:
      v.audio_summary_duration_seconds ?? undefined,
    life_domains: v.life_domains,
    life_stages: v.life_stages,
    rooms: v.rooms,
    ...(includeSpiritual
      ? {
          spiritual_pillars: v.spiritual_pillars,
          spiritual_subcategories: v.spiritual_subcategories,
        }
      : {}),
    reader_level: v.reader_level,
    reading_modes: v.reading_modes,
    cultural_contexts: v.cultural_contexts,
    outcomes: v.outcomes,
    fields: v.fields,
    pairs_with: existing?.pairs_with ?? [],
    parent_books: existing?.parent_books ?? [],
    child_books: existing?.child_books ?? [],
    status: v.status,
  };

  // Strip undefined so Firestore doesn't blow up
  return Object.fromEntries(
    Object.entries(partial).filter(([, val]) => val !== undefined),
  ) as Partial<BookDoc>;
}

interface BookFormProps {
  value: BookFormValue;
  onChange: (next: BookFormValue) => void;
  onSubmit: (status: BookStatus) => Promise<void> | void;
  saving?: boolean;
  submitLabel?: string;
  /** The (pre-allocated or existing) book document ID — required for file uploads. */
  bookId: string;
}

export function BookForm({
  value,
  onChange,
  onSubmit,
  saving = false,
  submitLabel = "Save book",
  bookId,
}: BookFormProps) {
  const [errors, setErrors] = useState<Partial<Record<keyof BookFormValue, string>>>(
    {},
  );
  const [autoCoverBusy, setAutoCoverBusy] = useState(false);
  const [autoCoverErr, setAutoCoverErr] = useState<string | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  function set<K extends keyof BookFormValue>(key: K, v: BookFormValue[K]) {
    onChange({ ...value, [key]: v });
  }

  /**
   * Render the just-uploaded PDF's first page and use it as the cover. Failure
   * here is never fatal — the cover field simply stays empty and the admin can
   * set one by hand, so this only surfaces a note rather than blocking a save.
   */
  async function autoCoverFromPdf(pdfUrl: string, pdfPublicId: string) {
    setAutoCoverBusy(true);
    setAutoCoverErr(null);
    try {
      // A cover_url being set doesn't mean there's a cover. ISBN autofill
      // writes an OpenLibrary URL whenever the book has an ISBN, without
      // checking OpenLibrary actually holds art for it — and a miss there
      // returns a 1x1 placeholder with HTTP 200. Only keep the existing
      // cover if it genuinely loads.
      if (valueRef.current.cover_url) {
        const { isCoverUsable } = await import("@/lib/cover-health");
        if (await isCoverUsable(valueRef.current.cover_url)) return;
      }

      const { uploadCoverFromPdfUrl } = await import("@/lib/pdf-cover");
      const coverUrl = await uploadCoverFromPdfUrl(bookId, pdfUrl);
      // Always merge onto the LATEST form state via valueRef so edits made
      // while the PDF cover was rendering are never overwritten!
      onChange({
        ...valueRef.current,
        pdf_url: pdfUrl,
        pdf_public_id: pdfPublicId,
        cover_url: coverUrl,
      });
    } catch {
      setAutoCoverErr(
        "Couldn't read the PDF's first page — set a cover manually if you want one.",
      );
    } finally {
      setAutoCoverBusy(false);
    }
  }

  function setClassification(c: ClassificationValue) {
    onChange({ ...value, ...c });
  }

  function validate(): boolean {
    const next: typeof errors = {};
    if (!value.title.trim()) next.title = "Title is required";
    if (!value.authors.trim()) next.authors = "At least one author is required";
    if (value.rooms.length === 0)
      next.rooms = "Pick at least one room so the book can be shelved";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(status: BookStatus) {
    if (!validate()) return;
    await onSubmit(status);
  }

  return (
    <div className="flex flex-col gap-8">
      {/* AI Fill — the prominent one-click action */}
      <AiFiller value={value} onChange={onChange} bookId={bookId} />

      {/* Core metadata */}
      <section className="ml-card p-6">
        <header className="mb-5 flex items-baseline justify-between border-b ml-hairline pb-3">
          <h2 className="font-display text-xl">Core metadata</h2>
          <span className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
            Required
          </span>
        </header>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Input
              label="Title"
              value={value.title}
              onChange={(e) => set("title", e.target.value)}
              error={errors.title}
              placeholder="Atomic Habits"
            />
          </div>
          <div className="md:col-span-2">
            <Input
              label="Subtitle"
              value={value.subtitle}
              onChange={(e) => set("subtitle", e.target.value)}
              placeholder="An Easy & Proven Way to Build Good Habits…"
            />
          </div>
          <div className="md:col-span-2">
            <Input
              label="Authors (comma-separated)"
              value={value.authors}
              onChange={(e) => set("authors", e.target.value)}
              error={errors.authors}
              placeholder="James Clear"
            />
          </div>
          <div className="md:col-span-2">
            <Textarea
              label="Description"
              value={value.description}
              onChange={(e) => set("description", e.target.value)}
              rows={4}
            />
          </div>
          <div className="md:col-span-2">
            <IsbnFetcher value={value} onChange={onChange} />
          </div>
          <Input
            label="Publisher"
            value={value.publisher}
            onChange={(e) => set("publisher", e.target.value)}
          />
          <Input
            label="Publication year"
            type="number"
            value={value.publication_year}
            onChange={(e) => set("publication_year", e.target.value)}
          />
          <Select
            label="Language"
            value={value.language}
            onChange={(e) => set("language", e.target.value)}
          >
            {Object.entries(LANGUAGES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Input
            label="Page count"
            type="number"
            value={value.page_count}
            onChange={(e) => set("page_count", e.target.value)}
          />
          <Input
            label="Estimated reading time (hours)"
            type="number"
            value={value.estimated_reading_time_hours}
            onChange={(e) => set("estimated_reading_time_hours", e.target.value)}
          />
        </div>
      </section>

      {/* Files */}
      <section className="ml-card p-6">
        <header className="mb-5 flex items-baseline justify-between border-b ml-hairline pb-3">
          <h2 className="font-display text-xl">Files</h2>
          <span className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
            Uploaded directly to Cloudinary
          </span>
        </header>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-600">
              Cover image
            </label>
            <FileUploader
              kind="cover"
              bookId={bookId}
              url={value.cover_url}
              publicId={value.cover_public_id}
              onChange={(r) =>
                onChange({
                  ...value,
                  cover_url: r?.secure_url ?? "",
                  cover_public_id: r?.public_id ?? "",
                })
              }
            />
            {!value.cover_url && (
              <div className="mt-2">
                <Input
                  label="…or paste an external cover URL"
                  value={value.cover_url}
                  onChange={(e) => set("cover_url", e.target.value)}
                  placeholder="https://books.google.com/…"
                />
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-600">
              PDF
            </label>
            <FileUploader
              kind="pdf"
              bookId={bookId}
              url={value.pdf_url}
              publicId={value.pdf_public_id}
              onChange={(r) => {
                onChange({
                  ...value,
                  pdf_url: r?.secure_url ?? "",
                  pdf_public_id: r?.public_id ?? "",
                });
                // A freshly uploaded PDF opens on its own cover art, which is
                // a better source than ISBN lookup and works for titles that
                // have no cover online at all. autoCoverFromPdf keeps any
                // existing cover that actually loads, so a deliberate choice
                // is never overwritten.
                if (r?.secure_url) {
                  void autoCoverFromPdf(r.secure_url, r.public_id ?? "");
                }
              }}
            />
            {autoCoverBusy && (
              <p className="mt-1.5 text-xs text-ink-600">
                Taking cover from the PDF&apos;s first page…
              </p>
            )}
            {autoCoverErr && (
              <p className="mt-1.5 text-xs text-oxblood-700">{autoCoverErr}</p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-600">
              EPUB
            </label>
            <FileUploader
              kind="epub"
              bookId={bookId}
              url={value.epub_url}
              publicId={value.epub_public_id}
              onChange={(r) =>
                onChange({
                  ...value,
                  epub_url: r?.secure_url ?? "",
                  epub_public_id: r?.public_id ?? "",
                })
              }
            />
          </div>

          <div>
            <label className="mb-1.5 block font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-600">
              Audio summary
            </label>
            <FileUploader
              kind="audio"
              bookId={bookId}
              url={value.audio_summary_url}
              publicId={value.audio_summary_public_id}
              onChange={(r) =>
                onChange({
                  ...value,
                  audio_summary_url: r?.secure_url ?? "",
                  audio_summary_public_id: r?.public_id ?? "",
                  audio_summary_duration_seconds: r?.duration
                    ? Math.round(r.duration)
                    : null,
                })
              }
            />
          </div>
        </div>
      </section>

      {/* Classification */}
      <section>
        <header className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display text-xl">Classification</h2>
          {errors.rooms && (
            <span className="text-xs text-oxblood-700">{errors.rooms}</span>
          )}
        </header>
        <ClassificationPicker
          value={{
            life_domains: value.life_domains,
            life_stages: value.life_stages,
            rooms: value.rooms,
            spiritual_pillars: value.spiritual_pillars,
            spiritual_subcategories: value.spiritual_subcategories,
            reader_level: value.reader_level,
            reading_modes: value.reading_modes,
            cultural_contexts: value.cultural_contexts,
            outcomes: value.outcomes,
            fields: value.fields,
          }}
          onChange={setClassification}
        />
      </section>

      {/* Curator voice + external links */}
      <section className="ml-card p-6">
        <header className="mb-5 border-b ml-hairline pb-3">
          <h2 className="font-display text-xl">Curator note</h2>
        </header>
        <Textarea
          label="Why this book"
          value={value.why_this_book}
          onChange={(e) => set("why_this_book", e.target.value)}
          rows={5}
          hint="Damilare's personal note on why this book matters. Markdown OK."
        />
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            label="Amazon URL"
            value={value.amazon_url}
            onChange={(e) => set("amazon_url", e.target.value)}
          />
          <Input
            label="External URL"
            value={value.external_url}
            onChange={(e) => set("external_url", e.target.value)}
          />
        </div>
      </section>

      {/* Submit row */}
      <div className="sticky bottom-0 -mx-6 flex items-center justify-between gap-3 border-t ml-hairline bg-parchment-50/95 px-6 py-4 backdrop-blur-sm">
        <span className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
          {value.status === "published" ? "Currently published" : "Currently draft"}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => handleSubmit("draft")}
            disabled={saving}
          >
            Save draft
          </Button>
          <Button
            variant="primary"
            onClick={() => handleSubmit("published")}
            disabled={saving}
          >
            {saving ? "Saving…" : `${submitLabel} & publish`}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// IsbnFetcher — small inline helper that calls /api/books/fetch-isbn and
// merges the result into the BookFormValue. Empty existing fields are filled
// in; non-empty fields are preserved.
// ----------------------------------------------------------------------------

function IsbnFetcher({
  value,
  onChange,
}: {
  value: BookFormValue;
  onChange: (next: BookFormValue) => void;
}) {
  const [isbn, setIsbn] = useState(value.isbn_13 || value.isbn_10 || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);

  // Auto-fetch when the user has typed a valid ISBN (after a 1.5s debounce).
  // No need to click the Auto-fill button manually.
  useEffect(() => {
    const clean = isbn.replace(/[^0-9Xx]/g, "");
    if (clean.length !== 10 && clean.length !== 13) return;
    if (busy) return;
    // If we already fetched this exact ISBN once, don't re-fetch.
    if (source && (value.isbn_13 === clean || value.isbn_10 === clean)) return;
    const timer = setTimeout(() => {
      void fetchIt();
    }, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isbn]);

  async function fetchIt() {
    setErr(null);
    setSource(null);
    const clean = isbn.replace(/[^0-9Xx]/g, "");
    if (clean.length !== 10 && clean.length !== 13) {
      setErr("ISBN must be 10 or 13 digits.");
      return;
    }
    const u = firebaseAuth.currentUser;
    if (!u) {
      setErr("Not signed in");
      return;
    }
    setBusy(true);
    try {
      const token = await u.getIdToken();
      const res = await fetch("/api/books/fetch-isbn", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isbn: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error ?? "Lookup failed");
        return;
      }
      setSource(data.source);
      // Merge: empty fields get filled; existing values are preserved
      onChange({
        ...value,
        title: value.title || data.title || "",
        subtitle: value.subtitle || data.subtitle || "",
        authors:
          value.authors ||
          (Array.isArray(data.authors) ? data.authors.join(", ") : ""),
        description: value.description || data.description || "",
        publisher: value.publisher || data.publisher || "",
        publication_year:
          value.publication_year ||
          (data.publication_year ? String(data.publication_year) : ""),
        page_count:
          value.page_count ||
          (data.page_count ? String(data.page_count) : ""),
        language: value.language || data.language || "en",
        isbn_10: value.isbn_10 || data.isbn_10 || (clean.length === 10 ? clean : ""),
        isbn_13: value.isbn_13 || data.isbn_13 || (clean.length === 13 ? clean : ""),
        cover_url: value.cover_url || data.cover_url || "",
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Lookup failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-sm border border-ink-500/25 bg-parchment-100/40 p-4">
      <div className="flex items-baseline justify-between">
        <label className="font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-700">
          ISBN — auto-fill from Google Books / Open Library
        </label>
        {source && (
          <span className="font-mono text-[0.6rem] uppercase tracking-[0.15em] text-forest-600">
            ✓ via {source.replace("_", " ")}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-stretch">
        <div className="relative flex-1">
          <SearchIcon
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500"
          />
          <input
            value={isbn}
            onChange={(e) => setIsbn(e.target.value)}
            placeholder="9780735211292"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void fetchIt();
              }
            }}
            className="w-full rounded-sm border border-ink-500/25 bg-parchment-50 py-2 pl-9 pr-3 text-sm placeholder:text-ink-500/70 focus:border-ink-700 focus:outline-none focus:ring-1 focus:ring-ink-700/20"
          />
        </div>
        <button
          type="button"
          onClick={() => void fetchIt()}
          disabled={busy || !isbn.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-sm border border-oxblood-700 bg-oxblood-600 px-4 py-2 text-sm font-medium text-parchment-50 transition-colors hover:bg-oxblood-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Sparkles size={13} />
          {busy ? "Looking up…" : "Auto-fill"}
        </button>
      </div>
      {err && <p className="mt-2 text-xs text-oxblood-700">{err}</p>}
      <p className="mt-2 text-[0.7rem] text-ink-500">
        Tip: empty fields will be filled in. Anything you've already typed is left alone.
      </p>
    </div>
  );
}

// ----------------------------------------------------------------------------
// AiFiller — the prominent "let the AI do this" button. Calls /api/books/ai-fill
// with the title (and pdf_url if uploaded), then merges the response into the
// form's empty fields only.
// ----------------------------------------------------------------------------

function AiFiller({
  value,
  onChange,
  bookId,
}: {
  value: BookFormValue;
  onChange: (next: BookFormValue) => void;
  bookId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [phase, setPhase] = useState<string>("");
  const [done, setDone] = useState<{
    filledKeys: string[];
    notes: string[];
  } | null>(null);

  const hasTitle = value.title.trim().length > 0;
  const hasPdf = !!value.pdf_url;
  const hasAuthor = value.authors.trim().length > 0;

  async function run() {
    setErr(null);
    setDone(null);
    if (!hasTitle) {
      setErr("Type at least the title first.");
      return;
    }
    setBusy(true);
    try {
      const u = firebaseAuth.currentUser;
      if (!u) throw new Error("Not signed in");
      const token = await u.getIdToken();

      setPhase(
        hasPdf
          ? "Reading the first chapter…"
          : "Asking the AI about this book…",
      );

      const res = await fetch("/api/books/ai-fill", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: value.title.trim(),
          author: value.authors.trim() || undefined,
          pdf_url: value.pdf_url || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "AI fill failed");

      // Merge ONLY into empty fields. Anything you've typed wins.
      const next = { ...value };
      const filled: string[] = [];

      function maybeStr(field: keyof BookFormValue, incoming?: string) {
        const cur = next[field] as unknown as string;
        if (incoming && !cur) {
          (next[field] as unknown as string) = incoming;
          filled.push(String(field));
        }
      }
      function maybeNum(field: keyof BookFormValue, incoming?: number) {
        const cur = next[field] as unknown as string;
        if (incoming !== undefined && !cur) {
          (next[field] as unknown as string) = String(incoming);
          filled.push(String(field));
        }
      }
      function maybeArr<K extends keyof BookFormValue>(
        field: K,
        incoming?: unknown[],
      ) {
        const cur = next[field] as unknown as unknown[];
        if (incoming && incoming.length > 0 && (!cur || cur.length === 0)) {
          (next[field] as unknown as unknown[]) = incoming;
          filled.push(String(field));
        }
      }

      maybeStr("title", data.title);
      maybeStr("subtitle", data.subtitle);
      if (data.authors && data.authors.length && !next.authors.trim()) {
        next.authors = data.authors.join(", ");
        filled.push("authors");
      }
      maybeStr("description", data.description);
      maybeStr("publisher", data.publisher);
      maybeNum("publication_year", data.publication_year);
      maybeNum("page_count", data.page_count);
      maybeStr("language", data.language);
      maybeStr("isbn_10", data.isbn_10);
      maybeStr("isbn_13", data.isbn_13);
      maybeStr("cover_url", data.cover_url);
      maybeStr("why_this_book", data.why_this_book);

      // Classification arrays
      maybeArr("life_domains", data.life_domains);
      maybeArr("life_stages", data.life_stages);
      maybeArr("rooms", data.rooms);
      maybeArr("spiritual_pillars", data.spiritual_pillars);
      maybeArr("spiritual_subcategories", data.spiritual_subcategories);
      if (data.reader_level && !next.reader_level) {
        next.reader_level = data.reader_level;
        filled.push("reader_level");
      } else if (
        data.reader_level &&
        next.reader_level === "intermediate" &&
        data.reader_level !== "intermediate"
      ) {
        // The empty default is "intermediate". Treat that as "unset" so the
        // AI's actual guess gets applied.
        next.reader_level = data.reader_level;
        filled.push("reader_level");
      }
      maybeArr("reading_modes", data.reading_modes);
      maybeArr("cultural_contexts", data.cultural_contexts);
      maybeArr("outcomes", data.outcomes);
      maybeArr("fields", data.fields);

      onChange(next);
      setDone({ filledKeys: filled, notes: data.meta?.notes ?? [] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "AI fill failed");
    } finally {
      setBusy(false);
      setPhase("");
    }
  }

  return (
    <section className="overflow-hidden rounded-sm border border-oxblood-600/40 bg-gradient-to-br from-oxblood-50 via-parchment-50 to-parchment-100 shadow-paper">
      <div className="flex flex-col gap-4 p-6 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[0.65rem] uppercase tracking-[0.25em] text-oxblood-700">
            ★ Curator's assistant
          </p>
          <h2 className="mt-2 font-display text-2xl tracking-tight">
            Let the AI fill everything
          </h2>
          <p className="mt-1.5 max-w-xl text-sm text-ink-700">
            Type a title (and ideally the author), optionally upload the PDF
            for grounding, and the AI will draft the description, classify the
            book across every dimension, write the "Why this book" note, and
            look up the cover via its best-guess ISBN.
          </p>
          <p className="mt-2 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-ink-500">
            {hasTitle ? "✓ Title set" : "Add the title above first"} ·{" "}
            {hasAuthor ? "✓ Author set" : "Author optional"} ·{" "}
            {hasPdf ? "✓ PDF will be read" : "No PDF (will use title only)"}
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={!hasTitle || busy}
          className="inline-flex flex-shrink-0 items-center justify-center gap-2 rounded-sm border border-oxblood-700 bg-oxblood-600 px-6 py-3 font-medium text-parchment-50 shadow-paper transition-colors hover:bg-oxblood-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Wand2 size={16} />
          )}
          {busy ? phase || "Working…" : "AI Fill"}
        </button>
      </div>

      {(err || done) && (
        <div className="border-t ml-hairline px-6 py-3">
          {err ? (
            <p className="text-sm text-oxblood-700">{err}</p>
          ) : done ? (
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-sm text-forest-600">
                <CheckCircle2 size={14} />
                Filled {done.filledKeys.length} field
                {done.filledKeys.length === 1 ? "" : "s"} — review below and
                save when ready.
              </p>
              {done.notes.length > 0 && (
                <ul className="ml-5 list-disc font-mono text-[0.65rem] text-ink-500">
                  {done.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
