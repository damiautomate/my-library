import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyRequestUser } from "@/lib/server-auth";
import { ROOM_KEYS, type Room } from "@/lib/taxonomy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/books/member-upload
 * Saves a member-uploaded personal book (`status: "personal"`, `owner_uid: caller.uid`)
 * once its PDF/EPUB (and optional cover) has been uploaded via signed Cloudinary upload.
 * Requires `caller.isAdmin || caller.canAddBooks`.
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
    authors?: string[];
    description?: string;
    room?: string;
    pageCount?: number;
    pdfUrl?: string;
    pdfPublicId?: string;
    epubUrl?: string;
    epubPublicId?: string;
    coverUrl?: string;
    coverPublicId?: string;
    sharedWith?: string[];
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const title = String(body.title ?? "").trim().slice(0, 240);
  if (!title) {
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

  const authors = (Array.isArray(body.authors) ? body.authors : [])
    .map((a) => String(a || "").trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 12);

  const validRoom: Room = (ROOM_KEYS as readonly string[]).includes(String(body.room || ""))
    ? (body.room as Room)
    : "workshop";

  const requestedShare = Array.isArray(body.sharedWith)
    ? Array.from(
        new Set(
          body.sharedWith
            .map((u) => String(u || "").trim())
            .filter((u) => u && u !== caller.uid && u.length <= 128),
        ),
      ).slice(0, 100)
    : [];

  const validSharedWith: string[] = [];
  if (requestedShare.length > 0) {
    const usersSnap = await adminDb.collection("users").limit(250).get();
    const activeSet = new Set(
      usersSnap.docs.filter((d) => d.data()?.disabled !== true).map((d) => d.id),
    );
    for (const u of requestedShare) {
      if (activeSet.has(u)) validSharedWith.push(u);
    }
  }

  const rawOwnerName = String(caller.displayName || "Member").trim();
  const ownerName = (rawOwnerName.includes("@") ? rawOwnerName.split("@")[0] : rawOwnerName).slice(0, 80);

  const bookRef =
    body.bookId && /^[A-Za-z0-9_-]{8,64}$/.test(body.bookId)
      ? adminDb.collection("books").doc(body.bookId)
      : adminDb.collection("books").doc();

  const pageCount = Math.max(0, Math.min(20000, Math.round(Number(body.pageCount || 0) || 0)));

  const docData: Record<string, unknown> = {
    title,
    authors,
    description: String(body.description ?? "").trim().slice(0, 4000) || undefined,
    language: "en",
    rooms: [validRoom],
    life_domains: ["learning_intellectual"],
    life_stages: ["skill_building"],
    reader_level: "intermediate",
    reading_modes: ["deep_study"],
    cultural_contexts: [],
    outcomes: [],
    fields: [],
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
  if (pageCount > 0) {
    docData.page_count = pageCount;
    docData.estimated_reading_time_hours = Math.max(1, Math.round((pageCount / 35) * 10) / 10);
  }

  // Strip undefined values before writing
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docData)) {
    if (v !== undefined) clean[k] = v;
  }

  await bookRef.set(clean);

  return NextResponse.json({
    ok: true,
    bookId: bookRef.id,
    title,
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
  if (!bookId) {
    return NextResponse.json({ error: "Missing bookId" }, { status: 400 });
  }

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
}
