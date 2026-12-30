import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { isSafeDocId } from "@/lib/server-auth";
import { uploadBuffer } from "@/lib/cloudinary-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function handleCoverUpload(req: NextRequest) {
  const verified = await verifyDesktopSyncRequest(req);
  if (verified instanceof NextResponse) return verified;

  const bookId = (req.nextUrl.searchParams.get("bookId") ?? "").trim();
  if (!isSafeDocId(bookId)) {
    return NextResponse.json({ error: "Valid bookId query parameter is required" }, { status: 400 });
  }

  let imgBuf: Buffer;
  try {
    const ab = await req.arrayBuffer();
    if (!ab || ab.byteLength < 64) {
      return NextResponse.json({ error: "Empty or invalid cover image payload" }, { status: 400 });
    }
    if (ab.byteLength > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "Cover image exceeds 10 MB limit" }, { status: 413 });
    }
    imgBuf = Buffer.from(ab);
  } catch (err) {
    return NextResponse.json(
      { error: `Failed to read cover body: ${err instanceof Error ? err.message : String(err)}` },
      { status: 400 },
    );
  }

  const bookRef = adminDb.collection("books").doc(bookId);
  const snap = await bookRef.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Book not found" }, { status: 404 });
  }

  const contentType = (req.headers.get("content-type") ?? "image/jpeg").toLowerCase();
  const format = contentType.includes("png") ? "png" : "jpg";

  try {
    const uploaded = await uploadBuffer({
      buffer: imgBuf,
      folder: `my-library/books/${bookId}/cover`,
      public_id: `${bookId}-desktop-cover-${Date.now()}`,
      resource_type: "image",
      format,
    });

    await bookRef.update({
      cover_url: uploaded.secure_url,
      cover_public_id: uploaded.public_id,
      updated_at: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      ok: true,
      bookId,
      coverUrl: uploaded.secure_url,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[desktop-sync/cover] Cloudinary upload failed:", msg);
    return NextResponse.json({ error: `Cloudinary cover upload failed: ${msg}` }, { status: 502 });
  }
}

export async function PUT(req: NextRequest) {
  return handleCoverUpload(req);
}

export async function POST(req: NextRequest) {
  return handleCoverUpload(req);
}
