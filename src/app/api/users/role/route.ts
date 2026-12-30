import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import {
  invalidateMemberCache,
  isSafeDocId,
  requireAdminUser,
} from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RoleBody {
  /** UID of the user being modified. */
  uid?: string;
  /** New role (omit to leave unchanged). */
  role?: "admin" | "member";
  /** Set to true to suspend the user, false to re-enable. */
  disabled?: boolean;
  /** Toggle whether this member can see the shared library catalog. */
  can_see_library?: boolean;
  /** Toggle whether this member can upload their own personal books. */
  can_add_books?: boolean;
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (auth instanceof NextResponse) return auth;

  let body: RoleBody;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    body = parsed as RoleBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!isSafeDocId(body.uid)) {
    return NextResponse.json({ error: "Invalid uid" }, { status: 400 });
  }
  if (body.role !== undefined && body.role !== "admin" && body.role !== "member") {
    return NextResponse.json({ error: "Invalid role" }, { status: 400 });
  }
  if (body.disabled !== undefined && typeof body.disabled !== "boolean") {
    return NextResponse.json({ error: "Invalid disabled flag" }, { status: 400 });
  }
  if (
    body.role === undefined &&
    body.disabled === undefined &&
    typeof body.can_see_library !== "boolean" &&
    typeof body.can_add_books !== "boolean"
  ) {
    return NextResponse.json(
      { error: "Provide at least one field to update" },
      { status: 400 },
    );
  }

  try {
    const targetRef = adminDb.collection("users").doc(body.uid);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    const target = targetSnap.data() as { role?: "admin" | "member"; disabled?: boolean };

    // Safety: prevent removing the last active admin (while still allowing demotion of an already-disabled admin).
    const removingAdminPrivilege =
      (body.role === "member" || body.disabled === true) &&
      target.role === "admin";
    if (removingAdminPrivilege) {
      const adminsSnap = await adminDb
        .collection("users")
        .where("role", "==", "admin")
        .get();
      const otherActiveAdmins = adminsSnap.docs.filter(
        (d) => d.id !== body.uid && d.data().disabled !== true,
      );
      if (otherActiveAdmins.length === 0) {
        return NextResponse.json(
          {
            error:
              "Cannot demote or disable the only remaining active admin. Promote another member to admin first.",
          },
          { status: 409 },
        );
      }
    }

    const patch: Record<string, unknown> = {
      updated_at: FieldValue.serverTimestamp(),
    };
    if (body.role !== undefined) patch.role = body.role;
    if (body.disabled !== undefined) patch.disabled = body.disabled;
    if (typeof body.can_see_library === "boolean") {
      patch.can_see_library = body.can_see_library;
    }
    if (typeof body.can_add_books === "boolean") {
      patch.can_add_books = body.can_add_books;
    }
    await targetRef.update(patch);
    invalidateMemberCache(body.uid);

    // If disabling, also revoke the user's refresh tokens so they're signed out
    // of any other active sessions within an hour. ID tokens last up to 1 hour
    // but the client will pick up the disabled flag in real time via Firestore.
    if (body.disabled === true) {
      try {
        await adminAuth.revokeRefreshTokens(body.uid);
      } catch (err) {
        console.warn("[users/role] revokeRefreshTokens failed", err);
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[users/role] failed:", msg);
    return NextResponse.json(
      { error: `Could not update user role: ${msg}` },
      { status: 500 },
    );
  }
}
