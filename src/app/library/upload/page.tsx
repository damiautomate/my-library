"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Check,
  FileText,
  ImagePlus,
  Loader2,
  Share2,
  Upload,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { clearPublishedBooksCache, newBookId } from "@/lib/books";
import { ROOM_KEYS, ROOMS, type Room } from "@/lib/taxonomy";

interface DirectoryMember {
  uid: string;
  display_name: string;
  role: "admin" | "member";
}

export default function MemberUploadPage() {
  return (
    <AuthGuard>
      <Header />
      <MemberUploadWorkspace />
    </AuthGuard>
  );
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
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [sharedWith, setSharedWith] = useState<Set<string>>(() => new Set());

  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    (async () => {
      try {
        const token = await firebaseUser.getIdToken();
        const res = await fetch("/api/members/directory", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { members?: DirectoryMember[] };
          setMembers(data.members ?? []);
        }
      } catch {}
    })();
  }, [firebaseUser]);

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

  function handleBookFilePick(file: File | null) {
    setBookFile(file);
    if (file && !title.trim()) {
      const cleaned = file.name
        .replace(/\.(pdf|epub)$/i, "")
        .replace(/[_]+/g, " ")
        .trim();
      const parts = cleaned.split(/\s+[-–—]\s+/);
      if (parts.length >= 2) {
        setTitle(parts[0].trim());
        if (!authorsText.trim()) setAuthorsText(parts.slice(1).join(", ").trim());
      } else {
        setTitle(cleaned);
      }
    }
  }

  async function signedUploadToCloudinary(
    token: string,
    file: File,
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
    form.append("file", file);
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
    if (bookFile.size > 10 * 1024 * 1024) {
      setError("File must be 10 MB or smaller for cloud upload.");
      return;
    }

    setBusy(true);
    try {
      const token = await firebaseUser.getIdToken();
      const bookId = newBookId();
      const baseFolder = isAdmin
        ? `my-library/books/${bookId}`
        : `my-library/member-books/${firebaseUser.uid}/${bookId}`;

      setStage(`Uploading ${isPdf ? "PDF" : "EPUB"}…`);
      const ext = isPdf ? "pdf" : "epub";
      const uploadedFile = await signedUploadToCloudinary(
        token,
        bookFile,
        `${baseFolder}/${ext}`,
        `${bookId}-${Date.now()}.${ext}`,
        "raw",
      );

      let uploadedCover: { secure_url: string; public_id: string } | null = null;
      if (coverFile) {
        setStage("Uploading cover image…");
        uploadedCover = await signedUploadToCloudinary(
          token,
          coverFile,
          `${baseFolder}/cover`,
          `${bookId}-cover-${Date.now()}`,
          "image",
        );
      }

      setStage("Saving to your personal library…");
      const authors = authorsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch("/api/books/member-upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookId,
          title: title.trim(),
          authors,
          room,
          description: description.trim() || undefined,
          ...(isPdf
            ? { pdfUrl: uploadedFile.secure_url, pdfPublicId: uploadedFile.public_id }
            : { epubUrl: uploadedFile.secure_url, epubPublicId: uploadedFile.public_id }),
          ...(uploadedCover
            ? { coverUrl: uploadedCover.secure_url, coverPublicId: uploadedCover.public_id }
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
          Uploaded books stay private to your own shelf by default — and you can share any of them with friends or the librarian anytime.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="ml-card space-y-5 p-6">
        {/* Book file picker */}
        <div>
          <label className="block text-xs font-semibold text-ink-800">
            Book File (PDF or EPUB, up to 10 MB) *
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
                    : "Works with Neural Voice, highlights, notes & Podcasts"}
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
              onChange={(e) => handleBookFilePick(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <Input
          label="Book Title *"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Atomic Habits"
          required
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Author(s)"
            value={authorsText}
            onChange={(e) => setAuthorsText(e.target.value)}
            placeholder="e.g. James Clear"
          />
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Room / Category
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

        {/* Optional cover */}
        <div>
          <label className="block text-xs font-medium text-ink-700">
            Cover Image (optional)
          </label>
          <label className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl border ml-hairline bg-parchment-50 px-3.5 py-2.5 text-xs text-ink-700 hover:bg-parchment-100">
            <ImagePlus size={14} className="text-ink-500" />
            <span className="truncate">
              {coverFile ? coverFile.name : "Add a cover image (JPG/PNG/WebP)"}
            </span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        {/* Optional description */}
        <div>
          <label className="block text-xs font-medium text-ink-700">
            Short Note / Description (optional)
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Why you're reading this book…"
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
          <Button type="submit" variant="primary" disabled={busy}>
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
