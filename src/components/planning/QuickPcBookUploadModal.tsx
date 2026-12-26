"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Check,
  Copy,
  FileUp,
  FolderOpen,
  Loader2,
  Sparkles,
} from "lucide-react";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { auth as firebaseAuth } from "@/lib/firebase/client";
import { uploadFile } from "@/lib/cloudinary";
import { createBookWithId, newBookId } from "@/lib/books";
import {
  EMPTY_BOOK_FORM,
  toBookDoc,
  type BookFormValue,
} from "@/components/admin/BookForm";
import {
  fullWindowsPcPath,
  type PcSpiritualBook,
} from "@/lib/spiritual-pc-catalog";
import {
  ROOMS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_SUBCATEGORIES,
} from "@/lib/taxonomy";

interface QuickPcBookUploadModalProps {
  pcBook: PcSpiritualBook | null;
  onClose: () => void;
  onUploaded: (createdBookId: string) => void;
}

export function QuickPcBookUploadModal({
  pcBook,
  onClose,
  onUploaded,
}: QuickPcBookUploadModalProps) {
  const { firebaseUser, isAdmin } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [copied, setCopied] = useState(false);
  const [useAiFill, setUseAiFill] = useState(true);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string>("");
  const [pct, setPct] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [doneBookId, setDoneBookId] = useState<string | null>(null);

  if (!pcBook) return null;

  const winPath = fullWindowsPcPath(pcBook.pcRelPath);
  const pillarMeta = SPIRITUAL_PILLARS[pcBook.pillar];
  const subMeta = SPIRITUAL_SUBCATEGORIES[pcBook.subcategory];

  function resetAndClose() {
    if (busy) return;
    setCopied(false);
    setError(null);
    setPhase("");
    setPct(0);
    setDoneBookId(null);
    onClose();
  }

  async function handleCopyPath() {
    try {
      await navigator.clipboard.writeText(winPath);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  }

  async function handlePickAndUpload(file: File | undefined) {
    if (!file || !pcBook || !firebaseUser) return;
    setError(null);
    setBusy(true);
    setPct(0);

    try {
      const bookId = newBookId();
      const isEpub = /\.epub$/i.test(file.name);
      const kind = isEpub ? "epub" : "pdf";

      // 1. Upload PDF / EPUB directly to Cloudinary
      setPhase(`Uploading ${kind.toUpperCase()}…`);
      const uploaded = await uploadFile({
        file,
        kind,
        bookId,
        onProgress: (p) => setPct(p),
      });

      const pdfUrl = kind === "pdf" ? uploaded.secure_url : "";
      const pdfPublicId = kind === "pdf" ? uploaded.public_id : "";
      const epubUrl = kind === "epub" ? uploaded.secure_url : "";
      const epubPublicId = kind === "epub" ? uploaded.public_id : "";

      // 2. Render first-page cover if PDF
      let coverUrl = "";
      if (pdfUrl) {
        setPhase("Rendering book cover…");
        try {
          const { uploadCoverFromPdfUrl } = await import("@/lib/pdf-cover");
          coverUrl = await uploadCoverFromPdfUrl(bookId, pdfUrl);
        } catch {
          // Non-fatal; fallback generated cover will display
        }
      }

      // 3. Optional AI Fill enrichment (never blocks publishing if skipped/unavailable)
      let aiData: Record<string, unknown> = {};
      if (useAiFill && firebaseAuth.currentUser) {
        setPhase("Enriching summary & metadata…");
        try {
          const token = await firebaseAuth.currentUser.getIdToken();
          const res = await fetch("/api/books/ai-fill", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              title: pcBook.title,
              author: pcBook.authors.join(", ") || undefined,
              pdf_url: pdfUrl || undefined,
              folder_hint: pcBook.folderLabel,
            }),
          });
          if (res.ok) {
            aiData = (await res.json()) as Record<string, unknown>;
          }
        } catch {
          // Graceful fallback to pre-classified metadata
        }
      }

      // 4. Save & publish directly into the pre-mapped Pillar & Room
      setPhase("Publishing to your library…");
      const aiRooms = Array.isArray(aiData.rooms) ? (aiData.rooms as string[]) : [];
      const mergedRooms = Array.from(
        new Set([pcBook.suggestedRoom, ...aiRooms]),
      ) as BookFormValue["rooms"];

      const formValue: BookFormValue = {
        ...EMPTY_BOOK_FORM,
        title: (aiData.title as string) || pcBook.title,
        subtitle: (aiData.subtitle as string) || "",
        authors:
          (Array.isArray(aiData.authors) && aiData.authors.length > 0
            ? (aiData.authors as string[]).join(", ")
            : pcBook.authors.join(", ")) || "Unknown Author",
        description: (aiData.description as string) || "",
        publisher: (aiData.publisher as string) || "",
        publication_year: aiData.publication_year
          ? String(aiData.publication_year)
          : "",
        page_count: aiData.page_count ? String(aiData.page_count) : "",
        language: (aiData.language as string) || "en",
        isbn_10: (aiData.isbn_10 as string) || "",
        isbn_13: (aiData.isbn_13 as string) || "",
        cover_url: coverUrl || (aiData.cover_url as string) || "",
        why_this_book: (aiData.why_this_book as string) || "",
        life_domains:
          Array.isArray(aiData.life_domains) && aiData.life_domains.length > 0
            ? (aiData.life_domains as BookFormValue["life_domains"])
            : ["spiritual_development"],
        life_stages:
          Array.isArray(aiData.life_stages) && aiData.life_stages.length > 0
            ? (aiData.life_stages as BookFormValue["life_stages"])
            : ["foundation", "establishment"],
        rooms: mergedRooms,
        spiritual_pillars: [pcBook.pillar],
        spiritual_subcategories: [pcBook.subcategory],
        reader_level:
          (aiData.reader_level as BookFormValue["reader_level"]) ||
          "intermediate",
        reading_modes:
          Array.isArray(aiData.reading_modes) && aiData.reading_modes.length > 0
            ? (aiData.reading_modes as BookFormValue["reading_modes"])
            : ["deep_study"],
        cultural_contexts:
          Array.isArray(aiData.cultural_contexts) &&
          aiData.cultural_contexts.length > 0
            ? (Array.from(
                new Set(["christian", ...(aiData.cultural_contexts as string[])]),
              ) as BookFormValue["cultural_contexts"])
            : ["christian"],
        outcomes: Array.isArray(aiData.outcomes)
          ? (aiData.outcomes as string[])
          : [],
        fields: Array.isArray(aiData.fields)
          ? (aiData.fields as string[])
          : ["theology"],
        pdf_url: pdfUrl,
        pdf_public_id: pdfPublicId,
        epub_url: epubUrl,
        epub_public_id: epubPublicId,
        status: "published",
      };

      await createBookWithId(
        bookId,
        { ...toBookDoc(formValue), status: "published" },
        firebaseUser.uid,
      );

      setDoneBookId(bookId);
      onUploaded(bookId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      setPhase("");
    }
  }

  return (
    <StudioDialog
      open={Boolean(pcBook)}
      onClose={resetAndClose}
      title="Bring Book from Your PC to Library"
      subtitle="Pre-classified and published in seconds so you can read on Web & Phone"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {/* Book Summary */}
        <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold text-amber-700 dark:text-amber-300">
              P{pillarMeta.order} · {pillarMeta.shortLabel}
            </span>
            <span className="ml-chip">
              {subMeta.code} · {subMeta.shortLabel}
            </span>
            <span className="ml-chip">
              {ROOMS[pcBook.suggestedRoom].label.replace(/^The /, "")}
            </span>
          </div>
          <h3 className="font-sans text-base font-bold text-ink-900">
            {pcBook.title}
          </h3>
          {pcBook.authors.length > 0 && (
            <p className="text-xs text-ink-500">{pcBook.authors.join(", ")}</p>
          )}
        </div>

        {/* Exact PC File Path + 1-Click Copy */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-700">
              <FolderOpen size={13} className="text-amber-500" />
              Location on Your PC
            </span>
            <button
              type="button"
              onClick={() => void handleCopyPath()}
              className="inline-flex items-center gap-1 rounded-lg border ml-hairline bg-surface px-2.5 py-1 text-[11px] font-semibold text-oxblood-700 hover:bg-parchment-100"
            >
              {copied ? (
                <>
                  <Check size={12} className="text-forest-600" />
                  Copied! Paste (Ctrl+V) in file picker
                </>
              ) : (
                <>
                  <Copy size={12} />
                  1. Copy Exact File Path
                </>
              )}
            </button>
          </div>
          <div className="overflow-x-auto rounded-lg border ml-hairline bg-parchment-100/70 px-3 py-2 font-mono text-[11px] text-ink-700">
            {winPath}
          </div>
        </div>

        {doneBookId ? (
          <div className="rounded-xl border border-forest-600/30 bg-forest-50 p-4 space-y-3">
            <p className="flex items-center gap-2 text-sm font-bold text-forest-700">
              <Check size={16} />
              Published to your cloud library!
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/book/${doneBookId}/read`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-oxblood-600 px-4 py-2 text-xs font-semibold text-white hover:bg-oxblood-700"
              >
                <BookOpen size={14} />
                Read Now
              </Link>
              <Link
                href={`/book/${doneBookId}`}
                className="inline-flex items-center gap-1.5 rounded-xl border ml-hairline bg-surface px-3.5 py-2 text-xs font-semibold text-ink-800 hover:bg-parchment-100"
              >
                View Book Page
              </Link>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={resetAndClose}
              >
                Done
              </Button>
            </div>
          </div>
        ) : !isAdmin ? (
          <p className="rounded-xl bg-parchment-100 p-3 text-xs text-ink-600">
            Sign in with your Librarian/Admin account to upload this file from
            your PC.
          </p>
        ) : (
          <div className="space-y-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-600">
              <input
                type="checkbox"
                checked={useAiFill}
                disabled={busy}
                onChange={(e) => setUseAiFill(e.target.checked)}
                className="accent-oxblood-600"
              />
              <Sparkles size={12} className="text-amber-500" />
              Auto-generate description &amp; curator note with AI (~10s)
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.epub,application/pdf,application/epub+zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handlePickAndUpload(f);
                e.target.value = "";
              }}
            />

            {busy ? (
              <div className="rounded-xl border ml-hairline bg-parchment-50 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-ink-800">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin text-oxblood-600" />
                    {phase}
                  </span>
                  {pct > 0 && pct < 100 && <span>{pct}%</span>}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-parchment-200">
                  <div
                    className="h-full rounded-full bg-oxblood-600 transition-all"
                    style={{ width: `${Math.max(12, pct)}%` }}
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await handleCopyPath();
                  fileInputRef.current?.click();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-oxblood-600 px-4 py-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-oxblood-700"
              >
                <FileUp size={15} />
                2. Copy Path &amp; Choose File to Publish
              </button>
            )}

            {error && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </StudioDialog>
  );
}
