import type { Timestamp } from "firebase/firestore";
import type {
  CulturalContext,
  LifeDomain,
  LifeStage,
  ReaderLevel,
  ReadingMode,
  Room,
  SpiritualPillar,
  SpiritualSubcategory,
} from "./taxonomy";

// ============================================================
// USERS
// ============================================================
export type UserRole = "admin" | "member";

export interface UserDoc {
  uid: string;
  email: string;
  display_name: string;
  photo_url?: string;
  role: UserRole;
  invited_by?: string;
  joined_at: Timestamp;
  last_active_at: Timestamp;
  /** YYYY-MM-DD strings (UTC). Appended in saveProgress for streaks. */
  reading_days?: string[];
  /** When true, the member is suspended. Auth still works but the AuthGuard kicks them out. */
  disabled?: boolean;
  /** Controls whether this member can browse the shared library catalog (`status === "published"`). Admins always see all. */
  can_see_library?: boolean;
  /** Controls whether this member is allowed to upload their own personal books. Admins always can. */
  can_add_books?: boolean;
  /** Personal growth profile, stage alignment, reading rhythm, and Studio preferences. */
  life_profile?: LifeProfile;
}

export type ThemePreference = "system" | "light" | "dark";
export type PaperTint = "crisp" | "warm" | "dim" | "oled";
export type SprintCadence = "weekly" | "biweekly" | "monthly" | "custom";

export interface LifeProfile {
  current_stage: LifeStage;
  secondary_stages?: LifeStage[];
  worldview_preference?: CulturalContext[];
  daily_minutes_target: number;
  /** Room read every day as a non-negotiable anchor (e.g., "chapel" for Spiritual). */
  daily_anchor_room: Room;
  /** Ordered list of rooms rotated through so growth stays wholesome & balanced. */
  rotating_pillars: Room[];
  /** Active index into rotating_pillars for the current cycle. */
  active_pillar_index?: number;
  /** Active index (0..6) into the 7-Pillar Spiritual Reading Framework rotation. */
  active_spiritual_pillar_index?: number;
  rotation_weeks_per_book: number;
  /** Cadence for Intense Reading Projects (1-2 day book sprints). */
  sprint_cadence: SprintCadence;
  sprint_preferred_days?: string[];
  whatsapp_phone?: string;
  reminder_email?: string;
  preferred_voice?: string;
  preferred_speed?: number;
  theme_preference?: ThemePreference;
  paper_tint?: PaperTint;
  updated_at_ms?: number;
}

// ============================================================
// INVITATIONS
// ============================================================
export type InvitationStatus = "pending" | "accepted" | "revoked";

export interface InvitationDoc {
  email: string; // lowercase
  invited_by: string;
  role: UserRole;
  status: InvitationStatus;
  can_see_library?: boolean;
  can_add_books?: boolean;
  created_at: Timestamp;
  accepted_at?: Timestamp;
  expires_at?: Timestamp;
}

// ============================================================
// BOOKS
// ============================================================
export type BookStatus = "draft" | "published" | "archived" | "personal";

export interface BookDoc {
  // Core metadata
  title: string;
  subtitle?: string;
  authors: string[];
  /** Present on member-uploaded personal books (`status === "personal"`). */
  owner_uid?: string;
  /** Friendly display name of the person who uploaded/shared the book. */
  owner_name?: string;
  /** Array of member UIDs this book has been explicitly shared with. */
  shared_with?: string[];
  description?: string;
  cover_url?: string;
  isbn_10?: string;
  isbn_13?: string;
  publisher?: string;
  publication_year?: number;
  language: string;
  page_count?: number;
  estimated_reading_time_hours?: number;

  // Classification — multi-dimensional
  life_domains: LifeDomain[];
  life_stages: LifeStage[];
  rooms: Room[];
  /** Optional 7-Pillar Spiritual Reading Framework categories (for Chapel & Christian crossover books). */
  spiritual_pillars?: SpiritualPillar[];
  /** Optional detail sub-shelves (1A..7C) under the 7 Spiritual Pillars. */
  spiritual_subcategories?: SpiritualSubcategory[];
  reader_level: ReaderLevel;
  reading_modes: ReadingMode[];
  cultural_contexts: CulturalContext[];
  outcomes: string[];
  fields: string[];

  // Lineage (App 2 hooks — stored but unused in App 1 UI)
  pairs_with: string[];
  parent_books: string[];
  child_books: string[];

  // Curator voice
  why_this_book?: string;

  // Files (Cloudinary) — Phase 2
  pdf_url?: string;
  pdf_public_id?: string;
  epub_url?: string;
  epub_public_id?: string;
  /** True if this EPUB was machine-converted from the PDF (vs uploaded directly). */
  epub_converted_from_pdf?: boolean;
  /** Map of EPUB chapter -> PDF source page. Lets the EPUB reader navigate to
   * the matching chapter when an external reader (Voice/PDF) is at a given
   * page. Only populated for EPUBs converted from PDF. */
  epub_chapter_map?: EpubChapterMapping[];
  audio_summary_url?: string;
  audio_summary_public_id?: string;
  audio_summary_duration_seconds?: number;

  /** Full-book narration audio, generated from the PDF via TTS — Phase 9. */
  voice_segments?: VoiceSegment[];
  voice_provider?: "google" | "aws" | "elevenlabs";
  voice_total_seconds?: number;
  /** Total expected number of voice segments for this book (Phase 9s.3).
   * Written by generate-voice on each segment-save alongside the segment
   * itself, so the client can compare voice_segments.length to this and
   * detect a partial / interrupted generation. When segments.length equals
   * voice_total_segments, voice generation is complete. When less, an
   * earlier run was interrupted and the next click should "Resume" (no
   * reset) rather than "Re-generate" (full reset). Undefined on books
   * generated before 9s.3 — those are treated as complete to preserve the
   * old behavior. */
  voice_total_segments?: number;
  /** Cloudinary raw URL of the cached PDF extraction JSON (Phase 9o). The
   * generate-voice route extracts the entire PDF once on the first segment
   * call (10-30s for big books), then caches the result here so subsequent
   * segment calls fetch a small JSON instead of re-parsing the PDF. This
   * keeps each call under Vercel's 60s function timeout. Cleared on the
   * client's reset=true call so a new PDF triggers a fresh extraction. */
  voice_extraction_url?: string;
  /** Google TTS voice name used for this book's audio (Phase 9q). Exact
   * IDs from VOICE_CATALOG in src/lib/voices.ts. Undefined means "use the
   * default narrator" — preserves backward compat for books generated before
   * the picker existed. When this is changed and differs from the voice that
   * actually generated existing segments, generate-voice auto-resets so we
   * never end up with a book whose audio is a mix of two voices. */
  voice_id?: string;
  /** Narration mode — derived from the chosen voice's catalog entry. "synced"
   * uses Neural2/News voices that support SSML mark timepoints (paragraph
   * highlight sync). "premium" uses Studio/Chirp voices (best audio quality
   * but no live highlight). Stored on the book so the player can show a
   * "Premium audio" indicator and disable highlight UI when relevant. */
  voice_mode?: "synced" | "premium";

  // External links
  amazon_url?: string;
  okada_books_url?: string;
  external_url?: string;

  // Public sharing (Phase 9t). A single, revocable, unguessable token grants
  // anonymous read access to THIS book only — used for "share a book" links.
  // Admin-only to create. share_enabled gates access independently of the
  // token's existence so a link can be paused without losing the token.
  /** Whether the share link is currently active. When false, /share/<token>
   * returns 404 even if the token is correct. */
  share_enabled?: boolean;
  /** 24-char URL-safe random token. The ONLY credential the public share
   * route and public file proxy accept. Regenerating it invalidates every
   * previously-sent link. */
  share_token?: string;
  /** When the current token was generated. */
  share_created_at?: Timestamp;

  // Unified Studio & Desktop Sync extensions
  /** Stable desktop Chapter Reader Studio document ID for 2-way sync deduplication. */
  desktop_doc_id?: string;
  /** File signature (size:mtime) last synced from desktop. */
  desktop_file_sig?: string;
  /** Optional academic / course collection tag (e.g. "EEG 416", "Offer"). */
  course_tag?: string;
  /** Synthesized smart outline when PDF lacks embedded bookmarks. */
  smart_outline?: Array<{ level: number; title: string; page: number }>;
  /** Default Studio Neural narrator ID (e.g. "Ava", "Andrew", "Ezinne", "Abeo"). */
  preferred_studio_voice?: string;

  // System
  added_by: string;
  added_at: Timestamp;
  updated_at: Timestamp;
  status: BookStatus;
}

/** Book with its Firestore document ID attached. */
export type Book = BookDoc & { id: string };

/**
 * The strict subset of book data exposed on a public share page (Phase 9t).
 * The public /api/share/[token] route returns ONLY these fields — never the
 * full doc — so internal/admin metadata (added_by, status, voice config,
 * external store links, the share token itself, etc.) never leaks to an
 * anonymous viewer. File URLs are deliberately omitted; the share page loads
 * files through the token-authorized proxy instead of receiving raw
 * Cloudinary URLs.
 */
export interface SharedBook {
  id: string;
  title: string;
  authors?: string[];
  description?: string;
  cover_url?: string;
  page_count?: number;
  /** Which reader tabs to offer — derived server-side from which files exist,
   * so we don't reveal URLs just to decide which tabs to show. */
  has_pdf: boolean;
  has_epub: boolean;
  has_voice: boolean;
  has_audio_summary: boolean;
  /** Voice playback data — needed client-side to drive the VoiceReader. The
   * segment URLs here are already the token-authorized proxy paths, not raw
   * Cloudinary URLs. */
  voice_segments?: VoiceSegment[];
  voice_mode?: "synced" | "premium";
  voice_total_seconds?: number;
  /** Chapter map for the "now reading: chapter X" label + lock-screen
   * metadata. Title + page only — hrefs are harmless but unnecessary. */
  chapter_map?: EpubChapterMapping[];
}

/**
 * Mapping of EPUB chapters to PDF source pages — generated during PDF→EPUB
 * conversion. Lets us answer "what EPUB chapter contains PDF page N?" for
 * inter-reader navigation.
 */
export interface EpubChapterMapping {
  index: number;
  source_page_start: number;
  /** EPUB internal href like "chapter5.xhtml" — what epub.js navigates to. */
  href: string;
  title: string;
}

/**
 * One chunk of TTS-generated narration. Books generate N of these — typically
 * one per ~10 pages of source PDF — and the VoiceReader plays them in order
 * while tracking which source page is currently being narrated.
 */
export interface VoiceSegment {
  /** 1-indexed order of this segment within the book. */
  index: number;
  /** Cloudinary URL of the MP3. */
  url: string;
  /** Inclusive source-PDF page range this segment covers. */
  page_start: number;
  page_end: number;
  /** Audio duration in seconds. */
  duration: number;
  /** Character count of the source text (for cost accounting). */
  chars: number;
  /** Per-page paragraph text covered by this segment's audio. Populated
   * during voice generation by re-splitting each page's extracted text on
   * blank lines, then truncating each paragraph to ~320 chars (we only need
   * enough to do substring-matching against the rendered PDF text layer,
   * and full text would bloat the Firestore document past 1 MB on long books).
   * VoiceReader uses this to look up paragraph text by markName from the
   * timepoints below. Optional for backward compatibility — segments
   * generated before this field existed continue to work with page-level
   * (not paragraph-level) highlighting. */
  pages_paragraphs?: Array<{
    page: number;
    paragraphs: string[];
  }>;
  /** EXACT timepoints from Google TTS's SSML <mark> response — one entry per
   * paragraph, giving the precise second in the audio where the TTS engine
   * crosses that mark. Generated during synthesis by embedding `<mark name="pN-K"/>`
   * before each paragraph and requesting `enableTimePointing: ["SSML_MARK"]`
   * on the v1beta1 endpoint. When present, VoiceReader uses these for
   * paragraph-level sync (precise to ~10 ms) instead of estimating from
   * char/word counts. Optional for backward compatibility — segments
   * generated before this field existed fall back to char-weighted
   * approximation, which drifts 5-15 seconds over a long segment. */
  paragraph_timepoints?: Array<{
    /** Format: `p{page}-{paragraphIndex}` e.g. "p47-2" — encodes the source
     * page and paragraph index so we can map back to pages_paragraphs. */
    markName: string;
    /** Seconds offset from the start of this segment's audio. */
    time: number;
  }>;
  /** Voice that generated this segment (Phase 9q). When book.voice_id is
   * changed and differs from this, generate-voice auto-resets so the audio
   * doesn't end up mid-book in two different voices. Undefined on segments
   * generated before 9q — they get treated as the default narrator. */
  voice_id?: string;
}

// ============================================================
// READING PROGRESS
// ============================================================
export type ReadingStatus =
  | "want_to_read"
  | "currently_reading"
  | "finished"
  | "paused"
  | "abandoned";

export interface Highlight {
  id: string;
  page?: number;
  cfi?: string;
  text: string;
  note?: string;
  color?: "yellow" | "green" | "red" | "blue";
  created_at: Timestamp;
}

export interface CompletionReflection {
  core_thesis: string;
  lessons_learned: string;
  action_commitments: string;
  favorite_quotes?: string;
  rating?: number | null;
  draft_updated_at?: number;
  completed_at?: number | null;
}

export interface ReadingProgressDoc {
  user_id: string;
  book_id: string;
  status: ReadingStatus;

  current_page?: number;
  current_percent?: number;
  current_cfi?: string;
  current_audio_seconds?: number;
  /** Exact voice-reader restoration fields. current_page is a derived
   * approximation (computed from segment progress) and is good for cross-tab
   * sync, but it's not precise enough to resume audio at the exact pause point
   * — so we also persist the segment we were on plus the seconds within that
   * segment. The VoiceReader seeks the audio element to current_voice_seconds
   * on first metadata-load, restoring the listener to the precise position. */
  current_voice_segment_index?: number;
  current_voice_seconds?: number;

  started_at?: Timestamp;
  last_read_at?: Timestamp;
  finished_at?: Timestamp;

  notes?: string;
  rating?: number;
  highlights?: Highlight[];

  // Unified Chapter Reader Studio state & live telemetry
  /** Exact sentence index on current_page (0-indexed) for word/sentence cursor sync. */
  current_sentence?: number;
  /** Exact word index within current_sentence (0-indexed), if paused mid-sentence. */
  current_word?: number | null;
  /** Highest page index reached — enables live Passport pages-read accuracy before completion. */
  max_page_reached?: number;
  /** Cumulative minutes actively read or listened to in this book. */
  total_minutes_spent?: number;
  /** Completed TOC chapter/section identifiers (`✓ Completed` mastery tracking). */
  studied_chapters?: string[];
  /** Synced page bookmarks across Web, Phone PWA & Desktop Studio. */
  bookmarks?: StudioBookmark[];
  /** Per-user saved Studio Neural narrator override for this book. */
  preferred_voice?: string;
  /** Freehand pen/ink strokes, underlines, and direct on-page callouts keyed by 1-indexed page string. */
  ink_annotations?: Record<string, StudioPageAnnotation[]>;
  /** Book completion mastery exercise — unlocks 100% finished status once completed. */
  completion_reflection?: CompletionReflection;
}

export interface StudioBookmark {
  page: number; // 1-indexed page
  label?: string;
  title: string;
  created_at_ms: number;
}

export type StudioAnnotationKind = "highlight" | "underline" | "box" | "ink" | "text";

export interface StudioPageAnnotation {
  id: string;
  type: StudioAnnotationKind;
  color: "yellow" | "green" | "blue" | "pink" | "violet";
  /** Normalized [x0, y0, x1, y1] rects (0..1) for highlight/underline. */
  rects?: Array<[number, number, number, number]>;
  /** Normalized [x, y] stroke points (0..1) for freehand pen ink. */
  points?: Array<[number, number]>;
  width?: number;
  /** Direct on-page text note coordinates (0..1) and content. */
  x?: number;
  y?: number;
  text?: string;
  quote?: string;
  comment?: string;
  created_at_ms?: number;
}

// ============================================================
// NOTEBOOK  (Phase 9y — reading notes & highlights)
// ============================================================
//
// A member's notebook for a book is a set of independent `book_notes`
// documents — one per note. A highlight and a note are the SAME entity: a
// Note with an `anchor`. A bare highlight is just a note with a color, a
// captured `quote`, and an empty `body`; "send to notes / add text" only
// fills in the body. This keeps ONE source of truth (cf. paragraphs.ts):
// the reader renders highlight-notes on the page, the notebook lists the
// same notes — never two systems to reconcile.

/** The kind of note. Doubles as the "segment by type" grouping in the
 *  notebook. Catalog metadata (label, color, hint) lives in `notes.ts`. */
export type NoteType =
  | "highlight"
  | "insight"
  | "reflection"
  | "question"
  | "action"
  | "exercise"
  | "vocabulary"
  | "summary"
  | "meditation";

/** Where the note was captured. "manual" = typed straight into the notebook
 *  with no reader selection behind it. */
export type NoteMedium = "pdf" | "epub" | "audio" | "manual";

/** A highlight rectangle in NORMALIZED page coordinates (each value 0..1 of
 *  the PDF page's natural size). Scale-independent, so it redraws correctly at
 *  any zoom. Populated in Phase B (PDF highlighting); null until then. */
export interface NoteRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Everything needed to (a) group the note under the right chapter/segment,
 * (b) jump back to its exact source, and (c) re-render its highlight. Fields
 * are populated according to the medium — a manual note carries only the
 * chapter; a PDF highlight adds page + rects; an EPUB highlight adds the CFI
 * range; an audio note adds the timestamp.
 */
export interface NoteAnchor {
  medium: NoteMedium;
  /** Index into the book's `epub_chapter_map`; null = front matter / unfiled. */
  chapter_index: number | null;
  /** Denormalized chapter title for display/export without re-deriving. */
  chapter_title: string | null;
  /** Source PDF page (1-indexed). */
  page: number | null;
  /** Paragraph index on that page, per paragraphs.ts. Used for in-book order. */
  paragraph_index: number | null;
  /** EPUB reading location (single point). */
  cfi: string | null;
  /** EPUB highlight range — what epub.js annotates. Phase D. */
  cfi_range: string | null;
  /** Audio position in seconds (within the whole book's narration). Phase C. */
  audio_seconds: number | null;
  /** PDF highlight rectangles, normalized. Phase B. */
  rects: NoteRect[] | null;
}

/** A `book_notes` Firestore document. */
export interface NoteDoc {
  user_id: string;
  book_id: string;
  /** Denormalized `${user_id}_${book_id}`. Lets the notebook load a book's
   *  notes with a SINGLE equality filter — no composite index required. */
  user_book: string;
  type: NoteType;
  /** Highlight color (hex). null = no visual highlight (plain note). */
  color: string | null;
  /** Captured passage. Empty when the note isn't anchored to a quote. */
  quote: string;
  /** The member's own words (Markdown). Empty for a bare highlight. */
  body: string;
  /** Exercise checkbox state. null for non-exercise notes. */
  done: boolean | null;
  /** Favourite / "worth keeping" flag. */
  starred: boolean;
  anchor: NoteAnchor;
  /** Manual ordering within a chapter. Defaults to creation time so new notes
   *  land at the end of their chapter until the member reorders them. */
  order: number;
  /** True when the passage should render as an underline rather than background highlight. */
  underline?: boolean;
  /** True when the passage should render as a framed highlight box around text or diagrams. */
  box?: boolean;
  /** Optional target date (YYYY-MM-DD) for action / exercise execution on the Implementation Board. */
  due_date?: string | null;
  /** Optional life domain tag for Implementation Board filtering. */
  life_domain?: LifeDomain | null;
  /** Spaced-repetition recall tracking (ms epoch & recall count). */
  last_recalled_ms?: number;
  recall_count?: number;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** A note with its Firestore document ID attached. */
export type Note = NoteDoc & { id: string };

// ============================================================
// THE BOOK PRESCRIBER & LIBRARY KEEPER
// ============================================================
export type PrescriptionStatus =
  | "consulting"
  | "prescribed"
  | "active"
  | "completed"
  | "archived";

export interface PrescriberMessage {
  role: "user" | "prescriber";
  content: string;
  created_at_ms: number;
}

export interface PrescribedBookItem {
  title: string;
  authors: string[];
  /** Linked Firestore book ID if already present in the library. */
  library_book_id?: string | null;
  /** Room & Life Domain hints so missing books can be wishlisted cleanly. */
  suggested_room?: Room;
  suggested_domain?: LifeDomain;
  why_for_you: string;
  order: number;
  estimated_hours: number;
  first_pass_dosage: string;
  second_pass_dosage?: string;
  daily_minutes: number;
  recommended_mode: "daily" | "sprint" | "hybrid";
}

export interface PrescriptionDoc {
  user_id: string;
  title: string;
  challenge_category: string;
  status: PrescriptionStatus;
  messages: PrescriberMessage[];
  diagnosis?: string;
  items?: PrescribedBookItem[];
  total_course_length?: string;
  signs_of_progress?: string[];
  follow_up_note?: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type Prescription = PrescriptionDoc & { id: string };

// ============================================================
// READING TIMETABLE & INTENSE READING PROJECTS (SPRINTS)
// ============================================================
export type ReadingStreamKind =
  | "anchor"
  | "rotating_pillar"
  | "prescription"
  | "academic"
  | "free";

export type ReminderChannel = "in_app" | "gcal" | "whatsapp" | "email";

export interface TimetableSlotDoc {
  user_id: string;
  label: string;
  stream: ReadingStreamKind;
  room?: Room;
  book_id?: string | null;
  book_title?: string;
  /** 0 = Sunday .. 6 = Saturday */
  days_of_week: number[];
  /** HH:MM in 24-hour local wall-clock time */
  start_time: string;
  duration_minutes: number;
  target_pages?: number;
  reminder_channels: ReminderChannel[];
  active: boolean;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type TimetableSlot = TimetableSlotDoc & { id: string };

export type SprintStatus = "planned" | "active" | "completed" | "paused";

export interface SprintBlock {
  id: string;
  day_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM
  duration_minutes: number;
  label: string;
  book_id?: string | null;
  book_title: string;
  page_start?: number;
  page_end?: number;
  pass_type: "first_pass" | "deep_pass" | "consolidation";
  completed: boolean;
  takeaway?: string;
  completed_at_ms?: number;
}

export interface ReadingSprintDoc {
  user_id: string;
  title: string;
  goal_summary: string;
  source: "manual" | "prescription" | "balanced_plan";
  prescription_id?: string | null;
  room?: Room;
  book_ids: string[];
  books_meta: Array<{
    book_id?: string | null;
    title: string;
    authors: string[];
    total_pages: number;
  }>;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  status: SprintStatus;
  blocks: SprintBlock[];
  recurrence_note?: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type ReadingSprint = ReadingSprintDoc & { id: string };

// ============================================================
// ACCOUNTABILITY PARTNER & SESSION CHECK-OUTS
// ============================================================
export interface AccountabilityLogDoc {
  user_id: string;
  kind: "session_checkout" | "coach_checkin";
  date_ymd: string;
  book_id?: string | null;
  book_title?: string;
  slot_id?: string | null;
  sprint_id?: string | null;
  minutes_read?: number;
  pages_read?: number;
  page_start?: number;
  page_end?: number;
  takeaway?: string;
  action_item?: string;
  mood_or_obstacle?: string;
  coach_reply?: string;
  created_at: Timestamp;
}

export type AccountabilityLog = AccountabilityLogDoc & { id: string };

export interface CoachMessage {
  role: "user" | "coach";
  content: string;
  created_at_ms: number;
}

export type CoachNudgeMode = "off" | "gentle" | "active";
export type CoachNudgeStyle =
  | "smart_mix"
  | "followups_actions"
  | "reflections_gifts";

export interface PendingCoachFollowUp {
  id: string;
  topic: string;
  context: string;
  due_at_ms: number;
  created_at_ms: number;
  status: "pending" | "sent" | "dismissed";
  user_requested?: boolean;
}

export interface AccountabilityThreadDoc {
  user_id: string;
  active_commitment?: string;
  PreferredCheckInTime?: string; // e.g. "19:00"
  coach_tier?: "flagship" | "smart" | "fast";
  coach_voice?: string;
  coach_nickname?: string;
  whatsapp_voice_mode?: "on_voice" | "always" | "text_only";
  nudge_mode?: CoachNudgeMode;
  nudge_style?: CoachNudgeStyle;
  nudge_voice?: boolean;
  nudge_quiet_start?: string;
  nudge_quiet_end?: string;
  nudge_muted_until_ms?: number;
  last_user_whatsapp_at_ms?: number;
  last_nudge_at_ms?: number;
  nudges_today_ymd?: string;
  nudges_today_count?: number;
  unanswered_nudges?: number;
  pending_followups?: PendingCoachFollowUp[];
  pending_nudge_draft?: {
    message: string;
    signal_kind: string;
    signal_summary: string;
    followup_id?: string | null;
    created_at_ms: number;
  } | null;
  messages: CoachMessage[];
  updated_at: Timestamp;
}

// ============================================================
// ACQUISITION WISHLIST (MISSING IMPORTANT BOOKS)
// ============================================================
export interface BookWishlistDoc {
  user_id: string;
  title: string;
  authors: string[];
  why_needed: string;
  source: "prescriber" | "balanced_plan" | "manual";
  prescription_id?: string | null;
  suggested_room?: Room;
  suggested_domain?: LifeDomain;
  priority: "urgent" | "high" | "normal";
  status: "wanted" | "acquired";
  acquired_book_id?: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type BookWishlistItem = BookWishlistDoc & { id: string };

// ============================================================
// GROWTH DIAGNOSTIC, LIVED-STRENGTH RADAR & RE-CHECK ENGINE
// ============================================================
export interface DiagnosedSpiritualWeakness {
  pillar: SpiritualPillar;
  subcategory: SpiritualSubcategory;
  /** 0..100 lived strength score (lower = greater need for light). */
  score: number;
  prev_score?: number;
  diagnosis_label: string;
  symptom_echo: string;
}

export interface SpiritualCheckupState {
  pillar_scores: Partial<Record<SpiritualPillar, number>>;
  prev_pillar_scores?: Partial<Record<SpiritualPillar, number>>;
  subcategory_scores: Partial<Record<SpiritualSubcategory, number>>;
  prev_subcategory_scores?: Partial<Record<SpiritualSubcategory, number>>;
  top_weaknesses: DiagnosedSpiritualWeakness[];
  answers: Record<string, string | number>;
  assessed_at_ms: number;
  checkup_count: number;
}

export interface DiagnosedRoomWeakness {
  room: Room;
  score: number;
  prev_score?: number;
  diagnosis_label: string;
}

export interface LifeAreaPulseState {
  room_scores: Partial<Record<Room, number>>;
  prev_room_scores?: Partial<Record<Room, number>>;
  top_weak_rooms: DiagnosedRoomWeakness[];
  answers: Record<string, number>;
  assessed_at_ms: number;
  checkup_count: number;
}

export interface GrowthTargetItem {
  id: string;
  scope: "spiritual" | "life";
  pillar?: SpiritualPillar;
  subcategory?: SpiritualSubcategory;
  room?: Room;
  book_id?: string | null;
  book_title: string;
  why_reading: string;
  action_experiment?: string;
  baseline_score: number;
  current_score: number;
  recheck_count: number;
  status: "active" | "improved" | "needs_new_angle";
  started_at_ms: number;
  last_rechecked_at_ms?: number;
}

export interface AssessmentHistoryEntry {
  at_ms: number;
  kind:
    | "spiritual_full"
    | "spiritual_recheck"
    | "life_pulse"
    | "life_recheck";
  focus_key?: string;
  focus_label?: string;
  before_score?: number;
  after_score?: number;
}

export interface GrowthAssessmentDoc {
  user_id: string;
  spiritual?: SpiritualCheckupState | null;
  life_areas?: LifeAreaPulseState | null;
  growth_targets?: GrowthTargetItem[];
  history?: AssessmentHistoryEntry[];
  created_at?: Timestamp;
  updated_at?: Timestamp;
}
