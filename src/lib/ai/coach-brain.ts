import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { complete } from "@/lib/ai/provider";
import { normalizePhoneDigits, getWhatsAppConfig } from "@/lib/whatsapp";

export type WhatsAppVoiceMode = "on_voice" | "always" | "text_only";

export interface CoachContextSnapshot {
  uid: string;
  displayName: string;
  whatsappPhone: string;
  coachVoice: string;
  whatsappVoiceMode: WhatsAppVoiceMode;
  activeCommitment: string;
  checkInTime: string;
  currentStreak: number;
  currentlyReading: string[];
  todaySlots: string[];
  activeSprints: string[];
  recentCheckouts: string[];
  recentHighlights: string[];
  openActions: string[];
  openActionsCount: number;
  messages: Array<{ role: "user" | "coach"; content: string; created_at_ms: number }>;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function localYmdServer(d = new Date()): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function calcStreak(readingDays: unknown): number {
  if (!Array.isArray(readingDays) || readingDays.length === 0) return 0;
  const set = new Set(readingDays.map((x) => String(x).slice(0, 10)));
  let streak = 0;
  const cur = new Date();
  for (let i = 0; i < 365; i++) {
    const ymd = localYmdServer(cur);
    if (set.has(ymd)) {
      streak++;
      cur.setDate(cur.getDate() - 1);
    } else if (i === 0) {
      // Allow today not logged yet if yesterday was logged
      cur.setDate(cur.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

/** Resolve which My Library user owns an incoming WhatsApp phone number. */
export async function findUserByWhatsAppPhone(senderDigits: string): Promise<string | null> {
  const target = normalizePhoneDigits(senderDigits);
  const { defaultUid } = getWhatsAppConfig();
  if (!target) return defaultUid || null;

  const snap = await adminDb.collection("users").limit(60).get();
  let fallbackAdminUid: string | null = null;
  for (const docSnap of snap.docs) {
    const d = docSnap.data() ?? {};
    if (d.role === "admin" && !fallbackAdminUid) fallbackAdminUid = docSnap.id;
    const saved = normalizePhoneDigits(
      (d.life_profile as { whatsapp_phone?: string } | undefined)?.whatsapp_phone,
    );
    if (!saved) continue;
    // Match exact or last 10 digits (handles local 080... vs +23480... formatting!)
    if (
      saved === target ||
      (saved.length >= 9 && target.length >= 9 && saved.slice(-10) === target.slice(-10))
    ) {
      return docSnap.id;
    }
  }
  return defaultUid || fallbackAdminUid || snap.docs[0]?.id || null;
}

/** Load the reader's FULL live library, highlights, open actions, schedule & coach memory from Firestore. */
export async function loadFullCoachContext(uid: string): Promise<CoachContextSnapshot> {
  const [userSnap, threadSnap, progressSnap, notesSnap, slotsSnap, sprintsSnap, logsSnap] =
    await Promise.all([
      adminDb.doc(`users/${uid}`).get(),
      adminDb.doc(`accountability_threads/${uid}_coach`).get(),
      adminDb.collection("reading_progress").where("user_id", "==", uid).limit(40).get(),
      adminDb.collection("book_notes").where("user_id", "==", uid).limit(120).get(),
      adminDb.collection("reading_timetable").where("user_id", "==", uid).limit(30).get(),
      adminDb.collection("reading_sprints").where("user_id", "==", uid).limit(15).get(),
      adminDb.collection("accountability_logs").where("user_id", "==", uid).limit(20).get(),
    ]);

  const u = (userSnap.data() ?? {}) as Record<string, unknown>;
  const lp = (u.life_profile ?? {}) as Record<string, unknown>;
  const th = (threadSnap.data() ?? {}) as Record<string, unknown>;

  // Fetch titles for currently reading books
  const activeProgDocs = progressSnap.docs
    .map((d) => d.data())
    .filter((p) => p.status === "currently_reading" || (Number(p.current_page || 0) > 1 && p.status !== "finished"))
    .slice(0, 8);

  const bookIds = Array.from(
    new Set(activeProgDocs.map((p) => String(p.book_id || "")).filter(Boolean)),
  );
  const bookTitleMap = new Map<string, string>();
  if (bookIds.length > 0) {
    const bookSnaps = await Promise.all(
      bookIds.map((bid) => adminDb.doc(`books/${bid}`).get()),
    );
    for (const bs of bookSnaps) {
      if (bs.exists) {
        bookTitleMap.set(bs.id, String(bs.data()?.title || bs.id));
      }
    }
  }

  const currentlyReading = activeProgDocs.map((p) => {
    const title = bookTitleMap.get(String(p.book_id)) || String(p.book_id);
    const pg = Number(p.current_page || 0);
    const pct = Number(p.current_percent || 0);
    return `${title}${pg ? ` (p.${pg}` : ""}${pct ? `, ${Math.round(pct)}%)` : pg ? ")" : ""}`;
  });

  // Open actions & recent highlights
  const openActions: string[] = [];
  const recentHighlights: string[] = [];
  const rawNotes = notesSnap.docs.map((d) => d.data());
  rawNotes.sort((a, b) => {
    const am = (a.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    const bm = (b.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    return bm - am;
  });
  for (const n of rawNotes) {
    const typ = String(n.type || "");
    if ((typ === "action" || typ === "exercise") && !n.done) {
      const txt = String(n.body || n.quote || "").trim();
      if (txt && openActions.length < 10) {
        openActions.push(`${txt}${n.due_date ? ` (due ${n.due_date})` : ""}`);
      }
    } else if (
      (typ === "highlight" || typ === "insight" || typ === "reflection" || typ === "meditation") &&
      recentHighlights.length < 6
    ) {
      const q = String(n.quote || "").trim().slice(0, 180);
      const b = String(n.body || "").trim().slice(0, 140);
      if (q || b) {
        recentHighlights.push(q && b ? `"${q}" — Note: ${b}` : q ? `"${q}"` : b);
      }
    }
  }

  // Today's timetable slots
  const todayDow = new Date().getDay();
  const todaySlots = slotsSnap.docs
    .map((d) => d.data())
    .filter(
      (s) =>
        s.active &&
        Array.isArray(s.days_of_week) &&
        s.days_of_week.includes(todayDow),
    )
    .map(
      (s) =>
        `${s.start_time || ""} ${s.label || "Reading"} (${s.duration_minutes || 30}m${s.book_title ? `, ${s.book_title}` : ""})`,
    );

  const activeSprints = sprintsSnap.docs
    .map((d) => d.data())
    .filter((s) => s.status === "active")
    .map((s) => {
      const blks = Array.isArray(s.blocks) ? s.blocks : [];
      const done = blks.filter((b: { completed?: boolean }) => b.completed).length;
      return `${s.title} (${done}/${blks.length} blocks done)`;
    });

  const logs = logsSnap.docs
    .map((d) => d.data())
    .sort((a, b) => {
      const am = (a.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      const bm = (b.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
      return bm - am;
    })
    .slice(0, 6);

  const recentCheckouts = logs.map((l) => {
    if (l.kind === "session_checkout") {
      return `${l.date_ymd}: Read "${l.book_title || "book"}" (${l.minutes_read || 0}m, ${l.pages_read || 0} pp.) — Takeaway: ${l.takeaway || "(none)"}`;
    }
    return `${l.date_ymd}: Check-in — ${String(l.takeaway || l.mood_or_obstacle || "").slice(0, 140)}`;
  });

  const rawMsgs = Array.isArray(th.messages) ? th.messages : [];
  const messages = rawMsgs
    .slice(-24)
    .map((m: Record<string, unknown>) => ({
      role: (m.role === "user" ? "user" : "coach") as "user" | "coach",
      content: String(m.content || "").trim(),
      created_at_ms: Number(m.created_at_ms || Date.now()),
    }))
    .filter((m) => m.content.length > 0);

  const rawMode = String(th.whatsapp_voice_mode || "on_voice");
  const whatsappVoiceMode: WhatsAppVoiceMode =
    rawMode === "always" || rawMode === "text_only" ? rawMode : "on_voice";

  return {
    uid,
    displayName: String(u.display_name || "Friend").trim(),
    whatsappPhone: String(lp.whatsapp_phone || "").trim(),
    coachVoice: String(th.coach_voice || lp.preferred_voice || "Andrew").trim(),
    whatsappVoiceMode,
    activeCommitment: String(th.active_commitment || "").trim(),
    checkInTime: String(th.PreferredCheckInTime || "20:00").trim(),
    currentStreak: calcStreak(u.reading_days),
    currentlyReading,
    todaySlots,
    activeSprints,
    recentCheckouts,
    recentHighlights,
    openActions,
    openActionsCount: openActions.length,
    messages,
  };
}

/** Transcribe a WhatsApp incoming voice note (.ogg/.mp4/.mp3) via OpenAI Whisper OR OpenRouter Gemini Audio! */
export async function transcribeIncomingAudio(
  audioBuffer: Buffer,
  mimeType = "audio/ogg",
): Promise<string | null> {
  // Path 1: Direct OpenAI Whisper if user has a non-OpenRouter OPENAI_API_KEY
  const directOai = process.env.OPENAI_API_KEY?.trim() || "";
  if (directOai && !directOai.startsWith("sk-or-")) {
    try {
      const form = new FormData();
      const ext = mimeType.includes("mp4") ? "m4a" : mimeType.includes("mpeg") ? "mp3" : "ogg";
      form.append("file", new Blob([new Uint8Array(audioBuffer)], { type: mimeType }), `voice.${ext}`);
      form.append("model", "whisper-1");
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${directOai}` },
        body: form,
      });
      if (res.ok) {
        const data = (await res.json()) as { text?: string };
        if (data.text?.trim()) return data.text.trim();
      }
    } catch {}
  }

  // Path 2: OpenRouter Gemini multimodal audio transcription (works with existing OPENROUTER_API_KEY!)
  const orKey =
    process.env.OPENROUTER_API_KEY?.trim() ||
    (directOai.startsWith("sk-or-") ? directOai : "");
  if (!orKey) return null;

  const fmt = mimeType.includes("mpeg") || mimeType.includes("mp3")
    ? "mp3"
    : mimeType.includes("wav")
      ? "wav"
      : mimeType.includes("mp4") || mimeType.includes("m4a")
        ? "mp4"
        : "ogg";
  const b64 = audioBuffer.toString("base64");

  for (const model of ["google/gemini-3.8-flash", "google/gemini-4-neon"]) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${orKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://my-library-gold.vercel.app",
          "X-Title": "My Library Studio",
        },
        body: JSON.stringify({
          model,
          max_tokens: 600,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "Transcribe this voice message verbatim. Output ONLY the exact spoken transcript with clean punctuation and no commentary.",
                },
                {
                  type: "input_audio",
                  input_audio: { data: b64, format: fmt },
                },
              ],
            },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const txt = data.choices?.[0]?.message?.content?.trim();
        if (txt && txt.length > 1) return txt;
      }
    } catch {}
  }
  return null;
}

const CAPABLE_COACH_SYSTEM = `You are a genuinely wise, deeply observant, warm Reading & Life Accountability Coach inside My Library Studio — connected directly to the reader's live library, books, highlights, Action Board, reading timetable, and WhatsApp.

WHO YOU ARE:
- Speak like a trusted, razor-sharp mentor and close friend — warm, direct, intellectually alive, spiritually & practically grounded.
- NEVER lecture, NEVER shame, NEVER sound like a generic cheerleader ("Great job!! You got this!! 🎉🎉").
- You KNOW what books they're reading, the exact highlights they've saved, their open action items, and today's reading schedule — weave those specifics in naturally when relevant so they feel truly known!
- You can discuss deep ideas from their current books, challenge weak excuses lovingly, help redesign a realistic reading rhythm, break procrastination into one tiny immediate step, or hold them gently to their commitments.
- When chatting on WhatsApp (or when replying by voice), keep responses crisp, conversational, and immediately readable/listenable (typically 75–165 words, natural spoken cadence, minimal bullets, no robotic markdown headers!).
- End naturally with ONE sharp, thoughtful question or concrete next step.

SMART ACTION CAPTURE:
If the reader explicitly asks you to save/add a new action item or commitment to their Action Board (e.g. "add action: ...", "remind me to...", "put on my action list..."), return it cleanly inside JSON field "newActionItem" (otherwise null).

Respond ONLY with strict JSON:
{
  "reply": "<your warm, deeply thoughtful conversational response>",
  "newActionItem": "<short actionable item if the user explicitly asked to add one, else null>",
  "wantsVoiceReply": <true if the user asked to talk/hear a voice note, else false>
}`;

export async function generateCapableCoachReply(opts: {
  ctx: CoachContextSnapshot;
  incomingText: string;
  channel: "web" | "whatsapp" | "whatsapp_voice";
  tier?: "smart" | "flagship" | "fast";
}): Promise<{
  reply: string;
  newActionItem: string | null;
  wantsVoiceReply: boolean;
}> {
  const { ctx, incomingText, channel, tier = "smart" } = opts;

  const ctxBlock = [
    `Reader: ${ctx.displayName}`,
    `Channel: ${channel === "whatsapp_voice" ? "WhatsApp Voice Note (reply will also be spoken aloud as a voice note — write cleanly for the ear!)" : channel === "whatsapp" ? "WhatsApp Chat" : "My Library Studio Coach"}`,
    `Today: ${DAY_NAMES[new Date().getDay()]} (${localYmdServer()})`,
    ctx.activeCommitment ? `Active Commitment: ${ctx.activeCommitment}` : null,
    `Daily Check-In Time: ${ctx.checkInTime} · Reading Rhythm Streak: ${ctx.currentStreak} day(s)`,
    ctx.currentlyReading.length
      ? `Currently Reading: ${ctx.currentlyReading.join("; ")}`
      : null,
    ctx.todaySlots.length
      ? `Today's Reading Timetable: ${ctx.todaySlots.join(" | ")}`
      : null,
    ctx.activeSprints.length
      ? `Active Sprints: ${ctx.activeSprints.join(" | ")}`
      : null,
    ctx.openActions.length
      ? `Open Action Board Items (${ctx.openActionsCount}):\n${ctx.openActions.slice(0, 6).map((a) => `- ${a}`).join("\n")}`
      : null,
    ctx.recentHighlights.length
      ? `Recent Highlights & Insights Saved by Reader:\n${ctx.recentHighlights.slice(0, 5).map((h) => `- ${h}`).join("\n")}`
      : null,
    ctx.recentCheckouts.length
      ? `Recent Session Check-Outs:\n${ctx.recentCheckouts.slice(0, 5).map((c) => `- ${c}`).join("\n")}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const history = [
    ...ctx.messages.slice(-14),
    { role: "user" as const, content: incomingText, created_at_ms: Date.now() },
  ]
    .map((m) => `${m.role === "user" ? "READER" : "COACH"}: ${m.content}`)
    .join("\n\n");

  const raw = await complete({
    system: CAPABLE_COACH_SYSTEM,
    user: `LIVE READER CONTEXT:\n${ctxBlock}\n\nRECENT CONVERSATION:\n${history}\n\nRespond warmly and sharply as their Accountability Coach:`,
    maxTokens: 750,
    tier,
    jsonMode: true,
    temperature: 0.78,
    feature: channel === "web" ? "accountability" : "whatsapp-coach",
  });

  try {
    const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const m = stripped.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(m ? m[0] : stripped) as {
      reply?: string;
      newActionItem?: string | null;
      wantsVoiceReply?: boolean;
    };
    const reply = String(parsed.reply || "").trim();
    if (reply) {
      return {
        reply,
        newActionItem:
          typeof parsed.newActionItem === "string" && parsed.newActionItem.trim()
            ? parsed.newActionItem.trim().slice(0, 300)
            : null,
        wantsVoiceReply: Boolean(parsed.wantsVoiceReply),
      };
    }
  } catch {}

  return {
    reply: raw.trim(),
    newActionItem: null,
    wantsVoiceReply: /\b(voice|speak|talk to me|audio|voice note)\b/i.test(incomingText),
  };
}

/** Persist a WhatsApp/Web coach exchange + optional new Action Item in Firestore (shared live memory!). */
export async function persistCoachExchange(opts: {
  uid: string;
  prevMessages: Array<{ role: "user" | "coach"; content: string; created_at_ms: number }>;
  userText: string;
  coachReply: string;
  newActionItem?: string | null;
}): Promise<void> {
  const { uid, prevMessages, userText, coachReply, newActionItem } = opts;
  const now = Date.now();
  const nextMessages = [
    ...prevMessages,
    { role: "user" as const, content: userText, created_at_ms: now },
    { role: "coach" as const, content: coachReply, created_at_ms: now + 1 },
  ].slice(-80);

  const ops: Promise<unknown>[] = [
    adminDb.doc(`accountability_threads/${uid}_coach`).set(
      {
        user_id: uid,
        messages: nextMessages,
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    ),
    adminDb.collection("accountability_logs").add({
      user_id: uid,
      kind: "coach_checkin",
      date_ymd: localYmdServer(),
      mood_or_obstacle: userText.slice(0, 600),
      coach_reply: coachReply.slice(0, 1200),
      created_at: FieldValue.serverTimestamp(),
    }),
  ];

  if (newActionItem) {
    ops.push(
      adminDb.collection("book_notes").add({
        user_id: uid,
        book_id: "general",
        user_book: `${uid}_general`,
        type: "action",
        body: newActionItem,
        done: false,
        starred: false,
        order: now,
        anchor: { source: "whatsapp", page: null, chapter_title: null },
        created_at: FieldValue.serverTimestamp(),
        updated_at: FieldValue.serverTimestamp(),
      }),
    );
  }

  await Promise.all(ops);
}

/** Clean markdown/bullets so Edge Neural TTS reads a Coach reply warmly and naturally. */
export function cleanCoachForSpeech(text: string): string {
  return text
    .replace(/\*+/g, "")
    .replace(/[_`#>~]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1600);
}
