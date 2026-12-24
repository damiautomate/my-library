import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const VALID_SOUNDSCAPES = new Set<string>([
  // Epic Cinema & Drama
  "cinema_pulse",
  "heroic_strings",
  "mystery_thriller",
  "royal_fanfare",
  "scifi_odyssey",
  // Lively & Energetic
  "afro_marimba",
  "indie_strums",
  "funky_rhodes",
  "bright_piano_arp",
  "adventure_quest",
  // Dramatic Story Scenes
  "storm_drama",
  "epiphany_swell",
  "noir_detective",
  "heartbeat_tension",
  // Keys & Piano
  "grand_keys",
  "midnight_rhodes",
  "soaking_keys",
  "rain_piano",
  "velvet_celesta",
  // Worship & Strings
  "sanctuary",
  "cathedral_strings",
  "golden_cello",
  "celestial_shimmer",
  "dawn_choir",
  // Chill & Lo-Fi
  "lofi_groove",
  "lofi",
  "cafe_jazz",
  "synth_horizon",
  // Acoustic & Cozy
  "nylon_guitar",
  "harp_kalimba",
  "hearth_keys",
  // Nature & Focus
  "rain",
  "night_storm",
  "ocean",
  "focus",
]);

interface CachedDirection {
  at: number;
  preset: string;
  mood: string;
  energy: "calm" | "lively" | "dramatic";
  reason: string;
}

const SCORE_CACHE = new Map<string, CachedDirection>();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 400;

const DIRECTOR_SYSTEM = `You are a master film composer and audiobook Sound Director.
Read the book title, chapter title, and current passage excerpt, and choose the SINGLE BEST background soundscape to score what is emotionally happening RIGHT NOW.

Do NOT lazily default to slow devotional piano for everything! Give the reader dynamic, exciting, movie-like variety across chapters — matching drama with drama, excitement with lively grooves, conflict with tension, victory with triumph, revelation with epiphany swells, strategy with sharp grooves, and prayerful stillness with worship/keys.

Available exact soundscape IDs:
CINEMA & DRAMA:
- cinema_pulse: Hans-style brass & driving 16th ostinato (conflict, warfare, sin, urgency, intense confrontation, high stakes)
- heroic_strings: Sweeping rising orchestra & French horn (courage, big vision, inspiring biographies, triumph)
- mystery_thriller: Taut pizzicato bass & clockwork tension (secrets, hidden danger, deception, investigation, suspense)
- royal_fanfare: Majestic brass & soft march pulse (victory, kingdom authority, overcoming, throne, conquest, glory)
- scifi_odyssey: Vast cosmic synth & shimmering arp (science, future, space, technology, systems, big ideas)

LIVELY & ENERGETIC:
- afro_marimba: Joyful interlocking woody groove & shaker (celebration, joy, abundance, laughter, lively mornings, fun)
- indie_strums: Bright feel-good acoustic strums (optimism, personal growth, friendship, road ahead, upbeat energy)
- funky_rhodes: Playful neo-soul electric keys & bass (business playbooks, marketing, persuasion, sharp modern ideas)
- bright_piano_arp: Fast sparkling running piano motion (momentum, action, habits, discipline, productivity, breakthroughs)
- adventure_quest: Plucked lute & lively frame drum (journeys, quests, boldness, exploration, adventure stories)

DRAMATIC SCENES:
- storm_drama: Storm rain & driving low cello turns (climax scenes, warnings, fierce trials, crisis, storm metaphors)
- epiphany_swell: Sparkling piano blooming into choir & strings (revelation, "aha" moments, transformation, light, miracles)
- noir_detective: Smoky city rain, walking bass & muted horn (gritty urban drama, crime, late-night reflection, flaws)
- heartbeat_tension: Sub heartbeat pulse & precision ticks (turning points, choices, countdowns, temptation, inner battle)

KEYS, WORSHIP, CHILL, ACOUSTIC & FOCUS:
- grand_keys: Warm 8-bar concert piano (general narrative, balanced prose)
- midnight_rhodes: Warm smooth electric keys (evening strategy, leadership)
- soaking_keys: Long devotional piano + pad (quiet prayer, intimate worship, surrender)
- rain_piano: Cozy rainfall + felt piano (reflective, melancholic, quiet night)
- velvet_celesta: Soft muted keys + glass bells (wisdom, wonder, gentle clarity)
- sanctuary: Warm contemplative pad (deep meditation, scripture)
- cathedral_strings: Lush bowed strings & organ (sacred awe, epic faith history)
- golden_cello: Expressive low solo cello (emotional depth, grief, tenderness)
- celestial_shimmer: Airy ambient wash (wonder, stillness, cosmos)
- dawn_choir: Soft vocal pad (reverent praise, serenity)
- lofi_groove: Rhodes & brushed study beat (focused modern study)
- lofi: Electric chords & warm vinyl (relaxed thinking)
- cafe_jazz: Upright bass & lounge jazz (conversation, essays, entrepreneurship)
- synth_horizon: Warm analog polysynth (design, coding, modern tech)
- nylon_guitar: Fingerpicked acoustic (warm personal stories, family, home)
- harp_kalimba: Organic harp & thumb piano (gentle morning, peaceful fable)
- hearth_keys: Crackling fireplace & piano (cozy classics, fireside wisdom)
- rain: Soft window rain (neutral deep focus)
- night_storm: Rain & distant thunder (heavy focus, blocking noise)
- ocean: Rolling shoreline tide (calm pacing, rest)
- focus: Velvet brown noise (math, engineering, equations, heavy textbooks)

Reply ONLY with valid JSON:
{"preset":"<exact_id>","mood":"<2-3 word scene mood>","energy":"calm|lively|dramatic","reason":"<4-8 word reason matching this passage>"}`;

function localFallback(
  bookTitle: string,
  chapterTitle: string,
  excerpt: string,
  previousPreset: string,
  page: number,
): CachedDirection {
  const weighted = `${chapterTitle} ${chapterTitle} ${chapterTitle} ${excerpt} ${excerpt} ${bookTitle}`.toLowerCase();
  const buckets: Array<{
    re: RegExp;
    mood: string;
    energy: "calm" | "lively" | "dramatic";
    reason: string;
    tracks: string[];
  }> = [
    { re: /\b(warfare|battle|fight|enemy|satan|devil|sin|storm|crisis|warning|danger|attack|fear|darkness|rebel|bondage|trial)\b/g, mood: "High Drama", energy: "dramatic", reason: "Tension & confrontation in this passage", tracks: ["cinema_pulse", "storm_drama", "heartbeat_tension"] },
    { re: /\b(victory|triumph|glory|kingdom|throne|champion|overcome|authority|reign|crown|conquer|mighty|power|dominion|hero|rise)\b/g, mood: "Triumphant", energy: "dramatic", reason: "Victory & commanding authority", tracks: ["royal_fanfare", "heroic_strings", "epiphany_swell"] },
    { re: /\b(mystery|secret|hidden|shadow|crime|clue|investigate|betray|trap|doubt|deception|lie|whisper|unknown)\b/g, mood: "Suspenseful", energy: "dramatic", reason: "Mystery & tension beneath the lines", tracks: ["mystery_thriller", "noir_detective", "heartbeat_tension"] },
    { re: /\b(breakthrough|revelation|light|awaken|miracle|transform|vision|epiphany|destiny|heaven|glorious|discover|unlock|newness)\b/g, mood: "Breakthrough", energy: "dramatic", reason: "Uplifting revelation & clarity", tracks: ["epiphany_swell", "heroic_strings", "bright_piano_arp"] },
    { re: /\b(joy|celebrat|laugh|abundance|harvest|gratitude|thank|fun|praise|rejoice|sing|dance|delight|blessing|bright)\b/g, mood: "Joyful Groove", energy: "lively", reason: "Celebratory & uplifting section", tracks: ["afro_marimba", "indie_strums", "bright_piano_arp"] },
    { re: /\b(action|momentum|growth|habit|sprint|execute|productiv|launch|discipline|build|create|goal|plan|choice|decide)\b/g, mood: "Forward Drive", energy: "lively", reason: "Active momentum & decisive action", tracks: ["bright_piano_arp", "funky_rhodes", "cinema_pulse"] },
    { re: /\b(adventure|journey|quest|explore|travel|path|mountain|eagle|fly|wings|courage|bold|brave)\b/g, mood: "Adventure", energy: "lively", reason: "Bold journey & exploration", tracks: ["adventure_quest", "heroic_strings", "indie_strums"] },
    { re: /\b(future|science|space|tech|ai|innovat|universe|quantum|system|signal|design|code|software)\b/g, mood: "Futuristic", energy: "lively", reason: "Forward-looking ideas & tech", tracks: ["scifi_odyssey", "synth_horizon", "bright_piano_arp"] },
    { re: /\b(business|finance|money|wealth|sales|marketing|startup|offer|company|client|revenue|leadership|negotiation)\b/g, mood: "Sharp Groove", energy: "lively", reason: "Business strategy & execution", tracks: ["funky_rhodes", "midnight_rhodes", "cafe_jazz"] },
    { re: /\b(prayer|pray|worship|holy spirit|grace|mercy|stillness|surrender|altar|devotion)\b/g, mood: "Devotional", energy: "calm", reason: "Quiet prayerful atmosphere", tracks: ["soaking_keys", "dawn_choir", "cathedral_strings"] },
    { re: /\b(math|calculus|equation|theorem|proof|circuit|engineering|exam|lecture|textbook)\b/g, mood: "Deep Study", energy: "calm", reason: "Focused analytical study", tracks: ["focus", "velvet_celesta", "rain_piano"] },
  ];

  let best = buckets[0];
  let bestScore = 0;
  for (const b of buckets) {
    const score = (weighted.match(b.re) ?? []).length;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  const h = Math.abs(
    Array.from(`${bookTitle}|${chapterTitle}|${Math.floor(page / 3)}`).reduce(
      (acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0,
      7,
    ),
  );
  if (bestScore > 0) {
    let pick = best.tracks[h % best.tracks.length];
    if (previousPreset && pick === previousPreset && best.tracks.length > 1) {
      pick = best.tracks[(h + 1) % best.tracks.length];
    }
    return {
      at: Date.now(),
      preset: pick,
      mood: best.mood,
      energy: best.energy,
      reason: best.reason,
    };
  }
  const defaults = ["bright_piano_arp", "heroic_strings", "indie_strums", "grand_keys"];
  return {
    at: Date.now(),
    preset: defaults[h % defaults.length],
    mood: "Dynamic Flow",
    energy: "lively",
    reason: "Lively soundtrack for this chapter",
  };
}

export async function POST(req: NextRequest) {
  // Support both Desktop Studio (X-Sync-Token) and Web App (Firebase ID Token)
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
    category?: string;
    chapterTitle?: string;
    page?: number;
    excerpt?: string;
    previousPreset?: string;
    forceRefresh?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const bookTitle = String(body.bookTitle ?? "").trim().slice(0, 200);
  const chapterTitle = String(body.chapterTitle ?? "").trim().slice(0, 200);
  const category = String(body.category ?? "").trim().slice(0, 120);
  const excerpt = String(body.excerpt ?? "").trim().slice(0, 1200);
  const previousPreset = String(body.previousPreset ?? "").trim();
  const page = Math.max(1, Number(body.page ?? 1) || 1);
  const forceRefresh = Boolean(body.forceRefresh);

  const cacheKey = `${bookTitle.toLowerCase()}|${chapterTitle.toLowerCase()}|${Math.floor((page - 1) / 3)}`;
  if (!forceRefresh) {
    const hit = SCORE_CACHE.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return NextResponse.json({
        ok: true,
        preset: hit.preset,
        mood: hit.mood,
        energy: hit.energy,
        reason: hit.reason,
        source: "ai",
        cached: true,
      });
    }
  }

  const userPrompt = [
    `Book: "${bookTitle || "Untitled"}"${body.authors?.length ? ` by ${body.authors.slice(0, 3).join(", ")}` : ""}`,
    category ? `Category/Room: ${category}` : null,
    chapterTitle ? `Current Chapter/Section: ${chapterTitle}` : null,
    `Page: ${page}`,
    previousPreset ? `Previously playing track: ${previousPreset} (pick something fresher if the scene energy shifted!)` : null,
    forceRefresh ? "Note: The listener requested a fresh alternative soundscape that still fits this exact scene." : null,
    excerpt ? `Passage excerpt:\n"""\n${excerpt}\n"""` : null,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const raw = await complete({
      system: DIRECTOR_SYSTEM,
      user: userPrompt,
      maxTokens: 160,
      tier: "fast",
      jsonMode: true,
    });
    const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const parsed = JSON.parse(cleaned) as {
      preset?: string;
      mood?: string;
      energy?: string;
      reason?: string;
    };
    const preset = String(parsed.preset ?? "").trim();
    if (!VALID_SOUNDSCAPES.has(preset)) {
      throw new Error(`Invalid preset returned: ${preset}`);
    }
    const energy: "calm" | "lively" | "dramatic" =
      parsed.energy === "dramatic" || parsed.energy === "lively" || parsed.energy === "calm"
        ? parsed.energy
        : "lively";
    const entry: CachedDirection = {
      at: Date.now(),
      preset,
      mood: String(parsed.mood ?? "Dynamic Scene").trim().slice(0, 40) || "Dynamic Scene",
      energy,
      reason: String(parsed.reason ?? "Matched to current reading scene").trim().slice(0, 90),
    };
    if (SCORE_CACHE.size >= CACHE_MAX) {
      const oldest = SCORE_CACHE.keys().next().value;
      if (oldest) SCORE_CACHE.delete(oldest);
    }
    SCORE_CACHE.set(cacheKey, entry);
    return NextResponse.json({
      ok: true,
      preset: entry.preset,
      mood: entry.mood,
      energy: entry.energy,
      reason: entry.reason,
      source: "ai",
    });
  } catch (err) {
    console.warn("[sound-director] falling back to local scene matcher:", err);
    const fb = localFallback(bookTitle, chapterTitle, excerpt, previousPreset, page);
    return NextResponse.json({
      ok: true,
      preset: fb.preset,
      mood: fb.mood,
      energy: fb.energy,
      reason: fb.reason,
      source: "local",
    });
  }
}
