import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import type { StudioBookmark, StudioPageAnnotation } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

interface DesktopBookPayload {
  docId: string;
  title?: string;
  fileName?: string;
  course?: string;
  sizeMB?: number;
  fileSig?: string;
  pageCount?: number;
  place?: {
    page?: number; // 0-indexed on Desktop Chapter Reader
    sentence?: number;
    word?: number | null;
    updatedAt?: number;
  };
  voice?: string;
  voiceUpdatedAt?: number;
  studied?: string[];
  studiedUpdatedAt?: number;
  bookmarks?: Array<{ page?: number; title?: string; label?: string; createdAt?: number }>;
  bookmarksUpdatedAt?: number;
  notes?: Record<string, string>;
  notesUpdatedAt?: number;
  annotations?: Record<string, StudioPageAnnotation[]>;
  annotationsUpdatedAt?: number;
}

function normTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export async function POST(req: NextRequest) {
  const verified = await verifyDesktopSyncRequest(req);
  if (verified instanceof NextResponse) return verified;
  const { ownerUid } = verified;

  let body: {
    onlineDocIds?: string[];
    books?: Record<string, DesktopBookPayload>;
    preferences?: {
      speed?: string;
      continuous?: boolean;
      updatedAt?: number;
    };
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const onlineIds = Array.isArray(body.onlineDocIds) ? body.onlineDocIds : [];
  const desktopBooks = body.books && typeof body.books === "object" ? body.books : {};

  // Load existing books so we can deduplicate by desktop_doc_id or normalized title
  const booksSnap = await adminDb.collection("books").get();
  const byDesktopId = new Map<string, { id: string; data: Record<string, unknown> }>();
  const byNormTitle = new Map<string, { id: string; data: Record<string, unknown> }>();

  for (const d of booksSnap.docs) {
    const data = d.data() as Record<string, unknown>;
    if (typeof data.desktop_doc_id === "string" && data.desktop_doc_id) {
      byDesktopId.set(data.desktop_doc_id, { id: d.id, data });
    }
    if (typeof data.title === "string" && data.title) {
      byNormTitle.set(normTitle(data.title), { id: d.id, data });
    }
  }

  const needUpload: string[] = [];
  const needCover: Array<{ docId: string; bookId: string }> = [];
  const mergedBooks: Record<string, Record<string, unknown>> = {};
  const matchedBooksSummary: Array<{ desktopDocId: string; libraryBookId: string; title: string }> =
    [];

  for (const did of onlineIds) {
    const dBook = desktopBooks[did];
    if (!dBook) continue;

    // 1. Find matching My Library book
    let match = byDesktopId.get(did);
    if (!match && dBook.title) {
      match = byNormTitle.get(normTitle(dBook.title));
    }

    if (!match || !match.data.pdf_url) {
      needUpload.push(did);
      continue;
    }

    const bookId = match.id;
    const bookData = match.data;
    if (!bookData.cover_url) {
      needCover.push({ docId: did, bookId });
    }
    matchedBooksSummary.push({
      desktopDocId: did,
      libraryBookId: bookId,
      title: String(bookData.title ?? dBook.title ?? "Untitled"),
    });

    // Stamp desktop_doc_id onto the library book if matched by title
    if (bookData.desktop_doc_id !== did) {
      await adminDb.collection("books").doc(bookId).update({
        desktop_doc_id: did,
        ...(dBook.fileSig ? { desktop_file_sig: dBook.fileSig } : {}),
        ...(dBook.course && !bookData.course_tag ? { course_tag: dBook.course } : {}),
        updated_at: FieldValue.serverTimestamp(),
      });
    }

    // 2. Two-way merge reading_progress/{ownerUid}_{bookId}
    const progRef = adminDb.collection("reading_progress").doc(`${ownerUid}_${bookId}`);
    const progSnap = await progRef.get();
    const prog = (progSnap.exists ? progSnap.data() : {}) as Record<string, unknown>;

    const cloudUpdatedMs =
      (prog.last_read_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    const cloudUpdatedSec = Math.floor(cloudUpdatedMs / 1000);

    const dPlace = dBook.place ?? {};
    const dPlaceSec = Number(dPlace.updatedAt ?? 0);
    const dPage1 = Math.max(1, Number(dPlace.page ?? 0) + 1); // Desktop is 0-indexed, Web is 1-indexed
    const cPage1 = Math.max(1, Number(prog.current_page ?? 1));

    const writePatch: Record<string, unknown> = {
      user_id: ownerUid,
      book_id: bookId,
    };
    let shouldWriteCloud = false;

    // Place merge (latest wins)
    const cloudWinsPlace = cloudUpdatedSec > dPlaceSec && progSnap.exists;
    if (!cloudWinsPlace && (dPlaceSec > 0 || !progSnap.exists)) {
      const totalPages = Number(bookData.page_count ?? dBook.pageCount ?? 0);
      writePatch.current_page = dPage1;
      writePatch.max_page_reached = Math.max(Number(prog.max_page_reached ?? 0), dPage1);
      if (totalPages > 0) {
        writePatch.current_percent = Math.min(100, Math.round((dPage1 / totalPages) * 100));
      }
      if (typeof dPlace.sentence === "number") writePatch.current_sentence = dPlace.sentence;
      if (dPlace.word !== undefined) writePatch.current_word = dPlace.word;
      if (!prog.status || prog.status === "want_to_read") {
        writePatch.status = "currently_reading";
      }
      writePatch.last_read_at = FieldValue.serverTimestamp();
      shouldWriteCloud = true;
    }

    // Voice preference
    const dVoiceSec = Number(dBook.voiceUpdatedAt ?? 0);
    if (dBook.voice && (dVoiceSec >= cloudUpdatedSec || !prog.preferred_voice)) {
      writePatch.preferred_voice = dBook.voice;
      shouldWriteCloud = true;
    }

    // Studied chapters union (additive so no completion is ever lost)
    const cloudStudied = Array.isArray(prog.studied_chapters)
      ? (prog.studied_chapters as string[])
      : [];
    const desktopStudied = Array.isArray(dBook.studied) ? dBook.studied : [];
    const unionStudied = Array.from(new Set([...cloudStudied, ...desktopStudied])).slice(0, 1000);
    if (unionStudied.length !== cloudStudied.length) {
      writePatch.studied_chapters = unionStudied;
      shouldWriteCloud = true;
    }

    // Bookmarks merge (dedupe by 1-indexed page)
    const cloudBms = Array.isArray(prog.bookmarks) ? (prog.bookmarks as StudioBookmark[]) : [];
    const desktopBms: StudioBookmark[] = Array.isArray(dBook.bookmarks)
      ? dBook.bookmarks.map((b) => ({
          page: Math.max(1, Number(b.page ?? 0) + 1),
          title: String(b.title || b.label || `Page ${Number(b.page ?? 0) + 1}`),
          created_at_ms: Number(b.createdAt ?? Date.now()),
        }))
      : [];
    const bmByPage = new Map<number, StudioBookmark>();
    for (const b of [...desktopBms, ...cloudBms]) {
      bmByPage.set(b.page, b);
    }
    const mergedBms = Array.from(bmByPage.values()).sort((a, b) => a.page - b.page);
    if (mergedBms.length !== cloudBms.length) {
      writePatch.bookmarks = mergedBms.slice(0, 500);
      shouldWriteCloud = true;
    }

    // Ink/highlight annotations merge by page key
    const cloudAnn =
      prog.ink_annotations && typeof prog.ink_annotations === "object"
        ? (prog.ink_annotations as Record<string, StudioPageAnnotation[]>)
        : {};
    const desktopAnn =
      dBook.annotations && typeof dBook.annotations === "object" ? dBook.annotations : {};
    const mergedAnn: Record<string, StudioPageAnnotation[]> = { ...cloudAnn };
    let annChanged = false;
    for (const [pageKey, list] of Object.entries(desktopAnn)) {
      if (!Array.isArray(list)) continue;
      // Desktop uses 0-indexed page keys in annotations.json; normalize numeric keys cleanly
      const existing = mergedAnn[pageKey] ?? [];
      const byId = new Map<string, StudioPageAnnotation>();
      for (const item of [...existing, ...list]) {
        if (item && typeof item === "object" && item.id) byId.set(item.id, item);
      }
      if (byId.size !== existing.length) {
        mergedAnn[pageKey] = Array.from(byId.values());
        annChanged = true;
      }
    }
    if (annChanged) {
      writePatch.ink_annotations = mergedAnn;
      shouldWriteCloud = true;
    }

    if (shouldWriteCloud) {
      writePatch.updated_at = FieldValue.serverTimestamp();
      await progRef.set(writePatch, { merge: true });
    }

    // Page notes two-way merge via unified book_notes collection
    const desktopNotesRaw =
      dBook.notes && typeof dBook.notes === "object" ? dBook.notes : {};
    const dNotesSec = Number(dBook.notesUpdatedAt ?? 0);
    const notesSnap = await adminDb
      .collection("book_notes")
      .where("user_book", "==", `${ownerUid}_${bookId}`)
      .get();

    const cloudPageNotes: Record<string, { text: string; updatedSec: number; docId: string }> = {};
    let maxCloudNoteSec = 0;
    for (const nd of notesSnap.docs) {
      const ndata = nd.data() as Record<string, unknown>;
      const anchor = (ndata.anchor ?? {}) as Record<string, unknown>;
      const page1 = typeof anchor.page === "number" ? anchor.page : null;
      const bodyText = typeof ndata.body === "string" ? ndata.body.trim() : "";
      if (page1 !== null && page1 >= 1 && bodyText) {
        const page0Key = String(page1 - 1);
        const upMs =
          (ndata.updated_at as { toMillis?: () => number } | undefined)?.toMillis?.() ??
          (ndata.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ??
          0;
        const upSec = Math.floor(upMs / 1000);
        if (upSec > maxCloudNoteSec) maxCloudNoteSec = upSec;
        const prev = cloudPageNotes[page0Key];
        if (!prev || nd.id.startsWith(`${ownerUid}_desk_`) || upSec >= prev.updatedSec) {
          cloudPageNotes[page0Key] = { text: bodyText, updatedSec: upSec, docId: nd.id };
        }
      }
    }

    const mergedPageNotes: Record<string, string> = {};
    for (const [k, v] of Object.entries(cloudPageNotes)) {
      mergedPageNotes[k] = v.text;
    }

    for (const [page0Key, rawVal] of Object.entries(desktopNotesRaw)) {
      const page0 = Number(page0Key);
      if (!Number.isInteger(page0) || page0 < 0) continue;
      const text = typeof rawVal === "string" ? rawVal.trim() : "";
      const existingCloud = cloudPageNotes[page0Key];
      const noteDocId = `${ownerUid}_desk_${bookId}_p${page0 + 1}`;
      if (text) {
        if (!existingCloud || dNotesSec > existingCloud.updatedSec) {
          mergedPageNotes[page0Key] = text;
          if (existingCloud?.text !== text) {
            await adminDb
              .collection("book_notes")
              .doc(noteDocId)
              .set(
                {
                  user_id: ownerUid,
                  book_id: bookId,
                  user_book: `${ownerUid}_${bookId}`,
                  type: "reflection",
                  body: text,
                  anchor: {
                    medium: "pdf",
                    page: page0 + 1,
                    chapter_index: null,
                    chapter_title: null,
                    paragraph_index: null,
                    cfi: null,
                    cfi_range: null,
                    segment_index: null,
                    audio_seconds: null,
                  },
                  order: (page0 + 1) * 1000,
                  updated_at: FieldValue.serverTimestamp(),
                  ...(existingCloud ? {} : { created_at: FieldValue.serverTimestamp() }),
                },
                { merge: true },
              );
          }
        }
      }
    }

    // 3. Return cloud state to Desktop (converting 1-indexed web pages back to 0-indexed desktop pages)
    const finalPage1 = cloudWinsPlace ? cPage1 : dPage1;
    mergedBooks[did] = {
      libraryBookId: bookId,
      place: {
        page: Math.max(0, finalPage1 - 1),
        sentence: Number(
          cloudWinsPlace ? (prog.current_sentence ?? 0) : (dPlace.sentence ?? 0),
        ),
        word: cloudWinsPlace ? (prog.current_word ?? null) : (dPlace.word ?? null),
        updatedAt: Math.max(cloudUpdatedSec, dPlaceSec),
      },
      voice: String(
        writePatch.preferred_voice ?? prog.preferred_voice ?? dBook.voice ?? "Ava",
      ),
      voiceUpdatedAt: Math.max(cloudUpdatedSec, dVoiceSec),
      studied: unionStudied,
      studiedUpdatedAt: Math.max(cloudUpdatedSec, Number(dBook.studiedUpdatedAt ?? 0)),
      bookmarks: mergedBms.map((b) => ({
        page: Math.max(0, b.page - 1),
        title: b.title,
        createdAt: b.created_at_ms,
      })),
      bookmarksUpdatedAt: Math.max(cloudUpdatedSec, Number(dBook.bookmarksUpdatedAt ?? 0)),
      notes: mergedPageNotes,
      notesUpdatedAt: Math.max(maxCloudNoteSec, dNotesSec, cloudUpdatedSec),
      annotations: mergedAnn,
      annotationsUpdatedAt: Math.max(
        cloudUpdatedSec,
        Number(dBook.annotationsUpdatedAt ?? 0),
      ),
    };
  }

  return NextResponse.json({
    ok: true,
    platform: "my-library-studio",
    needUpload,
    needCover,
    matched: matchedBooksSummary,
    merged: {
      books: mergedBooks,
    },
  });
}
