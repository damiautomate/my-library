// ============================================================
// THE 7-PILLAR HOLISTIC CHRISTIAN READING FRAMEWORK
// Reading-state detection, Completed-first scoring, 203-book PC
// shelf integration, 4 Counterbalance Rules, and Gap-Fillers.
// Source: spiritual_reading_framework.md
// ============================================================

import {
  SPIRITUAL_PILLARS,
  SPIRITUAL_PILLAR_KEYS,
  SPIRITUAL_SUBCATEGORIES,
  subcategoriesForPillar,
  type SpiritualPillar,
  type SpiritualSubcategory,
} from "./taxonomy";
import {
  PC_SPIRITUAL_CATALOG,
  type PcSpiritualBook,
} from "./spiritual-pc-catalog";
import type { Book, ReadingProgressDoc } from "./types";

// ---------------------------------------------------------------------------
// 1. Honest, Unified Book Reading State & Completed-First Scoring
// ---------------------------------------------------------------------------

export type BookReadingState =
  | "completed"
  | "reflect"
  | "reading"
  | "paused"
  | "not_started";

export interface BookReadingSummary {
  state: BookReadingState;
  /** 0..100 display percentage (respecting 95% Mastery Gate until reflection). */
  percent: number;
  pagesRead: number;
  totalPages: number | null;
  /** Completed-first balance points: Completed ~105, Reflect(95%) ~84, Reading 10..45, Unread 0 */
  creditPoints: number;
  shortBadge: string;
  detailLabel: string;
}

export function classifyBookReadingState(
  book: Pick<Book, "page_count">,
  prog?: ReadingProgressDoc | null,
): BookReadingSummary {
  const totalPages =
    typeof book.page_count === "number" && book.page_count > 0
      ? book.page_count
      : null;

  if (!prog) {
    return {
      state: "not_started",
      percent: 0,
      pagesRead: 0,
      totalPages,
      creditPoints: 0,
      shortBadge: "Not started",
      detailLabel: totalPages ? `${totalPages} pp. · Not started` : "Not started",
    };
  }

  const hasReflection = Boolean(prog.completion_reflection?.completed_at);
  const rawPct = Math.max(0, Math.min(100, Math.round(prog.current_percent ?? 0)));
  const maxPage = Math.max(prog.max_page_reached ?? 0, prog.current_page ?? 0);

  // Estimate pages read cleanly across Web PDFReader, EPUBReader, and Desktop Sync
  let pagesRead = 0;
  if (hasReflection || prog.status === "finished") {
    pagesRead = totalPages ?? (maxPage > 0 ? maxPage : 120);
  } else if (maxPage > 1) {
    pagesRead =
      totalPages && maxPage >= totalPages ? totalPages : Math.max(1, maxPage - 1);
  } else if (rawPct > 0 && totalPages) {
    pagesRead = Math.max(1, Math.round((rawPct / 100) * totalPages));
  }

  // Reached end of book? (Either >=95% in reader, status="finished", or read >=94% of total pages)
  const reachedEnd =
    rawPct >= 95 ||
    prog.status === "finished" ||
    Boolean(totalPages && totalPages >= 12 && maxPage >= Math.floor(totalPages * 0.94));

  // STATE 1: Fully Completed (100% + Completion Reflection submitted)
  if (hasReflection) {
    const depthBonus = Math.min(15, Math.round(pagesRead / 30));
    return {
      state: "completed",
      percent: 100,
      pagesRead,
      totalPages,
      creditPoints: 100 + depthBonus,
      shortBadge: "Completed",
      detailLabel:
        pagesRead > 0 ? `${pagesRead} pp. · Completed ✓` : "100% · Completed ✓",
    };
  }

  // STATE 2: Read to the end (95% Mastery Cap) — awaiting Completion Reflection
  if (reachedEnd) {
    const depthBonus = Math.min(12, Math.round(pagesRead / 30));
    return {
      state: "reflect",
      percent: 95,
      pagesRead,
      totalPages,
      creditPoints: 78 + depthBonus,
      shortBadge: "Read · Reflect",
      detailLabel:
        pagesRead > 0
          ? `${pagesRead} pp. read · Write reflection → 100%`
          : "95% read · Write reflection → 100%",
    };
  }

  const inferredPct =
    rawPct > 0
      ? Math.min(94, rawPct)
      : totalPages && pagesRead > 0
        ? Math.min(94, Math.max(2, Math.round((pagesRead / totalPages) * 100)))
        : 0;

  // STATE 3: Paused mid-book
  if (prog.status === "paused" && (pagesRead >= 2 || inferredPct >= 2)) {
    const pts = Math.max(6, Math.round((Math.max(inferredPct, 10) / 100) * 24));
    return {
      state: "paused",
      percent: inferredPct,
      pagesRead,
      totalPages,
      creditPoints: pts,
      shortBadge: inferredPct > 0 ? `Paused · ${inferredPct}%` : "Paused",
      detailLabel:
        pagesRead > 0
          ? `${pagesRead}${totalPages ? `/${totalPages}` : ""} pp. · Paused`
          : "Paused",
    };
  }

  // STATE 4: Currently Reading (actively started)
  if (
    (prog.status === "currently_reading" && (pagesRead >= 1 || inferredPct >= 1)) ||
    pagesRead >= 3 ||
    inferredPct >= 3
  ) {
    const progressPts = Math.max(
      9,
      Math.round((Math.max(inferredPct, 12) / 100) * 38),
    );
    const pageBonus = Math.min(7, Math.round(pagesRead / 40));
    return {
      state: "reading",
      percent: inferredPct,
      pagesRead,
      totalPages,
      creditPoints: progressPts + pageBonus,
      shortBadge:
        inferredPct > 0 ? `Reading · ${inferredPct}%` : `Reading · ${pagesRead}p`,
      detailLabel:
        pagesRead > 0
          ? `${pagesRead}${totalPages ? `/${totalPages}` : ""} pp.${
              inferredPct > 0 ? ` (${inferredPct}%)` : ""
            }`
          : `${inferredPct}% read`,
    };
  }

  // STATE 5: Not started yet (want_to_read or opened only on cover/page 1)
  return {
    state: "not_started",
    percent: 0,
    pagesRead: 0,
    totalPages,
    creditPoints: 0,
    shortBadge: "Not started",
    detailLabel: totalPages ? `${totalPages} pp. · Not started` : "Not started",
  };
}

// ---------------------------------------------------------------------------
// 2. Interfaces
// ---------------------------------------------------------------------------

export interface FrameworkBookEntry {
  pillar: SpiritualPillar;
  subcategory: SpiritualSubcategory;
  isCornerstone?: boolean;
  isCrossover?: boolean;
}

export interface OutsideGapFiller {
  id: string;
  pillar: SpiritualPillar;
  subcategory: SpiritualSubcategory;
  title: string;
  authors: string[];
  gapTag: string;
  whyNeeded: string;
  priority: "urgent" | "high" | "normal";
}

export interface ResolvedSpiritualInfo {
  pillars: SpiritualPillar[];
  subcategories: SpiritualSubcategory[];
  source: "explicit" | "framework" | "inferred" | "none";
  isSpiritualBook: boolean;
  isCrossover: boolean;
  isCornerstone: boolean;
}

export interface SubcategoryBalanceMetric {
  key: SpiritualSubcategory;
  code: string;
  label: string;
  shortLabel: string;
  siteCount: number;
  pcOnlyCount: number;
  completedOrReflectCount: number;
  pagesRead: number;
}

export interface SpiritualSiteBookItem {
  book: Book;
  resolved: ResolvedSpiritualInfo;
  reading: BookReadingSummary;
}

export interface SpiritualPillarMetric {
  pillar: SpiritualPillar;
  order: number;
  label: string;
  shortLabel: string;
  roleTag: string;
  coreQuestion: string;
  desc: string;
  /** Books uploaded on my-library site in this pillar */
  libraryCount: number;
  chapelCount: number;
  crossoverCount: number;
  /** Additional books owned on user's PC (Desktop\Books) not yet uploaded to site */
  pcOnlyCount: number;
  completedCount: number;
  reflectCount: number;
  readingCount: number;
  pausedCount: number;
  unreadSiteCount: number;
  pagesRead: number;
  creditPoints: number;
  /** Normalized 0..100 score weighted primarily by Completed -> Reflect -> Reading % */
  score: number;
  isActiveRotation: boolean;
  isNeglected: boolean;
  subcategories: SubcategoryBalanceMetric[];
  books: SpiritualSiteBookItem[];
  pcOnlyBooks: PcSpiritualBook[];
}

export interface CounterbalanceAlert {
  id: string;
  ruleLabel: string;
  shortTip: string;
  targetPillar: SpiritualPillar;
}

export type RecommendedSpiritualNext =
  | {
      kind: "site";
      pillar: SpiritualPillar;
      reason: string;
      book: Book;
      resolved: ResolvedSpiritualInfo;
      reading: BookReadingSummary;
    }
  | {
      kind: "pc";
      pillar: SpiritualPillar;
      reason: string;
      pcBook: PcSpiritualBook;
    };

export interface SpiritualBalanceSummary {
  metrics: SpiritualPillarMetric[];
  activePillar: SpiritualPillar;
  activePillarIndex: number;
  activePillarsCount: number;
  totalSpiritualBooks: number;
  chapelCount: number;
  crossoverCount: number;
  totalPcOnlyBooks: number;
  totalCompletedCount: number;
  totalReflectCount: number;
  totalReadingCount: number;
  totalPagesRead: number;
  untaggedCount: number;
  neglectedMetrics: SpiritualPillarMetric[];
  counterbalanceAlerts: CounterbalanceAlert[];
  recommendedNext: RecommendedSpiritualNext[];
  recommendedGapFillers: OutsideGapFiller[];
}

// ---------------------------------------------------------------------------
// 3. Title Normalization & Strict Curated Catalog Lookup
// ---------------------------------------------------------------------------

export function normSpiritualTitle(raw: string): string {
  return raw
    .replace(/^_?oceanofpdf\.com[_-]?/i, "")
    .replace(/\.(pdf|epub)$/i, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/['’`"]/g, "")
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const FRAMEWORK_LOOKUP = new Map<string, FrameworkBookEntry>();

function registerEntry(
  rawTitle: string,
  entry: FrameworkBookEntry,
) {
  const key = normSpiritualTitle(rawTitle);
  if (!key) return;
  if (!FRAMEWORK_LOOKUP.has(key)) {
    FRAMEWORK_LOOKUP.set(key, entry);
  }
}

// Register all 203 verified PC Spiritual & Crossover books
for (const item of PC_SPIRITUAL_CATALOG) {
  registerEntry(item.title, {
    pillar: item.pillar,
    subcategory: item.subcategory,
    isCornerstone: item.isCornerstone,
    isCrossover: item.isCrossover,
  });
}

// Register additional title variants + God's Generals + Outside Gap-Fillers
const EXTRA_KNOWN_TITLES: Array<{
  titles: string[];
  pillar: SpiritualPillar;
  subcategory: SpiritualSubcategory;
  isCornerstone?: boolean;
  isCrossover?: boolean;
}> = [
  {
    titles: [
      "Zoe",
      "TheCross of Christ",
      "The Cross of Christ",
      "Gentle and Lowly",
    ],
    pillar: "knowing_god_scripture",
    subcategory: "redemption_grace_identity",
  },
  {
    titles: [
      "The Existence and Attributes of God",
      "Existence and Attributes of God",
    ],
    pillar: "knowing_god_scripture",
    subcategory: "god_character_majesty",
    isCornerstone: true,
  },
  {
    titles: ["The Reason for God"],
    pillar: "knowing_god_scripture",
    subcategory: "apologetics_foundations",
  },
  {
    titles: [
      "How to Read the Bible for All Its Worth",
      "God's Big Picture",
      "The Drama of Scripture",
      "Women of the Word",
      "Living by the Book",
    ],
    pillar: "knowing_god_scripture",
    subcategory: "scripture_interpretation",
    isCornerstone: true,
  },
  {
    titles: [
      "With: Reimagining the Way You Relate to God",
      "Pressing In",
      "Confessions",
    ],
    pillar: "intimacy_prayer_disciplines",
    subcategory: "abiding_presence",
  },
  {
    titles: ["Celebration of Discipline"],
    pillar: "intimacy_prayer_disciplines",
    subcategory: "spiritual_disciplines",
  },
  {
    titles: [
      "Prayer: Experiencing Awe and Intimacy with God",
      "A Praying Life",
    ],
    pillar: "intimacy_prayer_disciplines",
    subcategory: "prayer_worship",
  },
  {
    titles: ["The Screwtape Letters", "The Pursuit of Holiness"],
    pillar: "sanctification_holiness",
    subcategory: "sin_idols_purity",
  },
  {
    titles: ["The Calvary Road", "A Tale of Three Kings"],
    pillar: "sanctification_holiness",
    subcategory: "crucified_self_maturity",
  },
  {
    titles: ["Emotionally Healthy Spirituality"],
    pillar: "sanctification_holiness",
    subcategory: "agape_character_wholeness",
    isCornerstone: true,
  },
  {
    titles: ["Forgotten God"],
    pillar: "holy_spirit_faith_power",
    subcategory: "holy_spirit_leading",
  },
  {
    titles: ["Practicing the Power"],
    pillar: "holy_spirit_faith_power",
    subcategory: "spiritual_gifts_supernatural",
  },
  {
    titles: ["The Bondage Breaker"],
    pillar: "warfare_suffering_trials",
    subcategory: "spiritual_authority_warfare",
  },
  {
    titles: [
      "Walking with God through Pain and Suffering",
      "Trusting God: Even When Life Hurts",
      "Trusting God",
      "The Problem of Pain",
      "A Grief Observed",
      "Dark Clouds, Deep Mercy",
    ],
    pillar: "warfare_suffering_trials",
    subcategory: "suffering_grief_endurance",
    isCornerstone: true,
  },
  {
    titles: ["Every Good Endeavor"],
    pillar: "kingdom_purpose_stewardship",
    subcategory: "kingdom_purpose_vocation",
    isCornerstone: true,
  },
  {
    titles: ["In Charge", "Spiritual Leadership", "In the Name of Jesus"],
    pillar: "kingdom_purpose_stewardship",
    subcategory: "christian_leadership",
  },
  {
    titles: ["The Treasure Principle", "Money, Possessions, and Eternity"],
    pillar: "kingdom_purpose_stewardship",
    subcategory: "financial_stewardship",
  },
  {
    titles: ["The 5 Love Languages", "The Meaning of Marriage"],
    pillar: "kingdom_purpose_stewardship",
    subcategory: "marriage_family",
    isCrossover: true,
  },
  {
    titles: [
      "Life Together",
      "Nine Marks of a Healthy Church",
      "Rediscovering Church",
    ],
    pillar: "church_mission_biography",
    subcategory: "church_community",
    isCornerstone: true,
  },
  {
    titles: [
      "The Master Plan of Evangelism",
      "Let the Nations Be Glad!",
      "Generous Justice",
    ],
    pillar: "church_mission_biography",
    subcategory: "evangelism_mission",
  },
  {
    titles: [
      "God's Generals",
      "God's General",
      "Church History in Plain Language",
    ],
    pillar: "church_mission_biography",
    subcategory: "church_history_biography",
    isCrossover: true,
  },
];

for (const group of EXTRA_KNOWN_TITLES) {
  for (const t of group.titles) {
    registerEntry(t, {
      pillar: group.pillar,
      subcategory: group.subcategory,
      isCornerstone: group.isCornerstone,
      isCrossover: group.isCrossover,
    });
  }
}

// ---------------------------------------------------------------------------
// 4. Outside Gap-Fillers (True Unowned Classics — Neither On Site Nor On PC)
// ---------------------------------------------------------------------------

export const OUTSIDE_SPIRITUAL_GAP_FILLERS: OutsideGapFiller[] = [
  {
    id: "gf-p1-fee-stuart",
    pillar: "knowing_god_scripture",
    subcategory: "scripture_interpretation",
    title: "How to Read the Bible for All Its Worth",
    authors: ["Gordon D. Fee", "Douglas Stuart"],
    gapTag: "Bible Interpretation (0 owned)",
    whyNeeded: "Context-faithful reading across Epistles, Narrative, Psalms & Prophecy.",
    priority: "urgent",
  },
  {
    id: "gf-p1-roberts",
    pillar: "knowing_god_scripture",
    subcategory: "scripture_interpretation",
    title: "God's Big Picture",
    authors: ["Vaughan Roberts"],
    gapTag: "Whole-Bible Storyline",
    whyNeeded: "Short, clear map of the Bible's Kingdom arc from Genesis to Revelation.",
    priority: "high",
  },
  {
    id: "gf-p1-ortlund",
    pillar: "knowing_god_scripture",
    subcategory: "redemption_grace_identity",
    title: "Gentle and Lowly",
    authors: ["Dane Ortlund"],
    gapTag: "Heart of Christ",
    whyNeeded: "Christ's heart for sinners and sufferers from the Gospels and Puritans.",
    priority: "normal",
  },
  {
    id: "gf-p2-keller-prayer",
    pillar: "intimacy_prayer_disciplines",
    subcategory: "prayer_worship",
    title: "Prayer: Experiencing Awe and Intimacy with God",
    authors: ["Timothy Keller"],
    gapTag: "Theology & Practice of Prayer",
    whyNeeded: "Unites Augustine, Luther, Calvin, and the Puritans on daily prayer.",
    priority: "high",
  },
  {
    id: "gf-p2-miller",
    pillar: "intimacy_prayer_disciplines",
    subcategory: "prayer_worship",
    title: "A Praying Life",
    authors: ["Paul E. Miller"],
    gapTag: "Honest Daily Prayer",
    whyNeeded: "Practical guide to praying authentically amidst a busy, distracted life.",
    priority: "normal",
  },
  {
    id: "gf-p3-scazzero",
    pillar: "sanctification_holiness",
    subcategory: "agape_character_wholeness",
    title: "Emotionally Healthy Spirituality",
    authors: ["Peter Scazzero"],
    gapTag: "Emotional Health (0 owned)",
    whyNeeded: "Heals emotional immaturity, family wounds, and hidden reactivity beneath spiritual activity.",
    priority: "urgent",
  },
  {
    id: "gf-p3-screwtape",
    pillar: "sanctification_holiness",
    subcategory: "sin_idols_purity",
    title: "The Screwtape Letters",
    authors: ["C. S. Lewis"],
    gapTag: "Subtle Pride & Temptation",
    whyNeeded: "Exposes self-deception and subtle spiritual pride with razor-sharp clarity.",
    priority: "high",
  },
  {
    id: "gf-p4-storms",
    pillar: "holy_spirit_faith_power",
    subcategory: "spiritual_gifts_supernatural",
    title: "Practicing the Power",
    authors: ["Sam Storms"],
    gapTag: "Exegetical Charismatic Balance",
    whyNeeded: "Pastorally wise, Scripture-anchored practice of spiritual gifts without hype.",
    priority: "normal",
  },
  {
    id: "gf-p4-chan",
    pillar: "holy_spirit_faith_power",
    subcategory: "holy_spirit_leading",
    title: "Forgotten God",
    authors: ["Francis Chan"],
    gapTag: "Reverent Spirit Dependence",
    whyNeeded: "Accessible call to everyday dependence on the person of the Holy Spirit.",
    priority: "normal",
  },
  {
    id: "gf-p5-keller-suffering",
    pillar: "warfare_suffering_trials",
    subcategory: "suffering_grief_endurance",
    title: "Walking with God through Pain and Suffering",
    authors: ["Timothy Keller"],
    gapTag: "Suffering Theology (0 owned)",
    whyNeeded: "Essential theological counterweight to warfare reads — trusting God in the furnace.",
    priority: "urgent",
  },
  {
    id: "gf-p5-vroegop",
    pillar: "warfare_suffering_trials",
    subcategory: "suffering_grief_endurance",
    title: "Dark Clouds, Deep Mercy",
    authors: ["Mark Vroegop"],
    gapTag: "Biblical Lament",
    whyNeeded: "Recovers the Psalms' lost language of praying honestly through grief and waiting.",
    priority: "high",
  },
  {
    id: "gf-p5-anderson",
    pillar: "warfare_suffering_trials",
    subcategory: "spiritual_authority_warfare",
    title: "The Bondage Breaker",
    authors: ["Neil T. Anderson"],
    gapTag: "Truth-Centered Freedom",
    whyNeeded: "Grounds spiritual freedom in repentance, forgiveness, and identity in Christ.",
    priority: "normal",
  },
  {
    id: "gf-p6-alcorn",
    pillar: "kingdom_purpose_stewardship",
    subcategory: "financial_stewardship",
    title: "The Treasure Principle",
    authors: ["Randy Alcorn"],
    gapTag: "Generosity Counterbalance",
    whyNeeded: "Balances prosperity reads by anchoring money in eternal Kingdom generosity.",
    priority: "high",
  },
  {
    id: "gf-p6-keller-work",
    pillar: "kingdom_purpose_stewardship",
    subcategory: "kingdom_purpose_vocation",
    title: "Every Good Endeavor",
    authors: ["Timothy Keller"],
    gapTag: "Theology of Secular Work",
    whyNeeded: "Connects engineering, business, and career directly to God's redemptive work.",
    priority: "high",
  },
  {
    id: "gf-p6-keller-marriage",
    pillar: "kingdom_purpose_stewardship",
    subcategory: "marriage_family",
    title: "The Meaning of Marriage",
    authors: ["Timothy Keller", "Kathy Keller"],
    gapTag: "Covenant Marriage",
    whyNeeded: "Pairs with Myles Munroe to anchor singleness and marriage in gospel grace.",
    priority: "normal",
  },
  {
    id: "gf-p7-bonhoeffer",
    pillar: "church_mission_biography",
    subcategory: "church_community",
    title: "Life Together",
    authors: ["Dietrich Bonhoeffer"],
    gapTag: "Christian Community (0 owned)",
    whyNeeded: "Classic portrait of real, unvarnished Christian fellowship and local body life.",
    priority: "urgent",
  },
  {
    id: "gf-p7-shelley",
    pillar: "church_mission_biography",
    subcategory: "church_history_biography",
    title: "Church History in Plain Language",
    authors: ["Bruce L. Shelley"],
    gapTag: "Church History (0 owned)",
    whyNeeded: "Full 2,000-year sweep from the Early Fathers and Reformation to global faith.",
    priority: "urgent",
  },
  {
    id: "gf-p7-dever",
    pillar: "church_mission_biography",
    subcategory: "church_community",
    title: "Nine Marks of a Healthy Church",
    authors: ["Mark Dever"],
    gapTag: "Healthy Local Church",
    whyNeeded: "Biblical blueprint for discerning and serving inside a healthy local church.",
    priority: "high",
  },
];

// ---------------------------------------------------------------------------
// 5. Strict Framework Match & Heuristic Resolver (Zero Secular False Positives!)
// ---------------------------------------------------------------------------

function checkAmbiguousShortTitle(
  normKey: string,
  authors?: string[],
  inChapel?: boolean,
): boolean {
  const aStr = (authors ?? []).join(" ").toLowerCase();
  if (normKey === "with") {
    return aStr.includes("jethani") || aStr.includes("skye") || Boolean(inChapel && !aStr);
  }
  if (normKey === "vision") {
    return aStr.includes("wilkerson") || Boolean(inChapel);
  }
  if (normKey === "confessions") {
    return aStr.includes("augustine") || Boolean(inChapel);
  }
  if (normKey === "identification") {
    return aStr.includes("kenyon") || Boolean(inChapel);
  }
  if (normKey === "in charge") {
    return aStr.includes("munroe") || Boolean(inChapel);
  }
  return true;
}

export function matchFrameworkCatalog(
  title: string,
  authors?: string[],
  inChapel?: boolean,
): FrameworkBookEntry | null {
  const norm = normSpiritualTitle(title);
  if (!norm) return null;

  const exact = FRAMEWORK_LOOKUP.get(norm);
  if (exact && checkAmbiguousShortTitle(norm, authors, inChapel)) {
    return exact;
  }

  // Try base title before ":" or " - " ONLY when base title is multi-word (or in Chapel)
  const baseTitle = title.split(/\s*[:—–]\s*|\s+-\s+/)[0] ?? "";
  const normBase = normSpiritualTitle(baseTitle);
  if (
    normBase &&
    normBase !== norm &&
    (normBase.includes(" ") || inChapel)
  ) {
    const exactBase = FRAMEWORK_LOOKUP.get(normBase);
    if (exactBase && checkAmbiguousShortTitle(normBase, authors, inChapel)) {
      return exactBase;
    }
  }

  // Prefix match ONLY for Chapel books (e.g. "Overcoming Crisis Expanded Ed" vs "Overcoming Crisis")
  if (inChapel && norm.length >= 12) {
    for (const [key, entry] of FRAMEWORK_LOOKUP.entries()) {
      if (key.length >= 12 && (norm.startsWith(key) || key.startsWith(norm))) {
        return entry;
      }
    }
  }

  return null;
}

function inferChapelPillar(
  book: Pick<Book, "title" | "subtitle" | "description" | "outcomes" | "rooms">,
): {
  pillar: SpiritualPillar;
  subcategory: SpiritualSubcategory;
} {
  const hay = [
    book.title,
    book.subtitle ?? "",
    book.description ?? "",
    ...(book.outcomes ?? []),
  ]
    .join(" ")
    .toLowerCase();

  if (/\b(warfare|devil|satan|demon|deliverance|oppression|curses?|witchcraft|spiritual battle|invisible battle|authority over)\b/.test(hay)) {
    return { pillar: "warfare_suffering_trials", subcategory: "spiritual_authority_warfare" };
  }
  if (/\b(suffering|grief|lament|pain|persecution|crisis|affliction|sorrow|trials)\b/.test(hay)) {
    return { pillar: "warfare_suffering_trials", subcategory: "suffering_grief_endurance" };
  }
  if (/\b(general|generals|biography|memoir|martyr|church history|missionary|smuggler|reformation|early church)\b/.test(hay) || (book.rooms ?? []).includes("hall_of_elders")) {
    return { pillar: "church_mission_biography", subcategory: "church_history_biography" };
  }
  if (/\b(evangelis|soul winning|great commission|missions|unreached)\b/.test(hay)) {
    return { pillar: "church_mission_biography", subcategory: "evangelism_mission" };
  }
  if (/\b(local church|body of christ|ecclesiology|church life|ministry gifts|fivefold)\b/.test(hay)) {
    return { pillar: "church_mission_biography", subcategory: "church_community" };
  }
  if (/\b(healing|divine health|miracle|sick|faith|spoken word|confession of faith)\b/.test(hay)) {
    return { pillar: "holy_spirit_faith_power", subcategory: "faith_healing" };
  }
  if (/\b(tongues|prophecy|prophet|visions|supernatural|angels|spiritual gifts|manifestation)\b/.test(hay)) {
    return { pillar: "holy_spirit_faith_power", subcategory: "spiritual_gifts_supernatural" };
  }
  if (/\b(holy spirit|anointing|pentecost|spirit-led|led by the spirit|filled with the spirit)\b/.test(hay)) {
    return { pillar: "holy_spirit_faith_power", subcategory: "holy_spirit_leading" };
  }
  if (/\b(holiness|mortification|sin|idols?|purity|lust|sex|temptation|flesh|repentance)\b/.test(hay)) {
    return { pillar: "sanctification_holiness", subcategory: "sin_idols_purity" };
  }
  if (/\b(crucified|maturity|character|humility|emotional health|agape|love never fails|forgiveness)\b/.test(hay)) {
    return { pillar: "sanctification_holiness", subcategory: "crucified_self_maturity" };
  }
  if (/\b(prayer|pray|intercession|worship|praise|fasting)\b/.test(hay)) {
    return { pillar: "intimacy_prayer_disciplines", subcategory: "prayer_worship" };
  }
  if (/\b(discipline|rule of life|sabbath|solitude|devotional|abiding|presence of god|pursuit of god|intimacy)\b/.test(hay)) {
    return { pillar: "intimacy_prayer_disciplines", subcategory: "abiding_presence" };
  }
  if (/\b(marriage|dating|singleness|divorce|parenting|fatherhood|family|husband|wife)\b/.test(hay)) {
    return { pillar: "kingdom_purpose_stewardship", subcategory: "marriage_family" };
  }
  if (/\b(prosperity|finances?|money|generosity|stewardship|wealth|tithe)\b/.test(hay)) {
    return { pillar: "kingdom_purpose_stewardship", subcategory: "financial_stewardship" };
  }
  if (/\b(leader|leadership|mentor|shepherd)\b/.test(hay)) {
    return { pillar: "kingdom_purpose_stewardship", subcategory: "christian_leadership" };
  }
  if (/\b(kingdom|purpose|destiny|potential|vision|calling|vocation|work|time|success|wisdom)\b/.test(hay)) {
    return { pillar: "kingdom_purpose_stewardship", subcategory: "kingdom_purpose_vocation" };
  }
  if (/\b(hermeneutics|bible study|interpret|scripture|old testament|new testament)\b/.test(hay)) {
    return { pillar: "knowing_god_scripture", subcategory: "scripture_interpretation" };
  }
  if (/\b(apologetics|evidence|reason for god|mere christianity)\b/.test(hay)) {
    return { pillar: "knowing_god_scripture", subcategory: "apologetics_foundations" };
  }
  if (/\b(redemption|grace|cross|covenant|blood|new creation|in christ|righteousness|salvation)\b/.test(hay)) {
    return { pillar: "knowing_god_scripture", subcategory: "redemption_grace_identity" };
  }
  return { pillar: "knowing_god_scripture", subcategory: "god_character_majesty" };
}

export function resolveBookSpiritualClassification(
  book: Pick<
    Book,
    | "title"
    | "subtitle"
    | "authors"
    | "description"
    | "rooms"
    | "life_domains"
    | "cultural_contexts"
    | "outcomes"
    | "spiritual_pillars"
    | "spiritual_subcategories"
  >,
): ResolvedSpiritualInfo {
  const inChapel = (book.rooms ?? []).includes("chapel");
  const isChristianContext = (book.cultural_contexts ?? []).includes("christian");
  const hasSpiritualDomain = (book.life_domains ?? []).includes(
    "spiritual_development",
  );
  const isSecularOnly =
    (book.cultural_contexts ?? []).includes("secular") && !isChristianContext;

  const frameworkMatch = matchFrameworkCatalog(
    book.title ?? "",
    book.authors,
    inChapel,
  );

  // Explicit tags win UNLESS a non-Chapel secular book was auto-backfilled earlier
  const explicitPillars = (book.spiritual_pillars ?? []).filter(
    (p): p is SpiritualPillar => p in SPIRITUAL_PILLARS,
  );
  const explicitSubs = (book.spiritual_subcategories ?? []).filter(
    (s): s is SpiritualSubcategory => s in SPIRITUAL_SUBCATEGORIES,
  );

  if (explicitPillars.length > 0 && (inChapel || !isSecularOnly || frameworkMatch)) {
    const subs =
      explicitSubs.length > 0
        ? explicitSubs
        : frameworkMatch && explicitPillars.includes(frameworkMatch.pillar)
          ? [frameworkMatch.subcategory]
          : [];
    return {
      pillars: explicitPillars,
      subcategories: subs,
      source: "explicit",
      isSpiritualBook: true,
      isCrossover: !inChapel,
      isCornerstone: Boolean(frameworkMatch?.isCornerstone),
    };
  }

  if (frameworkMatch) {
    return {
      pillars: [frameworkMatch.pillar],
      subcategories: [frameworkMatch.subcategory],
      source: "framework",
      isSpiritualBook: true,
      isCrossover: !inChapel,
      isCornerstone: Boolean(frameworkMatch.isCornerstone),
    };
  }

  // Non-Chapel books only infer as Christian crossover when explicitly Christian + Spiritual Development!
  if (inChapel || (hasSpiritualDomain && isChristianContext)) {
    const inferred = inferChapelPillar(book);
    return {
      pillars: [inferred.pillar],
      subcategories: [inferred.subcategory],
      source: "inferred",
      isSpiritualBook: true,
      isCrossover: !inChapel,
      isCornerstone: false,
    };
  }

  return {
    pillars: [],
    subcategories: [],
    source: "none",
    isSpiritualBook: false,
    isCrossover: false,
    isCornerstone: false,
  };
}

/** Check whether a PC catalog entry is already uploaded on the site. */
export function findMatchingSiteBook(
  pcBook: PcSpiritualBook,
  siteNormMap: Map<string, Book>,
): Book | undefined {
  const norm = normSpiritualTitle(pcBook.title);
  if (siteNormMap.has(norm)) return siteNormMap.get(norm);
  const base = normSpiritualTitle(pcBook.title.split(/\s*[:—–]\s*|\s+-\s+/)[0] ?? "");
  if (base && base.includes(" ") && siteNormMap.has(base)) {
    return siteNormMap.get(base);
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// 6. 7-Pillar Spiritual Balance Engine (Completed-First + PC Shelf Integration)
// ---------------------------------------------------------------------------

export function computeSpiritualBalance(
  books: Book[],
  progressDocs: ReadingProgressDoc[],
  activePillarIndex = 0,
): SpiritualBalanceSummary {
  const progressMap = new Map(progressDocs.map((p) => [p.book_id, p]));
  const safeIndex =
    ((activePillarIndex % SPIRITUAL_PILLAR_KEYS.length) +
      SPIRITUAL_PILLAR_KEYS.length) %
    SPIRITUAL_PILLAR_KEYS.length;
  const activePillar = SPIRITUAL_PILLAR_KEYS[safeIndex];

  const siteNormMap = new Map<string, Book>();
  for (const b of books) {
    const k = normSpiritualTitle(b.title);
    if (k && !siteNormMap.has(k)) siteNormMap.set(k, b);
    const base = normSpiritualTitle(b.title.split(/\s*[:—–]\s*|\s+-\s+/)[0] ?? "");
    if (base && base.includes(" ") && !siteNormMap.has(base)) {
      siteNormMap.set(base, b);
    }
  }

  const pillarBuckets = new Map<
    SpiritualPillar,
    {
      chapelCount: number;
      crossoverCount: number;
      completedCount: number;
      reflectCount: number;
      readingCount: number;
      pausedCount: number;
      unreadSiteCount: number;
      pagesRead: number;
      creditPoints: number;
      subSiteCounts: Record<string, number>;
      subPcCounts: Record<string, number>;
      subDoneCounts: Record<string, number>;
      subPageSums: Record<string, number>;
      books: SpiritualSiteBookItem[];
      pcOnlyBooks: PcSpiritualBook[];
    }
  >();

  for (const p of SPIRITUAL_PILLAR_KEYS) {
    pillarBuckets.set(p, {
      chapelCount: 0,
      crossoverCount: 0,
      completedCount: 0,
      reflectCount: 0,
      readingCount: 0,
      pausedCount: 0,
      unreadSiteCount: 0,
      pagesRead: 0,
      creditPoints: 0,
      subSiteCounts: {},
      subPcCounts: {},
      subDoneCounts: {},
      subPageSums: {},
      books: [],
      pcOnlyBooks: [],
    });
  }

  let totalSpiritualBooks = 0;
  let chapelCount = 0;
  let crossoverCount = 0;
  let totalCompletedCount = 0;
  let totalReflectCount = 0;
  let totalReadingCount = 0;
  let totalPagesRead = 0;
  let untaggedCount = 0;

  const recentSpiritualActivity: Array<{
    book: Book;
    resolved: ResolvedSpiritualInfo;
    lastReadMs: number;
  }> = [];

  for (const book of books) {
    const resolved = resolveBookSpiritualClassification(book);
    if (!resolved.isSpiritualBook || resolved.pillars.length === 0) continue;

    totalSpiritualBooks += 1;
    if (resolved.isCrossover) crossoverCount += 1;
    else chapelCount += 1;
    if (resolved.source !== "explicit") untaggedCount += 1;

    const prog = progressMap.get(book.id);
    const reading = classifyBookReadingState(book, prog);

    if (reading.state === "completed") totalCompletedCount += 1;
    else if (reading.state === "reflect") totalReflectCount += 1;
    else if (reading.state === "reading") totalReadingCount += 1;

    if (reading.state !== "not_started") {
      totalPagesRead += reading.pagesRead;
      const lr = prog?.last_read_at as
        | { toMillis?: () => number; _ms?: number }
        | undefined;
      recentSpiritualActivity.push({
        book,
        resolved,
        lastReadMs: lr?.toMillis?.() ?? lr?._ms ?? 0,
      });
    }

    for (const pillar of resolved.pillars) {
      const bucket = pillarBuckets.get(pillar);
      if (!bucket) continue;
      if (resolved.isCrossover) bucket.crossoverCount += 1;
      else bucket.chapelCount += 1;

      if (reading.state === "completed") bucket.completedCount += 1;
      else if (reading.state === "reflect") bucket.reflectCount += 1;
      else if (reading.state === "reading") bucket.readingCount += 1;
      else if (reading.state === "paused") bucket.pausedCount += 1;
      else bucket.unreadSiteCount += 1;

      bucket.pagesRead += reading.pagesRead;
      bucket.creditPoints += reading.creditPoints;

      for (const sub of resolved.subcategories) {
        if (SPIRITUAL_SUBCATEGORIES[sub]?.pillar === pillar) {
          bucket.subSiteCounts[sub] = (bucket.subSiteCounts[sub] ?? 0) + 1;
          if (reading.state === "completed" || reading.state === "reflect") {
            bucket.subDoneCounts[sub] = (bucket.subDoneCounts[sub] ?? 0) + 1;
          }
          bucket.subPageSums[sub] =
            (bucket.subPageSums[sub] ?? 0) + reading.pagesRead;
        }
      }

      bucket.books.push({ book, resolved, reading });
    }
  }

  // Partition PC Spiritual Catalog into PC-only books (not yet uploaded to site)
  const seenPcNorms = new Set<string>();
  let totalPcOnlyBooks = 0;
  for (const pcBook of PC_SPIRITUAL_CATALOG) {
    const k = normSpiritualTitle(pcBook.title);
    if (seenPcNorms.has(k)) continue; // skip .epub duplicate of Zoe etc.
    seenPcNorms.add(k);

    if (findMatchingSiteBook(pcBook, siteNormMap)) continue;

    const bucket = pillarBuckets.get(pcBook.pillar);
    if (!bucket) continue;
    bucket.pcOnlyBooks.push(pcBook);
    bucket.subPcCounts[pcBook.subcategory] =
      (bucket.subPcCounts[pcBook.subcategory] ?? 0) + 1;
    totalPcOnlyBooks += 1;
  }

  const stateOrder: Record<BookReadingState, number> = {
    completed: 0,
    reflect: 1,
    reading: 2,
    paused: 3,
    not_started: 4,
  };

  const maxPoints = Math.max(
    100, // At least 1 full completed book required to hit 100%!
    ...SPIRITUAL_PILLAR_KEYS.map((p) => pillarBuckets.get(p)!.creditPoints),
  );

  const metrics: SpiritualPillarMetric[] = SPIRITUAL_PILLAR_KEYS.map((pillar) => {
    const meta = SPIRITUAL_PILLARS[pillar];
    const b = pillarBuckets.get(pillar)!;
    const score =
      b.creditPoints === 0
        ? 0
        : Math.min(
            100,
            Math.max(14, Math.round((b.creditPoints / maxPoints) * 100)),
          );

    b.books.sort((a, c) => {
      const diff = stateOrder[a.reading.state] - stateOrder[c.reading.state];
      if (diff !== 0) return diff;
      if (c.reading.creditPoints !== a.reading.creditPoints) {
        return c.reading.creditPoints - a.reading.creditPoints;
      }
      if (a.resolved.isCornerstone !== c.resolved.isCornerstone) {
        return a.resolved.isCornerstone ? -1 : 1;
      }
      return a.book.title.localeCompare(c.book.title);
    });

    b.pcOnlyBooks.sort((a, c) => {
      if (a.isCornerstone !== c.isCornerstone) {
        return a.isCornerstone ? -1 : 1;
      }
      return a.title.localeCompare(c.title);
    });

    const subcategories: SubcategoryBalanceMetric[] = subcategoriesForPillar(
      pillar,
    ).map((subKey) => {
      const subMeta = SPIRITUAL_SUBCATEGORIES[subKey];
      return {
        key: subKey,
        code: subMeta.code,
        label: subMeta.label,
        shortLabel: subMeta.shortLabel,
        siteCount: b.subSiteCounts[subKey] ?? 0,
        pcOnlyCount: b.subPcCounts[subKey] ?? 0,
        completedOrReflectCount: b.subDoneCounts[subKey] ?? 0,
        pagesRead: b.subPageSums[subKey] ?? 0,
      };
    });

    return {
      pillar,
      order: meta.order,
      label: meta.label,
      shortLabel: meta.shortLabel,
      roleTag: meta.roleTag,
      coreQuestion: meta.coreQuestion,
      desc: meta.desc,
      libraryCount: b.chapelCount + b.crossoverCount,
      chapelCount: b.chapelCount,
      crossoverCount: b.crossoverCount,
      pcOnlyCount: b.pcOnlyBooks.length,
      completedCount: b.completedCount,
      reflectCount: b.reflectCount,
      readingCount: b.readingCount,
      pausedCount: b.pausedCount,
      unreadSiteCount: b.unreadSiteCount,
      pagesRead: b.pagesRead,
      creditPoints: b.creditPoints,
      score,
      isActiveRotation: pillar === activePillar,
      isNeglected: b.creditPoints === 0,
      subcategories,
      books: b.books,
      pcOnlyBooks: b.pcOnlyBooks,
    };
  });

  const metricByPillar = new Map(metrics.map((m) => [m.pillar, m]));
  const neglectedMetrics = metrics.filter((m) => m.isNeglected);
  const activePillarsCount = metrics.length - neglectedMetrics.length;

  // -------------------------------------------------------------------------
  // Concise 1-Line Counterbalance Alerts (using creditPoints, zero wordiness!)
  // -------------------------------------------------------------------------
  const counterbalanceAlerts: CounterbalanceAlert[] = [];

  const p4 = metricByPillar.get("holy_spirit_faith_power")!;
  const p3 = metricByPillar.get("sanctification_holiness")!;
  if (
    p4.creditPoints >= 60 &&
    (p3.creditPoints === 0 || p4.creditPoints > p3.creditPoints * 1.65)
  ) {
    counterbalanceAlerts.push({
      id: "rule-power-character",
      ruleLabel: "Power ↔ Holiness",
      shortTip:
        "Spirit & Power is ahead of Holiness & Heart — pair anointing/faith reads with a Pillar 3 character read next.",
      targetPillar: "sanctification_holiness",
    });
  }

  const p6 = metricByPillar.get("kingdom_purpose_stewardship")!;
  const p2 = metricByPillar.get("intimacy_prayer_disciplines")!;
  if (
    p6.creditPoints >= 60 &&
    (p2.creditPoints === 0 || p6.creditPoints > p2.creditPoints * 1.65)
  ) {
    counterbalanceAlerts.push({
      id: "rule-doing-abiding",
      ruleLabel: "Purpose ↔ Abiding",
      shortTip:
        "Purpose & Stewardship leads Intimacy & Prayer — anchor calling/work reads in daily communion (Pillar 2).",
      targetPillar: "intimacy_prayer_disciplines",
    });
  }

  const p5 = metricByPillar.get("warfare_suffering_trials")!;
  const p1 = metricByPillar.get("knowing_god_scripture")!;
  const p5WarfarePages =
    p5.subcategories.find((s) => s.key === "spiritual_authority_warfare")
      ?.pagesRead ?? 0;
  const p5SufferingPages =
    p5.subcategories.find((s) => s.key === "suffering_grief_endurance")
      ?.pagesRead ?? 0;
  if (p5WarfarePages >= 40 && p5SufferingPages === 0) {
    counterbalanceAlerts.push({
      id: "rule-warfare-suffering",
      ruleLabel: "Warfare ↔ Suffering",
      shortTip:
        "Balance offensive warfare reads with God's majesty (Pillar 1) or suffering endurance (5B).",
      targetPillar:
        p1.creditPoints === 0 ? "knowing_god_scripture" : "warfare_suffering_trials",
    });
  }

  recentSpiritualActivity.sort((a, b) => b.lastReadMs - a.lastReadMs);
  if (recentSpiritualActivity.length >= 2) {
    const [r1, r2] = recentSpiritualActivity;
    const samePillar =
      r1.resolved.pillars[0] &&
      r1.resolved.pillars[0] === r2.resolved.pillars[0];
    const a1 = r1.book.authors?.[0]?.toLowerCase().trim();
    const a2 = r2.book.authors?.[0]?.toLowerCase().trim();
    const sameAuthor = Boolean(a1 && a2 && a1 === a2);
    if (samePillar || sameAuthor) {
      const nextIdx =
        (SPIRITUAL_PILLAR_KEYS.indexOf(r1.resolved.pillars[0]) + 1) % 7;
      const nextPillar = SPIRITUAL_PILLAR_KEYS[nextIdx];
      counterbalanceAlerts.push({
        id: "rule-rotate",
        ruleLabel: "Rotate Voice",
        shortTip: sameAuthor
          ? `Recent reads share ${r1.book.authors?.[0]} — rotate next to P${SPIRITUAL_PILLARS[nextPillar].order} ${SPIRITUAL_PILLARS[nextPillar].shortLabel}.`
          : `Two recent reads in ${SPIRITUAL_PILLARS[r1.resolved.pillars[0]].shortLabel} — rotate next to P${SPIRITUAL_PILLARS[nextPillar].order}.`,
        targetPillar: nextPillar,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Smart Next Recommendations (Site + PC Shelf! NEVER recommends Completed or 95% Reflect!)
  // -------------------------------------------------------------------------
  const targetOrder: Array<{ pillar: SpiritualPillar; reason: string }> = [
    ...neglectedMetrics.map((m) => ({
      pillar: m.pillar,
      reason: `Untouched · P${m.order} ${m.shortLabel}`,
    })),
    ...counterbalanceAlerts.map((a) => ({
      pillar: a.targetPillar,
      reason: a.ruleLabel,
    })),
    {
      pillar: activePillar,
      reason: `Rotation · P${SPIRITUAL_PILLARS[activePillar].order} ${SPIRITUAL_PILLARS[activePillar].shortLabel}`,
    },
    ...SPIRITUAL_PILLAR_KEYS.map((p) => ({
      pillar: p,
      reason: `P${SPIRITUAL_PILLARS[p].order} · ${SPIRITUAL_PILLARS[p].shortLabel}`,
    })),
  ];

  const recommendedNext: RecommendedSpiritualNext[] = [];
  const seenPillars = new Set<SpiritualPillar>();
  const seenBookIds = new Set<string>();

  for (const { pillar, reason } of targetOrder) {
    if (seenPillars.has(pillar)) continue;
    const m = metricByPillar.get(pillar);
    if (!m) continue;

    // 1. Prefer unread (or <50% in-progress) books already on the site — preferring Cornerstones & unread!
    const unreadSiteCandidates = m.books
      .filter(
        (item) =>
          !seenBookIds.has(item.book.id) &&
          item.reading.state !== "completed" &&
          item.reading.state !== "reflect",
      )
      .sort((a, c) => {
        // Prefer untouched ("not_started") over already-active reading, and cornerstone first
        const aUnread = a.reading.state === "not_started" ? 0 : 1;
        const cUnread = c.reading.state === "not_started" ? 0 : 1;
        if (aUnread !== cUnread) return aUnread - cUnread;
        if (a.resolved.isCornerstone !== c.resolved.isCornerstone) {
          return a.resolved.isCornerstone ? -1 : 1;
        }
        return a.book.title.localeCompare(c.book.title);
      });

    if (unreadSiteCandidates[0]) {
      const pick = unreadSiteCandidates[0];
      seenPillars.add(pillar);
      seenBookIds.add(pick.book.id);
      recommendedNext.push({
        kind: "site",
        pillar,
        reason,
        book: pick.book,
        resolved: pick.resolved,
        reading: pick.reading,
      });
    } else if (m.pcOnlyBooks[0]) {
      // 2. No unread book on the site for this pillar (e.g. Pillar 5!) -> recommend top PC Cornerstone!
      seenPillars.add(pillar);
      recommendedNext.push({
        kind: "pc",
        pillar,
        reason,
        pcBook: m.pcOnlyBooks[0],
      });
    }

    if (recommendedNext.length >= 4) break;
  }

  // True Outside Gap-Fillers (exclude anything on site OR on PC!)
  const allOwnedNorms = new Set<string>([
    ...Array.from(siteNormMap.keys()),
    ...PC_SPIRITUAL_CATALOG.map((p) => normSpiritualTitle(p.title)),
  ]);
  const priorityRank = { urgent: 0, high: 1, normal: 2 };
  const recommendedGapFillers = OUTSIDE_SPIRITUAL_GAP_FILLERS.filter(
    (gf) => !allOwnedNorms.has(normSpiritualTitle(gf.title)),
  ).sort((a, b) => {
    const mA = metricByPillar.get(a.pillar)!;
    const mB = metricByPillar.get(b.pillar)!;
    const scoreA =
      (mA.isNeglected ? -2 : 0) + priorityRank[a.priority];
    const scoreB =
      (mB.isNeglected ? -2 : 0) + priorityRank[b.priority];
    return scoreA - scoreB;
  });

  return {
    metrics,
    activePillar,
    activePillarIndex: safeIndex,
    activePillarsCount,
    totalSpiritualBooks,
    chapelCount,
    crossoverCount,
    totalPcOnlyBooks,
    totalCompletedCount,
    totalReflectCount,
    totalReadingCount,
    totalPagesRead,
    untaggedCount,
    neglectedMetrics,
    counterbalanceAlerts,
    recommendedNext,
    recommendedGapFillers,
  };
}
