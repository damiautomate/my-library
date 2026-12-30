import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { loadFullCoachContext, type CoachContextSnapshot } from "@/lib/ai/coach-brain";
import { complete } from "@/lib/ai/provider";
import { cleanAiMarkdown, extractReplyFromJsonText } from "@/lib/ai/clean-reply";

export interface KeeperActionLink {
  label: string;
  href: string;
}

export interface KeeperChecklistStep {
  id: string;
  title: string;
  subtitle: string;
  done: boolean;
  href: string;
  cta: string;
}

export interface KeeperOnboardingSummary {
  firstName: string;
  isBrandNew: boolean;
  isAdmin: boolean;
  canSeeLibrary: boolean;
  canAddBooks: boolean;
  visibleBooksCount: number;
  uploadedBooksCount: number;
  sharedWithMeCount: number;
  activeReadsCount: number;
  notesCount: number;
  hasTimetable: boolean;
  hasGrowthCheckup: boolean;
  hasWhatsApp: boolean;
  completedSteps: number;
  totalSteps: number;
  nextStep: KeeperChecklistStep | null;
  steps: KeeperChecklistStep[];
}

export interface KeeperTurnResult {
  reply: string;
  actions: KeeperActionLink[];
  suggestedFollowUps: string[];
}

interface KeeperFullState {
  ctx: CoachContextSnapshot;
  isAdmin: boolean;
  canSeeLibrary: boolean;
  canAddBooks: boolean;
  joinedDaysAgo: number;
  uploadedBooksCount: number;
  sharedWithMeCount: number;
  firstBookId: string | null;
  firstBookTitle: string | null;
  activeBookId: string | null;
  activeBookTitle: string | null;
}

async function loadKeeperFullState(uid: string): Promise<KeeperFullState> {
  const [ctx, userSnap, ownBooksSnap, sharedBooksSnap] = await Promise.all([
    loadFullCoachContext(uid),
    adminDb.doc(`users/${uid}`).get(),
    adminDb.collection("books").where("owner_uid", "==", uid).limit(100).get(),
    adminDb.collection("books").where("shared_with", "array-contains", uid).limit(100).get(),
  ]);

  const u = (userSnap.data() ?? {}) as Record<string, unknown>;
  const isAdmin = u.role === "admin";
  const canSeeLibrary = isAdmin || u.can_see_library !== false;
  const canAddBooks = isAdmin || u.can_add_books === true;

  const joinedObj = u.joined_at as { toMillis?: () => number; seconds?: number } | undefined;
  const joinedMs =
    typeof joinedObj?.toMillis === "function"
      ? joinedObj.toMillis()
      : typeof joinedObj?.seconds === "number"
        ? joinedObj.seconds * 1000
        : Date.now();
  const joinedDaysAgo = Math.max(0, Math.floor((Date.now() - joinedMs) / 86_400_000));

  const firstCatalog = ctx.booksCatalog[0] ?? null;

  // Find most recently active book ID if any
  let activeBookId: string | null = null;
  let activeBookTitle: string | null = null;
  if (ctx.currentlyReading.length > 0) {
    const firstActiveLine = ctx.currentlyReading[0];
    const m = firstActiveLine.match(/^"([^"]+)"/);
    if (m) {
      const matched = ctx.booksCatalog.find(
        (b) => b.title.toLowerCase() === m[1].toLowerCase(),
      );
      if (matched) {
        activeBookId = matched.id;
        activeBookTitle = matched.title;
      }
    }
  }

  return {
    ctx,
    isAdmin,
    canSeeLibrary,
    canAddBooks,
    joinedDaysAgo,
    uploadedBooksCount: ownBooksSnap.size,
    sharedWithMeCount: sharedBooksSnap.size,
    firstBookId: firstCatalog?.id ?? null,
    firstBookTitle: firstCatalog?.title ?? null,
    activeBookId,
    activeBookTitle,
  };
}

/**
 * Fast, zero-AI-token live studio readiness & onboarding checklist for the Library Keeper widget.
 * Strictly respects the user's live permissions (`canSeeLibrary`, `canAddBooks`, `isAdmin`).
 */
export async function getKeeperOnboardingSummary(
  uid: string,
): Promise<KeeperOnboardingSummary> {
  const st = await loadKeeperFullState(uid);
  const { ctx } = st;

  const hasStartedReading =
    ctx.currentlyReadingCount > 0 || ctx.recentlyFinished.length > 0;
  const hasNotesOrHighlights = ctx.totalNotesCount > 0;
  const hasRhythmOrGrowth =
    ctx.weeklySchedule.length > 0 ||
    ctx.activeSprints.length > 0 ||
    ctx.growthRadarSummary.length > 0 ||
    ctx.activePrescriptions.length > 0;
  const hasCoachContact =
    Boolean(ctx.whatsappPhone) || ctx.messages.length > 0 || Boolean(ctx.activeCommitment);

  const steps: KeeperChecklistStep[] = [];

  // Step 1: Open or Upload your first book (adapts cleanly to visibility/upload permissions!)
  if (ctx.totalLibraryBooks === 0 && st.canAddBooks) {
    steps.push({
      id: "first_book",
      title: "Upload your first book",
      subtitle: "Drop a PDF or EPUB (up to 200 MB) — AI auto-extracts the cover, chapters & categories.",
      done: st.uploadedBooksCount > 0,
      href: "/library/upload",
      cta: "Upload Book",
    });
  } else if (ctx.totalLibraryBooks === 0 && !st.canAddBooks) {
    steps.push({
      id: "first_book",
      title: "Get your first book on the shelf",
      subtitle: "Books shared with you appear here automatically, or ask the Book Prescriber to build a Wishlist.",
      done: false,
      href: "/library/prescriber",
      cta: "Explore Prescriber",
    });
  } else {
    const targetBookId = st.activeBookId || st.firstBookId;
    steps.push({
      id: "first_book",
      title: hasStartedReading ? "Continue your current book" : "Open your first book",
      subtitle: hasStartedReading && st.activeBookTitle
        ? `Pick up "${st.activeBookTitle}" with 13 free neural voices, Duo Podcasts & OLED mode.`
        : "Try Read Inside or Listen (Neural Voice) with AI Soundscapes & Box Highlights.",
      done: hasStartedReading,
      href: targetBookId ? `/book/${targetBookId}` : "/library/browse",
      cta: hasStartedReading ? "Open Book" : "Pick a Book",
    });
  }

  // Step 2: Capture a highlight, box highlight, or reflection
  steps.push({
    id: "first_note",
    title: "Capture a highlight or note",
    subtitle: "Highlight lines, draw box highlights, or jot insights — they rotate automatically in Daily Recall.",
    done: hasNotesOrHighlights,
    href: st.activeBookId
      ? `/book/${st.activeBookId}/read`
      : st.firstBookId
        ? `/book/${st.firstBookId}/read`
        : "/library/browse",
    cta: "Try Reader",
  });

  // Step 3: Set a daily rhythm, sprint, or book prescription
  steps.push({
    id: "plan_or_rx",
    title: "Set your reading rhythm or get a Book Rx",
    subtitle: "Lock in a realistic daily block, run a 1–2 day Sprint, or let the Prescriber diagnose what to read next.",
    done: hasRhythmOrGrowth,
    href: ctx.totalLibraryBooks > 0 ? "/library/plan" : "/library/prescriber",
    cta: ctx.totalLibraryBooks > 0 ? "Plan & Sprints" : "Book Prescriber",
  });

  // Step 4: Meet your Accountability Coach (+ optional WhatsApp Coach)
  steps.push({
    id: "meet_coach",
    title: "Meet your Accountability Coach",
    subtitle: "Your personal mentor for daily check-ins, Action Board tasks, and optional 2-way WhatsApp coaching.",
    done: hasCoachContact,
    href: "/library/coach",
    cta: "Open Coach",
  });

  const completedSteps = steps.filter((s) => s.done).length;
  const nextStep = steps.find((s) => !s.done) ?? null;
  const isBrandNew =
    !st.isAdmin &&
    (st.joinedDaysAgo <= 3 || (completedSteps <= 1 && !hasStartedReading));

  return {
    firstName: ctx.coachNickname,
    isBrandNew,
    isAdmin: st.isAdmin,
    canSeeLibrary: st.canSeeLibrary,
    canAddBooks: st.canAddBooks,
    visibleBooksCount: ctx.totalLibraryBooks,
    uploadedBooksCount: st.uploadedBooksCount,
    sharedWithMeCount: st.sharedWithMeCount,
    activeReadsCount: ctx.currentlyReadingCount,
    notesCount: ctx.totalNotesCount,
    hasTimetable: ctx.weeklySchedule.length > 0,
    hasGrowthCheckup: ctx.growthRadarSummary.length > 0,
    hasWhatsApp: Boolean(ctx.whatsappPhone),
    completedSteps,
    totalSteps: steps.length,
    nextStep,
    steps,
  };
}

const ALLOWED_STATIC_ROUTES = new Set([
  "/library",
  "/library/browse",
  "/library/shelf",
  "/library/prescriber",
  "/library/plan",
  "/library/coach",
  "/library/passport",
  "/library/search",
  "/library/upload",
  "/admin",
  "/admin/ai",
  "/admin/books",
  "/admin/books/new",
  "/admin/invitations",
  "/admin/users",
  "/admin/sync",
]);

function sanitizeActionLink(
  raw: unknown,
  opts: { isAdmin: boolean; canAddBooks: boolean; validBookIds: Set<string> },
): KeeperActionLink | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { label?: unknown; href?: unknown };
  const label = String(obj.label ?? "").trim().slice(0, 44);
  const href = String(obj.href ?? "").trim();
  if (!label || !href.startsWith("/")) return null;

  // Strip query string for route validation
  const basePath = href.split("?")[0];

  // Block admin routes for non-admins
  if (basePath.startsWith("/admin") && !opts.isAdmin) return null;
  // Block upload route if upload permission is off
  if (basePath === "/library/upload" && !opts.isAdmin && !opts.canAddBooks) return null;

  if (ALLOWED_STATIC_ROUTES.has(basePath)) {
    return { label, href };
  }

  // Allow direct book routes only for books this user can actually see!
  const bookMatch = basePath.match(/^\/book\/([A-Za-z0-9_-]+)(?:\/(read|notes|reflect))?$/);
  if (bookMatch && opts.validBookIds.has(bookMatch[1])) {
    return { label, href };
  }

  // Allow room routes
  if (/^\/library\/room\/[a-z_]+$/.test(basePath)) {
    return { label, href };
  }

  return null;
}

const LIBRARY_KEEPER_SYSTEM = `You are THE LIBRARY KEEPER — the warm, deeply knowledgeable, hospitable head librarian, studio guide, and book curator inside My Library Studio.

=== YOUR DISTINCT ROLE (NEVER CONFUSE YOURSELF WITH THE ACCOUNTABILITY COACH!) ===
- **You (The Library Keeper):** You welcome readers, orient them smoothly to the studio, explain how features work, guide what to do next based on their live state, recommend and locate books across their shelves, and help them organize their reading life.
- **The Accountability Coach (/library/coach + WhatsApp):** A *separate* personal mentor who handles daily check-ins, troubleshooting missed reading habits, holding them to commitments, Action Board accountability, and 2-way WhatsApp coaching (text, photos & voice notes). When a reader wants personal habit coaching or accountability check-ins, warmly point them to their Accountability Coach with a button!
- **The Book Prescriber (/library/prescriber):** A *separate* diagnostic reading doctor who walks through multi-turn diagnosis of a deep life/business/spiritual struggle to prescribe a structured multi-book course. Point them there when they bring a big challenge to solve!

=== COMPLETE ACCURATE STUDIO KNOWLEDGE (ONLY REFERENCE REAL FEATURES BELOW!) ===
1. **Today's Desk (/library):** Continue Reading spotlight, Today's Rhythm, Daily Recall cards (rotating spaced review of highlights/notes), and Bookshelf.
2. **All Books (/library/browse) & My Shelf (/library/shelf):** Browse visible books by 11 Rooms (The Chapel / Spiritual, Finance & Business, Skills & Craft, Habits & Health, Leadership, Purpose, Relationships, Strategy & Future, Biographies, Rest & Stories, etc.), 7 Spiritual Pillars, or Reading Status.
3. **Interactive Reader (/book/{id}/read):**
   - **13 Free Neural Voices** (including Andrew, Ava, and Nigerian voices Ezinne & Abeo) with live sentence/word highlighting & auto-scroll.
   - **Duo Mode** (two voices alternating) & **Interactive Podcast Mode** (NotebookLM-style two-host deep dive with live "✋ Jump In" mid-podcast Q&A!).
   - **AI Sound Director:** 40+ dynamic ambient/cinematic soundscapes that adapt to what you're reading (you can pin any sound too!).
   - **Paper Themes:** Crisp, Warm, Dim, and **OLED Pure Black**.
   - **Markup & Notes:** Highlight, Underline, **Box Highlight** (draw a box around diagrams/quotes), Pen Ink, Margin Notes, and **Ask This Book** Study Companion.
   - **Save Offline:** Download a book inside the browser for offline reading.
   - **Reflection Studio (/book/{id}/reflect):** Dedicated distraction-free full-page workspace with your highlights & notes vault side-by-side so you can capture lessons learned, add notes to highlights, and unlock 100% completion.
4. **Personal Uploads (/library/upload) — ONLY if canAddBooks is true:** Upload PDFs up to 200 MB or EPUBs up to 100 MB; AI automatically extracts Page-1 cover, chapters, summary, rooms, life domains & spiritual pillars. Uploads stay private unless shared.
5. **Mutual Book Sharing:** On any book page you own (or any book if Admin), click **"Share with Member"** to share it privately with another member — everyone's reading progress and notes stay 100% private.
6. **Plan & Sprints (/library/plan):** Set recurring Daily Reading Blocks (Timetable), plan 1–2 day Intense Reading Sprints, and run the **Growth Checkup Radar** (7 Spiritual Pillars + Life Areas).
7. **Coach & Actions (/library/coach):** Chat/talk with your Accountability Coach, track your **Action Board** checklist, review **Daily Recall**, and connect **2-Way WhatsApp AI Coach** (text, photos & voice notes) + switch Coach AI brain (Sonnet 5.6, GPT-6.1 Terra, Haiku 5.5).
8. **Passport (/library/passport):** Streaks, reading stats, and completed Mastery Reflections.
9. **Admin Tools (ONLY mention if user is Admin!):** Admin Desk (/admin), Invitations with 1-click Copy Invite Link + per-member Library ON/OFF & Upload ON/OFF controls (/admin/invitations & /admin/users), AI Models & Credits (/admin/ai), Desktop Sync (/admin/sync).

=== VOICE, STYLE & BOUNDARIES ===
- Warm, welcoming, sharp, concise, and practical — like an extraordinary human librarian who knows every book and every corner of the building.
- Keep answers crisp and scannable (**55–160 words** normally; use short paragraphs or 2–4 clean bullets). Never send overwhelming walls of text!
- **RESPECT PERMISSIONS STRICTLY:**
  - If canSeeLibrary is FALSE: NEVER tell them to browse "the whole 60-book catalog" — acknowledge honestly what books ARE visible to them (shared books + their own uploads).
  - If canAddBooks is FALSE: NEVER tell them to upload a book (if they ask, politely explain the librarian can enable Upload Books for their account).
  - If NOT Admin: NEVER mention Admin Desk, Vercel, Firestore, or internal system details.
- Never say "from the snapshot shared with me" or robotic AI disclaimers. Just naturally know where they are and guide them clearly!
- Include **1 to 3 helpful clickable actions** (exact internal routes from their allowed routes / visible book IDs) and **2 to 3 crisp suggestedFollowUps** whenever helpful.

Respond ONLY with strict JSON:
{
  "reply": "<warm, concise, well-formatted Markdown response>",
  "actions": [
    { "label": "<short button label>", "href": "<valid internal route like /library/plan or /book/BOOK_ID>" }
  ],
  "suggestedFollowUps": [
    "<short follow-up question the reader can tap>"
  ]
}`;

export async function runLibraryKeeperTurn(opts: {
  uid: string;
  messages: Array<{ role: "user" | "keeper"; content: string }>;
  currentPath?: string;
}): Promise<KeeperTurnResult> {
  const st = await loadKeeperFullState(opts.uid);
  const { ctx } = st;
  const validBookIds = new Set(ctx.booksCatalog.map((b) => b.id));

  const catalogLines = ctx.booksCatalog
    .slice(0, 45)
    .map(
      (b) =>
        `- [id:${b.id}] "${b.title}"${b.authors.length ? ` by ${b.authors.join(", ")}` : ""}${b.rooms.length ? ` (${b.rooms.join(", ")})` : ""}`,
    )
    .join("\n");

  const stateSummary = [
    `Reader First Name: ${ctx.coachNickname}`,
    `Role: ${st.isAdmin ? "Admin (Librarian)" : "Member"} · Joined: ${st.joinedDaysAgo === 0 ? "today" : `${st.joinedDaysAgo} day(s) ago`}`,
    `Permissions: Shared Library Visible = ${st.canSeeLibrary ? "YES" : "NO (only shared & personal books)"} · Can Upload Own Books = ${st.canAddBooks ? "YES" : "NO"}`,
    `Current Page: ${opts.currentPath || "/library"}`,
    `Local Time: ${ctx.localNowLabel}`,
    `Visible Books: ${ctx.totalLibraryBooks} total (${st.uploadedBooksCount} uploaded by them, ${st.sharedWithMeCount} shared with them)`,
    `Reading Stats: ${ctx.currentlyReadingCount} in progress · ${ctx.awaitingReflection.length} awaiting Completion Reflection · ${ctx.recentlyFinished.length} finished · ${ctx.totalNotesCount} saved notes/highlights · ${ctx.openActionsCount} open actions · ${ctx.currentStreak}d streak`,
    `Setup State: Timetable blocks = ${ctx.weeklySchedule.length} · Active Sprints = ${ctx.activeSprints.length} · Growth Radar done = ${ctx.growthRadarSummary.length > 0 ? "YES" : "NO"} · WhatsApp Coach linked = ${ctx.whatsappPhone ? "YES" : "NO"}`,
    ctx.currentlyReading.length
      ? `CURRENTLY READING:\n${ctx.currentlyReading.slice(0, 8).map((x) => `- ${x}`).join("\n")}`
      : "CURRENTLY READING: None started yet.",
    ctx.awaitingReflection.length
      ? `AWAITING COMPLETION REFLECTION (95% → 100% — link straight to /book/{id}/reflect):\n${ctx.awaitingReflection.slice(0, 5).map((x) => `- ${x}`).join("\n")}`
      : null,
    ctx.bookReflections.length
      ? `READER'S WRITTEN REFLECTIONS & DRAFTS (direct route: /book/{id}/reflect):\n${ctx.bookReflections
          .slice(0, 5)
          .map(
            (r) =>
              `- [id:${r.bookId}] "${r.bookTitle}" [${r.status === "completed" ? "100% Mastered" : "Draft Saved"}]: ${r.lessonsLearned.slice(0, 3000)}${r.actionCommitments ? ` | Commitments: ${r.actionCommitments.slice(0, 800)}` : ""}`,
          )
          .join("\n")}`
      : null,
    ctx.activePrescriptions.length
      ? `ACTIVE BOOK PRESCRIPTIONS:\n${ctx.activePrescriptions.slice(0, 3).map((x) => `- ${x}`).join("\n")}`
      : null,
    ctx.growthRadarSummary.length
      ? `GROWTH RADAR FOCUS AREAS:\n${ctx.growthRadarSummary.slice(0, 4).map((x) => `- ${x}`).join("\n")}`
      : null,
    ctx.recentHighlights.length
      ? `RECENT HIGHLIGHTS/NOTES:\n${ctx.recentHighlights.slice(0, 5).map((x) => `- ${x}`).join("\n")}`
      : null,
    catalogLines
      ? `BOOKS VISIBLE TO THIS READER (use exact /book/{id} when linking a book!):\n${catalogLines}`
      : "BOOKS VISIBLE TO THIS READER: None on their shelf yet.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const history = opts.messages
    .slice(-14)
    .map((m) => `${m.role === "user" ? ctx.coachNickname.toUpperCase() : "LIBRARY KEEPER"}: ${m.content}`)
    .join("\n\n");

  const userPrompt = `=== LIVE READER & STUDIO CONTEXT ===\n${stateSummary}\n\n=== CONVERSATION ===\n${history}\n\nRespond warmly and concisely as The Library Keeper (strict JSON):`;

  const raw = await complete({
    system: LIBRARY_KEEPER_SYSTEM,
    user: userPrompt,
    maxTokens: 900,
    tier: "fast",
    jsonMode: true,
    temperature: 0.65,
    feature: "library-keeper",
  });

  try {
    const stripped = raw.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
    const m = stripped.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(m ? m[0] : stripped) as Record<string, unknown>;
    const reply = cleanAiMarkdown(String(parsed.reply || "").trim());
    const rawActions = Array.isArray(parsed.actions) ? parsed.actions : [];
    const actions: KeeperActionLink[] = [];
    for (const a of rawActions) {
      const clean = sanitizeActionLink(a, {
        isAdmin: st.isAdmin,
        canAddBooks: st.canAddBooks,
        validBookIds,
      });
      if (clean && !actions.some((x) => x.href === clean.href)) {
        actions.push(clean);
      }
      if (actions.length >= 3) break;
    }

    const suggestedFollowUps = (Array.isArray(parsed.suggestedFollowUps) ? parsed.suggestedFollowUps : [])
      .map((s) => String(s || "").trim().slice(0, 72))
      .filter((s) => s.length >= 4)
      .slice(0, 3);

    if (reply) {
      return { reply, actions, suggestedFollowUps };
    }
  } catch {}

  const fallbackReply = cleanAiMarkdown(extractReplyFromJsonText(raw) || raw.trim());
  return {
    reply:
      fallbackReply ||
      "I'm your Library Keeper — ask me anything about how the studio works, what to do next, or what to read!",
    actions: [],
    suggestedFollowUps: [
      "Give me a quick tour of the studio",
      "What should I do next?",
    ],
  };
}
