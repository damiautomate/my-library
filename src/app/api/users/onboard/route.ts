import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

// This route reads request headers and uses the Admin SDK at request time —
// never statically render.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/users/onboard
 *
 * Called by the client immediately after a successful Firebase Auth signup
 * (email/password OR Google). Validates the user's email against the
 * `invitations` allowlist:
 *
 *   - if a matching `pending` invitation exists:
 *       * creates users/{uid} with the invited role
 *       * marks the invitation `accepted`
 *       * returns 200 { role }
 *
 *   - if no invitation exists:
 *       * deletes the just-created auth user
 *       * returns 403
 *
 * Auth: requires a Bearer ID token from the just-signed-up user.
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") ?? "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : null;
  if (!idToken) {
    return NextResponse.json({ error: "Missing auth token" }, { status: 401 });
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    return NextResponse.json({ error: "Invalid auth token" }, { status: 401 });
  }
  const uid = decoded.uid;
  const email = (decoded.email ?? "").toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "No email on token" }, { status: 400 });
  }

  // Optional displayName passed from Sign Up form
  let requestedName = "";
  try {
    const body = (await req.json().catch(() => ({}))) as { displayName?: string };
    requestedName = String(body?.displayName ?? "").trim().slice(0, 80);
  } catch {}

  try {
    // If the user already has a users doc, this is a returning user. Just touch
    // last_active_at and return their role (unless suspended).
    const userRef = adminDb.collection("users").doc(uid);
    const existing = await userRef.get();
    if (existing.exists) {
      const existingData = existing.data() ?? {};
      if (existingData.disabled === true) {
        return NextResponse.json(
          { error: "This account has been suspended. Please contact the librarian." },
          { status: 403 },
        );
      }
      await userRef.update({ last_active_at: FieldValue.serverTimestamp() });
      const role = (existingData.role as "admin" | "member") ?? "member";
      return NextResponse.json({ role });
    }

    // Look up a pending invitation for this email.
    const inviteSnap = await adminDb
      .collection("invitations")
      .where("email", "==", email)
      .where("status", "==", "pending")
      .limit(1)
      .get();

    if (inviteSnap.empty) {
      // No invitation — revoke this auth account and reject.
      try {
        await adminAuth.deleteUser(uid);
      } catch {
        // best-effort cleanup; ignore failures
      }
      return NextResponse.json(
        {
          error:
            "No invitation found for this email. Please ask the librarian for an invite.",
        },
        { status: 403 },
      );
    }

    const invite = inviteSnap.docs[0];
    const inviteData = invite.data() as {
      invited_by: string;
      role: "admin" | "member";
      can_see_library?: boolean;
      can_add_books?: boolean;
    };
    const isInvitedAdmin = inviteData.role === "admin";
    const canSeeLibrary = isInvitedAdmin ? true : inviteData.can_see_library === true;
    const canAddBooks = isInvitedAdmin ? true : inviteData.can_add_books === true;

    const fallbackEmailName = (
      typeof decoded.firebase?.identities?.email?.[0] === "string"
        ? (decoded.firebase.identities.email[0] as string).split("@")[0]
        : email.split("@")[0]
    )
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();

    // Create users doc
    await userRef.set({
      uid,
      email,
      display_name: requestedName || decoded.name || fallbackEmailName || "Reader",
      photo_url: decoded.picture ?? null,
      role: inviteData.role,
      can_see_library: canSeeLibrary,
      can_add_books: canAddBooks,
      invited_by: inviteData.invited_by,
      reading_days: [],
      disabled: false,
      joined_at: FieldValue.serverTimestamp(),
      last_active_at: FieldValue.serverTimestamp(),
    });

    // Mark invitation accepted
    await invite.ref.update({
      status: "accepted",
      accepted_at: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ role: inviteData.role });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[users/onboard] failed:", msg);
    return NextResponse.json(
      { error: "Could not complete account onboarding. Please try again." },
      { status: 500 },
    );
  }
}
