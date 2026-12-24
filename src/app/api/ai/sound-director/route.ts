import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

type VibeBias = "balanced" | "lively" | "cinematic" | "calm";
type EnergyLevel = "calm" | "lively" | "dramatic";

const PRESET_CATEGORY: Record<string, string> = {
  // Epic Cinema & Drama (8)
  cinema_pulse: "cinema",
  heroic_strings: "cinema",
  mystery_thriller: "cinema",
  royal_fanfare: "cinema",
  scifi_odyssey: "cinema",
  cinema_piano_strings: "cinema",
  tribal_drums: "cinema",
  celtic_horizon: "cinema",
  // Lively & Energetic (9)
  afro_marimba: "lively",
  indie_strums: "lively",
  funky_rhodes: "lively",
  bright_piano_arp: "lively",
  adventure_quest: "lively",
  gospel_organ: "lively",
  whimsical_pizz: "lively",
  sunset_bossa: "lively",
  synthwave_drive: "lively",
  // Dramatic Story Scenes (5)
  storm_drama: "scene",
  epiphany_swell: "scene",
  noir_detective: "scene",
  heartbeat_tension: "scene",
  jazz_hop: "scene",
  // Keys & Piano (5)
  grand_keys: "keys",
  midnight_rhodes: "keys",
  soaking_keys: "keys",
  rain_piano: "keys",
  velvet_celesta: "keys",
  // Worship & Strings (5)
  sanctuary: "worship",
  cathedral_strings: "worship",
  golden_cello: "worship",
  celestial_shimmer: "worship",
  dawn_choir: "worship",
  // Chill & Lo-Fi (4)
  lofi_groove: "chill",
  lofi: "chill",
  cafe_jazz: "chill",
  synth_horizon: "chill",
  // Acoustic & Cozy (3)
  nylon_guitar: "acoustic",
  harp_kalimba: "acoustic",
  hearth_keys: "acoustic",
  // Nature & Focus (4)
  rain: "nature",
  night_storm: "nature",
  ocean: "nature",
  focus: "nature",
};

const VALID_SOUNDSCAPES = new Set<string>(Object.keys(PRESET_CATEGORY));

const TONE_FAMILIES: Record<string, string[]> = {
  conflict: ["tribal_drums", "cinema_pulse", "storm_drama", "heartbeat_tension", "synthwave_drive"],
  triumph: ["royal_fanfare", "heroic_strings", "gospel_organ", "celtic_horizon", "tribal_drums"],
  mystery: ["mystery_thriller", "noir_detective", "jazz_hop", "heartbeat_tension", "night_storm"],
  breakthrough: ["epiphany_swell", "cinema_piano_strings", "heroic_strings", "bright_piano_arp", "gospel_organ"],
  joy: ["afro_marimba", "whimsical_pizz", "gospel_organ", "sunset_bossa", "indie_strums"],
  momentum: ["synthwave_drive", "bright_piano_arp", "funky_rhodes", "tribal_drums", "cinema_pulse"],
  adventure: ["celtic_horizon", "adventure_quest", "heroic_strings", "indie_strums", "tribal_drums"],
  futuristic: ["synthwave_drive", "scifi_odyssey", "synth_horizon", "bright_piano_arp", "celestial_shimmer"],
  strategy: ["funky_rhodes", "jazz_hop", "sunset_bossa", "cafe_jazz", "midnight_rhodes"],
  prayer: ["gospel_organ", "soaking_keys", "dawn_choir", "cathedral_strings", "sanctuary"],
  tender: ["cinema_piano_strings", "golden_cello", "nylon_guitar", "hearth_keys", "rain_piano"],
  study: ["lofi_groove", "focus", "velvet_celesta", "lofi", "rain"],
};

const BIAS_ALLOWED_CATS: Record<VibeBias, Set<string>> = {
  balanced: new Set(["cinema", "lively", "scene", "keys", "worship", "chill", "acoustic", "nature"]),
  lively: new Set(["lively", "cinema", "scene", "chill"]),
  cinematic: new Set(["cinema", "scene", "worship"]),
  calm: new Set(["keys", "worship", "acoustic", "nature", "cinema", "chill"]),
};

interface CachedDirection {
  at: number;
  preset: string;
  category: string;
  mood: string;
  energy: EnergyLevel;
  reason: string;
  sceneAnalysis: string;
}

const SCORE_CACHE = new Map<string, CachedDirection>();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 500;

const DIRECTOR_SYSTEM = `You are a world-class film composer and audiobook Sound Director scoring a live book scene by scene.

CRITICAL RULE: Score the SPECIFIC emotional action happening in THIS passage RIGHT NOW — NOT the book's general shelf genre!
A spiritual book has fierce battle warnings, humorous testimonies, joyful praise, quiet prayer, practical checklists, and tender family stories.
A business book has crisis stories, bold wins, playful anecdotes, negotiation suspense, and deep focus frameworks.
NEVER repeat the same 2-3 tracks! Use the FULL palette of 43 soundscapes with genuine movie-like variety and emotional contrast.

Available soundscape IDs (43 total across 8 categories):

[cinema — Epic Cinema & Drama]
- cinema_pulse: Hans-style brass & driving 16th ostinato (high stakes, confrontation, urgency)
- heroic_strings: Sweeping rising orchestra & French horn (courage, big vision, inspiring biographies)
- mystery_thriller: Taut pizzicato bass & clockwork tension (secrets, hidden danger, deception, intrigue)
- royal_fanfare: Majestic brass & soft march pulse (victory, kingdom authority, overcoming, glory)
- scifi_odyssey: Vast cosmic synth & shimmering arp (science, cosmos, future tech, big ideas)
- cinema_piano_strings: Emotional film piano & swelling strings (poignant moments, grace, reflection, redemption)
- tribal_drums: Rhythmic taiko/djembe war drums & low horn (bold warfare, breakthrough push, raw energy)
- celtic_horizon: Soaring modal strings, frame drum & whistle (epic journeys, freedom, open skies, calling)

[lively — Lively & Energetic]
- afro_marimba: Joyful interlocking woody marimba & shaker (celebration, testimonies, fun, bright energy)
- indie_strums: Bright feel-good acoustic guitar strums (optimism, friendship, growth, sunny momentum)
- funky_rhodes: Playful neo-soul electric keys & bass (sharp business insights, charisma, lively teaching)
- bright_piano_arp: Fast sparkling running piano motion (action steps, habits, discipline, clarity, speed)
- adventure_quest: Plucked lute & lively frame drum (bold exploration, adventure, quests, travel)
- gospel_organ: Warm soulful B3 organ & joyful gospel turns (bold faith, encouragement, warmth, triumph)
- whimsical_pizz: Bouncy Pixar-style plucked strings & chimes (humor, witty analogies, light anecdotes, charm)
- sunset_bossa: Breezy syncopated nylon bossa nova (relaxed confidence, storytelling, enjoyable wisdom)
- synthwave_drive: Pulsing retro bass & lush stereo pads (momentum, focus sprints, modern energy, innovation)

[scene — Dramatic Story Scenes]
- storm_drama: Storm rain & driving low cello turns (climax warnings, crisis, storms, fierce trials)
- epiphany_swell: Sparkling piano blooming into choir & strings ("aha" revelations, rebirth, light breaking)
- noir_detective: Smoky city rain, walking bass & muted horn (gritty urban drama, confession, flaws, shadows)
- heartbeat_tension: Deep sub heartbeat pulse & crisp ticks (crucial choices, temptation, countdowns, inner battle)
- jazz_hop: Cool muted trumpet over warm brushed boom-bap (streetwise insight, late-night flow, sharp lessons)

[keys — Keys & Piano]
- grand_keys: Warm 8-bar concert piano (balanced prose)
- midnight_rhodes: Silky warm electric keys (evening strategy, executive calm)
- soaking_keys: Long devotional piano + pad (quiet prayer, intimate surrender)
- rain_piano: Cozy rainfall + felt piano (melancholy, quiet night reflection)
- velvet_celesta: Soft muted keys + glass bells (wonder, gentle wisdom, clarity)

[worship — Worship & Strings]
- sanctuary: Warm contemplative pad (deep meditation, sacred stillness)
- cathedral_strings: Lush bowed strings & organ (sacred awe, historic majesty)
- golden_cello: Expressive low solo cello (tenderness, grief, heartfelt emotion)
- celestial_shimmer: Airy ambient wash (awe, vast wonder, stillness)
- dawn_choir: Soft vocal pad (reverent awe, serenity)

[chill — Chill & Lo-Fi]
- lofi_groove: Rhodes & brushed study beat (modern practical reading)
- lofi: Electric chords & warm vinyl (relaxed thinking)
- cafe_jazz: Upright bass & lounge jazz (warm essays, conversation)
- synth_horizon: Warm analog polysynth (design, coding, tech)

[acoustic — Acoustic & Cozy]
- nylon_guitar: Fingerpicked acoustic (family, home, personal warmth)
- harp_kalimba: Organic harp & thumb piano (gentle morning fable)
- hearth_keys: Crackling fireplace & piano (cozy classics, timeless wisdom)

[nature — Nature & Focus]
- rain: Soft window rain (neutral deep focus)
- night_storm: Rain & distant thunder (heavy immersion)
- ocean: Rolling shoreline tide (calm pacing, rest)
- focus: Velvet brown noise (equations, math, heavy textbooks)

COOLDOWN RULE: You will be given recentPresets (already played recently) and recentCategories.
You MUST NOT choose any ID inside recentPresets unless literally zero other soundscapes fit, and you should strongly prefer a DIFFERENT category from the last 2 categories to give the listener fresh musical contrast!

Respond ONLY with strict JSON:
{
  "scene_analysis": "<1 concise sentence describing what happens in THIS passage>",
  "tone": "conflict|triumph|mystery|breakthrough|joy|momentum|adventure|futuristic|strategy|prayer|tender|study",
  "energy": "calm|lively|dramatic",
  "preset": "<exact_id>",
  "mood": "<2-3 vivid words>",
  "reason": "<5-9 word reason specific to this passage>"
}`;

function pickNonRepeating(
  pool: string[],
  cooldown: Set<string>,
  lastCat: string | null,
  hash: number,
  bias: VibeBias,
): string {
  const ordered = pool.map((_, i) => pool[(hash + i) % pool.length]);
  const allowedCats = BIAS_ALLOWED_CATS[bias];
  return (
    ordered.find((id) => !cooldown.has(id) && PRESET_CATEGORY[id] !== lastCat && allowedCats.has(PRESET_CATEGORY[id])) ??
    ordered.find((id) => !cooldown.has(id) && PRESET_CATEGORY[id] !== lastCat) ??
    ordered.find((id) => !cooldown.has(id)) ??
    ordered[0]
  );
}

function localFallback(
  bookTitle: string,
  chapterTitle: string,
  excerpt: string,
  recentPresets: string[],
  recentCategories: string[],
  vibeBias: VibeBias,
  page: number,
): CachedDirection {
  const weighted = `${chapterTitle} ${chapterTitle} ${chapterTitle} ${excerpt} ${excerpt} ${bookTitle}`.toLowerCase();
  const rules: Array<{ re: RegExp; tone: string; mood: string; energy: EnergyLevel; reason: string }> = [
    { re: /\b(warfare|battle|fight|enemy|satan|devil|sin|storm|crisis|warning|danger|attack|fear|darkness|rebel|bondage|trial)\b/g, tone: "conflict", mood: "High Drama", energy: "dramatic", reason: "Tension & confrontation in this passage" },
    { re: /\b(victory|triumph|glory|kingdom|throne|champion|overcome|authority|reign|crown|conquer|mighty|power|dominion|hero|rise)\b/g, tone: "triumph", mood: "Triumphant", energy: "dramatic", reason: "Victory & commanding authority" },
    { re: /\b(mystery|secret|hidden|shadow|crime|clue|investigate|betray|trap|doubt|deception|lie|whisper|unknown)\b/g, tone: "mystery", mood: "Suspenseful", energy: "dramatic", reason: "Mystery & tension beneath the lines" },
    { re: /\b(breakthrough|revelation|light|awaken|miracle|transform|vision|epiphany|destiny|heaven|glorious|discover|unlock|newness)\b/g, tone: "breakthrough", mood: "Breakthrough", energy: "dramatic", reason: "Uplifting revelation & clarity" },
    { re: /\b(joy|celebrat|laugh|abundance|harvest|gratitude|thank|fun|praise|rejoice|sing|dance|delight|blessing|humor|funny|smile)\b/g, tone: "joy", mood: "Joyful Groove", energy: "lively", reason: "Celebratory & uplifting section" },
    { re: /\b(action|momentum|growth|habit|sprint|execute|productiv|launch|discipline|build|create|goal|plan|choice|decide)\b/g, tone: "momentum", mood: "Forward Drive", energy: "lively", reason: "Active momentum & decisive action" },
    { re: /\b(adventure|journey|quest|explore|travel|path|mountain|eagle|fly|wings|courage|bold|brave)\b/g, tone: "adventure", mood: "Adventure", energy: "lively", reason: "Bold journey & exploration" },
    { re: /\b(future|science|space|tech|ai|innovat|universe|quantum|system|signal|design|code|software)\b/g, tone: "futuristic", mood: "Futuristic", energy: "lively", reason: "Forward-looking ideas & tech" },
    { re: /\b(business|finance|money|wealth|sales|marketing|startup|offer|company|client|revenue|leadership|negotiation)\b/g, tone: "strategy", mood: "Sharp Groove", energy: "lively", reason: "Business strategy & execution" },
    { re: /\b(prayer|pray|worship|holy spirit|grace|mercy|stillness|surrender|altar|devotion)\b/g, tone: "prayer", mood: "Devotional", energy: "calm", reason: "Warm prayerful atmosphere" },
    { re: /\b(story|family|friend|love|heart|mother|father|home|childhood|mercy|forgive|kindness)\b/g, tone: "tender", mood: "Warm Story", energy: "calm", reason: "Heartfelt narrative moment" },
    { re: /\b(math|calculus|equation|theorem|proof|circuit|engineering|exam|lecture|textbook)\b/g, tone: "study", mood: "Deep Study", energy: "calm", reason: "Focused analytical study" },
  ];
  let best = rules[5];
  let bestScore = 0;
  for (const r of rules) {
    const sc = (weighted.match(r.re) ?? []).length;
    if (sc > bestScore) { bestScore = sc; best = r; }
  }
  const h = Math.abs(
    Array.from(`${bookTitle}|${chapterTitle}|${Math.floor(page / 2)}|${vibeBias}`).reduce(
      (acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0,
      11,
    ),
  );
  const cooldown = new Set(recentPresets);
  const pool = TONE_FAMILIES[best.tone] ?? TONE_FAMILIES.momentum;
  const pick = pickNonRepeating(pool, cooldown, recentCategories[0] ?? null, h, vibeBias);
  return {
    at: Date.now(),
    preset: pick,
    category: PRESET_CATEGORY[pick] ?? "lively",
    mood: best.mood,
    energy: best.energy,
    reason: best.reason,
    sceneAnalysis: best.reason,
  };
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
    category?: string;
    chapterTitle?: string;
    page?: number;
    totalPages?: number;
    excerpt?: string;
    previousPreset?: string;
    recentPresets?: string[];
    recentCategories?: string[];
    previousMood?: string;
    vibeBias?: string;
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
  const excerpt = String(body.excerpt ?? "").trim().slice(0, 1500);
  const page = Math.max(1, Number(body.page ?? 1) || 1);
  const totalPages = Math.max(0, Number(body.totalPages ?? 0) || 0);
  const vibeBias: VibeBias =
    body.vibeBias === "lively" || body.vibeBias === "cinematic" || body.vibeBias === "calm"
      ? body.vibeBias
      : "balanced";
  const forceRefresh = Boolean(body.forceRefresh);
  const recentPresets = Array.from(
    new Set(
      [
        ...(Array.isArray(body.recentPresets) ? body.recentPresets : []),
        ...(body.previousPreset ? [body.previousPreset] : []),
      ]
        .map((x) => String(x || "").trim())
        .filter((x) => VALID_SOUNDSCAPES.has(x)),
    ),
  ).slice(0, 6);
  const recentCategories = (
    Array.isArray(body.recentCategories) ? body.recentCategories : []
  )
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .slice(0, 3);
  const previousMood = String(body.previousMood ?? "").trim().slice(0, 60);

  const cacheKey = `${bookTitle.toLowerCase()}|${chapterTitle.toLowerCase()}|${Math.floor((page - 1) / 2)}|${vibeBias}`;
  if (!forceRefresh) {
    const hit = SCORE_CACHE.get(cacheKey);
    const hitIsStaleRecent = hit ? recentPresets.slice(0, 3).includes(hit.preset) : false;
    if (hit && !hitIsStaleRecent && Date.now() - hit.at < CACHE_TTL_MS) {
      return NextResponse.json({
        ok: true,
        preset: hit.preset,
        category: hit.category,
        mood: hit.mood,
        energy: hit.energy,
        reason: hit.reason,
        sceneAnalysis: hit.sceneAnalysis,
        source: "ai",
        cached: true,
      });
    }
  }

  const biasInstruction =
    vibeBias === "lively"
      ? "MIX PREFERENCE: LIVELY — strongly favor upbeat, rhythmic, joyful, energetic grooves (lively, rhythmic cinema, jazz_hop)."
      : vibeBias === "cinematic"
        ? "MIX PREFERENCE: CINEMATIC — strongly favor movie-score drama, orchestral swells, war drums, suspense, and epic transitions (cinema, scene)."
        : vibeBias === "calm"
          ? "MIX PREFERENCE: CALM — favor gentle, reflective, acoustic, keys, tender cinema piano, and serene atmospheres."
          : "MIX PREFERENCE: BALANCED — dynamically mix lively grooves, cinematic drama, witty storytelling, and warm calm moments!";

  const positionHint =
    totalPages > 0 ? `Position: Page ${page} of ${totalPages} (${Math.round((page / totalPages) * 100)}% through book)` : `Page: ${page}`;

  const userPrompt = [
    `Book: "${bookTitle || "Untitled"}"${body.authors?.length ? ` by ${body.authors.slice(0, 3).join(", ")}` : ""}`,
    category ? `Book category/room: ${category}` : null,
    chapterTitle ? `Current chapter/section: ${chapterTitle}` : null,
    positionHint,
    biasInstruction,
    recentPresets.length
      ? `DO NOT REPEAT (recentPresets): ${recentPresets.join(", ")}`
      : null,
    recentCategories.length
      ? `Recently used categories (try a fresh contrast!): ${recentCategories.join(" -> ")}`
      : null,
    previousMood ? `Previous scene mood: ${previousMood}` : null,
    forceRefresh ? "Listener tapped RE-SCORE: pick a noticeably fresh, creative alternative fitting this passage!" : null,
    excerpt ? `Passage excerpt right now:\n"""\n${excerpt}\n"""` : null,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const raw = await complete({
      system: DIRECTOR_SYSTEM,
      user: userPrompt,
      maxTokens: 240,
      tier: "fast",
      jsonMode: true,
      temperature: 0.85,
      feature: "sound-director",
    });
    const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const parsed = JSON.parse(cleaned) as {
      scene_analysis?: string;
      tone?: string;
      energy?: string;
      preset?: string;
      mood?: string;
      reason?: string;
    };

    let preset = String(parsed.preset ?? "").trim();
    const tone = String(parsed.tone ?? "momentum").trim().toLowerCase();
    if (!VALID_SOUNDSCAPES.has(preset)) {
      throw new Error(`Invalid preset returned: ${preset}`);
    }

    // Hard server-side anti-clustering guard: if the LLM still repeated a recent track, rotate cleanly within the same emotional tone family!
    const cooldownSet = new Set(recentPresets.slice(0, 5));
    if (cooldownSet.has(preset)) {
      const pool = TONE_FAMILIES[tone] ?? TONE_FAMILIES.momentum;
      const hash = Math.abs(
        Array.from(`${bookTitle}|${chapterTitle}|${page}|${Date.now()}`).reduce(
          (a, c) => (a * 31 + c.charCodeAt(0)) | 0,
          17,
        ),
      );
      preset = pickNonRepeating(pool, cooldownSet, recentCategories[0] ?? null, hash, vibeBias);
    }

    const energy: EnergyLevel =
      parsed.energy === "dramatic" || parsed.energy === "lively" || parsed.energy === "calm"
        ? parsed.energy
        : "lively";
    const entry: CachedDirection = {
      at: Date.now(),
      preset,
      category: PRESET_CATEGORY[preset] ?? "cinema",
      mood: String(parsed.mood ?? "Dynamic Scene").trim().slice(0, 40) || "Dynamic Scene",
      energy,
      reason: String(parsed.reason ?? "Matched to current reading scene").trim().slice(0, 95),
      sceneAnalysis: String(parsed.scene_analysis ?? "").trim().slice(0, 180),
    };
    if (SCORE_CACHE.size >= CACHE_MAX) {
      const oldest = SCORE_CACHE.keys().next().value;
      if (oldest) SCORE_CACHE.delete(oldest);
    }
    SCORE_CACHE.set(cacheKey, entry);
    return NextResponse.json({
      ok: true,
      preset: entry.preset,
      category: entry.category,
      mood: entry.mood,
      energy: entry.energy,
      reason: entry.reason,
      sceneAnalysis: entry.sceneAnalysis,
      source: "ai",
    });
  } catch (err) {
    console.warn("[sound-director] falling back to local scene matcher:", err);
    const fb = localFallback(bookTitle, chapterTitle, excerpt, recentPresets, recentCategories, vibeBias, page);
    return NextResponse.json({
      ok: true,
      preset: fb.preset,
      category: fb.category,
      mood: fb.mood,
      energy: fb.energy,
      reason: fb.reason,
      sceneAnalysis: fb.sceneAnalysis,
      source: "local",
    });
  }
}
