import * as crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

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
  kind?: "episode" | "listener" | "live_reply";
  listenerPrompt?: string;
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
    turnsMin: 14,
    turnsMax: 18,
    pacingGuide:
      "14 to 18 vibrant, interactive turns (~1,050–1,450 words total). Use dynamic accordion pacing: ~35% crisp 8–24 word cut-ins & pushbacks, ~45% lively 28–60 word co-thinking riffs, and ~20% earned 65–110 word deeper unpackings. NEVER put two 70+ word turns back-to-back!",
    maxTokens: 3200,
    twoAct: false,
  },
  deep: {
    turnsMin: 22,
    turnsMax: 28,
    pacingGuide:
      "22 to 28 electric, deeply interactive turns (~1,750–2,450 words total). Use NotebookLM-style accordion pacing: ~35% crisp 8–24 word cut-ins, finishing each other's metaphors, and sharp questions; ~45% 28–60 word back-and-forth riffing; and ~20% earned 65–115 word deep-breath insights (ALWAYS immediately reacted to by the other host). NEVER stack two long monologues back-to-back!",
    maxTokens: 4800,
    twoAct: false,
  },
  masterclass: {
    turnsMin: 36,
    turnsMax: 46,
    pacingGuide:
      "Unhurried two-act studio deep dive (36 to 46 vividly interactive turns total, ~3,200–4,400 words). Zero time cap — combine fierce real-time host chemistry (cut-ins, pushback, shared metaphors) with deep, life-shaping intellectual honesty.",
    maxTokens: 4500,
    twoAct: true,
  },
};

function scopeInstruction(scope: PodcastScope, scopeLabel: string): string {
  switch (scope) {
    case "whole_book":
      return `SOURCE SCOPE: WHOLE BOOK ("${scopeLabel || "Entire Book"}").
Synthesize the book's deepest unifying worldview — the hidden architecture connecting its opening tension to its final conclusion. Do NOT walk through chapters like a table of contents! Pull out the 3–4 load-bearing ideas that genuinely rewire how a person sees life, show how they collide, and wrestle with what it actually costs to live by them.`;
    case "selected_chapters":
      return `SOURCE SCOPE: SELECTED CHAPTERS ("${scopeLabel}").
Put the chosen chapters into live conversation with each other — surface the hidden link, escalation, or tension between them rather than recapping each chapter separately.`;
    case "highlights":
      return `SOURCE SCOPE: LISTENER'S PERSONAL HIGHLIGHTS & NOTES ("${scopeLabel || "My Highlights & Notes"}").
These exact lines stopped the listener in their tracks while reading! Spot the hidden pattern running through what they highlighted — what hunger, tension, or conviction connects them? Go two layers deeper, challenge where those insights get tested on a stressful weekday, and weave them into a genuine turning point.`;
    case "chapter":
      return `SOURCE SCOPE: FULL CHAPTER ("${scopeLabel}").
Engage the deepest core argument and spiritual/intellectual weight of this chapter — trace the real human problem it confronts, why shallow fixes fail, and what real transformation actually feels like.`;
    default:
      return `SOURCE SCOPE: CURRENT PASSAGE ("${scopeLabel}").
Zoom deep into the piercing reality hidden inside these pages — unpack the unspoken assumptions, clever counterfeits, and lived stakes buried inside the text.`;
  }
}

function styleInstruction(
  hostAName: string,
  hostBName: string,
  style: PodcastStyle,
): string {
  if (style === "quick_recap") {
    return `CONVERSATIONAL LENS: Razor-Sharp Clarity & First Principles.
Strip away every ounce of fluff to expose the core mental model underneath this text — why conventional instincts get it backwards, tested live between ${hostAName} and ${hostBName} until it clicks unmistakably.`;
  }
  if (style === "debate") {
    return `CONVERSATIONAL LENS: High-Voltage Honest Wrestling & Steel-Manning.
${hostAName} argues the boldest, most compelling version of the text's claim; ${hostBName} refuses easy slogans and interrupts with honest real-world pushback, psychological blind spots, and gritty "yeah, try saying that when..." counter-scenarios — sharpening each other until a harder-won truth emerges.`;
  }
  if (style === "coach") {
    return `CONVERSATIONAL LENS: From Admiring an Idea to Actually Living It.
Bridge the uncomfortable gap between nodding at a profound truth and living it on a chaotic Tuesday. ${hostAName} uncovers why good intentions quietly collapse under pressure; ${hostBName} pushes for concrete diagnostic self-questions and real-life friction tests.`;
  }
  return `CONVERSATIONAL LENS: NotebookLM+ Deep Studio Chemistry (Alive, Candid, Life-Transforming).
Two razor-sharp, deeply human co-hosts at live microphones who genuinely think BETTER together than either could alone. They riff, interrupt when a lightbulb hits, finish each other's metaphors, laugh gently at human blind spots, and push straight past surface clichés into ideas that genuinely change how you see your own life.`;
}

interface ProducerBrief {
  openingParadox: string;
  hiddenMechanisms: string[];
  vividAnalogies: string[];
  hostBChallenges: string[];
  groundedAnchors: string[];
  transformativeShift: string;
}

async function generateProducerBrief(opts: {
  bookTitle: string;
  authors: string[];
  scope: PodcastScope;
  scopeLabel: string;
  style: PodcastStyle;
  customFocus: string;
  excerpt: string;
  quality: PodcastQuality;
}): Promise<ProducerBrief | null> {
  const { bookTitle, authors, scope, scopeLabel, style, customFocus, excerpt, quality } = opts;
  const briefTier = quality === "fast" ? "fast" : "smart";

  const system = `You are the Senior Executive Producer for an extraordinary two-host audio show (NotebookLM-level conversational electricity + C.S. Lewis / Malcolm Gladwell intellectual depth).
Your job is PASS 1 ONLY: extract the non-obvious intellectual and emotional spine of the source text so our two hosts NEVER fall into summarizing or reciting a book report.

Respond ONLY with strict JSON matching:
{
  "openingParadox": "<1 crisp sentence: an arresting, slightly uncomfortable real-life contradiction or paradox hidden in this text so the hosts can open IN MEDIAS RES without any 'Today we are discussing...' intro>",
  "hiddenMechanisms": [
    "<deep non-obvious truth or clever human counterfeit exposed by the text 1>",
    "<deep non-obvious truth or root psychological/spiritual dynamic 2>",
    "<deep non-obvious truth 3>"
  ],
  "vividAnalogies": [
    "<unexpected, vivid modern-day everyday analogy or sensory metaphor that makes an abstract idea click immediately 1>",
    "<unexpected everyday modern analogy 2>"
  ],
  "hostBChallenges": [
    "<honest, gritty real-world objection or pushback Host B should hit Host A with mid-conversation 1>",
    "<sharp skeptical question or 'wait, what about...' tension 2>"
  ],
  "groundedAnchors": [
    "<short authentic concept, illustration, or phrase directly grounded in the source text 1>",
    "<short authentic anchor from the text 2>"
  ],
  "transformativeShift": "<the unforgettable shift in vision, posture, or lived habit the conversation should land on>"
}`;

  const user = [
    `Book: "${bookTitle}"${authors.length ? ` by ${authors.join(", ")}` : ""}`,
    `Scope: ${scope} — ${scopeLabel}`,
    `Lens: ${style}`,
    customFocus ? `Listener's Specific Focus: ${customFocus}` : "",
    `\nSOURCE TEXT:\n"""\n${excerpt.slice(0, 18000)}\n"""`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const raw = await complete({
      system,
      user,
      maxTokens: 900,
      tier: briefTier,
      jsonMode: true,
      temperature: 0.65,
      feature: "chapter-podcast-brief",
    });
    const parsed = parseAiJson(raw);
    const arr = (v: unknown) =>
      Array.isArray(v)
        ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 4)
        : [];
    const openingParadox = String(parsed.openingParadox ?? "").trim();
    const hiddenMechanisms = arr(parsed.hiddenMechanisms);
    if (!openingParadox && hiddenMechanisms.length === 0) return null;
    return {
      openingParadox,
      hiddenMechanisms,
      vividAnalogies: arr(parsed.vividAnalogies),
      hostBChallenges: arr(parsed.hostBChallenges),
      groundedAnchors: arr(parsed.groundedAnchors),
      transformativeShift: String(parsed.transformativeShift ?? "").trim(),
    };
  } catch (err) {
    console.warn("[chapter-podcast] Pass 1 producer brief skipped:", err instanceof Error ? err.message : err);
    return null;
  }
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
      ? `ACT 1 OF 2 (${turnsMin} to ${turnsMax} vividly interactive turns):
- Open IN MEDIAS RES right inside the human tension (NO "Welcome to..." intro!).
- Cover Movement 1 (The Uncomfortable Everyday Tension) and Movement 2 (Exposing the Clever Counterfeit & Root Mechanism) using lively NotebookLM accordion rhythm!
- End Act 1 right as ${hostBName} hits ${hostAName} with a sharp, unresolved real-world challenge that Act 2 will immediately jump onto — do NOT wrap up or summarize yet!`
      : actMode === "act2"
        ? `ACT 2 OF 2 — SEAMLESS CONTINUATION (${turnsMin} to ${turnsMax} vividly interactive turns):
- Continue IMMEDIATELY mid-conversation right off Act 1's final line below — ZERO re-introductions, ZERO "welcome back", ZERO recapping!
- Deliver Movement 3 (Honest Real-Life Friction, Steel-Manned Pushback & Vivid Modern Analogies) and Movement 4 (The Piercing Breakthrough Shift).
FINAL TURNS OF ACT 1 TO PICK UP IMMEDIATELY FROM:
${act1Tail ?? ""}`
        : `DEPTH & INTERACTIVE PACING: ${pacingGuide}`;

  const focusBlock = customFocus
    ? `\nLISTENER'S SPECIFIC QUESTION / ANGLE:\n"${customFocus}"\nWeave this directly into the beating heart of the dialogue!`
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
  "episodeTitle": "<evocative 4-9 word title capturing the real human tension>",
  "hook": "<1 sharp, intriguing sentence framing the episode's central paradox>",
  "takeaways": ["<deep non-obvious insight 1>", "<deep non-obvious insight 2>", "<deep non-obvious insight 3>", "<deep non-obvious insight 4>"],
  "turns": [
    { "speaker": "A", "text": "...", "highlight": false },
    { "speaker": "B", "text": "...", "highlight": true }
  ]
}`;

  return `You are writing PASS 2 — the LIVE UNSCRIPTED-FEELING STUDIO PERFORMANCE for a world-class two-host audio conversation.
Your mission is to combine **Google NotebookLM's famous alive, playful, ultra-interactive human chemistry** with **far deeper, more original, life-transforming substance** — NEVER alternating solo essays, and NEVER shallow book-report ping-pong!

=== ASYMMETRIC CO-HOST PERSONAS (CRITICAL — DO NOT MAKE THEM SOUND IDENTICAL!) ===
- Speaker "A" (${hostAName} — The Insightful Deep-Unpacker & Storyteller):
  Warm, observant, intellectually grounded, sees the hidden architecture beneath ordinary life and draws out the deepest meaning from the text. Builds vivid, concrete analogies and occasionally gets so passionate building a point that ${hostBName} has to jump in!
- Speaker "B" (${hostBName} — The Quick-Witted Co-Host, Audience Surrogate & Honest Challenger):
  Alert, emotionally candid, sharp-tongued in a warm way, grounded in Monday-morning reality. She **cuts in mid-thought** when a huge realization clicks, finishes ${hostAName}'s metaphors, pushes back with honest skepticism whenever an idea sounds too tidy or theoretical, and translates big concepts into visceral everyday moments that make the listener nod out loud!
- BOTH are deeply smart equals — neither is a passive "uh-huh" sidekick. They actively **co-think** in real time so insights emerge *between* them that neither one would have reached alone!

${scopeInstruction(scope, scopeLabel)}
${styleInstruction(hostAName, hostBName, style)}
${actRules}${focusBlock}

=== THE 6 NOTEBOOKLM+ INTERACTIVITY LAWS (FOLLOW STRICTLY!) ===

1. THE "ACCORDION" RHYTHM — ABSOLUTELY NO ALTERNATING ESSAYS!
   - HARD RULE: **NEVER write two consecutive turns over 65 words!** If Speaker A just took 80 words to unpack a deep thought, Speaker B MUST jump in with a tight 10–35 word reaction, interruption, pushback, or metaphor-twist — NEVER another 80-word essay!
   - Target mix across the episode:
     • ~35% **Crisp Interactive Volleys (8–24 words)**: Real cut-ins, finishing each other's thought, playful disbelief, sharp 1-sentence pushbacks, double-takes (*"Wait—stop right there. Say that again, because almost everyone walks straight past that."*, *"Oh, I hate how true that is. You literally just described my entire week."*, *"Hold on, ${hostAName} — are you saying the discipline itself becomes the hiding place?"*).
     • ~45% **Lively Co-Thinking Riffs (28–60 words)**: Trading angles, testing an analogy, poking holes in a comforting excuse, tossing the ball back and forth.
     • ~20% **Earned Deep-Breath Unpackings (65–115 words)**: Only when a host has *earned* the floor (usually triggered by the other host's question!) to deliver a profound, life-altering insight or vivid modern illustration.

2. THE 85% DIRECT-PICKUP RULE (PROVE THEY ARE ACTUALLY LISTENING TO EACH OTHER!):
   - At least 85% of turns MUST directly grab, echo, twist, question, or build straight off a specific word, image, or tension from the *other* host's immediately preceding sentence!
   - NEVER let Speaker B ignore what Speaker A just said just to introduce an unrelated point from the book.

3. REAL EM-DASH INTERRUPTIONS & CO-COMPLETIONS (3 TO 5 TIMES PER EPISODE):
   - Have one host build momentum and trail off with an em-dash ("—"), and the other host jumps straight onto the sentence and completes or pivots it!
   - Example:
     A: "...and the wild part is, you can stay busy doing all the right external things for ten years and never once—"
     B: "—never once actually let the truth touch the part of you that's afraid. Because busyness feels productive while keeping you completely safe."
   - Address each other by name (${hostAName}, ${hostBName}) naturally 3–5 times during moments of pushback, surprise, or realization.

4. NATURAL SPOKEN HUMAN CADENCE (100% TTS-SAFE!):
   - Write strictly for spoken neural voices: natural contractions, occasional self-corrections (*"Wait, no—it's not even laziness, it's..."*), conversational pivots (*"Okay, hear me out on this..."*, *"I mean, think about what happens at 8 a.m. on a Monday..."*, *"Honestly, ${hostAName}, that's the part that got under my skin..."*, *"Wait a second..."*, *"Here's what's wild though..."*).
   - **STRICT TTS HYGIENE:** ZERO bracketed stage directions ([laughs], [chuckles], [sighs], [pause]), ZERO asterisks (*laughs*), ZERO markdown, ZERO emojis, ZERO speaker prefixes inside "text". Convey warmth, amusement, and urgency through natural spoken phrasing, dashes, ellipses, and crisp punctuation!

5. ZERO BOOK-REPORT SUMMARIZING & ZERO HOLLOW AI CLICHÉS:
   - NEVER write book-report narration: *"The author kicks off by..."*, *"[Author] emphasizes that..."*, *"[Author] suggests..."*, *"[Author] stresses..."*, *"In this chapter we learn..."*, *"He also shares a story about..."*.
   - Spend 85% of the show living *inside* the ideas — probing human nature, testing real-life scenarios, exposing counterfeits — while staying 100% faithful to the core truth of the source text (mentioning the book/author naturally at most 2–3 times, never inventing fake quotes).
   - BANNED hollow AI openers: NEVER open a turn with "Right, and...", "Right!", "Exactly!", "Absolutely!", "100%!", "That's such a powerful...", "Here's what caught me off guard...", "It's fascinating how...", "That really hits home...", "Let's dive in...", "Welcome to...".

6. OPEN IN MEDIAS RES & LAND WITH WEIGHT:
   - Turn 1 starts IMMEDIATELY inside an arresting human observation, paradox, or lived question — NO throat-clearing intro!
   - Mark 3 to 5 truly unforgettable, life-shaping turns with "highlight": true.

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
    if (txt.length < 6) continue;
    const sp: "A" | "B" =
      String(t?.speaker ?? "").trim().toUpperCase() === "B" ? "B" : "A";
    out.push({ speaker: sp, text: txt, highlight: Boolean(t?.highlight), kind: "episode" });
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
  let callerUid = "";
  if (req.headers.get("x-sync-token")) {
    const verified = await verifyDesktopSyncRequest(req);
    if (verified instanceof NextResponse) return verified;
    callerUid = verified.ownerUid;
  } else {
    const caller = await verifyRequestUser(req);
    if (caller instanceof NextResponse) return caller;
    callerUid = caller.uid;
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

  const excerptHash = crypto
    .createHash("sha256")
    .update(excerpt)
    .digest("hex")
    .slice(0, 16);

  const cacheKey = [
    "v5",
    scope === "highlights" ? `user:${callerUid}` : "shared",
    bookTitle.toLowerCase(),
    scope,
    scopeLabel.toLowerCase(),
    scope === "section" ? String(Math.floor((page - 1) / 3)) : "0",
    excerptHash,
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

  // PASS 1 (Meta NotebookLlama / NotebookLM Producer Architecture):
  // Distill the non-obvious tensions, vivid modern analogies & Host B challenges first!
  const brief = await generateProducerBrief({
    bookTitle,
    authors,
    scope,
    scopeLabel,
    style,
    customFocus,
    excerpt,
    quality: spec.twoAct ? "fast" : quality,
  });

  const briefSection = brief
    ? `\nPRODUCER'S DEEP EPISODE BLUEPRINT (USE THIS AS YOUR INTELLECTUAL SPINE — BRING IT TO LIFE INTERACTIVELY!):\n${JSON.stringify(brief, null, 2)}\n`
    : "";

  const baseUserPrompt = [
    `Book: "${bookTitle}"${authors.length ? ` by ${authors.join(", ")}` : ""}`,
    `Scope: ${scopeLabel}`,
    `Hosts: Speaker A = ${hostAName} (Deep Unpacker/Storyteller), Speaker B = ${hostBName} (Quick-Witted Co-Host/Challenger)`,
    customFocus ? `Listener's Guiding Question / Focus: ${customFocus}` : "",
    briefSection,
    `SOURCE TEXT (stay faithfully rooted in its real truth — DO NOT turn this into a book report!):\n"""\n${excerpt}\n"""`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    let episodeTitle = "";
    let hook = "";
    let takeaways: string[] = [];
    let turns: PodcastTurn[] = [];

    // PASS 2: High-chemistry interactive studio performance (temperature 0.90 for natural spontaneity!)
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
        temperature: 0.9,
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
      // Unhurried 2-Act Interactive Masterclass (~3,200-4,400 words of alive co-thinking!)
      const act1Raw = await complete({
        system: buildSystemPrompt({
          hostAName,
          hostBName,
          style,
          scope,
          scopeLabel,
          pacingGuide: spec.pacingGuide,
          turnsMin: 18,
          turnsMax: 23,
          customFocus,
          actMode: "act1",
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: quality,
        jsonMode: true,
        temperature: 0.9,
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
          turnsMin: 18,
          turnsMax: 23,
          customFocus,
          actMode: "act2",
          act1Tail,
        }),
        user: baseUserPrompt,
        maxTokens: spec.maxTokens,
        tier: quality,
        jsonMode: true,
        temperature: 0.9,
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

    if (turns.length < 4) {
      throw new Error("AI produced too few dialogue turns");
    }

    const totalWords = turns.reduce(
      (sum, t) => sum + t.text.split(/\s+/).filter(Boolean).length,
      0,
    );
    const estimatedMinutes = Math.max(2, Math.round(totalWords / 155));

    const payload: ChapterPodcastPayload = {
      episodeTitle:
        episodeTitle.slice(0, 110) ||
        (scope === "whole_book"
          ? `Deep Conversation: ${bookTitle}`
          : `Thinking Deeply: ${scopeLabel}`),
      hook:
        hook.slice(0, 240) ||
        `${hostAName} & ${hostBName} unpack ${scopeLabel} live.`,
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
