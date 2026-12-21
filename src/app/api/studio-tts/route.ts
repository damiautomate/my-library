import { NextRequest, NextResponse } from "next/server";
import { STUDIO_VOICES } from "@/lib/studio-voices";
import { synthesizeWithFallback } from "@/lib/studio-tts-server";
import { verifyRequestUser, verifyShareGrant } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/studio-tts — Return available Studio Neural voices. */
export async function GET() {
  return NextResponse.json({ voices: STUDIO_VOICES });
}

/**
 * POST /api/studio-tts
 * Zero-cost Studio Neural speech synthesis with WordBoundary timing and
 * automatic cloud neural failover so voice never breaks on any server IP.
 */
export async function POST(req: NextRequest) {
  let body: {
    text?: string;
    voice?: string;
    speed?: number;
    bookId?: string;
    shareToken?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const viaShare = await verifyShareGrant(body.bookId, body.shareToken);
  if (!viaShare) {
    const caller = await verifyRequestUser(req);
    if (caller instanceof NextResponse) return caller;
  }

  const text = String(body.text ?? "").trim();
  if (!text) {
    return NextResponse.json({ error: "Text is required" }, { status: 400 });
  }
  if (text.length > 3600) {
    return NextResponse.json(
      { error: "Passage exceeds 3600 character single-chunk ceiling" },
      { status: 400 },
    );
  }

  try {
    const res = await synthesizeWithFallback({
      text,
      voice: body.voice,
      speed: body.speed,
    });

    return NextResponse.json({
      audioBase64: res.mp3.toString("base64"),
      mimeType: "audio/mpeg",
      duration: res.duration,
      words: res.words,
      wordStarts: res.wordStarts,
      voiceId: res.voiceId,
      speed: res.speed,
      engine: res.engine,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[studio-tts] synthesis error:", msg);
    return NextResponse.json({ error: msg }, { status: 503 });
  }
}
