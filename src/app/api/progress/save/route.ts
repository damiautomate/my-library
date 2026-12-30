import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function clampInt(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampFloat(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val)) return undefined;
  return Math.max(min, Math.min(max, Number(val.toFixed(2))));
}

/**
 * Authenticated, mobile-keepalive-safe progress persistence endpoint.
 * Guarantees reading position saves survive iOS Safari / Android Chrome tab closes,
 * app switches, and screen locks via `fetch(..., { keepalive: true })`.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;
    if (!uid) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
    }

    const bookId = typeof body.bookId === "string" ? body.bookId.trim() : "";
    if (!bookId || bookId.length > 200 || bookId.includes("/")) {
      return NextResponse.json({ ok: false, error: "Invalid bookId" }, { status: 400 });
    }

    const currentPage = clampInt(body.current_page, 1, 100000);
    let currentPercent = clampInt(body.current_percent, 0, 100);
    const currentSentence = clampInt(body.current_sentence, 0, 100000);
    const currentWord =
      body.current_word === null
        ? null
        : clampInt(body.current_word, 0, 100000);
    const currentVoiceSeconds = clampFloat(body.current_voice_seconds, 0, 86400);
    const minutesDelta = clampFloat(body.minutes_delta, 0, 720);
    const preferredVoice =
      typeof body.preferred_voice === "string" && body.preferred_voice.trim().length > 0
        ? body.preferred_voice.trim().slice(0, 120)
        : undefined;

    if (
      currentPage === undefined &&
      currentPercent === undefined &&
      currentSentence === undefined &&
      currentVoiceSeconds === undefined &&
      preferredVoice === undefined &&
      minutesDelta === undefined
    ) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const ref = adminDb.collection("reading_progress").doc(`${uid}_${bookId}`);
    const existingSnap = await ref.get();
    const existing = existingSnap.exists
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

    const existingRefl =
      existing?.completion_reflection &&
      typeof existing.completion_reflection === "object"
        ? (existing.completion_reflection as Record<string, unknown>)
        : null;
    const reflectionCompleted = Boolean(existingRefl?.completed_at);

    if (currentPercent !== undefined && !reflectionCompleted && currentPercent > 95) {
      currentPercent = 95;
    }

    const patch: Record<string, unknown> = {
      user_id: uid,
      book_id: bookId,
    };

    if (currentPage !== undefined) {
      patch.current_page = currentPage;
      const prevMax = Number(existing?.max_page_reached ?? existing?.current_page ?? 0);
      if (currentPage > prevMax) {
        patch.max_page_reached = currentPage;
      }
    }
    if (currentPercent !== undefined) {
      patch.current_percent = reflectionCompleted ? 100 : currentPercent;
    }
    if (currentSentence !== undefined) {
      patch.current_sentence = currentSentence;
    }
    if (currentWord !== undefined) {
      patch.current_word = currentWord;
    }
    if (currentVoiceSeconds !== undefined) {
      patch.current_voice_seconds = currentVoiceSeconds;
    }
    if (preferredVoice !== undefined) {
      patch.preferred_voice = preferredVoice;
    }
    if (minutesDelta !== undefined && minutesDelta > 0) {
      patch.total_minutes_spent = FieldValue.increment(minutesDelta);
    }

    const touchesLocation =
      currentPage !== undefined ||
      currentSentence !== undefined ||
      currentVoiceSeconds !== undefined;

    if (!existing) {
      patch.status = "currently_reading";
      patch.started_at = FieldValue.serverTimestamp();
      patch.last_read_at = FieldValue.serverTimestamp();
      if (patch.max_page_reached === undefined) {
        patch.max_page_reached = currentPage ?? 1;
      }
      if (patch.total_minutes_spent === undefined) {
        patch.total_minutes_spent = 0;
      }
    } else {
      if (existing.status === "want_to_read" || !existing.status) {
        patch.status = "currently_reading";
      }
      if (!existing.started_at) {
        patch.started_at = FieldValue.serverTimestamp();
      }
      if (touchesLocation) {
        patch.last_read_at = FieldValue.serverTimestamp();
      } else {
        patch.updated_at = FieldValue.serverTimestamp();
      }
    }

    await ref.set(patch, { merge: true });

    // Stamp today's reading_days cleanly on users/{uid}
    const today = new Date().toISOString().slice(0, 10);
    await adminDb
      .collection("users")
      .doc(uid)
      .set({ reading_days: FieldValue.arrayUnion(today) }, { merge: true })
      .catch(() => {});

    return NextResponse.json({
      ok: true,
      page: currentPage ?? existing?.current_page ?? 1,
    });
  } catch (err) {
    console.error("[api/progress/save] error:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Save failed" },
      { status: 500 },
    );
  }
}
