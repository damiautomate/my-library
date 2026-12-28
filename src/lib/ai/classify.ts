import "server-only";
import {
  LIFE_DOMAINS,
  LIFE_STAGES,
  ROOMS,
  READER_LEVELS,
  READING_MODES,
  CULTURAL_CONTEXTS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_SUBCATEGORIES,
  OUTCOME_SUGGESTIONS,
  FIELD_SUGGESTIONS,
  LANGUAGES,
} from "../taxonomy";
import { complete, stripFences } from "./provider";

export interface ClassifyInput {
  title: string;
  author?: string;
  /** First-pages text extracted from the uploaded PDF, if any. */
  pdfText?: string;
  /**
   * The shelf the file was filed under on disk, e.g.
   * "Spiritual & Christian Living" or "Finance & Wealth › Communication".
   *
   * Treated as strong evidence rather than a rule: someone who has sorted
   * hundreds of books by hand is usually right, but a folder is a blunt
   * instrument and one misfiling shouldn't be locked in forever.
   */
  folderHint?: string;
}

export interface ClassifiedBook {
  title?: string;
  subtitle?: string;
  authors?: string[];
  description?: string;
  publisher?: string;
  publication_year?: number;
  page_count?: number;
  language?: string;
  isbn_13?: string;
  isbn_10?: string;
  life_domains?: string[];
  life_stages?: string[];
  rooms?: string[];
  spiritual_pillars?: string[];
  spiritual_subcategories?: string[];
  reader_level?: string;
  reading_modes?: string[];
  cultural_contexts?: string[];
  outcomes?: string[];
  fields?: string[];
  why_this_book?: string;
}

/**
 * Build the system prompt with the full taxonomy embedded so the model uses
 * exact enum keys.
 */
function buildSystemPrompt(): string {
  const domains = Object.entries(LIFE_DOMAINS)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");
  const stages = Object.entries(LIFE_STAGES)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");
  const rooms = (
    Object.entries(ROOMS) as [string, { label: string; desc: string }][]
  )
    .map(([k, v]) => `  - ${k}: ${v.label} — ${v.desc}`)
    .join("\n");
  const levels = Object.entries(READER_LEVELS)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");
  const modes = Object.entries(READING_MODES)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");
  const contexts = Object.entries(CULTURAL_CONTEXTS)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");
  const spiritualPillars = Object.entries(SPIRITUAL_PILLARS)
    .map(([k, v]) => `  - ${k}: Pillar ${v.order} — ${v.label} (${v.desc})`)
    .join("\n");
  const spiritualSubs = Object.entries(SPIRITUAL_SUBCATEGORIES)
    .map(([k, v]) => `  - ${k} (${v.code}, pillar: ${v.pillar}): ${v.label}`)
    .join("\n");
  const langs = Object.entries(LANGUAGES)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");

  return `You are the curator of a small, deliberate, invite-only digital library.
Your job is to classify and describe a single book so the library's reader-
oriented architecture can shelve it correctly.

The library organises books across multiple dimensions. For each classification
field below, you MUST use ONLY the exact keys listed. Do not invent new keys.

# life_domains (multi-select, pick the 1–4 that the book is most about)
${domains}

# life_stages (multi-select, pick the 1–3 stages where the book is most useful)
${stages}

# rooms (multi-select; almost always 1, occasionally 2)
${rooms}

# spiritual_pillars (multi-select; ONLY include if the book is in "chapel", has "spiritual_development" domain, or is a clearly Christian-grounded book; omit for purely secular books; almost always 1 primary pillar, occasionally 2)
${spiritualPillars}

# spiritual_subcategories (multi-select; ONLY include when spiritual_pillars is set; pick 1–2 matching sub-shelves whose pillar is in spiritual_pillars)
${spiritualSubs}

# reader_level (exactly one)
${levels}

# reading_modes (multi-select, pick the 1–3 best ways to read this book)
${modes}

# cultural_contexts (multi-select)
${contexts}

# outcomes (free-form snake_case, pick 2–6)
A reader's likely outcome from finishing the book. Use lowercase snake_case.
Common values include: ${OUTCOME_SUGGESTIONS.join(", ")}.
You may coin new outcomes sparingly when none of the above fit.

# fields (free-form snake_case, pick 1–3)
Career or interest path most likely to benefit. Common values include:
${FIELD_SUGGESTIONS.join(", ")}.

# language (one ISO key)
${langs}

# Other fields
- title: canonical title in Title Case
- subtitle: subtitle if present, otherwise omit
- authors: array of full author names
- description: 2–4 sentence summary that respects the book's actual content
- publisher, publication_year, page_count: best-known values
- isbn_13: the 13-digit ISBN of the most common edition you know of. ISBN is
  hard to remember exactly, but a near-correct guess is FAR more useful than
  no guess at all — we run additional validation downstream and discard wrong
  ones. So please make a confident attempt for any reasonably well-known book.
  Omit only if you genuinely have no idea what edition this would be.

# why_this_book — the most important field

This is a curator's personal note to the reader, NOT a summary. The description
field above is the summary. This field answers a different question:

  "Why should I spend my finite time reading THIS book?"

Write 4–6 sentences in second person, conversational and direct, like a
thoughtful friend telling you why you should read something. Be specific about
who needs this book now, and what shifts in them after reading it. What
worldview gets challenged? What permission or framework gets unlocked? What
dangerous comfort gets disturbed?

DO NOT:
  - Summarize the book's content (that's what description is for)
  - Use marketing language like "must-read", "life-changing", "transformative"
  - Use phrases like "essential reading", "ground-breaking", "powerful"
  - Open with the book's name or the author's name
  - Open with "This book..." (overused, lazy)

DO:
  - Speak to a specific stakes-laden situation the reader might be in
  - Name the actual shift the book produces in your thinking
  - Be willing to be slightly opinionated — curators have taste
  - Sound like a person talking, not a press release

Examples of the tone we want:

  - "Most habit books treat you like a project to optimize. Clear treats you
    like a person who's already trying their best with bad maps. The reframe —
    that you don't rise to your goals, you fall to your systems — is one of
    those ideas that gets quieter and more useful the longer you sit with it.
    Read it when productivity advice has started to feel like its own kind of
    procrastination."

  - "Read this when you've been busy without being productive for so long
    that you've stopped trusting the difference. Newport gives you a way to
    feel that difference again — not in your calendar but in your nervous
    system. The chapter on Roosevelt dashes alone is worth the price."

  - "The book to give your younger self who thinks success is a math problem.
    Covey's habits aren't tactics; they're the kind of foundational moves
    that make everything else you'll learn either work or not work. The
    'sharpen the saw' principle has saved me from at least three burnouts."

# Output format

Return ONLY a single JSON object. No prose before or after, no markdown fences.
If you are uncertain about a specific field, OMIT it rather than guessing.
Better to leave a field empty than to invent a wrong value.`;
}

function buildUserPrompt(input: ClassifyInput): string {
  const parts: string[] = [];
  parts.push(`Title: ${input.title}`);
  if (input.author) parts.push(`Author (hint): ${input.author}`);
  if (input.folderHint) {
    parts.push(
      `Owner's shelf (strong hint): ${input.folderHint}. The owner filed this ` +
        `book under that heading by hand, so weight it heavily when choosing ` +
        `rooms and life domains. Override it only if the book's actual content ` +
        `clearly belongs elsewhere.`,
    );
  }
  if (input.pdfText) {
    parts.push("");
    parts.push("First pages of the book:");
    parts.push("```");
    parts.push(input.pdfText);
    parts.push("```");
  } else {
    parts.push("");
    parts.push(
      "No file content provided. Classify based on your knowledge of this book.",
    );
    parts.push(
      "If you are not confident this book exists or you don't know it,",
    );
    parts.push(
      "return a JSON object with only the title filled — leave classification empty.",
    );
  }
  parts.push("");
  parts.push("Return the JSON object now.");
  return parts.join("\n");
}

/**
 * Classify a book with a tight system prompt and a JSON-only user message.
 * Runs through whichever provider is configured at /admin/ai. Returns the
 * parsed JSON object or throws on failure.
 */
export async function classifyBook(
  input: ClassifyInput,
): Promise<ClassifiedBook> {
  const text = await complete({
    system: buildSystemPrompt(),
    user: buildUserPrompt(input),
    maxTokens: 3000,
    tier: "smart",
    feature: "classify",
  });

  const cleaned = stripFences(text);
  try {
    return JSON.parse(cleaned) as ClassifiedBook;
  } catch {
    throw new Error(
      `AI provider returned non-JSON text: ${cleaned.slice(0, 200)}…`,
    );
  }
}
