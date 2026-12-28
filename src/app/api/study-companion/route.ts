import { NextRequest, NextResponse } from "next/server";
import { complete } from "@/lib/ai/provider";
import { verifyRequestUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const STUDY_COMPANION_SYSTEM = `You are an insightful, clear, deeply well-read Study Companion inside My Library Studio.
The reader is actively studying a specific book and may share an excerpt/passage, the current page/chapter context, and a question.

Your role:
1. Clarify the exact meaning, nuance, or mental model of the passage/concept in plain, vivid language.
2. Connect it practically to the reader's real life (business, spiritual growth, discipline, leadership, engineering, or relationships, matching the book's domain).
3. When appropriate for faith/Christian books (or if the reader asks), connect the truth accurately to Scripture; for business/strategy/academic books, give concrete real-world examples or step-by-step application.
4. End with ONE sharp reflection question or 1 concrete micro-action they could save to their Action Board.

Keep answers concise, warm, and high-signal (typically 120–260 words unless a deeper breakdown is requested). Use clean Markdown.`;

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;

  let body: {
    bookTitle?: string;
    authors?: string[];
    chapterTitle?: string;
    page?: number;
    selectedPassage?: string;
    question?: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const question = String(body.question ?? "").trim();
  if (!question) {
    return NextResponse.json({ error: "Question is required" }, { status: 400 });
  }

  const contextHeader = [
    `Book: "${body.bookTitle ?? "Untitled"}" by ${(body.authors ?? []).join(", ") || "Unknown"}`,
    body.chapterTitle ? `Chapter: ${body.chapterTitle}` : null,
    body.page ? `Page: ${body.page}` : null,
    body.selectedPassage
      ? `Selected Passage:\n"""\n${body.selectedPassage.slice(0, 2200)}\n"""`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const priorTranscript = (body.history ?? [])
    .slice(-6)
    .map((m) => `${m.role === "user" ? "Reader" : "Companion"}: ${m.content}`)
    .join("\n\n");

  const userPrompt = [
    contextHeader,
    priorTranscript ? `Prior conversation:\n${priorTranscript}` : null,
    `Reader's question: ${question}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const answer = await complete({
      system: STUDY_COMPANION_SYSTEM,
      user: userPrompt,
      maxTokens: 900,
      tier: "fast",
      jsonMode: false,
      feature: "study-companion",
    });
    return NextResponse.json({ answer: answer.trim() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
