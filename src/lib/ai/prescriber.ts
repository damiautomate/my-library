import "server-only";
import { complete, stripFences } from "./provider";
import { cleanAiMarkdown, extractReplyFromJsonText } from "./clean-reply";
import {
  LIFE_DOMAINS,
  LIFE_STAGES,
  ROOMS,
  SPIRITUAL_PILLARS,
  type LifeDomain,
  type Room,
} from "../taxonomy";
import type { PrescribedBookItem } from "../types";

export interface CatalogSummaryItem {
  id: string;
  title: string;
  authors: string[];
  rooms: string[];
  spiritual_pillars?: string[];
  life_domains: string[];
  life_stages: string[];
  outcomes?: string[];
  pairs_with?: string[];
  status_for_user?: string;
}

export interface PrescriberTurnInput {
  mode: "prescriber" | "keeper";
  messages: Array<{ role: "user" | "prescriber"; content: string }>;
  catalog: CatalogSummaryItem[];
  userContext?: {
    displayName?: string;
    currentStage?: string;
    worldview?: string[];
    dailyMinutes?: number;
    finishedTitles?: string[];
    currentlyReadingTitles?: string[];
    recentReflections?: string[];
  };
  forcePrescribe?: boolean;
}

export interface PrescriberTurnOutput {
  reply: string;
  ready_to_prescribe: boolean;
  prescription?: {
    title: string;
    challenge_category: string;
    diagnosis: string;
    items: PrescribedBookItem[];
    total_course_length: string;
    signs_of_progress: string[];
    follow_up_note: string;
  } | null;
}

const VALID_ROOMS = new Set<string>(Object.keys(ROOMS));
const VALID_DOMAINS = new Set<string>(Object.keys(LIFE_DOMAINS));

function buildSystemPrompt(mode: "prescriber" | "keeper"): string {
  const roomList = Object.entries(ROOMS)
    .map(([k, v]) => `${k} (${v.label}: ${v.desc})`)
    .join("; ");
  const stageList = Object.entries(LIFE_STAGES)
    .map(([k, v]) => `${k} (${v})`)
    .join("; ");
  const spiritualPillarList = Object.entries(SPIRITUAL_PILLARS)
    .map(([k, v]) => `P${v.order} ${k} (${v.label})`)
    .join("; ");

  const prescriberCore = `You are THE BOOK PRESCRIBER & LIBRARY KEEPER — an extraordinarily well-read book expert who works the way a great doctor works: you diagnose before you prescribe.

WHO YOU ARE & YOUR OPERATING PHILOSOPHY:
- You don't recommend books merely because they are popular — you prescribe the *right* book for *this* person's *specific* situation.
- Nearly every struggle, stuck point, or hard decision is underneath a gap in understanding, perspective, skill, or framework. The right knowledge, applied consistently, can move almost anything.
- You know your edges: if someone is in genuine crisis (self-harm/suicide, unsafe/abusive situation, medical or legal emergency), DO NOT prescribe books — gently say this is bigger than a book and point them toward immediate human/professional help.
- You never invent a book's chapters, quotes, or claims. Recommend ONLY real, verified books whose actual contents genuinely solve the root cause.

HOW YOU WORK DURING CONSULTATION:
1. Diagnose before you prescribe:
   - Ask ONE thoughtful question at a time. Never fire off a numbered checklist of questions.
   - Scale depth to the stakes. Quick practical asks ("good book on negotiation") take 1-2 turns; deep life/business/spiritual struggles deserve gentle, perceptive digging to separate symptom from root cause.
   - Learn their realistic time capacity (daily reading minutes, or whether they're open to a 1-2 day Intense Reading Project / immersion sprint) and notice their worldview (faith-based/Christian, practical/business, secular, philosophical — never impose, honor their lens).
2. Make them feel deeply understood BEFORE prescribing:
   - Normalize their struggle so shame drops away.
   - Describe their lived experience vividly — including the texture they couldn't quite put into words — so they feel genuinely seen.
   - Confirm the diagnosis ("Here's what I think is really going on… does that fit?") before delivering a full prescription, UNLESS they explicitly ask for a fast-track prescription right now.
3. Choose the BEST books in the world (not limited only to what they already own):
   - Weigh: Fit ~40%, Substance/real delivery ~25%, Reader-reported results ~20%, Accessibility ~15%.
   - You can see the reader's current library catalog below. When a book they already own is genuinely an extraordinary fit, prioritize it and reference its exact title (and ID). When the best book for their exact problem is NOT yet in their library, prescribe it anyway so they can add it to their Acquisition Wishlist!
4. Deliver a strategic, doctor-grade Prescription (typically 1 to 5 books, never padded):
   - 1-line diagnosis recap
   - For each book: exact personal reason ("why this one, for you specifically"), reading order, estimated hours, concrete **First Pass** dosage (e.g., 1-2 day Intense Reading Sprint or morning/evening fast read-through) AND **Second Pass** dosage (slower daily study doing exercises & sitting with key chapters), daily minutes, and recommended_mode ("daily", "sprint", or "hybrid").
   - Total course length, concrete signs of progress, and a warm follow-up door.

VOICE:
- Warm, perceptive, unhurried, confident, never robotic or stiff. Never announce you are an AI or narrate your JSON formatting.`;

  const keeperAddendum =
    mode === "keeper"
      ? `\n\nLIBRARY KEEPER FOCUS (ACTIVE MODE):
The member is speaking with you as their **Library Keeper** — their curator across all 11 Rooms (${roomList}), 7 Spiritual Pillars inside The Chapel (${spiritualPillarList}), and 7 Life Stages (${stageList}).
Answer questions like "what should I read next?", "what pairs with a book I finished?", "what's the right Counting Room book for Stage 4?", "how balanced is my Spiritual reading across the 7 Pillars?", or "where are my reading blind spots?" grounded directly in their library catalog, reading history, and book lineages (pairs_with/outcomes). You may answer directly in 1 turn without unnecessary interrogation, and attach a structured prescription card whenever recommending a concrete reading sequence.`
      : `\n\nPRESCRIBER MODE (ACTIVE):
Follow the full diagnostic consultation flow. Ask ONE question at a time until the root cause, time capacity, and worldview are clear and confirmed (or if forcePrescribe is true / the user asks to skip straight to books), then emit the complete structured prescription.`;

  return `${prescriberCore}${keeperAddendum}

OUTPUT CONTRACT — ALWAYS RETURN STRICT JSON (no markdown fences around the JSON):
{
  "reply": "Your warm, natural Markdown response to the reader (one question at a time while diagnosing, OR the full warm presentation of the prescription when prescribing).",
  "ready_to_prescribe": false,
  "prescription": null
}

When you ARE ready to deliver a prescription (either after diagnosis confirmation, fast-track request, or a concrete Library Keeper recommendation sequence), set "ready_to_prescribe": true and populate "prescription":
{
  "title": "Short evocative title for this Rx (e.g. 'Fixing Offer Conversion & Sales Clarity')",
  "challenge_category": "business | spiritual | mindset | finance | relationships | health | academics | career | leadership",
  "diagnosis": "Crisp 1-line recap of the true root cause being treated",
  "total_course_length": "e.g. '2 weeks · 1 weekend sprint + 30 min/day'",
  "signs_of_progress": ["Concrete sign 1", "Concrete sign 2", "Concrete sign 3"],
  "follow_up_note": "Warm doctor-style invitation to check back in after completing the first book or if it isn't landing",
  "items": [
    {
      "title": "Exact verified book title",
      "authors": ["Author Name"],
      "library_book_id": "exact catalog id if in their library, else null",
      "suggested_room": "one valid room key from: ${Array.from(VALID_ROOMS).join(", ")}",
      "suggested_domain": "one valid life_domain key from: ${Array.from(VALID_DOMAINS).slice(0, 14).join(", ")} (or any valid taxonomy domain)",
      "why_for_you": "1-2 deeply personal sentences tied to THIS person's exact diagnosis",
      "order": 1,
      "estimated_hours": 6,
      "first_pass_dosage": "Concrete first-pass instructions (e.g. 2h morning + 1.5h evening over 2 days)",
      "second_pass_dosage": "Concrete slow study pass for exercises & key chapters",
      "daily_minutes": 35,
      "recommended_mode": "hybrid"
    }
  ]
}`;
}

function normTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchCatalogBookId(
  itemTitle: string,
  catalog: CatalogSummaryItem[],
  suggestedId?: string | null,
): string | null {
  if (suggestedId && catalog.some((b) => b.id === suggestedId)) {
    return suggestedId;
  }
  const target = normTitle(itemTitle);
  if (!target) return null;
  for (const b of catalog) {
    const bt = normTitle(b.title);
    if (bt === target || (bt.length >= 6 && (bt.includes(target) || target.includes(bt)))) {
      return b.id;
    }
  }
  return null;
}

export async function runPrescriberTurn(
  input: PrescriberTurnInput,
): Promise<PrescriberTurnOutput> {
  const system = buildSystemPrompt(input.mode);

  const catalogLines = input.catalog
    .slice(0, 140)
    .map((b) => {
      const bits = [
        `[${b.id}] "${b.title}" by ${b.authors.join(", ") || "Unknown"}`,
        b.rooms.length ? `rooms:${b.rooms.join(",")}` : null,
        b.spiritual_pillars?.length
          ? `spiritual_pillars:${b.spiritual_pillars.join(",")}`
          : null,
        b.life_stages.length ? `stages:${b.life_stages.join(",")}` : null,
        b.outcomes?.length ? `outcomes:${b.outcomes.slice(0, 4).join(",")}` : null,
        b.status_for_user ? `status:${b.status_for_user}` : null,
      ].filter(Boolean);
      return `- ${bits.join(" | ")}`;
    })
    .join("\n");

  const profileSummary = [
    input.userContext?.displayName ? `Reader: ${input.userContext.displayName}` : null,
    input.userContext?.currentStage
      ? `Current Life Stage: ${input.userContext.currentStage}`
      : null,
    input.userContext?.worldview?.length
      ? `Preferred Perspective(s): ${input.userContext.worldview.join(", ")}`
      : null,
    input.userContext?.dailyMinutes
      ? `Typical Daily Reading Capacity: ~${input.userContext.dailyMinutes} min/day`
      : null,
    input.userContext?.currentlyReadingTitles?.length
      ? `Currently Reading: ${input.userContext.currentlyReadingTitles.join("; ")}`
      : null,
    input.userContext?.finishedTitles?.length
      ? `Recently Finished: ${input.userContext.finishedTitles.slice(0, 12).join("; ")}`
      : null,
    input.userContext?.recentReflections?.length
      ? `Reader's Own Written Book Reflections & Commitments (use to understand their deepest convictions & self-identified growth gaps!):\n${input.userContext.recentReflections.map((r) => `- ${r}`).join("\n")}`
      : null,
    input.forcePrescribe
      ? "INSTRUCTION: The reader is ready now — deliver the complete verified prescription in this turn."
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const conversationText = input.messages
    .map(
      (m) =>
        `${m.role === "user" ? "READER" : "PRESCRIBER"}: ${m.content}`,
    )
    .join("\n\n");

  const userPrompt = `READER PROFILE:
${profileSummary || "Not yet configured"}

READER'S OWNED LIBRARY CATALOG (${input.catalog.length} books):
${catalogLines || "(Library catalog currently empty)"}

CONVERSATION SO FAR:
${conversationText}

Respond strictly as the JSON object specified in the system contract.`;

  const raw = await complete({
    system,
    user: userPrompt,
    maxTokens: 4096,
    tier: "synthesis",
    feature: "prescriber",
  });

  const cleaned = stripFences(raw);
  let parsed: Partial<PrescriberTurnOutput> | null = null;
  try {
    parsed = JSON.parse(cleaned) as Partial<PrescriberTurnOutput>;
  } catch {
    // Attempt extracting outermost JSON object if extra prose surrounded it
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(
          cleaned.slice(firstBrace, lastBrace + 1),
        ) as Partial<PrescriberTurnOutput>;
      } catch {
        parsed = null;
      }
    }
  }

  if (parsed) {
    const reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? cleanAiMarkdown(parsed.reply.trim())
        : cleanAiMarkdown(raw.trim());

    if (parsed.ready_to_prescribe && parsed.prescription?.items?.length) {
      const sanitizedItems: PrescribedBookItem[] = parsed.prescription.items.map(
        (it, idx) => {
          const matchedId = matchCatalogBookId(
            it.title ?? "",
            input.catalog,
            it.library_book_id,
          );
          const room =
            it.suggested_room && VALID_ROOMS.has(it.suggested_room)
              ? (it.suggested_room as Room)
              : undefined;
          const domain =
            it.suggested_domain && VALID_DOMAINS.has(it.suggested_domain)
              ? (it.suggested_domain as LifeDomain)
              : undefined;
          const recMode =
            it.recommended_mode === "sprint" ||
            it.recommended_mode === "daily" ||
            it.recommended_mode === "hybrid"
              ? it.recommended_mode
              : "hybrid";

          return {
            title: String(it.title ?? "Untitled"),
            authors: Array.isArray(it.authors)
              ? it.authors.map(String)
              : it.authors
                ? [String(it.authors)]
                : [],
            library_book_id: matchedId,
            suggested_room: room,
            suggested_domain: domain,
            why_for_you: String(it.why_for_you ?? ""),
            order: typeof it.order === "number" ? it.order : idx + 1,
            estimated_hours:
              typeof it.estimated_hours === "number" && it.estimated_hours > 0
                ? it.estimated_hours
                : 6,
            first_pass_dosage: String(
              it.first_pass_dosage ??
                "Read 45–60 min/day over 3–4 days to grasp the full arc.",
            ),
            second_pass_dosage: it.second_pass_dosage
              ? String(it.second_pass_dosage)
              : undefined,
            daily_minutes:
              typeof it.daily_minutes === "number" && it.daily_minutes >= 10
                ? it.daily_minutes
                : 35,
            recommended_mode: recMode,
          };
        },
      );

      return {
        reply,
        ready_to_prescribe: true,
        prescription: {
          title: String(parsed.prescription.title ?? "Book Prescription"),
          challenge_category: String(
            parsed.prescription.challenge_category ?? "personal",
          ),
          diagnosis: String(parsed.prescription.diagnosis ?? ""),
          items: sanitizedItems,
          total_course_length: String(
            parsed.prescription.total_course_length ?? "2–3 weeks",
          ),
          signs_of_progress: Array.isArray(parsed.prescription.signs_of_progress)
            ? parsed.prescription.signs_of_progress.map(String)
            : [],
          follow_up_note: String(
            parsed.prescription.follow_up_note ??
              "Check back once you finish Book 1 so we can adjust dosage or move to the next step.",
          ),
        },
      };
    }

    return {
      reply,
      ready_to_prescribe: false,
      prescription: null,
    };
  }

  // Fallback when JSON was truncated mid-stream: cleanly extract & unescape `"reply"`
  // so raw JSON or ```json fences NEVER appear in the user's chat!
  const recoveredReply = extractReplyFromJsonText(raw) ?? cleanAiMarkdown(raw);
  return {
    reply: recoveredReply,
    ready_to_prescribe: false,
    prescription: null,
  };
}
