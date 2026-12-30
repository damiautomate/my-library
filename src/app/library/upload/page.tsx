"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  ImagePlus,
  Loader2,
  Share2,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { clearPublishedBooksCache, newBookId } from "@/lib/books";
import { MAX_BYTES, uploadFile } from "@/lib/cloudinary";
import {
  LIFE_DOMAINS,
  LIFE_STAGES,
  READER_LEVELS,
  ROOM_KEYS,
  ROOMS,
  SPIRITUAL_PILLARS,
  type CulturalContext,
  type LifeDomain,
  type LifeStage,
  type ReaderLevel,
  type ReadingMode,
  type Room,
  type SpiritualPillar,
  type SpiritualSubcategory,
} from "@/lib/taxonomy";

interface DirectoryMember {
  uid: string;
  display_name: string;
  role: "admin" | "member";
}

interface OutlineItem {
  title: string;
  page: number;
  level: number;
}

interface AiClassificationState {
  subtitle?: string;
  why_this_book?: string;
  publisher?: string;
  publication_year?: number;
  isbn_10?: string;
  isbn_13?: string;
  language?: string;
  rooms: Room[];
  life_domains: LifeDomain[];
  life_stages: LifeStage[];
  spiritual_pillars: SpiritualPillar[];
  spiritual_subcategories: SpiritualSubcategory[];
  reader_level?: ReaderLevel;
  reading_modes: ReadingMode[];
  cultural_contexts: CulturalContext[];
  outcomes: string[];
  fields: string[];
  isbnCoverUrl?: string;
}

const EMPTY_AI: AiClassificationState = {
  rooms: [],
  life_domains: [],
  life_stages: [],
  spiritual_pillars: [],
  spiritual_subcategories: [],
  reading_modes: [],
  cultural_contexts: [],
  outcomes: [],
  fields: [],
};

export default function MemberUploadPage() {
  return (
    <AuthGuard>
      <Header />
      <MemberUploadWorkspace />
    </AuthGuard>
  );
}

function parseFilenameHint(fileName: string): { title: string; author: string } {
  const cleaned = fileName
    .replace(/^_?oceanofpdf\.com[_-]?/i, "")
    .replace(/\.(pdf|epub)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const dashParts = cleaned.split(/\s+[-–—]\s+/);
  if (dashParts.length >= 2) {
    return {
      title: dashParts[0].trim(),
      author: dashParts.slice(1).join(", ").trim(),
    };
  }
  const byParts = cleaned.split(/\s+by\s+/i);
  if (byParts.length >= 2) {
    return {
      title: byParts[0].trim(),
      author: byParts.slice(1).join(", ").trim(),
    };
  }
  return { title: cleaned, author: "" };
}

function MemberUploadWorkspace() {
  const { firebaseUser, canAddBooks, isAdmin } = useAuth();
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [authorsText, setAuthorsText] = useState("");
  const [room, setRoom] = useState<Room>("workshop");
  const [description, setDescription] = useState("");
  const [bookFile, setBookFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string>("");
  const [autoCoverBlob, setAutoCoverBlob] = useState<Blob | null>(null);

  // Extracted PDF intelligence
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [extractedPages, setExtractedPages] = useState(0);
  const [extractedOutline, setExtractedOutline] = useState<OutlineItem[]>([]);
  const [extractedSampleText, setExtractedSampleText] = useState("");
  const [extractSummary, setExtractSummary] = useState<string | null>(null);

  // AI Auto-Fill & Full Categorization
  const [aiRunning, setAiRunning] = useState(false);
  const [aiFilled, setAiFilled] = useState(false);
  const [aiNotes, setAiNotes] = useState<string | null>(null);
  const [aiData, setAiData] = useState<AiClassificationState>(EMPTY_AI);

  // Sharing
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [sharedWith, setSharedWith] = useState<Set<string>>(() => new Set());

  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const previewBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewBlobUrlRef.current) URL.revokeObjectURL(previewBlobUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!firebaseUser || (!canAddBooks && !isAdmin)) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await firebaseUser.getIdToken();
        const res = await fetch("/api/members/directory", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { members?: DirectoryMember[] };
          if (!cancelled) setMembers(data.members ?? []);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, canAddBooks, isAdmin]);

  if (!canAddBooks && !isAdmin) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-parchment-100 text-ink-500">
          <Upload size={22} />
        </div>
        <h1 className="font-display text-2xl font-medium text-ink-900">
          Uploading books isn&apos;t enabled yet
        </h1>
        <p className="text-sm text-ink-600">
          Ask the librarian to enable <strong>Upload Books</strong> on your account so you can add your own PDFs or EPUBs and share them back.
        </p>
        <Link
          href="/library"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-oxblood-700 hover:underline"
        >
          <ArrowLeft size={14} /> Back to Library
        </Link>
      </main>
    );
  }

  function setLocalPreviewFromBlob(blob: Blob) {
    if (previewBlobUrlRef.current) URL.revokeObjectURL(previewBlobUrlRef.current);
    const url = URL.createObjectURL(blob);
    previewBlobUrlRef.current = url;
    setCoverPreviewUrl(url);
  }

  async function runAiCategorize(opts?: {
    titleOverride?: string;
    authorOverride?: string;
    sampleTextOverride?: string;
  }) {
    if (!firebaseUser || aiRunning) return;
    const targetTitle = (opts?.titleOverride ?? title).trim();
    const targetAuthor = (opts?.authorOverride ?? authorsText).trim();
    const targetText = (opts?.sampleTextOverride ?? extractedSampleText).trim();
    if (!targetTitle) {
      setError("Enter a book title or pick a PDF first so AI can classify it.");
      return;
    }

    setError(null);
    setAiRunning(true);
    setAiNotes(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/books/ai-fill", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: targetTitle,
          author: targetAuthor || undefined,
          sample_text: targetText || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `AI Fill failed (${res.status})`);
      }

      if (data.title) setTitle(String(data.title));
      if (Array.isArray(data.authors) && data.authors.length > 0) {
        setAuthorsText(data.authors.join(", "));
      }
      if (data.description) setDescription(String(data.description));
      if (Array.isArray(data.rooms) && data.rooms.length > 0) {
        setRoom(data.rooms[0] as Room);
      }
      if (data.page_count && extractedPages === 0) {
        setExtractedPages(Number(data.page_count) || 0);
      }

      const nextAi: AiClassificationState = {
        subtitle: data.subtitle || undefined,
        why_this_book: data.why_this_book || undefined,
        publisher: data.publisher || undefined,
        publication_year: data.publication_year || undefined,
        isbn_10: data.isbn_10 || undefined,
        isbn_13: data.isbn_13 || undefined,
        language: data.language || "en",
        rooms: Array.isArray(data.rooms) ? (data.rooms as Room[]) : [],
        life_domains: Array.isArray(data.life_domains) ? (data.life_domains as LifeDomain[]) : [],
        life_stages: Array.isArray(data.life_stages) ? (data.life_stages as LifeStage[]) : [],
        spiritual_pillars: Array.isArray(data.spiritual_pillars)
          ? (data.spiritual_pillars as SpiritualPillar[])
          : [],
        spiritual_subcategories: Array.isArray(data.spiritual_subcategories)
          ? (data.spiritual_subcategories as SpiritualSubcategory[])
          : [],
        reader_level: data.reader_level || undefined,
        reading_modes: Array.isArray(data.reading_modes) ? (data.reading_modes as ReadingMode[]) : [],
        cultural_contexts: Array.isArray(data.cultural_contexts)
          ? (data.cultural_contexts as CulturalContext[])
          : [],
        outcomes: Array.isArray(data.outcomes) ? (data.outcomes as string[]) : [],
        fields: Array.isArray(data.fields) ? (data.fields as string[]) : [],
        isbnCoverUrl: data.cover_url || undefined,
      };
      setAiData(nextAi);
      setAiFilled(true);

      // If no custom cover and no rendered PDF page-1 cover yet, use ISBN cover preview
      if (!coverFile && !autoCoverBlob && data.cover_url) {
        setCoverPreviewUrl(String(data.cover_url));
      }

      const summaryParts: string[] = [];
      if (nextAi.rooms.length) {
        summaryParts.push(`${nextAi.rooms.length} room${nextAi.rooms.length > 1 ? "s" : ""}`);
      }
      if (nextAi.life_domains.length) {
        summaryParts.push(`${nextAi.life_domains.length} life domain${nextAi.life_domains.length > 1 ? "s" : ""}`);
      }
      if (nextAi.spiritual_pillars.length) {
        summaryParts.push(`Spiritual Pillar matched`);
      }
      if (data.meta?.used_pdf) {
        summaryParts.push("grounded in PDF text");
      }
      setAiNotes(
        summaryParts.length > 0
          ? `AI extracted & categorized: ${summaryParts.join(" · ")}`
          : "AI metadata & categorization ready!",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI Auto-Fill failed");
    } finally {
      setAiRunning(false);
    }
  }

  async function extractPdfInBrowser(file: File): Promise<{
    pageCount: number;
    sampleText: string;
    outline: OutlineItem[];
    coverBlob: Blob | null;
  }> {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const ab = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(ab) }).promise;

    const pageCount = doc.numPages;

    // 1. Render Page 1 as a crisp JPEG cover preview (560px wide)
    let coverBlob: Blob | null = null;
    try {
      const p1 = await doc.getPage(1);
      const baseVp = p1.getViewport({ scale: 1 });
      const scale = Math.max(0.8, Math.min(2.2, 560 / Math.max(1, baseVp.width)));
      const vp = p1.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        await p1.render({ canvasContext: ctx, viewport: vp }).promise;
        coverBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), "image/jpeg", 0.86),
        );
      }
    } catch {}

    // 2. Extract first ~18 pages text for grounded AI classification
    const textChunks: string[] = [];
    let totalChars = 0;
    const limit = Math.min(pageCount, 18);
    for (let i = 1; i <= limit && totalChars < 28000; i++) {
      try {
        const pg = await doc.getPage(i);
        const content = await pg.getTextContent();
        const t = content.items
          .map((it) => ("str" in it && typeof it.str === "string" ? it.str : ""))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        if (t) {
          textChunks.push(`--- Page ${i} ---\n${t}`);
          totalChars += t.length;
        }
      } catch {}
    }

    // 3. Extract embedded PDF outline / TOC
    const outline: OutlineItem[] = [];
    try {
      const rawOutline = await doc.getOutline();
      if (Array.isArray(rawOutline) && rawOutline.length > 0) {
        const walk = async (
          items: Array<{ title?: string; dest?: string | unknown[] | null; items?: unknown[] }>,
          level: number,
        ) => {
          for (const item of items) {
            if (outline.length >= 200) return;
            let pageNum = 1;
            try {
              const dest =
                typeof item.dest === "string"
                  ? await doc.getDestination(item.dest)
                  : Array.isArray(item.dest)
                    ? item.dest
                    : null;
              if (dest && dest[0]) {
                const idx = await doc.getPageIndex(dest[0] as never);
                if (typeof idx === "number" && Number.isFinite(idx)) pageNum = idx + 1;
              }
            } catch {}
            const label = String(item.title || "").trim();
            if (label) outline.push({ title: label.slice(0, 180), page: Math.max(1, pageNum), level });
            if (Array.isArray(item.items) && item.items.length > 0) {
              await walk(
                item.items as Array<{ title?: string; dest?: string | unknown[] | null; items?: unknown[] }>,
                Math.min(4, level + 1),
              );
            }
          }
        };
        await walk(rawOutline as never, 1);
      }
    } catch {}

    try {
      await doc.destroy();
    } catch {}

    return {
      pageCount,
      sampleText: textChunks.join("\n\n").slice(0, 30000),
      outline,
      coverBlob,
    };
  }

  async function handleBookFilePick(file: File | null) {
    setBookFile(file);
    setError(null);
    setAiFilled(false);
    setAiNotes(null);
    setAiData(EMPTY_AI);
    setExtractedPages(0);
    setExtractedOutline([]);
    setExtractedSampleText("");
    setExtractSummary(null);
    setAutoCoverBlob(null);
    if (!coverFile) setCoverPreviewUrl("");

    if (!file) return;

    const hint = parseFilenameHint(file.name);
    const nextTitle = hint.title || title;
    const nextAuthor = hint.author || authorsText;
    setTitle(nextTitle);
    setAuthorsText(nextAuthor);

    const isPdf =
      file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";

    let sampleTextForAi = "";
    if (isPdf) {
      setExtractingPdf(true);
      try {
        const res = await extractPdfInBrowser(file);
        setExtractedPages(res.pageCount);
        setExtractedOutline(res.outline);
        setExtractedSampleText(res.sampleText);
        sampleTextForAi = res.sampleText;
        if (res.coverBlob && !coverFile) {
          setAutoCoverBlob(res.coverBlob);
          setLocalPreviewFromBlob(res.coverBlob);
        }
        const parts = [`${res.pageCount} pages`];
        if (res.outline.length > 0) parts.push(`${res.outline.length} TOC chapters`);
        if (res.coverBlob) parts.push("Page-1 cover captured");
        setExtractSummary(`Extracted from PDF: ${parts.join(" · ")}`);
      } catch {
        setExtractSummary("PDF selected — server will extract full pages & outline on upload.");
      } finally {
        setExtractingPdf(false);
      }
    }

    // Automatically run AI Auto-Fill & Full Categorization right after picking the book!
    if (nextTitle) {
      void runAiCategorize({
        titleOverride: nextTitle,
        authorOverride: nextAuthor,
        sampleTextOverride: sampleTextForAi,
      });
    }
  }

  async function signedUploadToCloudinary(
    token: string,
    file: File | Blob,
    filename: string,
    folder: string,
    publicId: string,
    resourceType: "raw" | "image",
  ): Promise<{ secure_url: string; public_id: string }> {
    const signRes = await fetch("/api/upload/sign", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        folder,
        public_id: publicId,
        resource_type: resourceType,
      }),
    });
    const sign = await signRes.json();
    if (!signRes.ok) {
      throw new Error(sign.error || `Upload sign failed (${signRes.status})`);
    }

    const form = new FormData();
    form.append("file", file, filename);
    form.append("api_key", String(sign.api_key));
    form.append("timestamp", String(sign.timestamp));
    form.append("signature", String(sign.signature));
    form.append("folder", String(sign.folder));
    if (sign.public_id) form.append("public_id", String(sign.public_id));

    const upRes = await fetch(String(sign.upload_url), {
      method: "POST",
      body: form,
    });
    const upData = await upRes.json().catch(() => ({}));
    if (!upRes.ok || !upData.secure_url) {
      throw new Error(
        upData?.error?.message || `File upload failed (HTTP ${upRes.status})`,
      );
    }
    return {
      secure_url: String(upData.secure_url),
      public_id: String(upData.public_id || ""),
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || busy) return;
    setError(null);

    if (!title.trim()) {
      setError("Please enter the book title.");
      return;
    }
    if (!bookFile) {
      setError("Please choose a PDF or EPUB file to upload.");
      return;
    }
    const lowerName = bookFile.name.toLowerCase();
    const isPdf = lowerName.endsWith(".pdf") || bookFile.type === "application/pdf";
    const isEpub = lowerName.endsWith(".epub") || bookFile.type.includes("epub");
    if (!isPdf && !isEpub) {
      setError("Only PDF or EPUB files are supported.");
      return;
    }
    const maxBytes = isPdf ? MAX_BYTES.pdf : MAX_BYTES.epub;
    if (bookFile.size > maxBytes) {
      setError(
        `File is too large. Max for ${isPdf ? "PDF" : "EPUB"} is ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      );
      return;
    }
    if (coverFile && coverFile.size > MAX_BYTES.cover) {
      setError(
        `Cover image is too large. Max size is ${Math.round(MAX_BYTES.cover / (1024 * 1024))} MB.`,
      );
      return;
    }

    setBusy(true);
    try {
      const token = await firebaseUser.getIdToken();
      const bookId = newBookId();
      const baseFolder = isAdmin
        ? `my-library/books/${bookId}`
        : `my-library/member-books/${firebaseUser.uid}/${bookId}`;

      const kind = isPdf ? "pdf" : "epub";
      setStage(`Uploading ${kind.toUpperCase()}… 0%`);
      const uploadedFile = await uploadFile({
        file: bookFile,
        kind,
        bookId,
        folderOverride: `${baseFolder}/${kind}`,
        onProgress: (pct) => {
          setStage(`Uploading ${kind.toUpperCase()}… ${pct}%`);
        },
      });

      // Cover priority: custom user cover > auto-rendered Page-1 PDF cover > ISBN cover from AI Fill
      let finalCoverUrl = aiData.isbnCoverUrl || "";
      let finalCoverPublicId = "";
      if (coverFile) {
        setStage("Uploading cover image…");
        const up = await signedUploadToCloudinary(
          token,
          coverFile,
          coverFile.name,
          `${baseFolder}/cover`,
          `${bookId}-cover-${Date.now()}`,
          "image",
        );
        finalCoverUrl = up.secure_url;
        finalCoverPublicId = up.public_id;
      } else if (autoCoverBlob) {
        setStage("Uploading auto-extracted PDF cover…");
        const up = await signedUploadToCloudinary(
          token,
          autoCoverBlob,
          `${bookId}-cover.jpg`,
          `${baseFolder}/cover`,
          `${bookId}-cover-${Date.now()}`,
          "image",
        );
        finalCoverUrl = up.secure_url;
        finalCoverPublicId = up.public_id;
      }

      setStage(
        aiFilled
          ? "Saving book & full AI categorization…"
          : "Running AI extraction & categorization…",
      );
      const authors = authorsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const finalRooms: Room[] = Array.from(
        new Set<Room>([room, ...aiData.rooms]),
      );

      const res = await fetch("/api/books/member-upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookId,
          title: title.trim(),
          subtitle: aiData.subtitle,
          authors,
          room,
          rooms: finalRooms,
          description: description.trim() || undefined,
          why_this_book: aiData.why_this_book,
          publisher: aiData.publisher,
          publication_year: aiData.publication_year,
          isbn_10: aiData.isbn_10,
          isbn_13: aiData.isbn_13,
          language: aiData.language || "en",
          life_domains: aiData.life_domains,
          life_stages: aiData.life_stages,
          spiritual_pillars: aiData.spiritual_pillars,
          spiritual_subcategories: aiData.spiritual_subcategories,
          reader_level: aiData.reader_level,
          reading_modes: aiData.reading_modes,
          cultural_contexts: aiData.cultural_contexts,
          outcomes: aiData.outcomes,
          fields: aiData.fields,
          pageCount: extractedPages,
          outline: extractedOutline,
          sampleText: extractedSampleText || undefined,
          alreadyAiFilled: aiFilled,
          autoAiEnrich: true,
          ...(isPdf
            ? { pdfUrl: uploadedFile.secure_url, pdfPublicId: uploadedFile.public_id }
            : { epubUrl: uploadedFile.secure_url, epubPublicId: uploadedFile.public_id }),
          ...(finalCoverUrl
            ? { coverUrl: finalCoverUrl, coverPublicId: finalCoverPublicId || undefined }
            : {}),
          sharedWith: Array.from(sharedWith),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not save book");
      }

      clearPublishedBooksCache();
      router.push(`/book/${data.bookId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      setStage("");
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 pb-24 pt-7 sm:px-6 sm:pt-10">
      <div className="mb-6">
        <Link
          href="/library"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-500 hover:text-ink-800"
        >
          <ArrowLeft size={13} /> Back to Library
        </Link>
        <h1 className="mt-2 font-display text-3xl font-medium tracking-tight text-ink-900">
          Upload Your Book
        </h1>
        <p className="mt-1 text-sm text-ink-600">
          Drop a PDF or EPUB — AI automatically extracts the cover, chapters, page count, summary, rooms, life domains &amp; spiritual pillars. Stays private to you unless you share it.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="ml-card space-y-5 p-6">
        {/* Book file picker */}
        <div>
          <label className="block text-xs font-semibold text-ink-800">
            Book File (PDF up to 200 MB · EPUB up to 100 MB) *
          </label>
          <label className="mt-1.5 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-ink-400/45 bg-parchment-50 px-4 py-4 transition-colors hover:border-oxblood-600/50 hover:bg-parchment-100/70">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-oxblood-50 text-oxblood-600">
                <FileText size={17} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink-900">
                  {bookFile ? bookFile.name : "Choose a PDF or EPUB file"}
                </p>
                <p className="text-xs text-ink-500">
                  {bookFile
                    ? `${(bookFile.size / (1024 * 1024)).toFixed(2)} MB`
                    : "AI extracts cover, chapters, rooms & categorization automatically"}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-lg border ml-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink-700">
              Browse
            </span>
            <input
              type="file"
              accept=".pdf,.epub,application/pdf,application/epub+zip"
              className="hidden"
              onChange={(e) => void handleBookFilePick(e.target.files?.[0] ?? null)}
            />
          </label>
          {(extractingPdf || extractSummary) && (
            <div className="mt-2 flex items-center gap-2 text-xs text-ink-600">
              {extractingPdf ? (
                <>
                  <Loader2 size={13} className="animate-spin text-oxblood-600" />
                  <span>Reading PDF cover, pages &amp; table of contents…</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={13} className="text-forest-700" />
                  <span>{extractSummary}</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* AI Auto-Fill & Extraction Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-oxblood-600/25 bg-oxblood-50/60 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-oxblood-800">
              <Sparkles size={13} className="text-oxblood-600" />
              AI Smart Extraction &amp; Categorization
            </p>
            <p className="mt-0.5 text-[11px] text-ink-600">
              {aiRunning
                ? "Analyzing book pages, rooms, life domains & spiritual pillars…"
                : aiNotes
                  ? aiNotes
                  : "Automatically fills title, authors, summary, rooms, domains & reading guide."}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={aiRunning || extractingPdf || !title.trim()}
            onClick={() => void runAiCategorize()}
          >
            {aiRunning ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                Analyzing…
              </>
            ) : (
              <>
                <Wand2 size={13} />
                {aiFilled ? "Re-run AI Fill" : "AI Auto-Fill"}
              </>
            )}
          </Button>
        </div>

        {/* Live Cover + Title/Author preview row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {coverPreviewUrl && (
            <div className="mx-auto w-24 shrink-0 sm:mx-0">
              <div className="aspect-[2/3] overflow-hidden rounded-lg border ml-hairline bg-parchment-200 shadow-paper">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={coverPreviewUrl}
                  alt="Extracted book cover"
                  className="h-full w-full object-cover"
                />
              </div>
              <p className="mt-1 text-center text-[10px] text-ink-500">
                {coverFile ? "Custom cover" : autoCoverBlob ? "Auto PDF cover" : "ISBN cover"}
              </p>
            </div>
          )}

          <div className="flex-1 space-y-4">
            <Input
              label="Book Title *"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Do More Better"
              required
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Author(s)"
                value={authorsText}
                onChange={(e) => setAuthorsText(e.target.value)}
                placeholder="e.g. Tim Challies"
              />
              <div>
                <label className="block text-xs font-medium text-ink-700">
                  Primary Room
                </label>
                <select
                  value={room}
                  onChange={(e) => setRoom(e.target.value as Room)}
                  className="ml-input mt-1"
                >
                  {ROOM_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {ROOMS[k].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* AI Categorization Chips Preview (shown once AI Auto-Fill completes!) */}
        {aiFilled && (
          <div className="space-y-2.5 rounded-xl border border-forest-600/25 bg-forest-50/60 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-forest-800">
                ✨ AI Categorized Automatically
              </span>
              <span className="text-[11px] text-ink-500">
                {[
                  aiData.publisher,
                  aiData.publication_year,
                  extractedPages > 0 ? `${extractedPages} pp.` : null,
                  aiData.reader_level ? READER_LEVELS[aiData.reader_level] : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            {aiData.subtitle && (
              <p className="italic text-ink-700">{aiData.subtitle}</p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {aiData.rooms.map((r) => (
                <span key={r} className="ml-chip ml-chip--accent">
                  {ROOMS[r]?.label ?? r}
                </span>
              ))}
              {aiData.spiritual_pillars.map((p) => (
                <span key={p} className="ml-chip ml-chip--gold">
                  {SPIRITUAL_PILLARS[p]?.label ?? p}
                </span>
              ))}
              {aiData.life_domains.slice(0, 4).map((d) => (
                <span key={d} className="ml-chip">
                  {LIFE_DOMAINS[d] ?? d}
                </span>
              ))}
              {aiData.life_stages.slice(0, 2).map((s) => (
                <span key={s} className="ml-chip">
                  {LIFE_STAGES[s] ?? s}
                </span>
              ))}
            </div>
            {aiData.why_this_book && (
              <p className="text-[11.5px] leading-relaxed text-ink-700">
                <strong>Why read it:</strong> {aiData.why_this_book}
              </p>
            )}
          </div>
        )}

        {/* Optional cover override */}
        <div>
          <label className="block text-xs font-medium text-ink-700">
            Cover Image {autoCoverBlob || aiData.isbnCoverUrl ? "(auto-detected — override optional)" : "(optional)"}
          </label>
          <label className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl border ml-hairline bg-parchment-50 px-3.5 py-2.5 text-xs text-ink-700 hover:bg-parchment-100">
            <ImagePlus size={14} className="text-ink-500" />
            <span className="truncate">
              {coverFile
                ? coverFile.name
                : autoCoverBlob
                  ? "Replace auto-extracted Page-1 cover (optional)"
                  : "Upload a custom cover image (JPG/PNG/WebP)"}
            </span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setCoverFile(f);
                if (f) setLocalPreviewFromBlob(f);
              }}
            />
          </label>
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-medium text-ink-700">
            Description (auto-filled by AI or write your own)
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="AI will summarize what this book is about…"
            className="ml-input mt-1"
          />
        </div>

        {/* Optional immediate sharing */}
        {members.length > 0 && (
          <div className="space-y-2 rounded-xl border ml-hairline bg-parchment-50 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink-800">
              <Share2 size={13} className="text-oxblood-600" />
              Share this book with someone right away (optional)
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {members.map((m) => {
                const active = sharedWith.has(m.uid);
                return (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() =>
                      setSharedWith((prev) => {
                        const next = new Set(prev);
                        if (next.has(m.uid)) next.delete(m.uid);
                        else next.add(m.uid);
                        return next;
                      })
                    }
                    className={
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors " +
                      (active
                        ? "border-oxblood-600 bg-oxblood-600 text-white"
                        : "ml-hairline bg-surface text-ink-700 hover:bg-parchment-100")
                    }
                  >
                    {active && <Check size={12} />}
                    {m.display_name}
                    {m.role === "admin" && (
                      <span className="opacity-75 text-[10px]">(Librarian)</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <Link href="/library">
            <Button type="button" variant="ghost" disabled={busy}>
              Cancel
            </Button>
          </Link>
          <Button type="submit" variant="primary" disabled={busy || extractingPdf}>
            {busy ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                {stage || "Uploading…"}
              </>
            ) : (
              <>
                <BookOpen size={14} />
                Upload to My Library
              </>
            )}
          </Button>
        </div>
      </form>
    </main>
  );
}
