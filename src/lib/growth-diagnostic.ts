// ============================================================
// INDIRECT 2-STAGE ADAPTIVE GROWTH DIAGNOSTIC & RE-CHECK ENGINE
// Uncovers hidden weaknesses across all 7 Spiritual Pillars,
// 20 Sub-shelves, and 10 Core Life Areas — plus Before/After
// Re-Check math to verify real life change (not just reading).
// ============================================================

import {
  ROOMS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_PILLAR_KEYS,
  SPIRITUAL_SUBCATEGORIES,
  subcategoriesForPillar,
  type Room,
  type SpiritualPillar,
  type SpiritualSubcategory,
} from "./taxonomy";
import {
  OUTSIDE_SPIRITUAL_GAP_FILLERS,
  type OutsideGapFiller,
  type SpiritualBalanceSummary,
  type SpiritualPillarMetric,
  type SpiritualSiteBookItem,
} from "./spiritual-framework";
import type { PcSpiritualBook } from "./spiritual-pc-catalog";
import type {
  DiagnosedRoomWeakness,
  DiagnosedSpiritualWeakness,
  LifeAreaPulseState,
  SpiritualCheckupState,
} from "./types";

// ---------------------------------------------------------------------------
// 1. Sub-Shelf Human Diagnosis Dictionary (Clear, Warm, Non-Jargon)
// ---------------------------------------------------------------------------

export const SUBCATEGORY_DIAGNOSIS_META: Record<
  SpiritualSubcategory,
  {
    diagnosisLabel: string;
    growthIntent: string;
    suggestedAction: string;
  }
> = {
  god_character_majesty: {
    diagnosisLabel: "Trusting God's True Heart & Sovereign Majesty",
    growthIntent: "Enlarge my view of who God truly is so anxiety shrinks",
    suggestedAction:
      "Begin each morning meditating 5 minutes on one attribute of God before checking messages.",
  },
  apologetics_foundations: {
    diagnosisLabel: "Settling Lingering Doubts About Faith & Truth",
    growthIntent: "Face intellectual doubts honestly and anchor why Christianity is true",
    suggestedAction:
      "Write down my top 2 honest doubts about faith and trace how this book answers them.",
  },
  redemption_grace_identity: {
    diagnosisLabel: "Resting in Grace & Union in Christ (vs. Performance)",
    growthIntent: "Break guilt-driven striving and live from my secure identity in Christ",
    suggestedAction:
      "When I stumble or feel behind, turn immediately to the Father in grace instead of pulling back.",
  },
  scripture_interpretation: {
    diagnosisLabel: "Understanding & Connecting the Whole Bible",
    growthIntent: "Learn to read Scripture in context and see its unified storyline",
    suggestedAction:
      "Read one Bible book straight through asking: What does this show about God's Kingdom story?",
  },
  abiding_presence: {
    diagnosisLabel: "Abiding With God Without an Agenda",
    growthIntent: "Move from working/asking *from* God to enjoying daily communion *with* Him",
    suggestedAction:
      "Spend 10 unhurried minutes sitting quietly with God each morning without asking for anything.",
  },
  spiritual_disciplines: {
    diagnosisLabel: "Building a Sustainable Daily Spiritual Rhythm",
    growthIntent: "Build simple, realistic habits of Word, silence, and prayer that survive busy weeks",
    suggestedAction:
      "Anchor one non-negotiable 20-minute Word & prayer slot at the exact same time daily.",
  },
  prayer_worship: {
    diagnosisLabel: "Deepening Honest Prayer & Worship",
    growthIntent: "Move beyond dry, rushed prayer lists into living conversation and awe",
    suggestedAction:
      "Pray aloud through one Psalm a day, turning its words into my own honest prayer.",
  },
  sin_idols_purity: {
    diagnosisLabel: "Uprooting Hidden Heart Idols & Compromises",
    growthIntent: "Expose counterfeit comforts and walk in clean, undivided freedom",
    suggestedAction:
      "Identify my #1 trigger when tired or stressed and replace that escape with immediate confession & truth.",
  },
  crucified_self_maturity: {
    diagnosisLabel: "Quieting Ego, Pride & Self-Will",
    growthIntent: "Let Christ reshape defensive pride, comparison, and the need to be noticed",
    suggestedAction:
      "Practice one hidden act of service or surrender this week without telling anyone.",
  },
  agape_character_wholeness: {
    diagnosisLabel: "Emotional Wholeness, Patience & Christlike Love",
    growthIntent: "Heal reactive anger, emotional walls, and family-of-origin blind spots",
    suggestedAction:
      "Pause 10 seconds when triggered or criticized this week and ask what fear/wound is underneath.",
  },
  holy_spirit_leading: {
    diagnosisLabel: "Recognizing the Holy Spirit's Daily Leading",
    growthIntent: "Discern the Holy Spirit's inner promptings clearly in everyday decisions",
    suggestedAction:
      "Pause before two key decisions each day to ask and listen quietly for the Spirit's inner witness.",
  },
  spiritual_gifts_supernatural: {
    diagnosisLabel: "Clarity & Maturity in Spiritual Gifts",
    growthIntent: "Understand spiritual gifts and God's supernatural work with Scripture-grounded wisdom",
    suggestedAction:
      "Pray daily to edify one specific person through encouragement, wisdom, or prayer.",
  },
  faith_healing: {
    diagnosisLabel: "Walking in Bold, Grounded Faith",
    growthIntent: "Replace timid, passive resignation with active trust in God's promises",
    suggestedAction:
      "Speak and pray one specific promise of Scripture over my hardest obstacle every day this week.",
  },
  spiritual_authority_warfare: {
    diagnosisLabel: "Standing Calmly in Christ's Authority Without Fear",
    growthIntent: "Know my positional authority in Christ without fear or superstition",
    suggestedAction:
      "Pray Ephesians 1–2 aloud whenever spiritual heaviness or fear tries to settle in.",
  },
  suffering_grief_endurance: {
    diagnosisLabel: "Trusting God Through Waiting, Pain & Unanswered Prayer",
    growthIntent: "Learn biblical lament and unshakable trust when seasons hurt or make no sense",
    suggestedAction:
      "Write one completely honest lament prayer bringing my real disappointment directly to God.",
  },
  kingdom_purpose_vocation: {
    diagnosisLabel: "Clarity on Calling, Purpose & Monday-to-Saturday Work",
    growthIntent: "Connect my daily work, time, and gifts directly to God's eternal Kingdom",
    suggestedAction:
      "Define the top 2 priorities that align with my calling this month — and drop one distraction.",
  },
  christian_leadership: {
    diagnosisLabel: "Servant Leadership Without Burnout or Ego",
    growthIntent: "Lead people with courage, clarity, and Christlike humility",
    suggestedAction:
      "Invest 15 intentional minutes coaching or encouraging someone entrusted to my leadership.",
  },
  financial_stewardship: {
    diagnosisLabel: "Financial Peace, Stewardship & Kingdom Generosity",
    growthIntent: "Replace money anxiety or accumulation pressure with wise stewardship and generosity",
    suggestedAction:
      "Review my cashflow prayerfully and practice one deliberate, cheerful act of generosity.",
  },
  marriage_family: {
    diagnosisLabel: "Wisdom in Singleness, Marriage & Family Relationships",
    growthIntent: "Build healthy, covenant-grounded love in singleness, dating, or family life",
    suggestedAction:
      "Practice one intentional act of sacrificial listening or appreciation toward family/partner this week.",
  },
  church_community: {
    diagnosisLabel: "Breaking Solo Faith Through Real Christian Community",
    growthIntent: "Move from isolated spiritual growth into honest, accountable fellowship",
    suggestedAction:
      "Share one real struggle or prayer need honestly with a trusted believer this week.",
  },
  evangelism_mission: {
    diagnosisLabel: "Sharing Christ Naturally & Living on Mission",
    growthIntent: "Overcome awkwardness or fear in sharing faith and serving people outside the church",
    suggestedAction:
      "Pray by name for two non-believing friends and have one warm, unforced spiritual conversation.",
  },
  church_history_biography: {
    diagnosisLabel: "Perspective & Courage from 2,000 Years of Saints",
    growthIntent: "Anchor my faith in the resilience of historic believers who endured far worse",
    suggestedAction:
      "Reflect on one historic Christian witness and imitate one concrete habit of their courage.",
  },
};

export const ROOM_DIAGNOSIS_LABELS: Record<Room, string> = {
  chapel: "Daily spiritual vitality & communion with God",
  counting_room: "Cashflow command, offer strength & financial peace",
  workshop: "Sharpening marketable craft & deep professional skill",
  foundation_room: "Daily energy, sleep, physical health & habit consistency",
  drawing_room: "Honest communication, relational warmth & conflict repair",
  war_room: "Decisive leadership, hard conversations & ownership",
  observatory: "Long-range strategic thinking beyond daily firefighting",
  garden: "Guilt-free rest, margin & creative renewal",
  hall_of_awakening: "Clear life direction, identity & alignment",
  hall_of_elders: "Historical perspective & mentorship from wise lives",
  childrens_wing: "Nurturing young minds",
};

// ---------------------------------------------------------------------------
// 2. Question Definitions (Stage 1 Scan + Stage 2 Sub-Shelf Drill-Down)
// ---------------------------------------------------------------------------

export interface SignalImpact {
  pillar: SpiritualPillar;
  subcategory?: SpiritualSubcategory;
  /** 0..100 lived strength implied by this choice (lower = weaker / needs light) */
  strength: number;
  weight?: number;
}

export interface ScenarioOption {
  id: string;
  label: string;
  symptomEcho?: string;
  impacts: SignalImpact[];
}

export interface SpiritualDiagnosticQuestion {
  id: string;
  stage: 1 | 2;
  /** Primary pillar(s) this question informs (used for 30-sec single-pillar re-checks). */
  pillars: SpiritualPillar[];
  prompt: string;
  helper?: string;
  kind: "scenario" | "symptom_scale";
  /** For `scenario` questions */
  options?: ScenarioOption[];
  /** For `symptom_scale` questions: answering "Very true of me" implies low strength on these targets */
  targets?: Array<{
    pillar: SpiritualPillar;
    subcategory?: SpiritualSubcategory;
    weight?: number;
  }>;
}

/** 5-point indirect symptom choices (0 = high symptom / low strength -> 4 = grounded / high strength) */
export const SYMPTOM_SCALE_CHOICES = [
  { value: 0, label: "Very true of me lately", strength: 16 },
  { value: 1, label: "Often true", strength: 36 },
  { value: 2, label: "Sometimes / hit-or-miss", strength: 58 },
  { value: 3, label: "Rarely true", strength: 80 },
  { value: 4, label: "Not true — steady & healthy here", strength: 96 },
] as const;

export const POSITIVE_PULSE_CHOICES = [
  { value: 0, label: "Struggling / way off right now", strength: 18 },
  { value: 1, label: "Shaky — needs real attention", strength: 38 },
  { value: 2, label: "Getting by, but inconsistent", strength: 60 },
  { value: 3, label: "Solid & growing steadily", strength: 82 },
  { value: 4, label: "Strong & thriving right now", strength: 96 },
] as const;

// ================= STAGE 1: 9 INDIRECT SCAN PROMPTS =================
export const SPIRITUAL_STAGE1_QUESTIONS: SpiritualDiagnosticQuestion[] = [
  {
    id: "s1_pressure_delay",
    stage: 1,
    pillars: [
      "knowing_god_scripture",
      "intimacy_prayer_disciplines",
      "warfare_suffering_trials",
    ],
    kind: "scenario",
    prompt:
      "When an important prayer or goal drags on unanswered while pressure keeps rising, what quietly happens inside you first?",
    options: [
      {
        id: "doubt_goodness",
        label:
          "I start wondering if God is distant, reluctant, or harder on me than I thought.",
        symptomEcho: "Questioning God's heart when prayers or seasons delay",
        impacts: [
          {
            pillar: "knowing_god_scripture",
            subcategory: "god_character_majesty",
            strength: 26,
            weight: 1.3,
          },
          {
            pillar: "warfare_suffering_trials",
            subcategory: "suffering_grief_endurance",
            strength: 28,
            weight: 1.2,
          },
        ],
      },
      {
        id: "self_overdrive",
        label:
          "I go into overdrive trying to fix and control everything myself, and prayer drops to the background.",
        symptomEcho: "Defaulting to self-reliant overdrive instead of abiding prayer",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "abiding_presence",
            strength: 28,
            weight: 1.3,
          },
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "kingdom_purpose_vocation",
            strength: 42,
            weight: 0.8,
          },
        ],
      },
      {
        id: "fear_attack",
        label:
          "I feel spiritually heavy, anxious about unseen attacks, or afraid everything is about to unravel.",
        symptomEcho: "Feeling spiritually overwhelmed or fearful under resistance",
        impacts: [
          {
            pillar: "warfare_suffering_trials",
            subcategory: "spiritual_authority_warfare",
            strength: 26,
            weight: 1.4,
          },
        ],
      },
      {
        id: "grounded_trust",
        label:
          "Even when it hurts, I bring my frustration honestly to God and stay anchored in His character.",
        impacts: [
          {
            pillar: "knowing_god_scripture",
            subcategory: "god_character_majesty",
            strength: 92,
          },
          {
            pillar: "warfare_suffering_trials",
            subcategory: "suffering_grief_endurance",
            strength: 90,
          },
        ],
      },
    ],
  },
  {
    id: "s1_doubts_scripture",
    stage: 1,
    pillars: ["knowing_god_scripture"],
    kind: "symptom_scale",
    prompt:
      "Beneath my everyday routine, quiet questions still linger — whether Christianity really holds up, why faith works the way it does, or how the whole Bible actually fits together when I open it.",
    targets: [
      {
        pillar: "knowing_god_scripture",
        subcategory: "apologetics_foundations",
        weight: 1.2,
      },
      {
        pillar: "knowing_god_scripture",
        subcategory: "scripture_interpretation",
        weight: 1.2,
      },
    ],
  },
  {
    id: "s1_grace_performance",
    stage: 1,
    pillars: ["knowing_god_scripture"],
    kind: "symptom_scale",
    prompt:
      "My sense of how God feels about me rises and falls with my recent performance — when I mess up or miss quiet time, I instinctively pull back until I feel 'cleaned up' enough.",
    targets: [
      {
        pillar: "knowing_god_scripture",
        subcategory: "redemption_grace_identity",
        weight: 1.4,
      },
    ],
  },
  {
    id: "s1_quiet_communion",
    stage: 1,
    pillars: ["intimacy_prayer_disciplines"],
    kind: "scenario",
    prompt:
      "Imagine having 25 quiet minutes tomorrow with no emergency to solve and nothing you urgently need from God. What usually happens?",
    options: [
      {
        id: "restless_agenda",
        label:
          "My mind jumps to my phone or tasks within minutes — sitting with God without an agenda feels awkward or unproductive.",
        symptomEcho: "Restlessness in unhurried stillness with God",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "abiding_presence",
            strength: 24,
            weight: 1.4,
          },
        ],
      },
      {
        id: "dry_prayer",
        label:
          "I repeat the same quick requests and wish I knew how to pray with real depth and awe.",
        symptomEcho: "Dryness and repetition in daily prayer",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "prayer_worship",
            strength: 28,
            weight: 1.4,
          },
        ],
      },
      {
        id: "broken_rhythm",
        label:
          "I want daily time with God, yet my spiritual habits collapse whenever work or life shifts.",
        symptomEcho: "Inconsistent spiritual rhythm when schedules get full",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "spiritual_disciplines",
            strength: 32,
            weight: 1.4,
          },
        ],
      },
      {
        id: "alive_communion",
        label:
          "I genuinely enjoy unhurried Scripture, prayer, and quiet presence with Him.",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "abiding_presence",
            strength: 92,
          },
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "prayer_worship",
            strength: 90,
          },
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "spiritual_disciplines",
            strength: 90,
          },
        ],
      },
    ],
  },
  {
    id: "s1_hidden_heart",
    stage: 1,
    pillars: ["sanctification_holiness"],
    kind: "symptom_scale",
    prompt:
      "When I'm tired, stressed, criticized, or completely alone, the same inner patterns — irritability, pride, envy, emotional shutdown, or private compromises — still get the better of me.",
    targets: [
      {
        pillar: "sanctification_holiness",
        subcategory: "sin_idols_purity",
        weight: 1.2,
      },
      {
        pillar: "sanctification_holiness",
        subcategory: "crucified_self_maturity",
        weight: 1.1,
      },
      {
        pillar: "sanctification_holiness",
        subcategory: "agape_character_wholeness",
        weight: 1.2,
      },
    ],
  },
  {
    id: "s1_holy_spirit",
    stage: 1,
    pillars: ["holy_spirit_faith_power"],
    kind: "symptom_scale",
    prompt:
      "In everyday decisions and impossible situations, the Holy Spirit feels more like a doctrine I believe in than a living Person whose promptings, power, and active faith I recognize clearly.",
    targets: [
      {
        pillar: "holy_spirit_faith_power",
        subcategory: "holy_spirit_leading",
        weight: 1.3,
      },
      {
        pillar: "holy_spirit_faith_power",
        subcategory: "faith_healing",
        weight: 1.1,
      },
    ],
  },
  {
    id: "s1_trials_warfare",
    stage: 1,
    pillars: ["warfare_suffering_trials"],
    kind: "symptom_scale",
    prompt:
      "When setbacks, grief, or spiritual opposition hit unexpectedly, I quickly feel drained, discouraged, or unsure how to stand firm without fear.",
    targets: [
      {
        pillar: "warfare_suffering_trials",
        subcategory: "spiritual_authority_warfare",
        weight: 1.1,
      },
      {
        pillar: "warfare_suffering_trials",
        subcategory: "suffering_grief_endurance",
        weight: 1.2,
      },
    ],
  },
  {
    id: "s1_monday_vocation",
    stage: 1,
    pillars: ["kingdom_purpose_stewardship"],
    kind: "scenario",
    prompt:
      "Across your Monday-to-Saturday life right now, where do you feel the sharpest friction or lack of biblical clarity?",
    options: [
      {
        id: "purpose_drift",
        label:
          "Purpose & Work — I'm busy (or stuck), yet unsure of my distinct calling or how my daily work connects to God's Kingdom.",
        symptomEcho: "Unclear calling or disconnect between daily work and Kingdom purpose",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "kingdom_purpose_vocation",
            strength: 26,
            weight: 1.5,
          },
        ],
      },
      {
        id: "money_pressure",
        label:
          "Money & Provision — financial stress, building stability, or balancing ambition with generosity weighs heavily on me.",
        symptomEcho: "Financial pressure or tension around biblical stewardship & provision",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "financial_stewardship",
            strength: 28,
            weight: 1.5,
          },
        ],
      },
      {
        id: "relationships_family",
        label:
          "Singleness, Marriage or Family — navigating love, waiting, expectations, or family relationships feels tender right now.",
        symptomEcho: "Need for wisdom in singleness, marriage, or family relationships",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "marriage_family",
            strength: 28,
            weight: 1.5,
          },
        ],
      },
      {
        id: "leadership_weight",
        label:
          "Leadership — guiding people, making hard decisions, and staying humble under responsibility feels heavy.",
        symptomEcho: "Carrying leadership weight without burnout or ego",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "christian_leadership",
            strength: 30,
            weight: 1.5,
          },
        ],
      },
      {
        id: "monday_aligned",
        label:
          "My calling, work, money stewardship, and key relationships feel peaceful and aligned right now.",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "kingdom_purpose_vocation",
            strength: 90,
          },
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "financial_stewardship",
            strength: 88,
          },
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "marriage_family",
            strength: 88,
          },
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "christian_leadership",
            strength: 88,
          },
        ],
      },
    ],
  },
  {
    id: "s1_community_witness",
    stage: 1,
    pillars: ["church_mission_biography"],
    kind: "symptom_scale",
    prompt:
      "My faith walk is mostly a solo journey right now — few believers truly know my inner struggles, sharing Christ with non-believers feels awkward, or I feel cut off from 2,000 years of Christian history.",
    targets: [
      {
        pillar: "church_mission_biography",
        subcategory: "church_community",
        weight: 1.2,
      },
      {
        pillar: "church_mission_biography",
        subcategory: "evangelism_mission",
        weight: 1.1,
      },
      {
        pillar: "church_mission_biography",
        subcategory: "church_history_biography",
        weight: 1.0,
      },
    ],
  },
];

// ================= STAGE 2: SURGICAL SUB-SHELF DRILL-DOWNS =================
export const SPIRITUAL_STAGE2_QUESTIONS: SpiritualDiagnosticQuestion[] = [
  // Pillar 1 drill-downs (1A vs 1B vs 1C vs 1D)
  {
    id: "s2_p1_bible_doubt",
    stage: 2,
    pillars: ["knowing_god_scripture"],
    kind: "scenario",
    prompt:
      "When you try to build your faith on Scripture and truth, which friction hits closest to home?",
    options: [
      {
        id: "p1_bible_map",
        label:
          "I read passages, yet struggle to study context properly or see how Old and New Testament fit into one big story.",
        symptomEcho: "Wanting a clear framework to interpret and connect Scripture",
        impacts: [
          {
            pillar: "knowing_god_scripture",
            subcategory: "scripture_interpretation",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p1_apologetics",
        label:
          "Hard questions about whether God, the resurrection, or Christian claims are truly rational sometimes shake my confidence.",
        symptomEcho: "Unanswered intellectual or skeptical questions about Christian truth",
        impacts: [
          {
            pillar: "knowing_god_scripture",
            subcategory: "apologetics_foundations",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p1_small_god",
        label:
          "I know Christian terms, yet my practical view of God still feels too small, distant, or unpredictable to rest in.",
        symptomEcho: "Needing a deeper, awe-filled grasp of God's character and majesty",
        impacts: [
          {
            pillar: "knowing_god_scripture",
            subcategory: "god_character_majesty",
            strength: 24,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p1_identity_guilt",
        label:
          "I understand the cross in theory, yet still live like a spiritual orphan trying to earn God's approval.",
        symptomEcho: "Living from performance guilt instead of union & righteousness in Christ",
        impacts: [
          {
            pillar: "knowing_god_scripture",
            subcategory: "redemption_grace_identity",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
    ],
  },

  // Pillar 2 drill-downs (2A vs 2B vs 2C)
  {
    id: "s2_p2_communion",
    stage: 2,
    pillars: ["intimacy_prayer_disciplines"],
    kind: "scenario",
    prompt:
      "In your daily walk with God, what feels like the real bottleneck underneath?",
    options: [
      {
        id: "p2_posture",
        label:
          "I treat God mostly as a Boss to obey or a Helper to fix my problems — simply enjoying His presence feels foreign.",
        symptomEcho: "Relating to God transactionally rather than abiding with Him",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "abiding_presence",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p2_habits",
        label:
          "My desire is sincere, but I lack a realistic daily Rule of Life (Bible intake, fasting, solitude, Sabbath) that sticks.",
        symptomEcho: "Missing a sustainable daily structure of spiritual disciplines",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "spiritual_disciplines",
            strength: 24,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p2_prayer",
        label:
          "My prayer life feels shallow, distracted, or powerless — I want to learn how to truly pray and worship.",
        symptomEcho: "Hungering for deeper, more honest prayer and intercession",
        impacts: [
          {
            pillar: "intimacy_prayer_disciplines",
            subcategory: "prayer_worship",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
    ],
  },

  // Pillar 3 drill-downs (3A vs 3B vs 3C)
  {
    id: "s2_p3_character",
    stage: 2,
    pillars: ["sanctification_holiness"],
    kind: "scenario",
    prompt:
      "Which inner struggle tends to trip you up most when your guard is down?",
    options: [
      {
        id: "p3_idols_purity",
        label:
          "Hidden cravings or counterfeit gods — lust/purity battles, escapism, craving success/money/approval to feel okay.",
        symptomEcho: "Fighting hidden heart idols, escapism, or sexual purity battles",
        impacts: [
          {
            pillar: "sanctification_holiness",
            subcategory: "sin_idols_purity",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p3_ego_self",
        label:
          "Subtle ego & self-will — wanting recognition, resenting correction, comparing myself to others, or insisting on my own way.",
        symptomEcho: "Subtle pride, comparison, or resistance to the crucified life",
        impacts: [
          {
            pillar: "sanctification_holiness",
            subcategory: "crucified_self_maturity",
            strength: 24,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p3_emotional_love",
        label:
          "Emotional reactivity or old wounds — bottling things up, snapping in anger, poor boundaries, or struggling to forgive deeply.",
        symptomEcho: "Unresolved emotional patterns, anger, boundaries, or unforgiveness",
        impacts: [
          {
            pillar: "sanctification_holiness",
            subcategory: "agape_character_wholeness",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
    ],
  },

  // Pillar 4 drill-downs (4A vs 4B vs 4C)
  {
    id: "s2_p4_spirit",
    stage: 2,
    pillars: ["holy_spirit_faith_power"],
    kind: "scenario",
    prompt:
      "Where do you most need clarity and growth in walking with the Holy Spirit?",
    options: [
      {
        id: "p4_hearing_leading",
        label:
          "Discerning His leading — knowing the difference between the Spirit's inner witness and my own emotions or impulses.",
        symptomEcho: "Uncertainty in discerning the Holy Spirit's voice and guidance",
        impacts: [
          {
            pillar: "holy_spirit_faith_power",
            subcategory: "holy_spirit_leading",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p4_gifts",
        label:
          "Spiritual gifts & the supernatural — understanding prophecy, tongues, and power biblically without hype or skepticism.",
        symptomEcho: "Needing grounded biblical clarity on spiritual gifts & supernatural ministry",
        impacts: [
          {
            pillar: "holy_spirit_faith_power",
            subcategory: "spiritual_gifts_supernatural",
            strength: 26,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p4_faith_healing",
        label:
          "Bold faith — my faith wavers or feels passive when standing on God's promises for real breakthroughs or healing.",
        symptomEcho: "Timid or wavering faith when trusting God for real breakthroughs",
        impacts: [
          {
            pillar: "holy_spirit_faith_power",
            subcategory: "faith_healing",
            strength: 24,
            weight: 1.8,
          },
        ],
      },
    ],
  },

  // Pillar 5 drill-downs (5A vs 5B)
  {
    id: "s2_p5_resilience",
    stage: 2,
    pillars: ["warfare_suffering_trials"],
    kind: "scenario",
    prompt:
      "When dark or painful seasons hit, which side feels weaker right now?",
    options: [
      {
        id: "p5_authority",
        label:
          "Standing in spiritual authority — I either ignore spiritual warfare completely or feel intimidated by demonic fear/bad dreams.",
        symptomEcho: "Needing calm, Scripture-grounded confidence in Christ's authority",
        impacts: [
          {
            pillar: "warfare_suffering_trials",
            subcategory: "spiritual_authority_warfare",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p5_suffering",
        label:
          "Enduring suffering & waiting — when pain isn't fixed right away by prayer, I don't know how to grieve or trust God in the dark.",
        symptomEcho: "Struggling to process grief, delay, and unanswered prayer with trust",
        impacts: [
          {
            pillar: "warfare_suffering_trials",
            subcategory: "suffering_grief_endurance",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
    ],
  },

  // Pillar 6 drill-downs (6A vs 6B vs 6C vs 6D)
  {
    id: "s2_p6_stewardship",
    stage: 2,
    pillars: ["kingdom_purpose_stewardship"],
    kind: "scenario",
    prompt:
      "Which practical life arena most needs a deep, Kingdom-grounded reset right now?",
    options: [
      {
        id: "p6_calling_time",
        label:
          "My purpose, career & time — redeeming my daily hours, beating busyness, and pursuing an eternal vision.",
        symptomEcho: "Aligning daily time, ambition, and work with eternal purpose",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "kingdom_purpose_vocation",
            strength: 24,
            weight: 1.7,
          },
        ],
      },
      {
        id: "p6_finances",
        label:
          "My money mindset — building financial wisdom and provision while guarding my heart with radical generosity.",
        symptomEcho: "Building Kingdom financial stewardship, peace, and generosity",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "financial_stewardship",
            strength: 24,
            weight: 1.7,
          },
        ],
      },
      {
        id: "p6_marriage_family",
        label:
          "My relationships & family — preparing wisely in singleness/dating or strengthening marriage and family.",
        symptomEcho: "Growing in biblical wisdom for singleness, marriage, or family",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "marriage_family",
            strength: 24,
            weight: 1.7,
          },
        ],
      },
      {
        id: "p6_leadership",
        label:
          "My leadership — developing character, influence, and servant-hearted excellence with people.",
        symptomEcho: "Growing as a Christlike, high-character leader",
        impacts: [
          {
            pillar: "kingdom_purpose_stewardship",
            subcategory: "christian_leadership",
            strength: 24,
            weight: 1.7,
          },
        ],
      },
    ],
  },

  // Pillar 7 drill-downs (7A vs 7B vs 7C)
  {
    id: "s2_p7_outward",
    stage: 2,
    pillars: ["church_mission_biography"],
    kind: "scenario",
    prompt:
      "In your outward and historic connection to the Body of Christ, where is the biggest gap?",
    options: [
      {
        id: "p7_community",
        label:
          "Real Christian community — I'm not deeply planted in authentic, mutually accountable local church fellowship.",
        symptomEcho: "Isolated faith needing real local church community & fellowship",
        impacts: [
          {
            pillar: "church_mission_biography",
            subcategory: "church_community",
            strength: 22,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p7_witness",
        label:
          "Sharing my faith & mercy — I rarely talk naturally about Christ or engage tangibly in mission and justice.",
        symptomEcho: "Hesitation or lack of practice in sharing the gospel naturally",
        impacts: [
          {
            pillar: "church_mission_biography",
            subcategory: "evangelism_mission",
            strength: 24,
            weight: 1.8,
          },
        ],
      },
      {
        id: "p7_history",
        label:
          "Historical roots — I know very little of Church history or the biographies of saints who endured persecution before us.",
        symptomEcho: "Thin historical roots in 2,000 years of Church history & biographies",
        impacts: [
          {
            pillar: "church_mission_biography",
            subcategory: "church_history_biography",
            strength: 26,
            weight: 1.8,
          },
        ],
      },
    ],
  },
];

export const ALL_SPIRITUAL_QUESTIONS: SpiritualDiagnosticQuestion[] = [
  ...SPIRITUAL_STAGE1_QUESTIONS,
  ...SPIRITUAL_STAGE2_QUESTIONS,
];

// ================= QUICK 10-LIFE-AREA PULSE =================
export interface LifeAreaPulseQuestion {
  id: string;
  room: Room;
  shortArea: string;
  prompt: string;
}

export const LIFE_AREA_PULSE_QUESTIONS: LifeAreaPulseQuestion[] = [
  {
    id: "lp_chapel",
    room: "chapel",
    shortArea: "Spiritual",
    prompt:
      "My daily walk with God feels alive, anchored in truth, and inwardly transforming rather than dry, rushed, or compartmentalized.",
  },
  {
    id: "lp_counting_room",
    room: "counting_room",
    shortArea: "Finance & Business",
    prompt:
      "If someone audited my cashflow, income engine/offers, and wealth habits today, I'd feel clear and in command rather than anxious or winging it.",
  },
  {
    id: "lp_workshop",
    room: "workshop",
    shortArea: "Skills & Craft",
    prompt:
      "My core professional craft and high-value skills are sharpening noticeably — I'm doing deep, focused work that makes me hard to replace.",
  },
  {
    id: "lp_foundation_room",
    room: "foundation_room",
    shortArea: "Habits & Health",
    prompt:
      "My daily routines, sleep, physical fitness, and energy reliably carry my goals instead of quietly sabotaging my follow-through.",
  },
  {
    id: "lp_drawing_room",
    room: "drawing_room",
    shortArea: "Relationships",
    prompt:
      "In my closest relationships, I listen deeply, communicate honestly without defensiveness, and invest real presence in the people who matter.",
  },
  {
    id: "lp_war_room",
    room: "war_room",
    shortArea: "Leadership",
    prompt:
      "When stakes are high and tough decisions or hard conversations are needed, I lead decisively and bring out ownership in others.",
  },
  {
    id: "lp_observatory",
    room: "observatory",
    shortArea: "Vision & Strategy",
    prompt:
      "I regularly step back from daily firefighting to think 1–5 years ahead with a clear strategic map of where my field and life are heading.",
  },
  {
    id: "lp_garden",
    room: "garden",
    shortArea: "Rest & Creativity",
    prompt:
      "I can genuinely unplug without guilt — I keep life-giving margin, sabbath rest, and creative curiosity that refill my mind and soul.",
  },
  {
    id: "lp_hall_of_awakening",
    room: "hall_of_awakening",
    shortArea: "Purpose",
    prompt:
      "I wake up with clear conviction about why my current season matters and what I'm saying 'no' to, rather than drifting on autopilot.",
  },
  {
    id: "lp_hall_of_elders",
    room: "hall_of_elders",
    shortArea: "Wisdom & History",
    prompt:
      "I actively draw perspective from biographies, history, and wiser mentors so I don't have to learn every hard life lesson by trial and error.",
  },
];

// ---------------------------------------------------------------------------
// 3. Scoring, Stage 2 Adaptive Selector & 30-Sec Re-Check Builder
// ---------------------------------------------------------------------------

export function scoreSpiritualAnswers(
  answers: Record<string, string | number>,
  prev?: SpiritualCheckupState | null,
): SpiritualCheckupState {
  const pillarWeightedSum: Record<string, number> = {};
  const pillarWeightTotal: Record<string, number> = {};
  const subWeightedSum: Record<string, number> = {};
  const subWeightTotal: Record<string, number> = {};
  const echoesBySub = new Map<SpiritualSubcategory, string>();

  function addSignal(
    pillar: SpiritualPillar,
    sub: SpiritualSubcategory | undefined,
    strength: number,
    w = 1,
  ) {
    pillarWeightedSum[pillar] = (pillarWeightedSum[pillar] ?? 0) + strength * w;
    pillarWeightTotal[pillar] = (pillarWeightTotal[pillar] ?? 0) + w;
    if (sub) {
      subWeightedSum[sub] = (subWeightedSum[sub] ?? 0) + strength * w;
      subWeightTotal[sub] = (subWeightTotal[sub] ?? 0) + w;
    }
  }

  for (const q of ALL_SPIRITUAL_QUESTIONS) {
    const rawAns = answers[q.id];
    if (rawAns === undefined || rawAns === null || rawAns === "") continue;

    if (q.kind === "symptom_scale" && q.targets) {
      const idx = Number(rawAns);
      const choice = SYMPTOM_SCALE_CHOICES.find((c) => c.value === idx);
      if (!choice) continue;
      for (const t of q.targets) {
        addSignal(t.pillar, t.subcategory, choice.strength, t.weight ?? 1);
      }
    } else if (q.kind === "scenario" && q.options) {
      const opt = q.options.find((o) => o.id === String(rawAns));
      if (!opt) continue;
      const impactedSubs = new Set<SpiritualSubcategory>();
      for (const imp of opt.impacts) {
        addSignal(
          imp.pillar,
          imp.subcategory,
          imp.strength,
          imp.weight ?? 1,
        );
        if (imp.subcategory) impactedSubs.add(imp.subcategory);
        if (imp.subcategory && opt.symptomEcho && imp.strength < 60) {
          echoesBySub.set(imp.subcategory, opt.symptomEcho);
        }
      }
      // In Stage 2 drill-downs, gently relieve sibling sub-shelves NOT chosen so the chosen root stands out clearly
      if (q.stage === 2 && q.pillars.length === 1) {
        for (const sib of subcategoriesForPillar(q.pillars[0])) {
          if (!impactedSubs.has(sib)) {
            addSignal(q.pillars[0], sib, 68, 0.75);
          }
        }
      }
    }
  }

  const pillarScores: Partial<Record<SpiritualPillar, number>> = {};
  for (const p of SPIRITUAL_PILLAR_KEYS) {
    const w = pillarWeightTotal[p] ?? 0;
    pillarScores[p] =
      w > 0
        ? Math.max(10, Math.min(98, Math.round(pillarWeightedSum[p] / w)))
        : (prev?.pillar_scores?.[p] ?? 65);
  }

  const subScores: Partial<Record<SpiritualSubcategory, number>> = {};
  for (const p of SPIRITUAL_PILLAR_KEYS) {
    const pScore = pillarScores[p] ?? 65;
    for (const sub of subcategoriesForPillar(p)) {
      const w = subWeightTotal[sub] ?? 0;
      subScores[sub] =
        w > 0
          ? Math.max(10, Math.min(98, Math.round(subWeightedSum[sub] / w)))
          : (prev?.subcategory_scores?.[sub] ?? pScore);
    }
  }

  // Identify top weaknesses: first pick the #1 weakest sub-shelf per hurting pillar,
  // then fill remaining slots with secondary severe sub-shelves (< 46%) if space remains.
  const primaryPerPillar: DiagnosedSpiritualWeakness[] = [];
  const secondarySevere: DiagnosedSpiritualWeakness[] = [];

  for (const p of SPIRITUAL_PILLAR_KEYS) {
    const subs = subcategoriesForPillar(p);
    const sortedSubs = [...subs].sort(
      (a, b) => (subScores[a] ?? 70) - (subScores[b] ?? 70),
    );
    for (let i = 0; i < Math.min(2, sortedSubs.length); i++) {
      const sub = sortedSubs[i];
      const sc = subScores[sub] ?? 70;
      if (sc >= 74) continue;
      const meta = SUBCATEGORY_DIAGNOSIS_META[sub];
      const item: DiagnosedSpiritualWeakness = {
        pillar: p,
        subcategory: sub,
        score: sc,
        prev_score: prev?.subcategory_scores?.[sub],
        diagnosis_label: meta.diagnosisLabel,
        symptom_echo:
          echoesBySub.get(sub) ??
          `Flagged for extra light in ${SPIRITUAL_SUBCATEGORIES[sub].shortLabel}`,
      };
      if (i === 0) primaryPerPillar.push(item);
      else if (sc < 46) secondarySevere.push(item);
    }
  }

  primaryPerPillar.sort((a, b) => a.score - b.score);
  secondarySevere.sort((a, b) => a.score - b.score);
  const candidates = [...primaryPerPillar, ...secondarySevere];

  return {
    pillar_scores: pillarScores,
    prev_pillar_scores: prev?.pillar_scores,
    subcategory_scores: subScores,
    prev_subcategory_scores: prev?.subcategory_scores,
    top_weaknesses: candidates.slice(0, 4),
    answers,
    assessed_at_ms: Date.now(),
    checkup_count: (prev?.checkup_count ?? 0) + 1,
  };
}

/**
 * Picks Stage 2 drill-down questions ONLY for the top 2–3 weakest pillars
 * identified in Stage 1, keeping total checkup time ~2.5-3 minutes!
 */
export function selectSpiritualStage2Questions(
  stage1Answers: Record<string, string | number>,
): SpiritualDiagnosticQuestion[] {
  const prelim = scoreSpiritualAnswers(stage1Answers, null);
  const rankedPillars = [...SPIRITUAL_PILLAR_KEYS].sort(
    (a, b) =>
      (prelim.pillar_scores[a] ?? 70) - (prelim.pillar_scores[b] ?? 70),
  );

  // Drill into pillars scoring < 74 (min 2 pillars so sub-shelves are always sharp, max 4 pillars)
  const flagged = rankedPillars.filter(
    (p) => (prelim.pillar_scores[p] ?? 70) < 74,
  );
  const targetPillars = new Set<SpiritualPillar>(
    (flagged.length >= 2 ? flagged.slice(0, 4) : rankedPillars.slice(0, 2)),
  );

  return SPIRITUAL_STAGE2_QUESTIONS.filter((q) =>
    q.pillars.some((p) => targetPillars.has(p)),
  );
}

/**
 * Returns the 2–4 questions needed for a fast 30-second Single-Pillar Re-Check!
 */
export function getQuestionsForPillarRecheck(
  pillar: SpiritualPillar,
): SpiritualDiagnosticQuestion[] {
  return ALL_SPIRITUAL_QUESTIONS.filter((q) => q.pillars.includes(pillar));
}

export function scoreLifeAreaPulseAnswers(
  answers: Record<string, number>,
  prev?: LifeAreaPulseState | null,
  spiritualAvg?: number | null,
): LifeAreaPulseState {
  const roomScores: Partial<Record<Room, number>> = {};
  const weaknesses: DiagnosedRoomWeakness[] = [];

  for (const q of LIFE_AREA_PULSE_QUESTIONS) {
    const raw = answers[q.id];
    const choice = POSITIVE_PULSE_CHOICES.find((c) => c.value === Number(raw));
    let score = choice
      ? choice.strength
      : (prev?.room_scores?.[q.room] ?? 65);

    // Blend Chapel room score lightly with detailed 7-Pillar Spiritual checkup if present
    if (q.room === "chapel" && typeof spiritualAvg === "number") {
      score = choice
        ? Math.round(choice.strength * 0.5 + spiritualAvg * 0.5)
        : Math.round(spiritualAvg);
    }

    roomScores[q.room] = score;
    if (score < 74) {
      weaknesses.push({
        room: q.room,
        score,
        prev_score: prev?.room_scores?.[q.room],
        diagnosis_label: ROOM_DIAGNOSIS_LABELS[q.room],
      });
    }
  }

  weaknesses.sort((a, b) => a.score - b.score);

  return {
    room_scores: roomScores,
    prev_room_scores: prev?.room_scores,
    top_weak_rooms: weaknesses.slice(0, 4),
    answers,
    assessed_at_ms: Date.now(),
    checkup_count: (prev?.checkup_count ?? 0) + 1,
  };
}

// ---------------------------------------------------------------------------
// 4. Weakness-First Book Recommendation Matcher (Site + 203 PC + Outside)
// ---------------------------------------------------------------------------

export type WeaknessMatchedRecommendation =
  | {
      kind: "site";
      weakness: DiagnosedSpiritualWeakness;
      hasPracticeGap: boolean;
      item: SpiritualSiteBookItem;
      whyReading: string;
      suggestedAction: string;
    }
  | {
      kind: "pc";
      weakness: DiagnosedSpiritualWeakness;
      hasPracticeGap: boolean;
      pcBook: PcSpiritualBook;
      whyReading: string;
      suggestedAction: string;
    }
  | {
      kind: "outside";
      weakness: DiagnosedSpiritualWeakness;
      hasPracticeGap: boolean;
      gapFiller: OutsideGapFiller;
      whyReading: string;
      suggestedAction: string;
    };

/**
 * Ranks the exact books to read NEXT based on the reader's diagnosed areas of
 * weakness (exact sub-shelf match first -> pillar cornerstone fallback -> PC shelf -> Outside)!
 */
export function buildWeaknessTargetedRecommendations(
  checkup: SpiritualCheckupState,
  balance: SpiritualBalanceSummary,
  limit = 4,
): WeaknessMatchedRecommendation[] {
  const metricByPillar = new Map<SpiritualPillar, SpiritualPillarMetric>(
    balance.metrics.map((m) => [m.pillar, m]),
  );
  const out: WeaknessMatchedRecommendation[] = [];
  const usedSiteIds = new Set<string>();
  const usedPcIds = new Set<string>();
  const usedGfIds = new Set<string>();

  for (const w of checkup.top_weaknesses) {
    const m = metricByPillar.get(w.pillar);
    if (!m) continue;

    const meta = SUBCATEGORY_DIAGNOSIS_META[w.subcategory];
    // Practice / Application Gap: reader already has high reading score (>= 68) in this pillar, yet low lived strength (< 52)
    const hasPracticeGap = m.score >= 68 && w.score < 52;

    // 1. Try unread On-Site book matching the EXACT weak sub-shelf!
    const exactSite = m.books
      .filter(
        (b) =>
          !usedSiteIds.has(b.book.id) &&
          b.reading.state !== "completed" &&
          b.reading.state !== "reflect" &&
          b.resolved.subcategories.includes(w.subcategory),
      )
      .sort((a, c) => {
        if (a.resolved.isCornerstone !== c.resolved.isCornerstone) {
          return a.resolved.isCornerstone ? -1 : 1;
        }
        const aUn = a.reading.state === "not_started" ? 0 : 1;
        const cUn = c.reading.state === "not_started" ? 0 : 1;
        return aUn - cUn;
      })[0];

    if (exactSite) {
      usedSiteIds.add(exactSite.book.id);
      out.push({
        kind: "site",
        weakness: w,
        hasPracticeGap,
        item: exactSite,
        whyReading: meta.growthIntent,
        suggestedAction: meta.suggestedAction,
      });
      if (out.length >= limit) break;
      continue;
    }

    // 2. Check Outside Gap-Fillers if this exact sub-shelf is a known 0-book blind spot
    //    (e.g. 1D Bible Interpretation, 3C Emotional Health, 5B Suffering Theology, 7A Christian Community)
    const exactPc = m.pcOnlyBooks.filter(
      (pb) => !usedPcIds.has(pb.id) && pb.subcategory === w.subcategory,
    )[0];

    if (exactPc) {
      usedPcIds.add(exactPc.id);
      out.push({
        kind: "pc",
        weakness: w,
        hasPracticeGap,
        pcBook: exactPc,
        whyReading: meta.growthIntent,
        suggestedAction: meta.suggestedAction,
      });
      if (out.length >= limit) break;
      continue;
    }

    // 3. No exact sub-shelf book on Site or PC -> surface the exact Outside Gap-Filler for this sub-shelf!
    const exactOutside = OUTSIDE_SPIRITUAL_GAP_FILLERS.find(
      (gf) => !usedGfIds.has(gf.id) && gf.subcategory === w.subcategory,
    );
    if (exactOutside) {
      usedGfIds.add(exactOutside.id);
      out.push({
        kind: "outside",
        weakness: w,
        hasPracticeGap,
        gapFiller: exactOutside,
        whyReading: meta.growthIntent,
        suggestedAction: meta.suggestedAction,
      });
      if (out.length >= limit) break;
      continue;
    }

    // 4. Fallback to any unread Cornerstone in the same Pillar (Site -> PC)
    const pillarSite = m.books.find(
      (b) =>
        !usedSiteIds.has(b.book.id) &&
        b.reading.state !== "completed" &&
        b.reading.state !== "reflect",
    );
    if (pillarSite) {
      usedSiteIds.add(pillarSite.book.id);
      out.push({
        kind: "site",
        weakness: w,
        hasPracticeGap,
        item: pillarSite,
        whyReading: meta.growthIntent,
        suggestedAction: meta.suggestedAction,
      });
    } else if (m.pcOnlyBooks[0] && !usedPcIds.has(m.pcOnlyBooks[0].id)) {
      usedPcIds.add(m.pcOnlyBooks[0].id);
      out.push({
        kind: "pc",
        weakness: w,
        hasPracticeGap,
        pcBook: m.pcOnlyBooks[0],
        whyReading: meta.growthIntent,
        suggestedAction: meta.suggestedAction,
      });
    }
    if (out.length >= limit) break;
  }

  return out;
}

// ---------------------------------------------------------------------------
// 5. Prescriber Consultation Handoff Prompt Builder
// ---------------------------------------------------------------------------

export function buildPrescriberCheckupPrompt(opts: {
  scope: "spiritual" | "life";
  spiritual?: SpiritualCheckupState | null;
  lifeAreas?: LifeAreaPulseState | null;
}): string {
  if (opts.scope === "spiritual" && opts.spiritual) {
    const lines = opts.spiritual.top_weaknesses.slice(0, 3).map((w, idx) => {
      const p = SPIRITUAL_PILLARS[w.pillar];
      const sub = SPIRITUAL_SUBCATEGORIES[w.subcategory];
      return `${idx + 1}. **P${p.order} · ${sub.code} ${w.diagnosis_label}** (Lived strength: ${w.score}% — *${w.symptom_echo}*)`;
    });

    return [
      "I just completed my 7-Pillar Spiritual Growth Checkup, and here are the exact areas where I'm coming short and need light right now:",
      "",
      ...(lines.length > 0
        ? lines
        : ["- My overall scores were steady, and I want to discern my highest-leverage next spiritual read."]),
      "",
      "Please act as my Book Prescriber: ask me ONE focused personal question to pinpoint what's really going on underneath my #1 weak spot, and then prescribe the exact 1–2 books (and daily practice) that will produce real growth — not just more reading.",
    ].join("\n");
  }

  if (opts.lifeAreas) {
    const lines = opts.lifeAreas.top_weak_rooms.slice(0, 3).map((w, idx) => {
      return `${idx + 1}. **${ROOMS[w.room].label}** (${w.score}% — *${w.diagnosis_label}*)`;
    });
    return [
      "I just completed my 10-Area Life Growth Pulse, and these are my weakest areas needing attention right now:",
      "",
      ...(lines.length > 0
        ? lines
        : ["- Looking for my highest-leverage next growth book."]),
      "",
      "Ask me ONE sharp diagnostic question to get to the root cause of my #1 weak area, and then prescribe a realistic 1–2 book plan with concrete action.",
    ].join("\n");
  }

  return "Help me diagnose my biggest growth bottleneck right now and prescribe the exact book and daily practice I need.";
}
