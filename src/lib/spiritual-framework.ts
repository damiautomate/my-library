// ============================================================
// THE 7-PILLAR HOLISTIC CHRISTIAN READING FRAMEWORK
// Curated catalog mapping, auto-resolution, balance computation,
// 4 Golden Counterbalance Rules, and Outside Gap-Fillers.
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
import type { Book, ReadingProgressDoc } from "./types";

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
  libraryCount: number;
  pagesRead: number;
}

export interface SpiritualPillarMetric {
  pillar: SpiritualPillar;
  order: number;
  label: string;
  shortLabel: string;
  roleTag: string;
  coreQuestion: string;
  desc: string;
  libraryCount: number;
  chapelCount: number;
  crossoverCount: number;
  activeOrFinishedCount: number;
  finishedCount: number;
  pagesRead: number;
  /** Normalized 0..100 score for 7-axis Spiritual SVG Radar */
  score: number;
  isActiveRotation: boolean;
  isNeglected: boolean;
  subcategories: SubcategoryBalanceMetric[];
  books: Array<{
    book: Book;
    resolved: ResolvedSpiritualInfo;
    pagesRead: number;
    status: string | null;
  }>;
}

export interface CounterbalanceAlert {
  id: string;
  ruleLabel: string;
  title: string;
  message: string;
  severity: "warning" | "info";
  targetPillar: SpiritualPillar;
  suggestedTitles: string[];
}

export interface SpiritualBalanceSummary {
  metrics: SpiritualPillarMetric[];
  activePillar: SpiritualPillar;
  activePillarIndex: number;
  activePillarsCount: number;
  totalSpiritualBooks: number;
  chapelCount: number;
  crossoverCount: number;
  totalPagesRead: number;
  untaggedCount: number;
  neglectedMetrics: SpiritualPillarMetric[];
  counterbalanceAlerts: CounterbalanceAlert[];
  recommendedOwned: Array<{
    pillar: SpiritualPillar;
    book: Book;
    resolved: ResolvedSpiritualInfo;
    reason: string;
  }>;
  recommendedGapFillers: OutsideGapFiller[];
}

// ---------------------------------------------------------------------------
// Title Normalization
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

// ---------------------------------------------------------------------------
// Curated Catalog Map (All 197 Spiritual titles + 8 Crossovers + Gap-Fillers)
// ---------------------------------------------------------------------------

type SeedSpec = [
  pillar: SpiritualPillar,
  subcategory: SpiritualSubcategory,
  titles: Array<string | { t: string; cornerstone?: boolean; crossover?: boolean }>,
];

const FRAMEWORK_SEEDS: SeedSpec[] = [
  // ================= PILLAR 1: KNOWING GOD, THE GOSPEL & SCRIPTURE =================
  [
    "knowing_god_scripture",
    "god_character_majesty",
    [
      { t: "Knowing God", cornerstone: true },
      { t: "The Knowledge of the Holy", cornerstone: true },
      "The Attributes of God",
      "The Wisdom of God",
      "And He Dwelt Among Us",
      "Who Put Jesus on the Cross",
      "Your God Is Too Small",
    ],
  ],
  [
    "knowing_god_scripture",
    "apologetics_foundations",
    [
      { t: "Mere Christianity", cornerstone: true },
      "The Reason for God",
    ],
  ],
  [
    "knowing_god_scripture",
    "redemption_grace_identity",
    [
      { t: "The Normal Christian Life", cornerstone: true },
      "Sit Walk Stand",
      "Future Grace",
      "Covenant of Blood",
      "Receive as a Child",
      "The Image of God in You",
      "What Happened From the Cross to the Throne",
      "The Bible in the Light of Redemption",
      "Identification",
      "New Creation Realities",
      "Two Kinds of Life",
      "The Hidden Man",
      "In Him",
      "Zoe - The God Kind of Life",
      "Zoe",
      "Man on Three Dimensions",
      "Redeemed from Poverty, Sickness and Death",
      "Welcome to God's Family",
      "God's Life in You",
      "The Cross of Christ",
      "Gentle and Lowly",
    ],
  ],
  [
    "knowing_god_scripture",
    "scripture_interpretation",
    [
      { t: "How to Read the Bible for All Its Worth", cornerstone: true },
      "God's Big Picture",
      "The Drama of Scripture",
      "Women of the Word",
      "Living by the Book",
    ],
  ],

  // ================= PILLAR 2: INTIMACY, PRAYER, WORSHIP & DISCIPLINES =================
  [
    "intimacy_prayer_disciplines",
    "abiding_presence",
    [
      { t: "With", cornerstone: true },
      { t: "With: Reimagining the Way You Relate to God", cornerstone: true },
      { t: "The Practice of the Presence of God", cornerstone: true },
      "Experiencing God",
      { t: "The Pursuit of God", cornerstone: true },
      "Delighting in God",
      "The Fire of God's Presence",
      "Keys to the Deeper Life",
      "Of God and Men",
      "Mornings with Tozer",
      "Pressing In - It's Worth It All",
      "Pressing In",
      "No Deposit No Return",
      "Faith Food Devotions",
      "Confessions",
    ],
  ],
  [
    "intimacy_prayer_disciplines",
    "spiritual_disciplines",
    [
      { t: "Practicing the Way", cornerstone: true },
      { t: "Spiritual Disciplines for the Christian Life", cornerstone: true },
      "Celebration of Discipline",
    ],
  ],
  [
    "intimacy_prayer_disciplines",
    "prayer_worship",
    [
      "Going Higher With God in Prayer",
      "Authentic Worship",
      "The Purpose of Man",
      "The Christian Book of Mystical Verse",
      "Understanding the Purpose and Power of Prayer",
      "The Purpose and Power of Praise and Worship",
      "The Art of Prayer",
      "The Art of Intercession",
      "Prayer: Experiencing Awe and Intimacy with God",
      "A Praying Life",
    ],
  ],

  // ================= PILLAR 3: SANCTIFICATION, HOLINESS & INNER WHOLENESS =================
  [
    "sanctification_holiness",
    "sin_idols_purity",
    [
      { t: "Counterfeit Gods", cornerstone: true },
      { t: "The Mortification of Sin", cornerstone: true },
      "Finally Free",
      "100 Reasons Why Sex Must Wait Until Marriage",
      "Dynamics of Holiness",
      "Walking in the Newness of Life",
      "How to Discipline Your Flesh",
      "The Power to Be Forever Free",
      "The Power to Live a New Life",
      "Pleasing the Father",
      "The Screwtape Letters",
      "The Pursuit of Holiness",
    ],
  ],
  [
    "sanctification_holiness",
    "crucified_self_maturity",
    [
      { t: "The Crucified Life", cornerstone: true },
      "The Dangers of a Shallow Faith",
      "The Pursuit of Christian Maturity",
      "Total Commitment to Christ",
      "That Incredible Christian",
      "The Secrets of Spiritual Growth",
      "Growing Up Spiritually",
      "The Decision Is Yours",
      "The Calvary Road",
      "A Tale of Three Kings",
    ],
  ],
  [
    "sanctification_holiness",
    "agape_character_wholeness",
    [
      "The Power of Character in Leadership",
      "Love, The Way to Victory",
      "Love Never Fails",
      "The Plan That Never Fails",
      { t: "Emotionally Healthy Spirituality", cornerstone: true },
    ],
  ],

  // ================= PILLAR 4: THE HOLY SPIRIT, FAITH & SUPERNATURAL POWER =================
  [
    "holy_spirit_faith_power",
    "holy_spirit_leading",
    [
      { t: "Keep in Step with the Spirit", cornerstone: true },
      "The Most Important Person on Earth",
      "The Holy Spirit, My Senior Partner",
      "How to Obtain Fullness of Power",
      "More of God",
      "Alive in the Spirit",
      "How to Be Filled with the Holy Spirit",
      "Paths to Power",
      { t: "How You Can Be Led by the Spirit of God", cornerstone: true },
      "How You Can Know the Will of God",
      "The Spirit Within and the Spirit Upon",
      "The Purpose of Pentecost",
      "Three Keys to the Book of Acts",
      "There Is No High Like the Most High",
      "Understanding the Anointing",
      "Anointing for Breakthrough",
      "Forgotten God",
    ],
  ],
  [
    "holy_spirit_faith_power",
    "spiritual_gifts_supernatural",
    [
      "The Holy Spirit and His Gifts",
      "Tongues Beyond the Upper Room",
      "The Gift of Prophecy",
      "Ministry of a Prophet",
      "I Believe in Visions",
      "Smith Wigglesworth on Manifestation",
      "Commanding the Supernatural",
      "Releasing the Supernatural",
      "Put Your Angels to Work",
      "Pillars of Destiny",
      "Practicing the Power",
    ],
  ],
  [
    "holy_spirit_faith_power",
    "faith_healing",
    [
      "Two Kinds of Faith",
      "Power of Your Words",
      "Mountain-Moving Faith",
      "Exceedingly Growing Faith",
      "What to Do When Faith Seems Weak",
      "Understanding How to Fight the Good Fight of Faith",
      "You Can Have What You Say",
      "7 Things You Should Know About Divine Healing",
      "Healing Anointing",
      "Exploits of Faith",
      "Unlimited Power of Faith",
      "The Force of Freedom",
      "Keys to Divine Health",
      "You Shall Not Be Barren",
      { t: "Healing the Sick", cornerstone: true },
      "Biblical Healing",
      "Faith Testimony",
      "The Power of Positive Desire",
      "Faith and Patience",
      "Fight On",
      "God Has Your Miracle",
      "Love Letters from Heaven",
    ],
  ],

  // ================= PILLAR 5: SPIRITUAL WARFARE, SUFFERING & ENDURING TRIALS =================
  [
    "warfare_suffering_trials",
    "spiritual_authority_warfare",
    [
      { t: "The Believer's Authority", cornerstone: true },
      "I Talk Back to the Devil",
      "Winning Invisible Battles",
      "Satan Get Lost",
      "Conquering Controlling Powers",
      "101 Weapons of Spiritual Warfare",
      "Prayer Passport to Crush Oppression",
      "120 Facts About Dreams",
      "Dancers at the Gate of Death",
      "MFM 70-day Prayer and Fasting",
      "MFM 70 Day Prayer and Fasting",
      "MFM @35 Lectures & Power Hour Prayer Points",
      "The Vision",
      "The Bondage Breaker",
    ],
  ],
  [
    "warfare_suffering_trials",
    "suffering_grief_endurance",
    [
      "Overcoming Crisis",
      "Sorrow Not",
      "Shine On",
      { t: "Walking with God through Pain and Suffering", cornerstone: true },
      "Trusting God: Even When Life Hurts",
      "Trusting God",
      "The Problem of Pain",
      "A Grief Observed",
      "Dark Clouds, Deep Mercy",
    ],
  ],

  // ================= PILLAR 6: KINGDOM PURPOSE, VOCATION, STEWARDSHIP & FAMILY =================
  [
    "kingdom_purpose_stewardship",
    "kingdom_purpose_vocation",
    [
      { t: "Don't Waste Your Life", cornerstone: true },
      { t: "Rediscovering the Kingdom", cornerstone: true },
      "Kingdom Principles",
      "Applying the Kingdom",
      "God's Big Idea",
      "Understanding Your Place in God's Kingdom",
      "The Principle of Power and Kingdom Citizenship",
      "The Purpose and Power of Authority",
      "Burden of Freedom",
      { t: "In Pursuit of Purpose", cornerstone: true },
      "Unleashing Your Purpose",
      "Living with Purpose",
      "The Glory of Living",
      "The Power of Vision",
      "Maximizing Your Potential",
      "Releasing Your Potential",
      "Understanding Your Potential",
      "The Principles and Benefits of Change",
      "Wisdom from Myles Munroe",
      "Following God's Plan for Your Life",
      "Plans, Purposes and Pursuits",
      "Following the Path of the Eagle",
      "The Excellency of Wisdom",
      "Towards Mental Exploits",
      "Success Buttons",
      "Success Systems",
      "Exploits in Ministry",
      "Signposts on the Road to Success",
      "God's Success",
      // 8 Christian Crossover Titles from other folders
      { t: "Redeeming Your Time", crossover: true },
      { t: "What's Best Next", crossover: true },
      { t: "Do More Better", crossover: true },
      { t: "Crazy Busy", crossover: true },
      { t: "The Purpose Driven Life", crossover: true },
      { t: "Visioneering", crossover: true },
      { t: "The Eye Is the Lamp of the Body", crossover: true },
      // Gap-fillers
      { t: "Every Good Endeavor", cornerstone: true },
    ],
  ],
  [
    "kingdom_purpose_stewardship",
    "christian_leadership",
    [
      { t: "Lead Like Christ", cornerstone: true },
      "Becoming a Leader",
      "In Charge - Finding the Leader Within You",
      "In Charge",
      "Passing It On",
      "Spiritual Leadership",
      "In the Name of Jesus",
    ],
  ],
  [
    "kingdom_purpose_stewardship",
    "financial_stewardship",
    [
      "How God Taught Me About Prosperity",
      "Biblical Keys to Financial Prosperity",
      "Financial Prosperity",
      "Breaking Financial Hardship",
      "The Laws of Prosperity",
      "Managing God's Mutual Funds",
      "Blessed to Be a Blessing",
      "Build Your Financial Foundation",
      "Faith for Finances",
      "Affirmations and Scriptures",
      { t: "The Treasure Principle", cornerstone: true },
      "Money, Possessions, and Eternity",
    ],
  ],
  [
    "kingdom_purpose_stewardship",
    "marriage_family",
    [
      "Waiting and Dating",
      "Single, Married, Separated, and Life After Divorce",
      "Keys for Marriage",
      "The Power and Purpose of Love and Marriage",
      "The Fatherhood Principle",
      "Understanding the Purpose and Power of Men",
      "Understanding the Purpose and Power of Women",
      "Marriage, Divorce and Remarriage",
      "Ministering to Your Family",
      { t: "The Five Love Languages", crossover: true },
      { t: "The 5 Love Languages", crossover: true },
      "The Meaning of Marriage",
    ],
  ],

  // ================= PILLAR 7: THE CHURCH, MISSION, HISTORY & BIOGRAPHY =================
  [
    "church_mission_biography",
    "church_community",
    [
      "The Triumphant Church",
      "He Gave Gifts Unto Men",
      { t: "Life Together", cornerstone: true },
      "Nine Marks of a Healthy Church",
      "Rediscovering Church",
    ],
  ],
  [
    "church_mission_biography",
    "evangelism_mission",
    [
      { t: "Evangelism and the Sovereignty of God", cornerstone: true },
      "Soul Winning",
      "The Master Plan of Evangelism",
      "Let the Nations Be Glad!",
      "Generous Justice",
    ],
  ],
  [
    "church_mission_biography",
    "church_history_biography",
    [
      { t: "The Hiding Place", cornerstone: true },
      "Evidence Not Seen",
      "God's Smuggler",
      "I Dared to Call Him Father",
      "Ruth, A Portrait",
      { t: "God's Generals", crossover: true },
      { t: "God's General", crossover: true },
      { t: "Church History in Plain Language", cornerstone: true },
    ],
  ],
];

const FRAMEWORK_LOOKUP = new Map<string, FrameworkBookEntry>();
const FRAMEWORK_LONG_ENTRIES: Array<{ key: string; entry: FrameworkBookEntry }> = [];

for (const [pillar, subcategory, titles] of FRAMEWORK_SEEDS) {
  for (const item of titles) {
    const raw = typeof item === "string" ? item : item.t;
    const key = normSpiritualTitle(raw);
    if (!key) continue;
    const entry: FrameworkBookEntry = {
      pillar,
      subcategory,
      isCornerstone: typeof item === "string" ? false : Boolean(item.cornerstone),
      isCrossover: typeof item === "string" ? false : Boolean(item.crossover),
    };
    if (!FRAMEWORK_LOOKUP.has(key)) {
      FRAMEWORK_LOOKUP.set(key, entry);
      if (key.length >= 10) {
        FRAMEWORK_LONG_ENTRIES.push({ key, entry });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Curated Outside Gap-Fillers (from Section 3 of spiritual_reading_framework.md)
// ---------------------------------------------------------------------------

export const OUTSIDE_SPIRITUAL_GAP_FILLERS: OutsideGapFiller[] = [
  // Pillar 1
  {
    id: "gf-p1-fee-stuart",
    pillar: "knowing_god_scripture",
    subcategory: "scripture_interpretation",
    title: "How to Read the Bible for All Its Worth",
    authors: ["Gordon D. Fee", "Douglas Stuart"],
    gapTag: "Top Gap · Bible Interpretation",
    whyNeeded:
      "Teaches you how to read Epistles, Narrative, Prophecy, Psalms, and Parables in context so you never misread proof-texts.",
    priority: "urgent",
  },
  {
    id: "gf-p1-roberts",
    pillar: "knowing_god_scripture",
    subcategory: "scripture_interpretation",
    title: "God's Big Picture",
    authors: ["Vaughan Roberts"],
    gapTag: "Gap · Whole-Bible Storyline",
    whyNeeded:
      "Short, crystal-clear map tracing God's Kingdom storyline across the entire Bible from Genesis to Revelation.",
    priority: "high",
  },
  {
    id: "gf-p1-ortlund",
    pillar: "knowing_god_scripture",
    subcategory: "redemption_grace_identity",
    title: "Gentle and Lowly",
    authors: ["Dane Ortlund"],
    gapTag: "Heart of Christ",
    whyNeeded:
      "Deepens your grasp of Christ's heart for sinners and sufferers straight from the Puritans and Gospels.",
    priority: "normal",
  },

  // Pillar 2
  {
    id: "gf-p2-keller-prayer",
    pillar: "intimacy_prayer_disciplines",
    subcategory: "prayer_worship",
    title: "Prayer: Experiencing Awe and Intimacy with God",
    authors: ["Timothy Keller"],
    gapTag: "Masterclass on Prayer",
    whyNeeded:
      "Unites Augustine, Luther, Calvin, and the Puritans into a deeply practical and theological guide to prayer.",
    priority: "high",
  },
  {
    id: "gf-p2-miller",
    pillar: "intimacy_prayer_disciplines",
    subcategory: "prayer_worship",
    title: "A Praying Life",
    authors: ["Paul E. Miller"],
    gapTag: "Honest Daily Prayer",
    whyNeeded:
      "Disarmingly honest, realistic guide to praying in a distracted, busy modern life.",
    priority: "normal",
  },

  // Pillar 3
  {
    id: "gf-p3-scazzero",
    pillar: "sanctification_holiness",
    subcategory: "agape_character_wholeness",
    title: "Emotionally Healthy Spirituality",
    authors: ["Peter Scazzero"],
    gapTag: "Top Gap · Emotional Wholeness",
    whyNeeded:
      "Addresses family-of-origin wounds, anger, boundaries, grief, and why spiritual activity cannot cover emotional immaturity.",
    priority: "urgent",
  },
  {
    id: "gf-p3-screwtape",
    pillar: "sanctification_holiness",
    subcategory: "sin_idols_purity",
    title: "The Screwtape Letters",
    authors: ["C. S. Lewis"],
    gapTag: "Exposing Subtle Pride",
    whyNeeded:
      "Unmatched spiritual classic exposing subtle temptation, self-deception, and religious pride.",
    priority: "high",
  },

  // Pillar 4
  {
    id: "gf-p4-storms",
    pillar: "holy_spirit_faith_power",
    subcategory: "spiritual_gifts_supernatural",
    title: "Practicing the Power",
    authors: ["Sam Storms"],
    gapTag: "Nuanced Charismatic Practice",
    whyNeeded:
      "Pastorally wise, exegetically careful charismatic practice without hype or manipulation.",
    priority: "normal",
  },
  {
    id: "gf-p4-chan",
    pillar: "holy_spirit_faith_power",
    subcategory: "holy_spirit_leading",
    title: "Forgotten God",
    authors: ["Francis Chan"],
    gapTag: "Reverent Spirit Dependence",
    whyNeeded:
      "Accessible bridge centering everyday Christian obedience on reverent dependence on the Holy Spirit.",
    priority: "normal",
  },

  // Pillar 5
  {
    id: "gf-p5-keller-suffering",
    pillar: "warfare_suffering_trials",
    subcategory: "suffering_grief_endurance",
    title: "Walking with God through Pain and Suffering",
    authors: ["Timothy Keller"],
    gapTag: "Urgent Gap · Theology of Suffering",
    whyNeeded:
      "Comprehensive Christian classic on why suffering happens and how to trust God through the furnace — balances offensive warfare reads.",
    priority: "urgent",
  },
  {
    id: "gf-p5-vroegop",
    pillar: "warfare_suffering_trials",
    subcategory: "suffering_grief_endurance",
    title: "Dark Clouds, Deep Mercy",
    authors: ["Mark Vroegop"],
    gapTag: "Gap · Biblical Lament",
    whyNeeded:
      "Teaches you how a third of the Psalms pray honestly through pain, grief, and waiting.",
    priority: "high",
  },
  {
    id: "gf-p5-anderson",
    pillar: "warfare_suffering_trials",
    subcategory: "spiritual_authority_warfare",
    title: "The Bondage Breaker",
    authors: ["Neil T. Anderson"],
    gapTag: "Truth-Centered Warfare",
    whyNeeded:
      "Centers spiritual freedom on repentance, forgiveness, and truth in Christ rather than fear of ancestral curses.",
    priority: "normal",
  },

  // Pillar 6
  {
    id: "gf-p6-alcorn",
    pillar: "kingdom_purpose_stewardship",
    subcategory: "financial_stewardship",
    title: "The Treasure Principle",
    authors: ["Randy Alcorn"],
    gapTag: "Counterbalance · Generosity",
    whyNeeded:
      "Short, unforgettable corrective shifting financial thinking from earthly accumulation to eternal Kingdom investment.",
    priority: "high",
  },
  {
    id: "gf-p6-keller-work",
    pillar: "kingdom_purpose_stewardship",
    subcategory: "kingdom_purpose_vocation",
    title: "Every Good Endeavor",
    authors: ["Timothy Keller"],
    gapTag: "Theology of Daily Work",
    whyNeeded:
      "Connects engineering, business, and daily career directly to creation, fall, redemption, and restoration.",
    priority: "high",
  },
  {
    id: "gf-p6-keller-marriage",
    pillar: "kingdom_purpose_stewardship",
    subcategory: "marriage_family",
    title: "The Meaning of Marriage",
    authors: ["Timothy Keller", "Kathy Keller"],
    gapTag: "Gospel-Centered Marriage",
    whyNeeded:
      "Pairs brilliantly with Myles Munroe to root love, singleness, and marriage in covenant grace.",
    priority: "normal",
  },

  // Pillar 7
  {
    id: "gf-p7-bonhoeffer",
    pillar: "church_mission_biography",
    subcategory: "church_community",
    title: "Life Together",
    authors: ["Dietrich Bonhoeffer"],
    gapTag: "Top Gap · Christian Community",
    whyNeeded:
      "Short, piercing classic shattering illusions about Christian fellowship and building real body life.",
    priority: "urgent",
  },
  {
    id: "gf-p7-shelley",
    pillar: "church_mission_biography",
    subcategory: "church_history_biography",
    title: "Church History in Plain Language",
    authors: ["Bruce L. Shelley"],
    gapTag: "Top Gap · 2,000 Years of History",
    whyNeeded:
      "Gives you the full sweep from the Early Church Fathers through the Reformation to global Christianity.",
    priority: "urgent",
  },
  {
    id: "gf-p7-dever",
    pillar: "church_mission_biography",
    subcategory: "church_community",
    title: "Nine Marks of a Healthy Church",
    authors: ["Mark Dever"],
    gapTag: "Gap · Healthy Local Church",
    whyNeeded:
      "Clear biblical blueprint for recognizing, loving, and serving inside a healthy local church.",
    priority: "high",
  },
];

// ---------------------------------------------------------------------------
// Deterministic Framework Match & Smart Heuristic Resolver
// ---------------------------------------------------------------------------

export function matchFrameworkCatalog(
  title: string,
  authors?: string[],
): FrameworkBookEntry | null {
  const norm = normSpiritualTitle(title);
  if (!norm) return null;

  // Special disambiguator: short generic titles like "With", "Identification", "The Vision"
  // only match when author aligns OR the book is genuinely that title (caller can check room/context too)
  const exact = FRAMEWORK_LOOKUP.get(norm);
  if (exact) {
    if (norm === "with" && authors && authors.length > 0) {
      const aStr = authors.join(" ").toLowerCase();
      if (!aStr.includes("jethani") && !aStr.includes("skye")) return null;
    }
    if (norm === "vision" && authors && authors.length > 0) {
      const aStr = authors.join(" ").toLowerCase();
      if (!aStr.includes("wilkerson")) return null;
    }
    if (norm === "confessions" && authors && authors.length > 0) {
      const aStr = authors.join(" ").toLowerCase();
      if (!aStr.includes("augustine")) return null;
    }
    return exact;
  }

  // Strip subtitle after ":" or " - " and try exact again
  const baseTitle = title.split(/\s*[:—–]\s*|\s+-\s+/)[0] ?? "";
  const normBase = normSpiritualTitle(baseTitle);
  if (normBase && normBase !== norm) {
    const exactBase = FRAMEWORK_LOOKUP.get(normBase);
    if (exactBase) {
      if (normBase === "with" && authors && authors.length > 0) {
        const aStr = authors.join(" ").toLowerCase();
        if (!aStr.includes("jethani") && !aStr.includes("skye")) return null;
      }
      return exactBase;
    }
  }

  // Containment fallback only for sufficiently distinctive titles (>= 10 normalized chars)
  if (norm.length >= 10) {
    for (const { key, entry } of FRAMEWORK_LONG_ENTRIES) {
      if (norm.includes(key) || key.includes(norm)) {
        return entry;
      }
    }
  }
  return null;
}

/**
 * Fallback keyword heuristic — ONLY called for books already placed in The Chapel
 * (or Spiritual Development domain) that aren't explicitly tagged or in the curated list.
 */
function inferChapelPillar(book: Pick<Book, "title" | "subtitle" | "description" | "outcomes" | "rooms">): {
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

  // Pillar 5: Warfare / Suffering
  if (/\b(warfare|devil|satan|demon|deliverance|oppression|curses?|witchcraft|spiritual battle|invisible battle|authority over)\b/.test(hay)) {
    return {
      pillar: "warfare_suffering_trials",
      subcategory: "spiritual_authority_warfare",
    };
  }
  if (/\b(suffering|grief|lament|pain|persecution|crisis|affliction|sorrow|trials)\b/.test(hay)) {
    return {
      pillar: "warfare_suffering_trials",
      subcategory: "suffering_grief_endurance",
    };
  }

  // Pillar 7: Church / Mission / History / Biography
  if (/\b(general|generals|biography|memoir|martyr|church history|missionary|smuggler|reformation|early church)\b/.test(hay) || (book.rooms ?? []).includes("hall_of_elders")) {
    return {
      pillar: "church_mission_biography",
      subcategory: "church_history_biography",
    };
  }
  if (/\b(evangelis|soul winning|great commission|missions|unreached)\b/.test(hay)) {
    return {
      pillar: "church_mission_biography",
      subcategory: "evangelism_mission",
    };
  }
  if (/\b(local church|body of christ|ecclesiology|church life|ministry gifts|fivefold)\b/.test(hay)) {
    return {
      pillar: "church_mission_biography",
      subcategory: "church_community",
    };
  }

  // Pillar 4: Holy Spirit / Faith / Supernatural / Healing
  if (/\b(healing|divine health|miracle|sick|faith|spoken word|confession of faith)\b/.test(hay)) {
    return {
      pillar: "holy_spirit_faith_power",
      subcategory: "faith_healing",
    };
  }
  if (/\b(tongues|prophecy|prophet|visions|supernatural|angels|spiritual gifts|manifestation)\b/.test(hay)) {
    return {
      pillar: "holy_spirit_faith_power",
      subcategory: "spiritual_gifts_supernatural",
    };
  }
  if (/\b(holy spirit|anointing|pentecost|spirit-led|led by the spirit|filled with the spirit)\b/.test(hay)) {
    return {
      pillar: "holy_spirit_faith_power",
      subcategory: "holy_spirit_leading",
    };
  }

  // Pillar 3: Sanctification / Holiness / Character
  if (/\b(holiness|mortification|sin|idols?|purity|lust|sex|temptation|flesh|repentance)\b/.test(hay)) {
    return {
      pillar: "sanctification_holiness",
      subcategory: "sin_idols_purity",
    };
  }
  if (/\b(crucified|maturity|character|humility|emotional health|agape|love never fails|forgiveness)\b/.test(hay)) {
    return {
      pillar: "sanctification_holiness",
      subcategory: "crucified_self_maturity",
    };
  }

  // Pillar 2: Intimacy / Prayer / Worship / Disciplines
  if (/\b(prayer|pray|intercession|worship|praise|fasting)\b/.test(hay)) {
    return {
      pillar: "intimacy_prayer_disciplines",
      subcategory: "prayer_worship",
    };
  }
  if (/\b(discipline|rule of life|sabbath|solitude|devotional|abiding|presence of god|pursuit of god|intimacy)\b/.test(hay)) {
    return {
      pillar: "intimacy_prayer_disciplines",
      subcategory: "abiding_presence",
    };
  }

  // Pillar 6: Kingdom / Purpose / Money / Leadership / Family
  if (/\b(marriage|dating|singleness|divorce|parenting|fatherhood|family|husband|wife)\b/.test(hay)) {
    return {
      pillar: "kingdom_purpose_stewardship",
      subcategory: "marriage_family",
    };
  }
  if (/\b(prosperity|finances?|money|generosity|stewardship|wealth|tithe)\b/.test(hay)) {
    return {
      pillar: "kingdom_purpose_stewardship",
      subcategory: "financial_stewardship",
    };
  }
  if (/\b(leader|leadership|mentor|shepherd)\b/.test(hay)) {
    return {
      pillar: "kingdom_purpose_stewardship",
      subcategory: "christian_leadership",
    };
  }
  if (/\b(kingdom|purpose|destiny|potential|vision|calling|vocation|work|time|success|wisdom)\b/.test(hay)) {
    return {
      pillar: "kingdom_purpose_stewardship",
      subcategory: "kingdom_purpose_vocation",
    };
  }

  // Pillar 1: Knowing God, Gospel & Scripture (default theological bedrock)
  if (/\b(hermeneutics|bible study|interpret|scripture|old testament|new testament)\b/.test(hay)) {
    return {
      pillar: "knowing_god_scripture",
      subcategory: "scripture_interpretation",
    };
  }
  if (/\b(apologetics|evidence|reason for god|mere christianity)\b/.test(hay)) {
    return {
      pillar: "knowing_god_scripture",
      subcategory: "apologetics_foundations",
    };
  }
  if (/\b(redemption|grace|cross|covenant|blood|new creation|in christ|righteousness|salvation)\b/.test(hay)) {
    return {
      pillar: "knowing_god_scripture",
      subcategory: "redemption_grace_identity",
    };
  }
  return {
    pillar: "knowing_god_scripture",
    subcategory: "god_character_majesty",
  };
}

/**
 * Resolve a book's Spiritual Pillars & Subcategories cleanly:
 * 1. Explicit Firestore `spiritual_pillars` (highest priority)
 * 2. Curated 205-book framework match (covers Chapel + Christian crossover titles)
 * 3. Smart heuristic fallback for untagged books already in The Chapel
 */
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
  const hasSpiritualDomain = (book.life_domains ?? []).includes(
    "spiritual_development",
  );
  const frameworkMatch = matchFrameworkCatalog(book.title ?? "", book.authors);

  const explicitPillars = (book.spiritual_pillars ?? []).filter(
    (p): p is SpiritualPillar => p in SPIRITUAL_PILLARS,
  );
  const explicitSubs = (book.spiritual_subcategories ?? []).filter(
    (s): s is SpiritualSubcategory => s in SPIRITUAL_SUBCATEGORIES,
  );

  if (explicitPillars.length > 0) {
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

  // Curated framework match (works for Chapel AND Christian crossover titles!)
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

  // Fallback inference ONLY for books already filed in The Chapel or Spiritual Development
  if (inChapel || hasSpiritualDomain) {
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

// ---------------------------------------------------------------------------
// 7-Pillar Spiritual Balance Engine + 4 Golden Counterbalance Rules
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

  const pillarBuckets = new Map<
    SpiritualPillar,
    {
      chapelCount: number;
      crossoverCount: number;
      activeOrFinishedCount: number;
      finishedCount: number;
      pagesRead: number;
      subLibCounts: Record<string, number>;
      subPageSums: Record<string, number>;
      books: SpiritualPillarMetric["books"];
    }
  >();

  for (const p of SPIRITUAL_PILLAR_KEYS) {
    pillarBuckets.set(p, {
      chapelCount: 0,
      crossoverCount: 0,
      activeOrFinishedCount: 0,
      finishedCount: 0,
      pagesRead: 0,
      subLibCounts: {},
      subPageSums: {},
      books: [],
    });
  }

  let totalSpiritualBooks = 0;
  let chapelCount = 0;
  let crossoverCount = 0;
  let totalPagesRead = 0;
  let untaggedCount = 0;
  const ownedNormalizedTitles = new Set<string>();

  // Track recent spiritual reading history for Rule 1 (no back-to-back same pillar/author)
  const recentSpiritualActivity: Array<{
    book: Book;
    resolved: ResolvedSpiritualInfo;
    lastReadMs: number;
    pages: number;
  }> = [];

  for (const book of books) {
    ownedNormalizedTitles.add(normSpiritualTitle(book.title));
    const resolved = resolveBookSpiritualClassification(book);
    if (!resolved.isSpiritualBook || resolved.pillars.length === 0) continue;

    totalSpiritualBooks += 1;
    if (resolved.isCrossover) crossoverCount += 1;
    else chapelCount += 1;
    if (resolved.source !== "explicit") untaggedCount += 1;

    const prog = progressMap.get(book.id);
    const pages = prog
      ? prog.status === "finished"
        ? (book.page_count ?? prog.max_page_reached ?? prog.current_page ?? 120)
        : Math.max(0, (prog.max_page_reached ?? prog.current_page ?? 1) - 1)
      : 0;
    const engaged = Boolean(
      prog &&
        (prog.status === "finished" ||
          prog.status === "currently_reading" ||
          pages >= 3),
    );

    if (engaged) {
      totalPagesRead += pages;
      const lr = prog?.last_read_at as
        | { toMillis?: () => number; _ms?: number }
        | undefined;
      recentSpiritualActivity.push({
        book,
        resolved,
        lastReadMs: lr?.toMillis?.() ?? lr?._ms ?? 0,
        pages,
      });
    }

    for (const pillar of resolved.pillars) {
      const bucket = pillarBuckets.get(pillar);
      if (!bucket) continue;
      if (resolved.isCrossover) bucket.crossoverCount += 1;
      else bucket.chapelCount += 1;

      if (engaged && prog) {
        bucket.activeOrFinishedCount += prog.status === "finished" ? 2 : 1;
        if (prog.status === "finished") bucket.finishedCount += 1;
        bucket.pagesRead += pages;
      }

      for (const sub of resolved.subcategories) {
        if (SPIRITUAL_SUBCATEGORIES[sub]?.pillar === pillar) {
          bucket.subLibCounts[sub] = (bucket.subLibCounts[sub] ?? 0) + 1;
          if (engaged) {
            bucket.subPageSums[sub] = (bucket.subPageSums[sub] ?? 0) + pages;
          }
        }
      }

      bucket.books.push({
        book,
        resolved,
        pagesRead: engaged ? pages : 0,
        status: prog?.status ?? null,
      });
    }
  }

  const maxRaw = Math.max(
    1,
    ...SPIRITUAL_PILLAR_KEYS.map((p) => {
      const b = pillarBuckets.get(p)!;
      return b.activeOrFinishedCount * 100 + b.pagesRead;
    }),
  );

  const metrics: SpiritualPillarMetric[] = SPIRITUAL_PILLAR_KEYS.map((pillar) => {
    const meta = SPIRITUAL_PILLARS[pillar];
    const b = pillarBuckets.get(pillar)!;
    const raw = b.activeOrFinishedCount * 100 + b.pagesRead;
    const score =
      raw === 0 ? 0 : Math.min(100, Math.max(18, Math.round((raw / maxRaw) * 100)));

    // Sort books inside pillar: active/finished first, then cornerstone, then alphabetical
    b.books.sort((a, c) => {
      if (c.pagesRead !== a.pagesRead) return c.pagesRead - a.pagesRead;
      if (a.resolved.isCornerstone !== c.resolved.isCornerstone) {
        return a.resolved.isCornerstone ? -1 : 1;
      }
      return a.book.title.localeCompare(c.book.title);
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
        libraryCount: b.subLibCounts[subKey] ?? 0,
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
      activeOrFinishedCount: b.activeOrFinishedCount,
      finishedCount: b.finishedCount,
      pagesRead: b.pagesRead,
      score,
      isActiveRotation: pillar === activePillar,
      isNeglected: raw === 0,
      subcategories,
      books: b.books,
    };
  });

  const metricByPillar = new Map(metrics.map((m) => [m.pillar, m]));
  const neglectedMetrics = metrics.filter((m) => m.isNeglected);
  const activePillarsCount = metrics.length - neglectedMetrics.length;

  // -------------------------------------------------------------------------
  // Evaluate the 4 Golden Counterbalance Rules
  // -------------------------------------------------------------------------
  const counterbalanceAlerts: CounterbalanceAlert[] = [];

  // Rule 2: Pair Power (Pillar 4) with Character (Pillar 3)
  const p4 = metricByPillar.get("holy_spirit_faith_power")!;
  const p3 = metricByPillar.get("sanctification_holiness")!;
  if (p4.pagesRead > 0 && (p3.pagesRead === 0 || p4.pagesRead > p3.pagesRead * 1.8)) {
    counterbalanceAlerts.push({
      id: "rule-power-character",
      ruleLabel: "Rule 2 · Power ↔ Character",
      title: "Pair Spirit & Power with Holiness & Inner Wholeness",
      message: `You've logged ${p4.pagesRead} pp. in Spirit & Power vs. ${p3.pagesRead} pp. in Holiness & Heart. Balance anointing and faith reads with a heart-searching Pillar 3 read so charisma never outruns character.`,
      severity: "warning",
      targetPillar: "sanctification_holiness",
      suggestedTitles: [
        "The Crucified Life",
        "Counterfeit Gods",
        "Emotionally Healthy Spirituality",
      ],
    });
  }

  // Rule 3: Pair Doing/Prosperity (Pillar 6) with Abiding (Pillar 2)
  const p6 = metricByPillar.get("kingdom_purpose_stewardship")!;
  const p2 = metricByPillar.get("intimacy_prayer_disciplines")!;
  if (p6.pagesRead > 0 && (p2.pagesRead === 0 || p6.pagesRead > p2.pagesRead * 1.8)) {
    counterbalanceAlerts.push({
      id: "rule-doing-abiding",
      ruleLabel: "Rule 3 · Purpose ↔ Abiding",
      title: "Anchor Kingdom Purpose & Stewardship in Daily Abiding",
      message: `You've logged ${p6.pagesRead} pp. in Purpose, Work & Money vs. ${p2.pagesRead} pp. in Intimacy & Prayer. Follow high-drive calling/stewardship books with loving God for His own sake.`,
      severity: "warning",
      targetPillar: "intimacy_prayer_disciplines",
      suggestedTitles: ["With", "The Pursuit of God", "Practicing the Way"],
    });
  }

  // Rule 4: Pair Warfare (5A) with Majesty (Pillar 1) & Suffering Endurance (5B)
  const p5 = metricByPillar.get("warfare_suffering_trials")!;
  const p1 = metricByPillar.get("knowing_god_scripture")!;
  const p5WarfarePages =
    p5.subcategories.find((s) => s.key === "spiritual_authority_warfare")?.pagesRead ?? 0;
  const p5SufferingPages =
    p5.subcategories.find((s) => s.key === "suffering_grief_endurance")?.pagesRead ?? 0;
  if (p5WarfarePages > 0 && (p5SufferingPages === 0 || p1.pagesRead < p5WarfarePages)) {
    counterbalanceAlerts.push({
      id: "rule-warfare-majesty",
      ruleLabel: "Rule 4 · Warfare ↔ Majesty & Suffering",
      title: "Anchor Spiritual Warfare in God's Majesty & Suffering Endurance",
      message:
        "You've read spiritual warfare/deliverance without matching reading in suffering endurance or God's sovereign majesty. Pair it with Pillar 1 or a theology of suffering.",
      severity: "warning",
      targetPillar: p1.pagesRead === 0 ? "knowing_god_scripture" : "warfare_suffering_trials",
      suggestedTitles: [
        "Knowing God",
        "The Knowledge of the Holy",
        "Walking with God through Pain and Suffering",
      ],
    });
  }

  // Rule 1: Avoid consecutive same-pillar / same-author bingeing
  recentSpiritualActivity.sort((a, b) => b.lastReadMs - a.lastReadMs);
  if (recentSpiritualActivity.length >= 2) {
    const [r1, r2] = recentSpiritualActivity;
    const samePillar =
      r1.resolved.pillars[0] && r1.resolved.pillars[0] === r2.resolved.pillars[0];
    const a1 = r1.book.authors?.[0]?.toLowerCase().trim();
    const a2 = r2.book.authors?.[0]?.toLowerCase().trim();
    const sameAuthor = Boolean(a1 && a2 && a1 === a2);
    if (samePillar || sameAuthor) {
      const nextIdx = (SPIRITUAL_PILLAR_KEYS.indexOf(r1.resolved.pillars[0]) + 1) % 7;
      const nextPillar = SPIRITUAL_PILLAR_KEYS[nextIdx];
      counterbalanceAlerts.push({
        id: "rule-rotate-pillar",
        ruleLabel: "Rule 1 · Balanced Rotation",
        title: sameAuthor
          ? `Switch voices after back-to-back ${r1.book.authors?.[0]} reads`
          : `Rotate out of ${SPIRITUAL_PILLARS[r1.resolved.pillars[0]].shortLabel}`,
        message: `Your last two spiritual reads ("${r1.book.title}" and "${r2.book.title}") overlap in ${
          sameAuthor ? "author" : "pillar"
        }. Rotate next to Pillar ${SPIRITUAL_PILLARS[nextPillar].order}: ${
          SPIRITUAL_PILLARS[nextPillar].shortLabel
        }.`,
        severity: "info",
        targetPillar: nextPillar,
        suggestedTitles: [],
      });
    }
  }

  // -------------------------------------------------------------------------
  // Recommended Next Owned Spiritual Books (max 4)
  // Priority: Active Rotation Pillar -> Counterbalance Target -> Untouched Pillars
  // -------------------------------------------------------------------------
  const targetOrder: Array<{ pillar: SpiritualPillar; reason: string }> = [
    {
      pillar: activePillar,
      reason: `Active Rotation · Pillar ${SPIRITUAL_PILLARS[activePillar].order}`,
    },
    ...counterbalanceAlerts.map((a) => ({
      pillar: a.targetPillar,
      reason: a.ruleLabel,
    })),
    ...neglectedMetrics.map((m) => ({
      pillar: m.pillar,
      reason: `Untouched · Pillar ${m.order}`,
    })),
  ];

  const recommendedOwned: SpiritualBalanceSummary["recommendedOwned"] = [];
  const seenBookIds = new Set<string>();
  const seenPillars = new Set<SpiritualPillar>();

  for (const { pillar, reason } of targetOrder) {
    if (seenPillars.has(pillar)) continue;
    const m = metricByPillar.get(pillar);
    if (!m) continue;
    const candidate = m.books.find(
      (item) =>
        !seenBookIds.has(item.book.id) &&
        item.status !== "finished",
    );
    if (candidate) {
      seenBookIds.add(candidate.book.id);
      seenPillars.add(pillar);
      recommendedOwned.push({
        pillar,
        book: candidate.book,
        resolved: candidate.resolved,
        reason,
      });
    }
    if (recommendedOwned.length >= 4) break;
  }

  // -------------------------------------------------------------------------
  // Recommended Outside Gap-Fillers (exclude books already in library)
  // Sort: urgent/high gaps in untouched or thin pillars first
  // -------------------------------------------------------------------------
  const priorityRank = { urgent: 0, high: 1, normal: 2 };
  const recommendedGapFillers = OUTSIDE_SPIRITUAL_GAP_FILLERS.filter(
    (gf) => !ownedNormalizedTitles.has(normSpiritualTitle(gf.title)),
  ).sort((a, b) => {
    const mA = metricByPillar.get(a.pillar)!;
    const mB = metricByPillar.get(b.pillar)!;
    // Active rotation or 0-book pillars first
    const boostA =
      (a.pillar === activePillar ? -2 : 0) +
      (mA.libraryCount === 0 ? -3 : mA.isNeglected ? -1 : 0) +
      priorityRank[a.priority];
    const boostB =
      (b.pillar === activePillar ? -2 : 0) +
      (mB.libraryCount === 0 ? -3 : mB.isNeglected ? -1 : 0) +
      priorityRank[b.priority];
    return boostA - boostB;
  });

  return {
    metrics,
    activePillar,
    activePillarIndex: safeIndex,
    activePillarsCount,
    totalSpiritualBooks,
    chapelCount,
    crossoverCount,
    totalPagesRead,
    untaggedCount,
    neglectedMetrics,
    counterbalanceAlerts,
    recommendedOwned,
    recommendedGapFillers,
  };
}
