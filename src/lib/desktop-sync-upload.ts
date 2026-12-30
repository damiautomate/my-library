import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { isTrustedCloudinaryUrl } from "@/lib/server-auth";
import { uploadBuffer } from "@/lib/cloudinary-server";
import { extractPdfMetaFromBuffer } from "@/lib/pdf-extract";
import { classifyBook } from "@/lib/ai/classify";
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
  return (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

function cleanFreeForm(values: string[] | undefined): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => String(v).trim().toLowerCase().replace(/[\s-]+/g, "_"))
    .filter((v) => /^[a-z0-9_]+$/.test(v) && v.length > 0 && v.length < 50);
}

export async function handleDesktopUpload(
  req: NextRequest,
  overrideDocId?: string,
) {
  const verified = await verifyDesktopSyncRequest(req);
  if (verified instanceof NextResponse) return verified;
  const { ownerUid } = verified;

  const url = req.nextUrl;
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  const isJsonFinalize = contentType.includes("application/json");

  let docId = (overrideDocId ?? url.searchParams.get("docId") ?? "").trim();
  let fileName = (url.searchParams.get("fileName") ?? "book.pdf").trim();
  let rawTitle =
    (url.searchParams.get("title") ?? "").trim() ||
    fileName.replace(/\.pdf$/i, "");
  let courseTag = (url.searchParams.get("course") ?? "").trim();
  let fileSig = (req.headers.get("x-file-sig") ?? "").trim();

  let bookIdOverride = "";
  let preUploadedUrl = "";
  let preUploadedPublicId = "";
  let extracted: {
    pageCount: number;
    text: string;
    outline: Array<{ title: string; page: number; level?: number }>;
  } = { pageCount: 0, text: "", outline: [] };
  let pdfBuf: Buffer | null = null;

  if (isJsonFinalize) {
    let body: {
      docId?: string;
      bookId?: string;
      fileName?: string;
      title?: string;
      course?: string;
      fileSig?: string;
      pdfUrl?: string;
      pdfPublicId?: string;
      pageCount?: number;
      sampleText?: string;
      outline?: Array<{ title?: string; page?: number; level?: number }>;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json({ error: "Invalid JSON finalize body" }, { status: 400 });
    }
    docId = (overrideDocId ?? body.docId ?? docId).trim();
    bookIdOverride = String(body.bookId ?? "").trim();
    if (body.fileName) fileName = String(body.fileName).trim();
    if (body.title) rawTitle = String(body.title).trim();
    else if (body.fileName) rawTitle = fileName.replace(/\.pdf$/i, "");
    if (body.course !== undefined) courseTag = String(body.course).trim();
    if (body.fileSig) fileSig = String(body.fileSig).trim();
    preUploadedUrl = String(body.pdfUrl ?? "").trim();
    preUploadedPublicId = String(body.pdfPublicId ?? "").trim();

    if (!preUploadedUrl || !isTrustedCloudinaryUrl(preUploadedUrl)) {
      return NextResponse.json(
        { error: "Valid Cloudinary https pdfUrl is required for direct upload finalize" },
        { status: 400 },
      );
    }
    const cleanOutline = Array.isArray(body.outline)
      ? body.outline
          .map((item) => ({
            title: String(item?.title ?? "").trim().slice(0, 180),
            page: Math.max(1, Number(item?.page ?? 1) || 1),
            level: Math.max(1, Math.min(4, Number(item?.level ?? 1) || 1)),
          }))
          .filter((item) => item.title.length > 0)
          .slice(0, 200)
      : [];
    extracted = {
      pageCount: Math.max(0, Number(body.pageCount ?? 0) || 0),
      text: String(body.sampleText ?? "").trim().slice(0, 32000),
      outline: cleanOutline,
    };
  } else {
    try {
      const ab = await req.arrayBuffer();
      if (!ab || ab.byteLength < 100) {
        return NextResponse.json(
          { error: "Empty or invalid PDF payload" },
          { status: 400 },
        );
      }
      pdfBuf = Buffer.from(ab);
    } catch (err) {
      return NextResponse.json(
        {
          error: `Failed to read request body: ${err instanceof Error ? err.message : String(err)}`,
        },
        { status: 400 },
      );
    }
  }

  if (!docId) {
    return NextResponse.json(
      { error: "docId query parameter is required" },
      { status: 400 },
    );
  }

  // Check if a book with this desktop_doc_id already exists
  const existingSnap = await adminDb
    .collection("books")
    .where("desktop_doc_id", "==", docId)
    .limit(1)
    .get();
  const existingDoc = existingSnap.empty ? null : existingSnap.docs[0];
  const bookRef = existingDoc
    ? existingDoc.ref
    : bookIdOverride && /^[A-Za-z0-9_-]{8,64}$/.test(bookIdOverride)
      ? adminDb.collection("books").doc(bookIdOverride)
      : adminDb.collection("books").doc();
  const bookId = bookRef.id;

  // 1. Use direct-uploaded Cloudinary URL if provided, else upload raw PDF buffer to Cloudinary
  let uploadedPdf: { secure_url: string; public_id: string };
  if (preUploadedUrl) {
    uploadedPdf = {
      secure_url: preUploadedUrl,
      public_id: preUploadedPublicId || `${bookId}-desktop`,
    };
  } else {
    try {
      uploadedPdf = await uploadBuffer({
        buffer: pdfBuf!,
        folder: `my-library/books/${bookId}/pdf`,
        public_id: `${bookId}-desktop-${Date.now()}`,
        resource_type: "raw",
        format: "pdf",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[desktop-sync/upload] Cloudinary upload failed:", msg);
      return NextResponse.json(
        { error: `Cloudinary PDF upload failed: ${msg}` },
        { status: 502 },
      );
    }
    // 2. Extract first ~25 pages text, exact page count, and PDF outline directly from buffer
    extracted = await extractPdfMetaFromBuffer(new Uint8Array(pdfBuf!), 25);
  }

  // 3. Run full My Library AI Fill classification + ISBN cover lookup (graceful fallback if unavailable)
  const existingData = existingDoc ? (existingDoc.data() as Record<string, unknown>) : null;
  const bookFields: Record<string, unknown> = existingData
    ? {
        pdf_url: uploadedPdf.secure_url,
        pdf_public_id: uploadedPdf.public_id,
        desktop_doc_id: docId,
        desktop_file_sig: fileSig || undefined,
        course_tag: courseTag || undefined,
        page_count: extracted.pageCount > 0 ? extracted.pageCount : undefined,
        estimated_reading_time_hours:
          extracted.pageCount > 0
            ? Math.max(1, Math.round((extracted.pageCount / 35) * 10) / 10)
            : undefined,
        smart_outline: extracted.outline.length > 0 ? extracted.outline : undefined,
        updated_at: FieldValue.serverTimestamp(),
      }
    : {
        title: rawTitle,
        authors: [],
        language: "en",
        life_domains: ["learning_intellectual"],
        life_stages: ["skill_building"],
        rooms: ["workshop"],
        reader_level: "intermediate",
        reading_modes: ["deep_study"],
        cultural_contexts: [],
        outcomes: [],
        fields: [],
        pairs_with: [],
        parent_books: [],
        child_books: [],
        pdf_url: uploadedPdf.secure_url,
        pdf_public_id: uploadedPdf.public_id,
        desktop_doc_id: docId,
        desktop_file_sig: fileSig || undefined,
        course_tag: courseTag || undefined,
        page_count: extracted.pageCount > 0 ? extracted.pageCount : undefined,
        estimated_reading_time_hours:
          extracted.pageCount > 0
            ? Math.max(1, Math.round((extracted.pageCount / 35) * 10) / 10)
            : undefined,
        smart_outline: extracted.outline.length > 0 ? extracted.outline : undefined,
        status: "published",
        updated_at: FieldValue.serverTimestamp(),
      };

  let aiEnriched = false;
  // On re-upload of an existing already-classified book, preserve its curated metadata unless missing description/authors
  const shouldRunAi =
    !existingData ||
    !existingData.description ||
    !Array.isArray(existingData.authors) ||
    existingData.authors.length === 0;
  if (shouldRunAi) try {
    const ai = await classifyBook({
      title: rawTitle,
      folderHint: courseTag || undefined,
      pdfText: extracted.text || undefined,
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

    const rooms = filterKeys<Room>(ai.rooms, ROOM_KEYS);
    const domains = filterKeys<LifeDomain>(ai.life_domains, LIFE_DOMAIN_KEYS);
    const stages = filterKeys<LifeStage>(ai.life_stages, LIFE_STAGE_KEYS);
    const modes = filterKeys<ReadingMode>(ai.reading_modes, READING_MODE_KEYS);
    const contexts = filterKeys<CulturalContext>(
      ai.cultural_contexts,
      CULTURAL_CONTEXT_KEYS,
    );
    const level = pickOne<ReaderLevel>(ai.reader_level, READER_LEVEL_KEYS);
    const aiSpiritualPillars = filterKeys<SpiritualPillar>(
      ai.spiritual_pillars,
      SPIRITUAL_PILLAR_KEYS,
    );
    const aiSpiritualSubs = filterKeys<SpiritualSubcategory>(
      ai.spiritual_subcategories,
      SPIRITUAL_SUBCATEGORY_KEYS,
    );

    bookFields.title = ai.title ?? isbnResult?.title ?? rawTitle;
    const matchedFramework = matchFrameworkCatalog(
      String(bookFields.title),
      ai.authors?.length ? ai.authors : isbnResult?.authors,
    );
    const finalSpiritualPillars =
      aiSpiritualPillars.length > 0
        ? aiSpiritualPillars
        : matchedFramework
          ? [matchedFramework.pillar]
          : [];
    const finalSpiritualSubs =
      aiSpiritualSubs.length > 0
        ? aiSpiritualSubs
        : matchedFramework
          ? [matchedFramework.subcategory]
          : [];
    if (finalSpiritualPillars.length > 0) {
      bookFields.spiritual_pillars = finalSpiritualPillars;
    }
    if (finalSpiritualSubs.length > 0) {
      bookFields.spiritual_subcategories = finalSpiritualSubs;
    }
    if (ai.subtitle ?? isbnResult?.subtitle) {
      bookFields.subtitle = ai.subtitle ?? isbnResult?.subtitle;
    }
    if (ai.authors?.length || isbnResult?.authors?.length) {
      bookFields.authors = ai.authors?.length
        ? ai.authors
        : isbnResult?.authors;
    }
    if (ai.description ?? isbnResult?.description) {
      bookFields.description = ai.description ?? isbnResult?.description;
    }
    if (ai.why_this_book) bookFields.why_this_book = ai.why_this_book;
    if (ai.publisher ?? isbnResult?.publisher) {
      bookFields.publisher = ai.publisher ?? isbnResult?.publisher;
    }
    if (ai.publication_year ?? isbnResult?.publication_year) {
      bookFields.publication_year =
        ai.publication_year ?? isbnResult?.publication_year;
    }
    if (ai.isbn_13 ?? isbnResult?.isbn_13) {
      bookFields.isbn_13 = ai.isbn_13 ?? isbnResult?.isbn_13;
    }
    if (ai.isbn_10 ?? isbnResult?.isbn_10) {
      bookFields.isbn_10 = ai.isbn_10 ?? isbnResult?.isbn_10;
    }
    if (isbnResult?.cover_url) bookFields.cover_url = isbnResult.cover_url;
    if (ai.language && Object.keys(LANGUAGES).includes(ai.language)) {
      bookFields.language = ai.language;
    }
    if (rooms.length > 0) bookFields.rooms = rooms;
    if (domains.length > 0) bookFields.life_domains = domains;
    if (stages.length > 0) bookFields.life_stages = stages;
    if (modes.length > 0) bookFields.reading_modes = modes;
    if (contexts.length > 0) bookFields.cultural_contexts = contexts;
    if (level) bookFields.reader_level = level;
    const outcomes = cleanFreeForm(ai.outcomes);
    const fields = cleanFreeForm(ai.fields);
    if (outcomes.length > 0) bookFields.outcomes = outcomes;
    if (fields.length > 0) bookFields.fields = fields;

    aiEnriched = true;
  } catch (err) {
    console.warn(
      "[desktop-sync/upload] AI Fill enrichment skipped (saving basic book metadata):",
      err instanceof Error ? err.message : String(err),
    );
  }

  // Strip undefined values before writing to Firestore
  const cleanDoc: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(bookFields)) {
    if (v !== undefined) cleanDoc[k] = v;
  }

  if (existingDoc) {
    await bookRef.set(cleanDoc, { merge: true });
  } else {
    await bookRef.set({
      ...cleanDoc,
      added_by: ownerUid,
      added_at: FieldValue.serverTimestamp(),
    });
  }

  return NextResponse.json({
    ok: true,
    bookId,
    title: cleanDoc.title,
    rooms: cleanDoc.rooms,
    aiEnriched,
    coverUrl: cleanDoc.cover_url ?? null,
    pageCount: cleanDoc.page_count ?? 0,
  });
}
