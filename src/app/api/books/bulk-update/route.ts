import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { isSafeDocId, requireAdminUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_STATUSES = new Set(["published", "draft", "archived"] as const);

interface BulkUpdateBody {
  book_ids?: string[];
  status?: "published" | "draft" | "archived";
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (auth instanceof NextResponse) return auth;

  let body: BulkUpdateBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!Array.isArray(body.book_ids) || body.book_ids.length === 0) {
    return NextResponse.json({ error: "book_ids must be a non-empty array" }, { status: 400 });
  }
  if (!body.status || !ALLOWED_STATUSES.has(body.status)) {
    return NextResponse.json(
      { error: "status must be published, draft, or archived" },
      { status: 400 },
    );
  }
  if (body.book_ids.length > 500) {
    return NextResponse.json(
      { error: "Max 500 books per call" },
      { status: 400 },
    );
  }

  const validIds = Array.from(
    new Set(body.book_ids.filter((id): id is string => isSafeDocId(id))),
  );
  if (validIds.length === 0) {
    return NextResponse.json({ error: "No valid book_ids provided" }, { status: 400 });
  }

  // Firestore allows max 500 ops per WriteBatch; we're capped at 500 already.
  const batch = adminDb.batch();
  for (const id of validIds) {
    batch.update(adminDb.collection("books").doc(id), {
      status: body.status,
      updated_at: FieldValue.serverTimestamp(),
      ...(body.status === "published" ? { published_at: FieldValue.serverTimestamp() } : {}),
    });
  }
  await batch.commit();

  return NextResponse.json({ ok: true, updated: validIds.length });
}
