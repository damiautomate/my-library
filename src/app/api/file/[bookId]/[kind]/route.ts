import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { isSafeDocId, verifyRequestUser, verifyShareGrant } from "@/lib/server-auth";
import {
  isChunkedManifestUrl,
  streamChunkedBookResponse,
} from "@/lib/chunked-file";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Books can be large; allow up to 5 minutes for the stream
export const maxDuration = 300;

type Kind = "pdf" | "epub" | "audio";

const CONTENT_TYPES: Record<Kind, string> = {
  pdf: "application/pdf",
  epub: "application/epub+zip",
  audio: "audio/mpeg",
};

const URL_FIELDS: Record<Kind, string> = {
  pdf: "pdf_url",
  epub: "epub_url",
  audio: "audio_summary_url",
};

// In-memory book file metadata cache (3 min TTL) so PDF.js byte-range requests
// avoid repeated Firestore hits while newly shared/re-uploaded books propagate quickly!
const BOOK_FILE_CACHE = new Map<
  string,
  { at: number; data: Record<string, unknown> }
>();
const BOOK_FILE_TTL_MS = 3 * 60 * 1000;

function isFirestoreQuotaErr(err: unknown): boolean {
  const e = err as { code?: number | string; message?: string; details?: string } | null;
  const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
  return e?.code === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(msg);
}

async function getBookMetaCached(
  bookId: string,
  forceRefresh = false,
): Promise<{ data: Record<string, unknown>; fromCache: boolean } | null> {
  const hit = BOOK_FILE_CACHE.get(bookId);
  if (!forceRefresh && hit && Date.now() - hit.at < BOOK_FILE_TTL_MS) {
    return { data: hit.data, fromCache: true };
  }
  try {
    const snap = await adminDb.collection("books").doc(bookId).get();
    if (!snap.exists) {
      BOOK_FILE_CACHE.delete(bookId);
      return null;
    }
    const data = (snap.data() ?? {}) as Record<string, unknown>;
    BOOK_FILE_CACHE.set(bookId, { at: Date.now(), data });
    return { data, fromCache: false };
  } catch (err) {
    if (hit && isFirestoreQuotaErr(err)) {
      // Serve slightly stale cached URL during transient Firestore Spark quota exhaustion
      return { data: hit.data, fromCache: true };
    }
    throw err;
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: { bookId: string; kind: string } },
) {
  if (!isSafeDocId(params.bookId)) {
    return NextResponse.json({ error: "Invalid bookId" }, { status: 400 });
  }
  const shareToken = req.nextUrl.searchParams.get("share");
  const viaShare = await verifyShareGrant(params.bookId, shareToken);

  let callerUid = "";
  let isAdmin = false;
  let canSeeLibrary = false;
  if (!viaShare) {
    const auth = await verifyRequestUser(req);
    if (auth instanceof NextResponse) return auth;
    callerUid = auth.uid;
    isAdmin = auth.isAdmin;
    canSeeLibrary = auth.canSeeLibrary;
  }

  const kind = params.kind as Kind;
  if (!["pdf", "epub", "audio"].includes(kind)) {
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  }

  const forceRefresh = Boolean(req.nextUrl.searchParams.get("r"));
  let metaRes: { data: Record<string, unknown>; fromCache: boolean } | null = null;
  try {
    metaRes = await getBookMetaCached(params.bookId, forceRefresh);
  } catch (err) {
    if (isFirestoreQuotaErr(err)) {
      return NextResponse.json(
        {
          error:
            "Firebase daily free-tier read quota reached; resets automatically at midnight Pacific Time (9:00 AM WAT).",
        },
        { status: 429 },
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Book lookup failed: ${msg}` }, { status: 503 });
  }

  if (!metaRes) {
    return NextResponse.json({ error: "Book not found" }, { status: 404 });
  }

  const canAccessBook = (b: Record<string, unknown>): boolean => {
    const isOwner = Boolean(callerUid && b.owner_uid === callerUid);
    const isSharedRecipient = Boolean(
      callerUid &&
        Array.isArray(b.shared_with) &&
        (b.shared_with as unknown[]).includes(callerUid),
    );
    const canReadViaLibrary = b.status === "published" && canSeeLibrary;
    return viaShare || isAdmin || isOwner || isSharedRecipient || canReadViaLibrary;
  };

  let book = metaRes.data;
  // If a cached entry rejects access or is missing the requested file URL, re-check Firestore once
  // so newly shared or freshly uploaded files work immediately without waiting for cache expiry.
  if (metaRes.fromCache && (!canAccessBook(book) || !book[URL_FIELDS[kind]])) {
    try {
      const fresh = await getBookMetaCached(params.bookId, true);
      if (!fresh) {
        return NextResponse.json({ error: "Book not found" }, { status: 404 });
      }
      book = fresh.data;
    } catch {
      // Keep cached record if Firestore is transiently unreachable
    }
  }

  if (!canAccessBook(book)) {
    return NextResponse.json({ error: "Not available" }, { status: 403 });
  }

  const fileUrl = book[URL_FIELDS[kind]] as string | undefined;
  if (!fileUrl) {
    return NextResponse.json(
      { error: `No ${kind} file for this book` },
      { status: 404 },
    );
  }

  const range = req.headers.get("range");
  const wantsDownload = req.nextUrl.searchParams.get("dl") === "1";
  const downloadHeaders: Record<string, string> = {};
  if (wantsDownload) {
    const title = (book.title as string) || "book";
    const ext = kind === "audio" ? "mp3" : kind;
    const filename = `${title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60)}.${ext}`;
    downloadHeaders["Content-Disposition"] = `attachment; filename="${filename}"`;
  }

  // Transparently stream chunked >10 MB books with full HTTP 206 byte-range support!
  if (isChunkedManifestUrl(fileUrl)) {
    try {
      return await streamChunkedBookResponse({
        manifestUrl: fileUrl,
        rangeHeader: range,
        contentType: CONTENT_TYPES[kind],
        extraHeaders: downloadHeaders,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return NextResponse.json({ error: `Chunked stream failed: ${msg}` }, { status: 502 });
    }
  }

  const upstreamHeaders: Record<string, string> = {};
  if (range) upstreamHeaders.Range = range;

  let upstream: Response;
  try {
    upstream = await fetch(fileUrl, {
      headers: upstreamHeaders,
      cache: "no-store",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Upstream file fetch failed: ${msg}` },
      { status: 502 },
    );
  }

  if (!upstream.ok && upstream.status !== 206) {
    return NextResponse.json(
      { error: `Upstream returned ${upstream.status}` },
      { status: 502 },
    );
  }

  const headers = new Headers();
  headers.set("Content-Type", CONTENT_TYPES[kind]);
  headers.set("Cache-Control", "private, max-age=3600");
  const len = upstream.headers.get("content-length");
  if (len) headers.set("Content-Length", len);
  const acceptRanges = upstream.headers.get("accept-ranges");
  if (acceptRanges) headers.set("Accept-Ranges", acceptRanges);
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers.set("Content-Range", contentRange);
  for (const [k, v] of Object.entries(downloadHeaders)) {
    headers.set(k, v);
  }

  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers,
  });
}
