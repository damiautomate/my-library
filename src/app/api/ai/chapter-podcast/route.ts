import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 45;

export type PodcastStyle = "deep_dive" | "quick_recap" | "debate";

export interface PodcastTurn {
  speaker: "A" | "B";
  text: string;
  highlight?: boolean;
}

export interface ChapterPodcastPayload {
  episodeTitle: string;
  hook: string;
  style: PodcastStyle;
  takeaways: string[];
  turns: PodcastTurn[];
}

const PODCAST_CACHE = new Map<string, { at: number; data: ChapterPodcastPayload }>();
const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const CACHE_MAX = 60;

function buildSystemPrompt(
  hostAName: string,
  hostBName: string,
  style: PodcastStyle,
): string {
  const styleBlock =
    style === "quick_recap"
      ? `FORMAT: Quick High-Signal Recap (7 to 9 lively turns, ~90 seconds spoken).
Get straight to the heart of these pages: the big thesis, the 2 sharpest insights, and one concrete takeaway.`
      : style === "debate"
        ? `FORMAT: Constructive Studio Debate (10 to 13 dynamic turns, ~2.5 minutes spoken).
${hostAName} passionately champions the author's boldest ideas from this chapter, while ${hostBName} plays sharp, thoughtful devil's advocate — testing those claims against real-life friction, edge cases, and practical obstacles before both converge on clear actionable wisdom.`
        : `FORMAT: NotebookLM-Style Deep Dive Audio Overview (11 to 14 natural turns, ~3 minutes spoken).
${hostAName} is the curious, insightful anchor who frames the author's core ideas and quotes striking lines; ${hostBName} brings vivid analogies, sharp follow-up questions, emotional warmth, and "wait, let's unpack that" reactions that make the chapter come alive.`;

  return `You are the executive producer of an acclaimed two-host book podcast (like Google NotebookLM's Audio Overview).
You script crisp, natural, unscripted-sounding spoken dialogue between two smart co-hosts:
- Speaker "A": ${hostAName}
- Speaker "B": ${hostBName}

${styleBlock}

CRITICAL RULES FOR GREAT AUDIO:
1. WRITE FOR THE EAR, NOT THE EYE:
   - Use contractions, crisp conversational rhythm, brief natural reactions ("Right, and here's what caught me off guard...", "Wait — pause on that line for a second...").
   - ZERO robotic intros like "Welcome to today's episode of...". Start IMMEDIATELY with a compelling hook about the actual chapter!
   - NEVER use stage directions, asterisks, brackets, markdown, or speaker labels inside "text" (the TTS engine reads "text" verbatim!).
2. STAY STRICTLY GROUNDED IN THE EXCERPT:
   - Reference actual concepts, phrases, examples, and arguments from the provided chapter pages. Do not invent stories not supported by the passage.
   - Keep each turn punchy: 1 to 3 crisp sentences (18 to 48 words per turn) so the back-and-forth flows with natural energy and zero monologuing.
3. MARK 2 TO 4 STANDOUT INSIGHT TURNS with "highlight": true (great lines the listener might save to their notes!).

Respond ONLY with strict JSON:
{
  "episodeTitle": "<short punchy 4-8 word episode title>",
  "hook": "<1 crisp sentence teaser of what the hosts unpack>",
  "takeaways": ["<takeaway 1>", "<takeaway 2>", "<takeaway 3>"],
  "turns": [
    { "speaker": "A", "text": "...", "highlight": false },
    { "speaker": "B", "text": "...", "highlight": true }
  ]
}`;
}

export async function POST(req: NextRequest) {
  if (req.headers.get("x-sync-token")) {
    const verified = await verifyDesktopSyncRequest(req);
    if (verified instanceof NextResponse) return verified;
  } else {
    const caller = await verifyRequestUser(req);
    if (caller instanceof NextResponse) return caller;
  }

  let body: {
    bookTitle?: string;
    authors?: string[];
    chapterTitle?: string;
    page?: number;
    excerpt?: string;
    hostAName?: string;
    hostBName?: string;
    style?: string;
    forceRefresh?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const bookTitle = String(body.bookTitle ?? "Untitled Book").trim().slice(0, 180);
  const authors = Array.isArray(body.authors)
    ? body.authors.map((a) => String(a).trim()).filter(Boolean).slice(0, 3)
    : [];
  const chapterTitle = String(body.chapterTitle ?? "").trim().slice(0, 180);
  const page = Math.max(1, Number(body.page ?? 1) || 1);
  const excerpt = String(body.excerpt ?? "").trim().slice(0, 6200);
  const hostAName = String(body.hostAName ?? "Andrew").trim().slice(0, 32) || "Andrew";
  const hostBName = String(body.hostBName ?? "Ava").trim().slice(0, 32) || "Ava";
  const style: PodcastStyle =
    body.style === "quick_recap" || body.style === "debate"
      ? body.style
      : "deep_dive";
  const forceRefresh = Boolean(body.forceRefresh);

  if (excerpt.length < 80) {
    return NextResponse.json(
      { error: "Not enough readable text on this chapter yet to generate a podcast discussion." },
      { status: 400 },
    );
  }

  const cacheKey = `${bookTitle.toLowerCase()}|${chapterTitle.toLowerCase()}|${Math.floor((page - 1) / 3)}|${style}|${hostAName}|${hostBName}`;
  if (!forceRefresh) {
    const hit = PODCAST_CACHE.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return NextResponse.json({ ok: true, ...hit.data, cached: true });
    }
  }

  const userPrompt = [
    `Book: "${bookTitle}"${authors.length ? ` by ${authors.join(", ")}` : ""}`,
    chapterTitle ? `Chapter / Section: "${chapterTitle}" (around page ${page})` : `Current section: around page ${page}`,
    `Hosts: Speaker A = ${hostAName}, Speaker B = ${hostBName}`,
    `\nCHAPTER PASSAGE EXCERPT:\n"""\n${excerpt}\n"""`,
  ].join("\n");

  try {
    const raw = await complete({
      system: buildSystemPrompt(hostAName, hostBName, style),
      user: userPrompt,
      maxTokens: 1650,
      tier: "fast",
      jsonMode: true,
      temperature: 0.78,
      feature: "chapter-podcast",
    });

    const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const match = stripped.match(/\{[\s\S]*\}/);
    const cleaned = match ? match[0] : stripped;
    const parsed = JSON.parse(cleaned) as {
      episodeTitle?: string;
      hook?: string;
      takeaways?: unknown[];
      turns?: Array<{ speaker?: string; text?: string; highlight?: boolean }>;
    };

    const rawTurns = Array.isArray(parsed.turns) ? parsed.turns : [];
    const turns: PodcastTurn[] = [];
    for (const t of rawTurns) {
      const txt = String(t?.text ?? "")
        .replace(/\*+/g, "")
        .replace(/\[[^\]]{1,30}\]/g, "")
        .replace(/^(?:Host\s*[AB]|Speaker\s*[AB]|[A-Z][a-z]+):\s*/i, "")
        .replace(/\s+/g, " ")
        .trim();
      if (txt.length < 6) continue;
      const sp: "A" | "B" =
        String(t?.speaker ?? "").trim().toUpperCase() === "B" ? "B" : "A";
      turns.push({ speaker: sp, text: txt, highlight: Boolean(t?.highlight) });
    }

    if (turns.length < 3) {
      throw new Error("AI produced too few dialogue turns");
    }

    const takeaways = (Array.isArray(parsed.takeaways) ? parsed.takeaways : [])
      .map((x) => String(x ?? "").trim())
      .filter(Boolean)
      .slice(0, 4);

    const payload: ChapterPodcastPayload = {
      episodeTitle:
        String(parsed.episodeTitle ?? "").trim().slice(0, 110) ||
        (chapterTitle ? `Unpacking ${chapterTitle}` : `Deep Dive: ${bookTitle}`),
      hook:
        String(parsed.hook ?? "").trim().slice(0, 220) ||
        `${hostAName} & ${hostBName} unpack the key lessons from page ${page}.`,
      style,
      takeaways,
      turns,
    };

    if (PODCAST_CACHE.size >= CACHE_MAX) {
      const oldest = PODCAST_CACHE.keys().next().value;
      if (oldest) PODCAST_CACHE.delete(oldest);
    }
    PODCAST_CACHE.set(cacheKey, { at: Date.now(), data: payload });

    return NextResponse.json({ ok: true, ...payload });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[chapter-podcast] generation failed:", msg);
    return NextResponse.json(
      { error: `Could not generate chapter podcast right now (${msg.slice(0, 120)})` },
      { status: 502 },
    );
  }
}
