import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import {
  isSafeDocId,
  isTrustedCloudinaryUrl,
  verifyRequestUser,
} from "@/lib/server-auth";
import { filterActiveUserIds } from "@/lib/server-users";
import { classifyBook } from "@/lib/ai/classify";
import { fetchBookBytes } from "@/lib/chunked-file";
import { extractPdfMetaFromBuffer } from "@/lib/pdf-extract";
import { cleanIsbn, isValidIsbn, lookupIsbn } from "@/lib/isbn-lookup";
import {
  CULTURAL_CONTEXT_KEYS,
  LANGUAGES,
  LIFE_DOMAIN_KEYS,
  LIFE_STAGE_KEYS,
  READER_LEVEL_KEYS,
  READING_MODE_KEYS,
  ROOM_KEYS,
  SPIRITUAL_PILLAR_KEYS,
  SPIRITUAL_SUBCATEGORY_KEYS,
  type CulturalContext,
  type LifeDomain,
  type LifeStage,
  type ReaderLevel,
  type ReadingMode,
  type Room,
  type SpiritualPillar,
  type SpiritualSubcategory,
} from "@/lib/taxonomy";
import { matchFrameworkCatalog } from "@/lib/spiritual-framework";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function filterKeys<T extends string>(
  values: string[] | undefined,
  allowed: readonly T[],
): T[] {
  if (!Array.isArray(values)) return [];
  const set = new Set<string>(allowed);
  return values.filter((v): v is T => typeof v === "string" && set.has(v));
}

function pickOne<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
): T | undefined {
  if (typeof value !== "string") return undefined;
  return (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function cleanFreeForm(values: string[] | undefined): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => String(v).trim().toLowerCase().replace(/[\s-]+/g, "_"))
    .filter((v) => /^[a-z0-9_]+$/.test(v) && v.length > 0 && v.length < 50);
}

/**
 * POST /api/books/member-upload
 * Saves a member-uploaded personal book (`status: "personal"`, `owner_uid: caller.uid`)
 * WITH full automatic PDF metadata/outline extraction, AI classification (rooms, domains,
 * life stages, 7-pillar spiritual framework, description, why_this_book, outcomes),
 * and ISBN cover lookup fallback!
 */
export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;
  if (!caller.isAdmin && !caller.canAddBooks) {
    return NextResponse.json(
      { error: "Uploading books is not enabled on your account yet. Ask the librarian to enable it." },
      { status: 403 },
    );
  }

  let body: {
    bookId?: string;
    title?: string;
    subtitle?: string;
    authors?: string[];
    description?: string;
    why_this_book?: string;
    publisher?: string;
    publication_year?: number;
    isbn_10?: string;
    isbn_13?: string;
    language?: string;
    room?: string;
    rooms?: string[];
    life_domains?: string[];
    life_stages?: string[];
    spiritual_pillars?: string[];
    spiritual_subcategories?: string[];
    reader_level?: string;
    reading_modes?: string[];
    cultural_contexts?: string[];
    outcomes?: string[];
    fields?: string[];
    pageCount?: number;
    outline?: Array<{ title?: string; page?: number; level?: number }>;
    sampleText?: string;
    pdfUrl?: string;
    pdfPublicId?: string;
    epubUrl?: string;
    epubPublicId?: string;
    coverUrl?: string;
    coverPublicId?: string;
    sharedWith?: string[];
    /** When true (default), server runs AI classification + PDF extraction for any missing fields. */
    autoAiEnrich?: boolean;
    /** Set true if the client already ran AI Auto-Fill and passed full classification. */
    alreadyAiFilled?: boolean;
  };
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    body = parsed as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawTitle = String(body.title ?? "").trim().slice(0, 240);
  if (!rawTitle) {
    return NextResponse.json({ error: "Book title is required" }, { status: 400 });
  }

  const pdfUrl = String(body.pdfUrl ?? "").trim();
  const epubUrl = String(body.epubUrl ?? "").trim();
  if (!pdfUrl.startsWith("https://") && !epubUrl.startsWith("https://")) {
    return NextResponse.json(
      { error: "Please upload a PDF or EPUB file first." },
      { status: 400 },
    );
  }
  if (pdfUrl && !isTrustedCloudinaryUrl(pdfUrl)) {
    return NextResponse.json(
      { error: "PDF URL must be uploaded through My Library storage." },
      { status: 400 },
    );
  }
  if (epubUrl && !isTrustedCloudinaryUrl(epubUrl)) {
    return NextResponse.json(
      { error: "EPUB URL must be uploaded through My Library storage." },
      { status: 400 },
    );
  }

  const authors = (Array.isArray(body.authors) ? body.authors : [])
    .map((a) => String(a || "").trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 12);

  // 1. Clean client-supplied PDF metadata/outline, or extract directly on the server from pdfUrl!
  let pageCount = Math.max(0, Math.min(20000, Math.round(Number(body.pageCount || 0) || 0)));
  let smartOutline: Array<{ title: string; page: number; level: number }> = Array.isArray(body.outline)
    ? body.outline
        .map((it) => ({
          title: String(it?.title ?? "").trim().slice(0, 180),
          page: Math.max(1, Number(it?.page ?? 1) || 1),
          level: Math.max(1, Math.min(4, Number(it?.level ?? 1) || 1)),
        }))
        .filter((it) => it.title.length > 0)
        .slice(0, 250)
    : [];
  let sampleText = String(body.sampleText ?? "").trim().slice(0, 35_000);

  if (pdfUrl && (pageCount === 0 || (!sampleText && !body.alreadyAiFilled) || smartOutline.length === 0)) {
    try {
      const pdfBytes = await fetchBookBytes(pdfUrl);
      const meta = await extractPdfMetaFromBuffer(pdfBytes, 25);
      if (pageCount === 0 && meta.pageCount > 0) pageCount = meta.pageCount;
      if (smartOutline.length === 0 && meta.outline.length > 0) {
        smartOutline = meta.outline.slice(0, 250);
      }
      if (!sampleText && meta.text) sampleText = meta.text.slice(0, 35_000);
    } catch (err) {
      console.warn(
        "[member-upload] PDF server extraction skipped:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  // 2. Validate active recipients for sharing
  const requestedShare = Array.isArray(body.sharedWith)
    ? Array.from(
        new Set(
          body.sharedWith
            .map((u) => String(u || "").trim())
            .filter((u) => u && u !== caller.uid && u.length <= 128),
        ),
      ).slice(0, 100)
    : [];

  let validSharedWith: string[] = [];
  if (requestedShare.length > 0) {
    try {
      validSharedWith = await filterActiveUserIds(requestedShare);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[member-upload] recipient lookup failed:", msg);
      return NextResponse.json(
        { error: `Could not verify sharing recipients: ${msg}` },
        { status: 500 },
      );
    }
  }

  const rawOwnerName = String(caller.displayName || "Member").trim();
  const ownerName = (rawOwnerName.includes("@") ? rawOwnerName.split("@")[0] : rawOwnerName).slice(0, 80);

  const bookRef =
    body.bookId && /^[A-Za-z0-9_-]{8,64}$/.test(body.bookId)
      ? adminDb.collection("books").doc(body.bookId)
      : adminDb.collection("books").doc();

  // Prevent arbitrary book overwrite: if the requested bookId already exists,
  // only an admin or the personal book's existing owner may overwrite it.
  if (body.bookId) {
    try {
      const existingSnap = await bookRef.get();
      if (existingSnap.exists) {
        const existingData = existingSnap.data() ?? {};
        const ownsPersonal =
          existingData.owner_uid === caller.uid &&
          existingData.status === "personal";
        if (!caller.isAdmin && !ownsPersonal) {
          return NextResponse.json(
            { error: "A book with this ID already exists." },
            { status: 409 },
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[member-upload] existing book check failed:", msg);
      return NextResponse.json(
        { error: `Could not verify book ID: ${msg}` },
        { status: 500 },
      );
    }
  }

  // Base classification from client (if already AI-filled or user-selected)
  const initialRooms = filterKeys<Room>(
    body.rooms?.length ? body.rooms : body.room ? [body.room] : [],
    ROOM_KEYS,
  );
  const initialDomains = filterKeys<LifeDomain>(body.life_domains, LIFE_DOMAIN_KEYS);
  const initialStages = filterKeys<LifeStage>(body.life_stages, LIFE_STAGE_KEYS);
  const initialModes = filterKeys<ReadingMode>(body.reading_modes, READING_MODE_KEYS);
  const initialContexts = filterKeys<CulturalContext>(body.cultural_contexts, CULTURAL_CONTEXT_KEYS);
  const initialLevel = pickOne<ReaderLevel>(body.reader_level, READER_LEVEL_KEYS);
  const initialSpiritualPillars = filterKeys<SpiritualPillar>(body.spiritual_pillars, SPIRITUAL_PILLAR_KEYS);
  const initialSpiritualSubs = filterKeys<SpiritualSubcategory>(body.spiritual_subcategories, SPIRITUAL_SUBCATEGORY_KEYS);

  const docData: Record<string, unknown> = {
    title: rawTitle,
    subtitle: String(body.subtitle ?? "").trim().slice(0, 400) || undefined,
    authors,
    description: String(body.description ?? "").trim().slice(0, 10000) || undefined,
    why_this_book: String(body.why_this_book ?? "").trim().slice(0, 5000) || undefined,
    publisher: String(body.publisher ?? "").trim().slice(0, 200) || undefined,
    publication_year:
      body.publication_year &&
      Number.isFinite(Number(body.publication_year)) &&
      Number(body.publication_year) >= 0 &&
      Number(body.publication_year) <= 3000
        ? Math.round(Number(body.publication_year))
        : undefined,
    isbn_10: body.isbn_10 ? cleanIsbn(body.isbn_10) || undefined : undefined,
    isbn_13: body.isbn_13 ? cleanIsbn(body.isbn_13) || undefined : undefined,
    language:
      body.language && Object.keys(LANGUAGES).includes(body.language)
        ? body.language
        : "en",
    rooms: initialRooms.length > 0 ? initialRooms : ["workshop"],
    life_domains: initialDomains.length > 0 ? initialDomains : ["learning_intellectual"],
    life_stages: initialStages.length > 0 ? initialStages : ["skill_building"],
    reader_level: initialLevel ?? "intermediate",
    reading_modes: initialModes.length > 0 ? initialModes : ["deep_study"],
    cultural_contexts: initialContexts,
    outcomes: cleanFreeForm(body.outcomes),
    fields: cleanFreeForm(body.fields),
    pairs_with: [],
    parent_books: [],
    child_books: [],
    status: "personal",
    owner_uid: caller.uid,
    owner_name: ownerName,
    shared_with: validSharedWith,
    added_by: caller.uid,
    added_at: FieldValue.serverTimestamp(),
    updated_at: FieldValue.serverTimestamp(),
  };

  if (initialSpiritualPillars.length > 0) {
    docData.spiritual_pillars = initialSpiritualPillars;
  }
  if (initialSpiritualSubs.length > 0) {
    docData.spiritual_subcategories = initialSpiritualSubs;
  }
  if (pdfUrl.startsWith("https://")) {
    docData.pdf_url = pdfUrl;
    if (body.pdfPublicId) docData.pdf_public_id = String(body.pdfPublicId).trim().slice(0, 300);
  }
  if (epubUrl.startsWith("https://")) {
    docData.epub_url = epubUrl;
    if (body.epubPublicId) docData.epub_public_id = String(body.epubPublicId).trim().slice(0, 300);
  }
  if (body.coverUrl && String(body.coverUrl).startsWith("https://")) {
    docData.cover_url = String(body.coverUrl).trim();
    if (body.coverPublicId) docData.cover_public_id = String(body.coverPublicId).trim().slice(0, 300);
  }

  // 3. Automatic Full AI Extraction, Categorization & ISBN Cover Lookup (unless already AI-filled on client!)
  let aiEnriched = Boolean(body.alreadyAiFilled);
  if (body.autoAiEnrich !== false && !body.alreadyAiFilled) {
    try {
      const ai = await classifyBook({
        title: rawTitle,
        author: authors.join(", ") || undefined,
        pdfText: sampleText || undefined,
      });

      let isbnResult = null;
      const candidateIsbn = cleanIsbn(ai.isbn_13 ?? ai.isbn_10 ?? "");
      if (candidateIsbn && isValidIsbn(candidateIsbn)) {
        const sane =
          candidateIsbn.length === 10 ||
          candidateIsbn.startsWith("978") ||
          candidateIsbn.startsWith("979");
        if (sane) {
          isbnResult = await lookupIsbn(candidateIsbn);
        }
      }

      const aiRooms = filterKeys<Room>(ai.rooms, ROOM_KEYS);
      const aiDomains = filterKeys<LifeDomain>(ai.life_domains, LIFE_DOMAIN_KEYS);
      const aiStages = filterKeys<LifeStage>(ai.life_stages, LIFE_STAGE_KEYS);
      const aiModes = filterKeys<ReadingMode>(ai.reading_modes, READING_MODE_KEYS);
      const aiContexts = filterKeys<CulturalContext>(ai.cultural_contexts, CULTURAL_CONTEXT_KEYS);
      const aiLevel = pickOne<ReaderLevel>(ai.reader_level, READER_LEVEL_KEYS);
      const aiSpPillars = filterKeys<SpiritualPillar>(ai.spiritual_pillars, SPIRITUAL_PILLAR_KEYS);
      const aiSpSubs = filterKeys<SpiritualSubcategory>(ai.spiritual_subcategories, SPIRITUAL_SUBCATEGORY_KEYS);

      docData.title = ai.title ?? isbnResult?.title ?? rawTitle;
      const finalAuthors =
        authors.length > 0
          ? authors
          : ai.authors?.length
            ? ai.authors
            : isbnResult?.authors ?? [];
      docData.authors = finalAuthors;

      const matchedFramework = matchFrameworkCatalog(String(docData.title), finalAuthors);
      const finalPillars =
        aiSpPillars.length > 0
          ? aiSpPillars
          : matchedFramework
            ? [matchedFramework.pillar]
            : [];
      const finalSubs =
        aiSpSubs.length > 0
          ? aiSpSubs
          : matchedFramework
            ? [matchedFramework.subcategory]
            : [];
      if (finalPillars.length > 0) docData.spiritual_pillars = finalPillars;
      if (finalSubs.length > 0) docData.spiritual_subcategories = finalSubs;

      if (!docData.subtitle && (ai.subtitle ?? isbnResult?.subtitle)) {
        docData.subtitle = ai.subtitle ?? isbnResult?.subtitle;
      }
      if (!docData.description && (ai.description ?? isbnResult?.description)) {
        docData.description = ai.description ?? isbnResult?.description;
      }
      if (!docData.why_this_book && ai.why_this_book) {
        docData.why_this_book = ai.why_this_book;
      }
      if (!docData.publisher && (ai.publisher ?? isbnResult?.publisher)) {
        docData.publisher = ai.publisher ?? isbnResult?.publisher;
      }
      if (!docData.publication_year && (ai.publication_year ?? isbnResult?.publication_year)) {
        docData.publication_year = ai.publication_year ?? isbnResult?.publication_year;
      }
      if (!docData.isbn_13 && (ai.isbn_13 ?? isbnResult?.isbn_13)) {
        docData.isbn_13 = ai.isbn_13 ?? isbnResult?.isbn_13;
      }
      if (!docData.isbn_10 && (ai.isbn_10 ?? isbnResult?.isbn_10)) {
        docData.isbn_10 = ai.isbn_10 ?? isbnResult?.isbn_10;
      }
      // Prefer ISBN cover if user didn't upload a custom cover
      if (!docData.cover_url && isbnResult?.cover_url) {
        docData.cover_url = isbnResult.cover_url;
      }
      if (pageCount === 0 && (ai.page_count ?? isbnResult?.page_count)) {
        pageCount = Number(ai.page_count ?? isbnResult?.page_count) || 0;
      }
      if (ai.language && Object.keys(LANGUAGES).includes(ai.language)) {
        docData.language = ai.language;
      }
      if (aiRooms.length > 0) docData.rooms = aiRooms;
      if (aiDomains.length > 0) docData.life_domains = aiDomains;
      if (aiStages.length > 0) docData.life_stages = aiStages;
      if (aiModes.length > 0) docData.reading_modes = aiModes;
      if (aiContexts.length > 0) docData.cultural_contexts = aiContexts;
      if (aiLevel) docData.reader_level = aiLevel;
      const aiOutcomes = cleanFreeForm(ai.outcomes);
      const aiFields = cleanFreeForm(ai.fields);
      if (aiOutcomes.length > 0) docData.outcomes = aiOutcomes;
      if (aiFields.length > 0) docData.fields = aiFields;

      aiEnriched = true;
    } catch (err) {
      console.warn(
        "[member-upload] AI Fill enrichment skipped (saving extracted metadata):",
        err instanceof Error ? err.message : String(err),
      );
    }
  } else {
    // Still check spiritual framework match if client ran AI fill or skipped it
    const matchedFramework = matchFrameworkCatalog(String(docData.title), authors);
    if (!docData.spiritual_pillars && matchedFramework) {
      docData.spiritual_pillars = [matchedFramework.pillar];
    }
    if (!docData.spiritual_subcategories && matchedFramework) {
      docData.spiritual_subcategories = [matchedFramework.subcategory];
    }
  }

  if (pageCount > 0) {
    docData.page_count = pageCount;
    docData.estimated_reading_time_hours = Math.max(1, Math.round((pageCount / 35) * 10) / 10);
  }
  if (smartOutline.length > 0) {
    docData.smart_outline = smartOutline;
  }

  // Strip undefined values before writing
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docData)) {
    if (v !== undefined) clean[k] = v;
  }

  try {
    await bookRef.set(clean);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[member-upload] save failed:", msg);
    return NextResponse.json(
      { error: `Could not save uploaded book: ${msg}` },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    bookId: bookRef.id,
    title: clean.title,
    rooms: clean.rooms,
    aiEnriched,
    pageCount,
    outlineCount: smartOutline.length,
    coverUrl: clean.cover_url ?? null,
    status: "personal",
    sharedWith: validSharedWith,
  });
}

/**
 * DELETE /api/books/member-upload?bookId=...
 * Allows the uploader (`owner_uid === caller.uid`) or an Admin to delete a personal book.
 */
export async function DELETE(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  const bookId = (req.nextUrl.searchParams.get("bookId") ?? "").trim();
  if (!isSafeDocId(bookId)) {
    return NextResponse.json({ error: "Invalid bookId" }, { status: 400 });
  }

  try {
    const ref = adminDb.collection("books").doc(bookId);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Book not found" }, { status: 404 });
    }
    const book = snap.data() ?? {};
    const isOwner = book.owner_uid === caller.uid && book.status === "personal";
    if (!caller.isAdmin && !isOwner) {
      return NextResponse.json(
        { error: "Only the uploader or an admin can delete this book." },
        { status: 403 },
      );
    }

    await ref.delete();
    return NextResponse.json({ ok: true, deleted: bookId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[member-upload] delete failed:", msg);
    return NextResponse.json(
      { error: `Could not delete book: ${msg}` },
      { status: 500 },
    );
  }
}
