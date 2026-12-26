import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { resolveBookSpiritualClassification } from "@/lib/spiritual-framework";
import type { BookDoc } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function requireAdmin(
  req: NextRequest,
): Promise<{ uid: string } | NextResponse> {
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
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `Invalid auth token: ${msg}` },
      { status: 401 },
    );
  }
  const u = await adminDb.collection("users").doc(decoded.uid).get();
  if (!u.exists || u.data()?.role !== "admin") {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  return { uid: decoded.uid };
}

/**
 * Deterministic, zero-cost backfill that saves `spiritual_pillars` and
 * `spiritual_subcategories` onto existing Chapel + Christian crossover books
 * that don't yet have explicit pillars stored in Firestore.
 * Uses Admin SDK so it works even before Firestore client rules are redeployed.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth instanceof NextResponse) return auth;

  let force = false;
  try {
    const body = (await req.json()) as { force?: boolean };
    force = Boolean(body?.force);
  } catch {
    // Empty body is fine
  }

  const snap = await adminDb.collection("books").get();
  const updates: Array<{
    id: string;
    title: string;
    pillars: string[];
    subcategories: string[];
  }> = [];

  for (const docSnap of snap.docs) {
    const data = docSnap.data() as Partial<BookDoc>;
    const inChapel = (data.rooms ?? []).includes("chapel");
    const isSecularOnly =
      (data.cultural_contexts ?? []).includes("secular") &&
      !(data.cultural_contexts ?? []).includes("christian");

    const resolved = resolveBookSpiritualClassification({
      title: data.title ?? "",
      subtitle: data.subtitle,
      authors: data.authors ?? [],
      description: data.description,
      rooms: data.rooms ?? [],
      life_domains: data.life_domains ?? [],
      cultural_contexts: data.cultural_contexts ?? [],
      outcomes: data.outcomes ?? [],
      spiritual_pillars: undefined,
      spiritual_subcategories: undefined,
    });

    const alreadyTagged =
      Array.isArray(data.spiritual_pillars) &&
      data.spiritual_pillars.length > 0;

    // Clean up any accidentally auto-tagged secular non-Chapel book (e.g. Pragmatism)
    if (alreadyTagged && !inChapel && isSecularOnly && !resolved.isSpiritualBook) {
      updates.push({
        id: docSnap.id,
        title: data.title ?? docSnap.id,
        pillars: [],
        subcategories: [],
      });
      continue;
    }

    if (alreadyTagged && !force) continue;

    if (resolved.isSpiritualBook && resolved.pillars.length > 0) {
      updates.push({
        id: docSnap.id,
        title: data.title ?? docSnap.id,
        pillars: resolved.pillars,
        subcategories: resolved.subcategories,
      });
    }
  }

  // Commit in chunks of 400 (Firestore batch limit is 500)
  for (let i = 0; i < updates.length; i += 400) {
    const chunk = updates.slice(i, i + 400);
    const batch = adminDb.batch();
    for (const u of chunk) {
      batch.update(adminDb.collection("books").doc(u.id), {
        spiritual_pillars: u.pillars,
        spiritual_subcategories: u.subcategories,
        updated_at: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }

  return NextResponse.json({
    ok: true,
    scanned: snap.size,
    updated: updates.length,
    sample: updates.slice(0, 10),
  });
}
