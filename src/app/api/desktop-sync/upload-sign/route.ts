import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { adminDb } from "@/lib/firebase/admin";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/desktop-sync/upload-sign
 * Returns a short-lived Cloudinary direct-upload signature so Desktop Chapter
 * Reader Studio can upload PDFs > 4.5 MB directly to Cloudinary (bypassing
 * Vercel's 4.5 MB serverless request payload limit) and then finalize metadata
 * via a tiny JSON call to /api/desktop-sync/upload.
 */
export async function POST(req: NextRequest) {
  const verified = await verifyDesktopSyncRequest(req);
  if (verified instanceof NextResponse) return verified;

  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: "Cloudinary credentials missing on server" },
      { status: 500 },
    );
  }

  let body: { docId?: string; partCount?: number };
  try {
    body = (await req.json()) as { docId?: string; partCount?: number };
  } catch {
    body = {};
  }
  const docId = String(body.docId ?? "").trim();
  if (!docId) {
    return NextResponse.json(
      { error: "docId is required" },
      { status: 400 },
    );
  }
  const partCount = Math.max(
    1,
    Math.min(30, Math.round(Number(body.partCount ?? 1) || 1)),
  );

  // Reuse existing bookId if this desktop_doc_id already exists, else reserve one
  const existingSnap = await adminDb
    .collection("books")
    .where("desktop_doc_id", "==", docId)
    .limit(1)
    .get();
  const bookId = existingSnap.empty
    ? adminDb.collection("books").doc().id
    : existingSnap.docs[0].id;

  const folder = `my-library/books/${bookId}/pdf`;
  const stamp = Date.now();
  const publicId = `${bookId}-desktop-${stamp}.pdf`;
  const timestamp = Math.floor(Date.now() / 1000);

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  const signOne = (pid: string) =>
    cloudinary.utils.api_sign_request({ folder, public_id: pid, timestamp }, apiSecret);

  const signature = signOne(publicId);

  // Optional multi-part signatures for >9 MB PDFs (chunked into 8 MB raw parts + .mlchunk.json manifest)
  let parts: Array<{ public_id: string; signature: string }> | undefined;
  let manifest: { public_id: string; signature: string } | undefined;
  if (partCount > 1) {
    parts = [];
    for (let i = 0; i < partCount; i++) {
      const pid = `${bookId}-desktop-${stamp}-p${String(i).padStart(3, "0")}.bin`;
      parts.push({ public_id: pid, signature: signOne(pid) });
    }
    const manifestPid = `${bookId}-desktop-${stamp}.mlchunk.json`;
    manifest = { public_id: manifestPid, signature: signOne(manifestPid) };
  }

  return NextResponse.json({
    ok: true,
    bookId,
    signature,
    timestamp,
    api_key: apiKey,
    cloud_name: cloudName,
    folder,
    public_id: publicId,
    resource_type: "raw",
    upload_url: `https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`,
    ...(parts ? { parts, manifest } : {}),
  });
}
