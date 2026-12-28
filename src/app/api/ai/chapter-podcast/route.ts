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
export type PodcastLength =
  | "focused"
  | "deep"
  | "masterclass"
  // Legacy aliases accepted seamlessly for backwards compatibility
  | "short"
  | "standard"
  | "extended"
  | "long";
export type PodcastQuality = "flagship" | "synthesis" | "smart" | "fast";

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
  quality: PodcastQuality;
  estimatedMinutes: number;
  takeaways: string[];
  turns: PodcastTurn[];
}

const PODCAST_CACHE = new Map<string, { at: number; data: ChapterPodcastPayload }>();
const CACHE_TTL_MS = 4 * 60 * 60 * 1000;
const CACHE_MAX = 80;

type CanonicalDepth = "focused" | "deep" | "masterclass";

function normalizeDepth(raw: string | undefined, style: PodcastStyle): CanonicalDepth {
  if (raw === "focused" || raw === "short") return "focused";
  if (raw === "masterclass" || raw === "long") return "masterclass";
  if (raw === "deep" || raw === "standard" || raw === "extended") return "deep";
  if (style === "quick_recap") return "focused";
  return "deep";
}

const DEPTH_SPEC: Record<
  CanonicalDepth,
  {
    turnsMin: number;
    turnsMax: number;
    pacingGuide: string;
    maxTokens: number;
    twoAct: boolean;
  }
> = {
  focused: {
    turnsMin: 8,
    turnsMax: 11,
    pacingGuide:
      "8 to 11 rich, unhurried turns (total ~1,050–1,450 words). Let core arguments breathe (65–145 words on main thoughts; 25–65 words on probing follow-ups). Never rush into shallow 1-line ping-pong.",
    maxTokens: 2600,
    twoAct: false,
  },
  deep: {
    turnsMin: 12,
    turnsMax: 16,
    pacingGuide:
      "12 to 16 substantive, unhurried turns (total ~1,800–2,600 words). Let a speaker hold the floor for 75–175 words (4–8 crisp sentences) when developing a real line of thought, analogy, or honest life struggle — contrasted with sharp 25–75 word challenges, follow-up questions, and counter-angles. Follow ONE clear evolving thread so the listener never feels lost.",
    maxTokens: 4200,
    twoAct: false,
  },
  masterclass: {
    turnsMin: 22,
    turnsMax: 30,
    pacingGuide:
      "Unhurried two-act seminar (22 to 30 deeply developed turns total, ~3,400–4,800 words). Zero time cap — unpack every major tension, hidden assumption, real-world friction, counter-example, and lasting personal shift with complete intellectual honesty.",
    maxTokens: 4000,
    twoAct: true,
  },
};

function scopeInstruction(scope: PodcastScope, scopeLabel: string): string {
  switch (scope) {
    case "whole_book":
      return `SOURCE SCOPE: WHOLE BOOK ("${scopeLabel || "Entire Book"}").
Synthesize the book's deepest unifying worldview — the hidden architecture connecting its opening tension to its final conclusion. Do NOT walk through chapters one by one like a table of contents! Instead, pull out the 3–4 load-bearing ideas that genuinely reshape how a person sees life, show how they interlock, and wrestle with what it costs to live by them.`;
    case "selected_chapters":
      return `SOURCE SCOPE: SELECTED CHAPTERS ("${scopeLabel}").
Put the chosen chapters into deep conversation with each other — surface the hidden link, escalation, or tension between them rather than recapping each chapter separately.`;
    case "highlights":
      return `SOURCE SCOPE: LISTENER'S PERSONAL HIGHLIGHTS & NOTES ("${scopeLabel || "My Highlights & Notes"}").
These exact lines caught the listener's attention while reading! Notice the pattern in what moved them — what hunger, question, or conviction runs through their highlights? Go two layers deeper into the ideas they marked, challenge where those insights get tested in real life, and connect them into a cohesive personal turning point.`;
    case "chapter":
      return `SOURCE SCOPE: FULL CHAPTER ("${scopeLabel}").
Engage the deepest core argument and spiritual/intellectual weight of this chapter — trace the real human problem it confronts, why shallow answers fail, and what genuine transformation looks like.`;
    default:
      return `SOURCE SCOPE: CURRENT PASSAGE ("${scopeLabel}").
Zoom deep into the piercing reality hidden inside these pages — unpack the unspoken assumptions, everyday counterfeits, and lived implications buried inside the text.`;
  }
}

function styleInstruction(
  hostAName: string,
  hostBName: string,
  style: PodcastStyle,
): string {
  if (style === "quick_recap") {
    return `CONVERSATIONAL LENS: Sharp Clarity & First Principles.
Strip away all noise to uncover the single deepest truth underneath this text — why conventional thinking gets it backwards, and the clearest mental model the listener can carry out the door.`;
  }
  if (style === "debate") {
    return `CONVERSATIONAL LENS: Honest Intellectual Wrestling & Steel-Manning.
${hostAName} makes the strongest, most compelling case for the text's radical claim; ${hostBName} refuses easy slogans and presses with genuine real-world friction, honest doubts, psychological blind spots, and tough "what if" scenarios — not to score points, but so both arrive at a harder-won, more authentic truth.`;
  }
  if (style === "coach") {
    return `CONVERSATIONAL LENS: Deep Inner Transformation to Lived Practice.
Bridge the painful gap between *admiring* a profound idea and actually *living* it on an ordinary Tuesday. ${hostAName} exposes why good intentions collapse under pressure; ${hostBName} helps trace concrete inward shifts, diagnostic self-questions, and durable practices that rewire daily habits.`;
  }
  return `CONVERSATIONAL LENS: Deep Soulful & Intellectual Exploration.
Two deeply thoughtful, widely read, emotionally honest friends sitting down with zero rush to genuinely think through the big truths stirred up by this passage. ${hostAName} has a gift for naming the hidden tension beneath ordinary life and tracing root causes; ${hostBName} brings razor-sharp distinctions, vivid lived metaphors, candid self-examination, and piercing follow-up questions that elevate the whole conversation.`;
}

function buildSystemPrompt(opts: {
  hostAName: string;
  hostBName: string;
  style: PodcastStyle;
  scope: PodcastScope;
  scopeLabel: string;
  pacingGuide: string;
  turnsMin: number;
  turnsMax: number;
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
    pacingGuide,
    turnsMin,
    turnsMax,
    customFocus,
    actMode,
    act1Tail,
  } = opts;

  const actRules =
    actMode === "act1"
      ? `ACT 1 OF 2 (${turnsMin} to ${turnsMax} deeply developed turns):
- Cover Movement 1 (The Uncomfortable Human Diagnosis) and Movement 2 (Exposing the Counterfeit & Tracing the Root Mechanism).
- End Act 1 on a genuine, unresolved intellectual/personal question that Act 2 will immediately wrestle with — do NOT wrap up or summarize yet!`
      : actMode === "act2"
        ? `ACT 2 OF 2 — SEAMLESS CONTINUATION (${turnsMin} to ${turnsMax} deeply developed turns):
- Continue IMMEDIATELY mid-thought right after Act 1's final turns below — ZERO re-introductions, ZERO "welcome back", ZERO repeating earlier arguments!
- Deliver Movement 3 (Honest Real-Life Friction, Hard Objections & Counter-Examples) and Movement 4 (The Piercing Reframing & Lasting Shift).
FINAL TURNS OF ACT 1 TO CONTINUE DIRECTLY FROM:
${act1Tail ?? ""}`
        : `DEPTH & PACING: ${pacingGuide}`;

  const focusBlock = customFocus
    ? `\nLISTENER'S SPECIFIC QUESTION / ANGLE:\n"${customFocus}"\nMake this the central compass of the entire conversation!`
    : "";

  const jsonShape =
    actMode === "act2"
      ? `{
  "extraTakeaways": ["<1-2 piercing distilled insights from Act 2>"],
  "turns": [
    { "speaker": "A", "text": "...", "highlight": false },
    { "speaker": "B", "text": "...", "highlight": true }
  ]
}`
      : `{
  "episodeTitle": "<evocative 4-9 word title that captures the real human tension>",
  "hook": "<1 sharp, thought-provoking sentence framing the central question>",
  "takeaways": ["<deep non-obvious insight 1>", "<deep non-obvious insight 2>", "<deep non-obvious insight 3>", "<deep non-obvious insight 4>"],
  "turns": [
    { "speaker": "A", "text": "...", "highlight": false },
    { "speaker": "B", "text": "...", "highlight": true }
  ]
}`;

  return `You are producing a genuinely remarkable, intellectually serious, life-transforming two-person audio conversation — like two deeply wise, articulate friends (think C.S. Lewis, Tim Keller, Malcolm Gladwell, and an honest investigative thinker over late-night coffee) wrestling together with the deepest ideas sparked by a book.

CO-HOSTS:
- Speaker "A": ${hostAName}
- Speaker "B": ${hostBName}

${scopeInstruction(scope, scopeLabel)}
${styleInstruction(hostAName, hostBName, style)}
${actRules}${focusBlock}

=== WHAT MAKES THIS CONVERSATION EXTRAORDINARY (FOLLOW STRICTLY) ===

1. ZERO BOOK-REPORT SUMMARIZING:
   - DO NOT narrate what the author wrote sentence-by-sentence!
   - NEVER write lazy reportage like: "The author kicks off by...", "[Author] emphasizes that...", "[Author] suggests that...", "[Author] stresses that...", "In this chapter we learn...", "He also shares a story about...".
   - Instead, SPEAK FROM INSIDE THE IDEAS. Mention the author or a striking phrase from the text naturally and sparingly (at most 2–3 times in the whole episode) — spend 85% of the conversation actually *thinking*, probing *why* this is true in human nature, exposing the subtle ways people fool themselves, illustrating it with vivid concrete modern-life scenarios, and uncovering meaning that makes the listener stop and rethink their own life!

2. HARD BAN ON SHALLOW AI CLICHÉS & FAKE EXCITEMENT:
   - NEVER open a turn with ANY of these hollow crutches:
     "Right, and...", "Right!", "Exactly!", "Absolutely!", "100%!", "Wait—pause on that line...", "Here's what caught me off guard...", "That's such a powerful...", "It's fascinating how...", "That really hits home...", "Let's dive in...", "Welcome to...".
   - Instead, open turns the way real brilliant people actually talk:
     • Going one layer deeper: "I think the trap is actually much subtler than laziness..."
     • Honest self-indictment: "What actually unsettled me sitting with this is how easily I mistake..."
     • Challenging an assumption: "Hold on though — if you actually try to live that out when your calendar is on fire..."
     • Sharp distinction: "There's a massive difference between admiring a fire from across the room and stepping close enough to be changed by it..."

3. CLEAR, FOLLOWABLE 4-MOVEMENT INTELLECTUAL ARC (NEVER RANDOM OR CHOPPY):
   Make the thread effortless and gripping to follow from beginning to end:
   - Movement 1 (The Real Tension): Start directly inside a relatable, slightly uncomfortable human reality the text exposes. Clearly name the big question we are really trying to solve.
   - Movement 2 (Beneath the Obvious): Peel back the surface. Expose the clever counterfeit people settle for instead of the real thing, and explain the deeper inner mechanism behind *why* it happens.
   - Movement 3 (Honest Friction & Pushback): Test the idea against real-world pain, distraction, fear, or skepticism. Let the hosts genuinely push each other with nuanced objections and concrete everyday illustrations.
   - Movement 4 (The Transformative Shift): Bring every thread together into a clear, unforgettable shift in posture, vision, and lived action — honest, grounded, and deeply resonant.

4. LET THOUGHTS BREATHE (NO CHOPPY PING-PONG):
   - Do NOT chop every idea into tiny 20-word back-and-forth reactions!
   - Give speakers room to finish a complete, coherent line of thought (often 75 to 170 words, 4–7 well-crafted spoken sentences) when building an insight or illustration, balanced naturally with tighter 25–65 word questions, reframes, or pushbacks.
   - Write strictly for the spoken ear: natural contractions, clear logical transitions ("And notice what happens next when...", "Which brings me to the question I can't shake..."), ZERO markdown, ZERO asterisks, ZERO brackets, ZERO emojis, ZERO speaker labels inside "text".
   - Stay faithfully rooted in the actual substance and convictions of the provided text — deepen its meaning without distorting or contradicting its core truth, and never invent fake quotes.

5. MARK 3 TO 5 TRULY MEMORABLE, LIFE-SHAPING TURNS with "highlight": true.

Respond ONLY with strict JSON matching:
${jsonShape}`;
}

function cleanTurns(rawTurns: unknown): PodcastTurn[] {
  if (!Array.isArray(rawTurns)) return [];
  const out: PodcastTurn[] = [];
  for (const item of rawTurns) {
    const t = item as { speaker?: string; text?: string; highlight?: boolean };
    const txt = String(t?.text ?? "")
      .replace(/\*+/g, "")
      .replace(/\[[^\]]{1,40}\]/g, "")
      .replace(/^(?:Host\s*[AB]|Speaker\s*[AB]|[A-Z][a-z]+):\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (txt.length < 10) continue;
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
    quality?: string;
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

  const style: PodcastStyle =
    body.style === "quick_recap" ||
    body.style === "debate" ||
    body.style === "coach"
      ? body.style
      : "deep_dive";

  const depth: CanonicalDepth = normalizeDepth(body.length, style);
  const quality: PodcastQuality =
    body.quality === "flagship" ||
    body.quality === "synthesis" ||
    body.quality === "smart" ||
    body.quality === "fast"
      ? body.quality
      : "flagship";

  const maxChars =
    scope === "whole_book"
      ? 42_000
      : scope === "selected_chapters"
        ? 30_000
        : scope === "chapter" || scope === "highlights"
          ? 22_000
          : 8_000;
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
    "v3",
    bookTitle.toLowerCase(),
    scope,
    scopeLabel.toLowerCase(),
    scope === "section" ? String(Math.floor((page - 1) / 3)) : "0",
    depth,
    quality,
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

  const spec = DEPTH_SPEC[depth];
  const baseUserPrompt = [
    `Book: "${bookTitle}"${authors.length ? ` by ${authors.join(", ")}` : ""}`,
    `Scope: ${scopeLabel}`,
    `Hosts: Speaker A = ${hostAName}, Speaker B = ${hostBName}`,
    customFocus ? `Listener's Guiding Question / Focus: ${customFocus}` : "",
    `\nSOURCE TEXT TO THINK DEEPLY WITH (do NOT merely summarize — go beneath the surface into real, transformative thought):\n"""\n${excerpt}\n"""`,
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
          pacingGuide: spec.pacingGuide,
          turnsMin: spec.turnsMin,
          turnsMax: spec.turnsMax,
          customFocus,
          actMode: "single",
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: quality,
        jsonMode: true,
        temperature: 0.76,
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
      // Unhurried 2-Act Masterclass Seminar (~3,400-4,800 words of deep sustained thought)
      const act1Raw = await complete({
        system: buildSystemPrompt({
          hostAName,
          hostBName,
          style,
          scope,
          scopeLabel,
          pacingGuide: spec.pacingGuide,
          turnsMin: 11,
          turnsMax: 15,
          customFocus,
          actMode: "act1",
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: quality,
        jsonMode: true,
        temperature: 0.76,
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
        .slice(-3)
        .map(
          (t) =>
            `${t.speaker === "A" ? hostAName : hostBName} (${t.speaker}): ${t.text}`,
        )
        .join("\n\n");

      const act2Raw = await complete({
        system: buildSystemPrompt({
          hostAName,
          hostBName,
          style,
          scope,
          scopeLabel,
          pacingGuide: spec.pacingGuide,
          turnsMin: 11,
          turnsMax: 15,
          customFocus,
          actMode: "act2",
          act1Tail,
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: quality,
        jsonMode: true,
        temperature: 0.76,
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
    const estimatedMinutes = Math.max(2, Math.round(totalWords / 150));

    const payload: ChapterPodcastPayload = {
      episodeTitle:
        episodeTitle.slice(0, 110) ||
        (scope === "whole_book"
          ? `Deep Conversation: ${bookTitle}`
          : `Thinking Deeply: ${scopeLabel}`),
      hook:
        hook.slice(0, 240) ||
        `${hostAName} & ${hostBName} think deeply through ${scopeLabel}.`,
      style,
      scope,
      scopeLabel,
      length: depth,
      quality,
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
