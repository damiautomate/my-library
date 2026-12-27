import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export type PodcastStyle = "deep_dive" | "quick_recap" | "debate" | "coach";
export type PodcastScope =
  | "section"
  | "chapter"
  | "selected_chapters"
  | "highlights"
  | "whole_book";
export type PodcastLength = "short" | "standard" | "extended" | "long";

export interface PodcastTurn {
  speaker: "A" | "B";
  text: string;
  highlight?: boolean;
}

export interface ChapterPodcastPayload {
  episodeTitle: string;
  hook: string;
  style: PodcastStyle;
  scope: PodcastScope;
  scopeLabel: string;
  length: PodcastLength;
  estimatedMinutes: number;
  takeaways: string[];
  turns: PodcastTurn[];
}

const PODCAST_CACHE = new Map<string, { at: number; data: ChapterPodcastPayload }>();
const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const CACHE_MAX = 80;

const LENGTH_SPEC: Record<
  PodcastLength,
  {
    label: string;
    minutes: number;
    turnsMin: number;
    turnsMax: number;
    wordsPerTurn: string;
    maxTokens: number;
    twoAct: boolean;
  }
> = {
  short: {
    label: "~2 min Quick Episode",
    minutes: 2,
    turnsMin: 7,
    turnsMax: 9,
    wordsPerTurn: "18 to 38 words",
    maxTokens: 1350,
    twoAct: false,
  },
  standard: {
    label: "~4 min Standard Studio Episode",
    minutes: 4,
    turnsMin: 12,
    turnsMax: 15,
    wordsPerTurn: "22 to 52 words",
    maxTokens: 2100,
    twoAct: false,
  },
  extended: {
    label: "~7-8 min Extended Deep Dive",
    minutes: 8,
    turnsMin: 21,
    turnsMax: 26,
    wordsPerTurn: "26 to 62 words",
    maxTokens: 3600,
    twoAct: false,
  },
  long: {
    label: "~12-15 min Full Studio Show (2 seamless acts)",
    minutes: 13,
    turnsMin: 36,
    turnsMax: 44,
    wordsPerTurn: "28 to 68 words",
    maxTokens: 3400,
    twoAct: true,
  },
};

function scopeInstruction(scope: PodcastScope, scopeLabel: string): string {
  switch (scope) {
    case "whole_book":
      return `SCOPE: WHOLE BOOK OVERVIEW ("${scopeLabel || "Entire Book"}").
Weave the book's overarching big thesis, how its chapters build on one another from start to finish, the most memorable metaphors/stories across sections, and the lasting transformation the author wants for the reader.`;
    case "selected_chapters":
      return `SCOPE: SELECTED CHAPTERS ("${scopeLabel}").
Connect and compare the specific chapters chosen by the listener — trace how the themes across these chapters reinforce or sharpen each other.`;
    case "highlights":
      return `SCOPE: LISTENER'S PERSONAL HIGHLIGHTS & NOTES ("${scopeLabel || "My Highlights & Notes"}").
The provided text consists of passages the listener personally highlighted, boxed, or wrote reflections on! Celebrate what caught their eye, connect the dots between their saved quotes, deepen their reflections, and show how their chosen lines fit into an actionable blueprint.`;
    case "chapter":
      return `SCOPE: FULL CURRENT CHAPTER ("${scopeLabel}").
Cover the full arc of this chapter from its opening premise through its key illustrations to its conclusion — not just a single page.`;
    default:
      return `SCOPE: CURRENT SECTION ("${scopeLabel}").
Zoom closely into the immediate passage the listener is reading right now, unpacking the exact nuances, phrases, and practical insight in these pages.`;
  }
}

function styleInstruction(
  hostAName: string,
  hostBName: string,
  style: PodcastStyle,
): string {
  if (style === "quick_recap") {
    return `STYLE: High-Signal Executive Recap.
Cut straight to the sharpest insights, core principles, and crystal-clear takeaways with crisp momentum and zero fluff.`;
  }
  if (style === "debate") {
    return `STYLE: Constructive Studio Debate.
${hostAName} passionately champions the author's boldest claims from the text, while ${hostBName} plays sharp, empathetic devil's advocate — stress-testing those claims against real-life friction, edge cases, and hard objections before both converge on balanced wisdom.`;
  }
  if (style === "coach") {
    return `STYLE: Practical Action Coach.
Turn the author's ideas into concrete daily habits, real-world scenarios, reflection questions, and a simple "do this this week" game plan. ${hostAName} extracts the principle from the text; ${hostBName} translates it into step-by-step practice.`;
  }
  return `STYLE: NotebookLM-Style Deep Dive Audio Overview.
${hostAName} is the curious, perceptive anchor who frames the author's big ideas and quotes striking lines; ${hostBName} brings vivid analogies, "wait — pause on that!" reactions, emotional warmth, and surprising connections that make the material come alive.`;
}

function buildSystemPrompt(opts: {
  hostAName: string;
  hostBName: string;
  style: PodcastStyle;
  scope: PodcastScope;
  scopeLabel: string;
  turnsMin: number;
  turnsMax: number;
  wordsPerTurn: string;
  customFocus: string;
  actMode: "single" | "act1" | "act2";
  act1Tail?: string;
}): string {
  const {
    hostAName,
    hostBName,
    style,
    scope,
    scopeLabel,
    turnsMin,
    turnsMax,
    wordsPerTurn,
    customFocus,
    actMode,
    act1Tail,
  } = opts;

  const actRules =
    actMode === "act1"
      ? `ACT 1 OF 2 (OPENING & DEEP EXPLORATION — ${turnsMin} to ${turnsMax} turns):
- Start immediately with a magnetic opening hook and unpack the FIRST HALF of the material's core themes, stories, and tensions.
- End Act 1 on a natural mid-show bridge/cliffhanger question (do NOT wrap up or say goodbye yet — Act 2 continues seamlessly immediately after your last line!).`
      : actMode === "act2"
        ? `ACT 2 OF 2 (SEAMLESS CONTINUATION & FINALE — ${turnsMin} to ${turnsMax} turns):
- Pick up IMMEDIATELY in mid-conversation right after Act 1's final turns below — ZERO re-introductions, ZERO "welcome back", ZERO repeating points already covered!
- Unpack the SECOND HALF of the material, deeper implications, counter-examples, practical real-life application, and land a memorable closing takeaway.
FINAL TURNS OF ACT 1 TO CONTINUE FROM:
${act1Tail ?? ""}`
        : `EPISODE LENGTH: Produce ${turnsMin} to ${turnsMax} lively back-and-forth turns.`;

  const focusBlock = customFocus
    ? `\nLISTENER'S SPECIFIC FOCUS / INSTRUCTION:\n"${customFocus}"\nHonor this angle throughout the entire conversation!`
    : "";

  const jsonShape =
    actMode === "act2"
      ? `{
  "extraTakeaways": ["<optional 1-2 additional takeaways from Act 2>"],
  "turns": [
    { "speaker": "A", "text": "...", "highlight": false },
    { "speaker": "B", "text": "...", "highlight": true }
  ]
}`
      : `{
  "episodeTitle": "<short punchy 4-9 word episode title>",
  "hook": "<1 crisp sentence teaser of what the hosts unpack>",
  "takeaways": ["<takeaway 1>", "<takeaway 2>", "<takeaway 3>", "<optional takeaway 4>"],
  "turns": [
    { "speaker": "A", "text": "...", "highlight": false },
    { "speaker": "B", "text": "...", "highlight": true }
  ]
}`;

  return `You are the executive producer of an acclaimed two-host book podcast (like Google NotebookLM's Audio Overview).
You script crisp, natural, unscripted-sounding spoken dialogue between two smart co-hosts:
- Speaker "A": ${hostAName}
- Speaker "B": ${hostBName}

${scopeInstruction(scope, scopeLabel)}
${styleInstruction(hostAName, hostBName, style)}
${actRules}${focusBlock}

CRITICAL RULES FOR GREAT AUDIO:
1. WRITE FOR THE EAR, NOT THE EYE:
   - Use natural contractions, conversational rhythm, genuine reactions ("Hold on — read that line back for a second...", "Right, and that actually flips how most people think about it...").
   - ZERO robotic intros like "Welcome to today's episode of..." or "In this podcast we will discuss...". Jump straight into the idea!
   - NEVER include stage directions, asterisks, brackets, markdown, emojis, or speaker labels inside "text" (the neural TTS engine reads "text" verbatim!).
2. STAY STRICTLY GROUNDED IN THE PROVIDED MATERIAL:
   - Reference actual concepts, arguments, quotes, and examples from the text. Never fabricate stories not supported by the passage.
   - Keep each turn punchy & natural: ${wordsPerTurn} per turn so the back-and-forth flows dynamically with zero stiff monologues.
   - Alternate cleanly between Speaker "A" and Speaker "B" so it feels like a genuine dialogue.
3. MARK 2 TO 5 STANDOUT INSIGHT TURNS with "highlight": true (memorable lines worth saving to Book Notes!).

Respond ONLY with strict JSON matching:
${jsonShape}`;
}

function cleanTurns(
  rawTurns: unknown,
): PodcastTurn[] {
  if (!Array.isArray(rawTurns)) return [];
  const out: PodcastTurn[] = [];
  for (const item of rawTurns) {
    const t = item as { speaker?: string; text?: string; highlight?: boolean };
    const txt = String(t?.text ?? "")
      .replace(/\*+/g, "")
      .replace(/\[[^\]]{1,36}\]/g, "")
      .replace(/^(?:Host\s*[AB]|Speaker\s*[AB]|[A-Z][a-z]+):\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (txt.length < 6) continue;
    const sp: "A" | "B" =
      String(t?.speaker ?? "").trim().toUpperCase() === "B" ? "B" : "A";
    out.push({ speaker: sp, text: txt, highlight: Boolean(t?.highlight) });
  }
  return out;
}

function parseAiJson(raw: string): Record<string, unknown> {
  const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  const cleaned = match ? match[0] : stripped;
  return JSON.parse(cleaned) as Record<string, unknown>;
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
    scope?: string;
    scopeLabel?: string;
    length?: string;
    customFocus?: string;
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

  const scope: PodcastScope =
    body.scope === "section" ||
    body.scope === "chapter" ||
    body.scope === "selected_chapters" ||
    body.scope === "highlights" ||
    body.scope === "whole_book"
      ? body.scope
      : "chapter";

  const length: PodcastLength =
    body.length === "short" ||
    body.length === "standard" ||
    body.length === "extended" ||
    body.length === "long"
      ? body.length
      : body.style === "quick_recap"
        ? "short"
        : "standard";

  const style: PodcastStyle =
    body.style === "quick_recap" ||
    body.style === "debate" ||
    body.style === "coach"
      ? body.style
      : "deep_dive";

  const maxChars =
    scope === "whole_book"
      ? 40_000
      : scope === "selected_chapters"
        ? 30_000
        : scope === "chapter" || scope === "highlights"
          ? 20_000
          : 7_000;
  const excerpt = String(body.excerpt ?? "").trim().slice(0, maxChars);

  const scopeLabel =
    String(body.scopeLabel ?? "").trim().slice(0, 200) ||
    (scope === "whole_book"
      ? "Whole Book Overview"
      : scope === "highlights"
        ? "My Highlights & Notes"
        : chapterTitle || `Page ${page}`);

  const customFocus = String(body.customFocus ?? "").trim().slice(0, 300);
  const hostAName = String(body.hostAName ?? "Andrew").trim().slice(0, 32) || "Andrew";
  const hostBName = String(body.hostBName ?? "Ava").trim().slice(0, 32) || "Ava";
  const forceRefresh = Boolean(body.forceRefresh);

  if (excerpt.length < 60) {
    return NextResponse.json(
      {
        error:
          scope === "highlights"
            ? "Add a few highlights or notes in this book first so the hosts have material to discuss."
            : "Not enough readable text in this selection yet to generate a podcast discussion.",
      },
      { status: 400 },
    );
  }

  const cacheKey = [
    bookTitle.toLowerCase(),
    scope,
    scopeLabel.toLowerCase(),
    scope === "section" ? String(Math.floor((page - 1) / 3)) : "0",
    length,
    style,
    customFocus.toLowerCase(),
    hostAName,
    hostBName,
  ].join("|");

  if (!forceRefresh) {
    const hit = PODCAST_CACHE.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return NextResponse.json({ ok: true, ...hit.data, cached: true });
    }
  }

  const spec = LENGTH_SPEC[length];
  const baseUserPrompt = [
    `Book: "${bookTitle}"${authors.length ? ` by ${authors.join(", ")}` : ""}`,
    `Scope: ${scopeLabel}`,
    `Hosts: Speaker A = ${hostAName}, Speaker B = ${hostBName}`,
    customFocus ? `Listener Focus: ${customFocus}` : "",
    `\nSOURCE MATERIAL:\n"""\n${excerpt}\n"""`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    let episodeTitle = "";
    let hook = "";
    let takeaways: string[] = [];
    let turns: PodcastTurn[] = [];

    if (!spec.twoAct) {
      const raw = await complete({
        system: buildSystemPrompt({
          hostAName,
          hostBName,
          style,
          scope,
          scopeLabel,
          turnsMin: spec.turnsMin,
          turnsMax: spec.turnsMax,
          wordsPerTurn: spec.wordsPerTurn,
          customFocus,
          actMode: "single",
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: "fast",
        jsonMode: true,
        temperature: 0.78,
        feature: "chapter-podcast",
      });
      const parsed = parseAiJson(raw);
      turns = cleanTurns(parsed.turns);
      episodeTitle = String(parsed.episodeTitle ?? "").trim();
      hook = String(parsed.hook ?? "").trim();
      takeaways = (Array.isArray(parsed.takeaways) ? parsed.takeaways : [])
        .map((x) => String(x ?? "").trim())
        .filter(Boolean)
        .slice(0, 5);
    } else {
      // Seamless 2-act generation for 12-15 min full studio shows (~36-44 turns without truncation)
      const act1Raw = await complete({
        system: buildSystemPrompt({
          hostAName,
          hostBName,
          style,
          scope,
          scopeLabel,
          turnsMin: 18,
          turnsMax: 22,
          wordsPerTurn: spec.wordsPerTurn,
          customFocus,
          actMode: "act1",
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: "fast",
        jsonMode: true,
        temperature: 0.78,
        feature: "chapter-podcast",
      });
      const parsed1 = parseAiJson(act1Raw);
      const act1Turns = cleanTurns(parsed1.turns);
      episodeTitle = String(parsed1.episodeTitle ?? "").trim();
      hook = String(parsed1.hook ?? "").trim();
      takeaways = (Array.isArray(parsed1.takeaways) ? parsed1.takeaways : [])
        .map((x) => String(x ?? "").trim())
        .filter(Boolean)
        .slice(0, 4);

      const act1Tail = act1Turns
        .slice(-4)
        .map((t) => `${t.speaker === "A" ? hostAName : hostBName} (${t.speaker}): ${t.text}`)
        .join("\n");

      const act2Raw = await complete({
        system: buildSystemPrompt({
          hostAName,
          hostBName,
          style,
          scope,
          scopeLabel,
          turnsMin: 18,
          turnsMax: 22,
          wordsPerTurn: spec.wordsPerTurn,
          customFocus,
          actMode: "act2",
          act1Tail,
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: "fast",
        jsonMode: true,
        temperature: 0.78,
        feature: "chapter-podcast",
      });
      const parsed2 = parseAiJson(act2Raw);
      const act2Turns = cleanTurns(parsed2.turns);
      const extra = (
        Array.isArray(parsed2.extraTakeaways) ? parsed2.extraTakeaways : []
      )
        .map((x) => String(x ?? "").trim())
        .filter(Boolean);
      takeaways = [...takeaways, ...extra].slice(0, 5);
      turns = [...act1Turns, ...act2Turns];
    }

    if (turns.length < 3) {
      throw new Error("AI produced too few dialogue turns");
    }

    const totalWords = turns.reduce(
      (sum, t) => sum + t.text.split(/\s+/).filter(Boolean).length,
      0,
    );
    const estimatedMinutes = Math.max(1, Math.round(totalWords / 155));

    const payload: ChapterPodcastPayload = {
      episodeTitle:
        episodeTitle.slice(0, 110) ||
        (scope === "whole_book"
          ? `Full Book Breakdown: ${bookTitle}`
          : `Unpacking ${scopeLabel}`),
      hook:
        hook.slice(0, 220) ||
        `${hostAName} & ${hostBName} unpack ${scopeLabel}.`,
      style,
      scope,
      scopeLabel,
      length,
      estimatedMinutes,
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
      { error: `Could not generate podcast right now (${msg.slice(0, 120)})` },
      { status: 502 },
    );
  }
}
