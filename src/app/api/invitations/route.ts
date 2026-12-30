import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { isSafeDocId, requireAdminUser } from "@/lib/server-auth";

// This route reads request headers (Authorization) and Firestore admin data,
// so it must run dynamically — never statically rendered at build time.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET — list all invitations (admin only)
export async function GET(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (auth instanceof NextResponse) return auth;

  const snap = await adminDb
    .collection("invitations")
    .orderBy("created_at", "desc")
    .get();
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return NextResponse.json({ items });
}

// POST — create a new invitation
export async function POST(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (auth instanceof NextResponse) return auth;

  let body: {
    email?: string;
    role?: "admin" | "member";
    can_see_library?: boolean;
    can_add_books?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const role: "admin" | "member" = body.role === "admin" ? "admin" : "member";
  const canSeeLibrary = role === "admin" ? true : body.can_see_library === true;
  const canAddBooks = role === "admin" ? true : body.can_add_books === true;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Invalid email" }, { status: 400 });
  }

  // Prevent duplicate pending invitations for the same email.
  const existing = await adminDb
    .collection("invitations")
    .where("email", "==", email)
    .where("status", "==", "pending")
    .limit(1)
    .get();
  if (!existing.empty) {
    return NextResponse.json(
      { error: "A pending invitation for this email already exists." },
      { status: 409 },
    );
  }

  const ref = await adminDb.collection("invitations").add({
    email,
    invited_by: auth.uid,
    role,
    can_see_library: canSeeLibrary,
    can_add_books: canAddBooks,
    status: "pending",
    created_at: FieldValue.serverTimestamp(),
  });
  return NextResponse.json({
    id: ref.id,
    email,
    role,
    can_see_library: canSeeLibrary,
    can_add_books: canAddBooks,
    status: "pending",
  });
}

// DELETE — revoke an invitation by ID (passed as ?id=)
export async function DELETE(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (auth instanceof NextResponse) return auth;

  const id = req.nextUrl.searchParams.get("id");
  if (!isSafeDocId(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const ref = adminDb.collection("invitations").doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
  }

  await ref.update({ status: "revoked" });
  return NextResponse.json({ ok: true });
}
