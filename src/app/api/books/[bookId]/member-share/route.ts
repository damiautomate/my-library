import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { isSafeDocId, verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/books/[bookId]/member-share
 * Mutual peer-to-peer book sharing between members and admins:
 * - Admin can share/unshare any library or personal book with specific members.
 * - A member who uploaded a personal book (`owner_uid === caller.uid`) can share/unshare
 *   it with the admin or any other active member.
 * - A recipient can pass `{ leaveShare: true }` to remove a shared book from their own view.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { bookId: string } },
) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  const bookId = String(params.bookId || "").trim();
  if (!isSafeDocId(bookId)) {
    return NextResponse.json({ error: "Invalid bookId" }, { status: 400 });
  }

  let body: { sharedWith?: string[]; leaveShare?: boolean };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const bookRef = adminDb.collection("books").doc(bookId);
    const bookSnap = await bookRef.get();
    if (!bookSnap.exists) {
      return NextResponse.json({ error: "Book not found" }, { status: 404 });
    }
    const book = bookSnap.data() ?? {};

    // Allow a recipient to remove themselves from a shared book (only if actually shared with them)
    if (body.leaveShare === true) {
      const currentShared = Array.isArray(book.shared_with)
        ? (book.shared_with as unknown[])
        : [];
      if (currentShared.includes(caller.uid)) {
        await bookRef.update({
          shared_with: FieldValue.arrayRemove(caller.uid),
          updated_at: FieldValue.serverTimestamp(),
        });
      }
      return NextResponse.json({ ok: true, left: true });
    }

    const isOwner = Boolean(book.owner_uid && book.owner_uid === caller.uid);
    if (!caller.isAdmin && !isOwner) {
      return NextResponse.json(
        { error: "Only the book's owner or an admin can manage sharing for this book." },
        { status: 403 },
      );
    }

    const rawList = Array.isArray(body.sharedWith) ? body.sharedWith : [];
    const requested = Array.from(
      new Set(
        rawList
          .map((x) => String(x || "").trim())
          .filter((uid) => uid.length > 0 && uid.length <= 128 && uid !== book.owner_uid),
      ),
    ).slice(0, 150);

    // Filter to active non-disabled user UIDs only
    const validUids: string[] = [];
    if (requested.length > 0) {
      const usersSnap = await adminDb.collection("users").limit(250).get();
      const activeSet = new Set<string>();
      for (const u of usersSnap.docs) {
        if (u.data()?.disabled !== true) activeSet.add(u.id);
      }
      for (const uid of requested) {
        if (activeSet.has(uid)) validUids.push(uid);
      }
    }

    const patch: Record<string, unknown> = {
      shared_with: validUids,
      updated_at: FieldValue.serverTimestamp(),
    };
    if (!book.owner_name && caller.displayName) {
      const cleanOwner = caller.displayName.includes("@")
        ? caller.displayName.split("@")[0]
        : caller.displayName;
      patch.owner_name = cleanOwner.slice(0, 80);
    }

    await bookRef.update(patch);

    return NextResponse.json({
      ok: true,
      bookId,
      sharedWith: validUids,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[member-share] failed:", msg);
    return NextResponse.json(
      { error: `Could not update book sharing: ${msg}` },
      { status: 500 },
    );
  }
}
