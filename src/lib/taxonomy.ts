// ============================================================
// MY LIBRARY — Classification Taxonomy
// All vocabularies for the multi-dimensional classification.
// Source: spec §9 & Appendix A.
// ============================================================

// ------------------------------------------------------------
// 9.1 Life Domains (26)
// ------------------------------------------------------------
export const LIFE_DOMAINS = {
  mindset_inner_game: "Mindset & Inner Game",
  productivity_time_management: "Productivity & Time Management",
  habits_routines: "Habits & Routines",
  emotional_intelligence: "Emotional Intelligence & Self-Mastery",
  communication_social_skills: "Communication & Social Skills",
  leadership_influence: "Leadership & Influence",
  career_professional: "Career & Professional Development",
  financial_intelligence: "Financial Intelligence",
  health_energy: "Health & Energy",
  learning_intellectual: "Learning & Intellectual Growth",
  relationships_interpersonal: "Relationships & Interpersonal",
  purpose_meaning: "Purpose, Meaning & Motivation",
  focus_attention: "Focus & Attention Management",
  self_organization_systems: "Self-Organization & Systems",
  creativity_innovation: "Creativity & Innovation",
  character_integrity: "Character & Integrity",
  lifestyle_design: "Lifestyle Design",
  spiritual_development: "Spiritual Development",
  parenting_family: "Parenting & Family",
  personal_presentation: "Personal Presentation & Image",
  recreation_play: "Recreation, Play & Adventure",
  service_contribution_legacy: "Service, Contribution & Legacy",
  cultural_identity: "Cultural & Identity Development",
  sexuality_intimacy: "Sexuality & Intimacy",
  digital_life_technology: "Digital Life & Technology Management",
  civic_community_engagement: "Civic & Community Engagement",
} as const;
export type LifeDomain = keyof typeof LIFE_DOMAINS;
export const LIFE_DOMAIN_KEYS = Object.keys(LIFE_DOMAINS) as LifeDomain[];

// ------------------------------------------------------------
// 9.2 Life Stages (7)
// ------------------------------------------------------------
export const LIFE_STAGES = {
  awakening: "Stage 1 — Awakening",
  foundation: "Stage 2 — Foundation",
  skill_building: "Stage 3 — Skill Building",
  establishment: "Stage 4 — Establishment",
  expansion: "Stage 5 — Expansion",
  mastery: "Stage 6 — Mastery",
  legacy_fulfilment: "Stage 7 — Legacy & Fulfilment",
} as const;
export type LifeStage = keyof typeof LIFE_STAGES;
export const LIFE_STAGE_KEYS = Object.keys(LIFE_STAGES) as LifeStage[];

export const LIFE_STAGE_PROFILES: Record<LifeStage, string> = {
  awakening: "Realising the need to take charge; identity and direction forming",
  foundation: "Building basic disciplines: habits, health, finance, faith",
  skill_building: "Becoming marketable; acquiring real skills",
  establishment: "Earning consistently, reputation forming, first leadership",
  expansion: "Scaling impact, income, team, family",
  mastery: "Authority in field, mentoring others, wealth multiplying",
  legacy_fulfilment: "Transmitting wisdom and wealth; finished work",
};

// ------------------------------------------------------------
// 9.3 Rooms (11)
// ------------------------------------------------------------
export const ROOMS = {
  hall_of_awakening: {
    label: "The Hall of Awakening",
    desc: "Purpose, identity, character",
    icon: "Compass",
  },
  foundation_room: {
    label: "The Foundation Room",
    desc: "Habits, discipline, health",
    icon: "Anchor",
  },
  workshop: {
    label: "The Workshop",
    desc: "Skills, craft, career building",
    icon: "Hammer",
  },
  counting_room: {
    label: "The Counting Room",
    desc: "Financial intelligence",
    icon: "Coins",
  },
  chapel: {
    label: "The Chapel",
    desc: "Spiritual development",
    icon: "Cross",
  },
  drawing_room: {
    label: "The Drawing Room",
    desc: "Relationships, family, intimacy",
    icon: "Heart",
  },
  war_room: {
    label: "The War Room",
    desc: "Leadership and hard decisions",
    icon: "Crown",
  },
  observatory: {
    label: "The Observatory",
    desc: "Vision, strategy, big-picture thinking",
    icon: "Telescope",
  },
  garden: {
    label: "The Garden",
    desc: "Recreation, creativity, rest",
    icon: "Trees",
  },
  hall_of_elders: {
    label: "The Hall of Elders",
    desc: "Biographies, memoirs, wisdom",
    icon: "ScrollText",
  },
  childrens_wing: {
    label: "The Children's Wing",
    desc: "Books for young readers",
    icon: "Baby",
  },
} as const;
export type Room = keyof typeof ROOMS;
export const ROOM_KEYS = Object.keys(ROOMS) as Room[];

// ------------------------------------------------------------
// 9.4 Reader Level (3)
// ------------------------------------------------------------
export const READER_LEVELS = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
} as const;
export type ReaderLevel = keyof typeof READER_LEVELS;
export const READER_LEVEL_KEYS = Object.keys(READER_LEVELS) as ReaderLevel[];

// ------------------------------------------------------------
// 9.5 Reading Modes (5)
// ------------------------------------------------------------
export const READING_MODES = {
  quick_read: "Quick Read",
  deep_study: "Deep Study",
  reference: "Reference",
  re_read: "Re-Read",
  apply_as_you_read: "Apply As You Read",
} as const;
export type ReadingMode = keyof typeof READING_MODES;
export const READING_MODE_KEYS = Object.keys(READING_MODES) as ReadingMode[];

// ------------------------------------------------------------
// 9.6 Cultural Contexts (6)
// ------------------------------------------------------------
export const CULTURAL_CONTEXTS = {
  christian: "Christian-grounded",
  secular: "Secular",
  african: "African",
  nigerian: "Nigerian",
  western: "Western",
  classical: "Classical",
} as const;
export type CulturalContext = keyof typeof CULTURAL_CONTEXTS;
export const CULTURAL_CONTEXT_KEYS = Object.keys(CULTURAL_CONTEXTS) as CulturalContext[];

// ------------------------------------------------------------
// 9.7 Outcomes (free-form, suggested vocabulary)
// ------------------------------------------------------------
export const OUTCOME_SUGGESTIONS = [
  "build_habits",
  "behavior_change",
  "start_a_business",
  "grow_a_business",
  "lead_a_team",
  "manage_money",
  "invest",
  "find_purpose",
  "recover_from_grief",
  "improve_marriage",
  "parent_better",
  "improve_focus",
  "read_better",
  "write_better",
  "speak_better",
  "make_decisions",
  "pray_better",
  "study_scripture",
  "find_calling",
  "overcome_fear",
  "build_confidence",
  "manage_stress",
  "lose_weight",
  "get_fit",
  "sleep_better",
  "negotiate_better",
  "network_better",
  "learn_faster",
  "think_clearly",
  "live_simply",
];

// ------------------------------------------------------------
// 9.8 Fields (free-form, career/interest paths)
// ------------------------------------------------------------
export const FIELD_SUGGESTIONS = [
  "general",
  "engineering",
  "software_development",
  "data_science",
  "design",
  "marketing",
  "sales",
  "finance",
  "entrepreneurship",
  "management",
  "theology",
  "philosophy",
  "psychology",
  "medicine",
  "law",
  "education",
  "writing",
  "arts",
  "music",
  "politics",
  "economics",
  "history",
  "science",
];

// ------------------------------------------------------------
// Languages (for the language filter)
// ------------------------------------------------------------
export const LANGUAGES: Record<string, string> = {
  en: "English",
  yo: "Yoruba",
  ig: "Igbo",
  ha: "Hausa",
  fr: "French",
  pcm: "Nigerian Pidgin",
  ar: "Arabic",
  es: "Spanish",
};

// ------------------------------------------------------------
// 9.9 Spiritual Reading Framework — 7 Pillars & Sub-shelves
// Source: spiritual_reading_framework.md
// ------------------------------------------------------------
export const SPIRITUAL_PILLARS = {
  knowing_god_scripture: {
    order: 1,
    label: "Knowing God, the Gospel & Scripture",
    shortLabel: "Knowing God",
    roleTag: "Truth Anchor",
    coreQuestion:
      "Who is God, what did Christ accomplish, and how do I read the Bible faithfully?",
    desc: "God's attributes & majesty, the gospel, union/identity in Christ, apologetics, and faithful Scripture interpretation.",
  },
  intimacy_prayer_disciplines: {
    order: 2,
    label: "Intimacy, Prayer, Worship & Disciplines",
    shortLabel: "Intimacy & Prayer",
    roleTag: "Communion",
    coreQuestion:
      "How do I walk with God daily for Himself, not just His benefits?",
    desc: "Abiding, practicing God's presence, spiritual disciplines, prayer, intercession, and worship.",
  },
  sanctification_holiness: {
    order: 3,
    label: "Sanctification, Holiness & Inner Wholeness",
    shortLabel: "Holiness & Heart",
    roleTag: "Holiness",
    coreQuestion:
      "How is my heart, character, emotional life, and hidden sin transformed into Christlikeness?",
    desc: "Uprooting heart idols, putting sin to death, purity, the crucified self, emotional health, and agape love.",
  },
  holy_spirit_faith_power: {
    order: 4,
    label: "The Holy Spirit, Faith & Supernatural Power",
    shortLabel: "Spirit & Power",
    roleTag: "Empowerment",
    coreQuestion:
      "How do I live Spirit-led, exercise faith, and walk in God's power and healing?",
    desc: "Person and leading of the Holy Spirit, spiritual gifts, prophecy, bold faith, spoken word, and divine healing.",
  },
  warfare_suffering_trials: {
    order: 5,
    label: "Spiritual Warfare, Suffering & Enduring Trials",
    shortLabel: "Warfare & Trials",
    roleTag: "Resilience",
    coreQuestion:
      "How do I stand against spiritual evil AND trust God through pain, grief, and waiting?",
    desc: "Believer's authority, deliverance, prophetic discernment, biblical lament, suffering theology, and enduring trials.",
  },
  kingdom_purpose_stewardship: {
    order: 6,
    label: "Kingdom Purpose, Vocation, Stewardship & Family",
    shortLabel: "Purpose & Work",
    roleTag: "Vocation",
    coreQuestion:
      "How does faith govern my calling, work, money, leadership, and marriage?",
    desc: "Kingdom worldview, calling, work & time stewardship, Christian leadership, finances, and marriage/family.",
  },
  church_mission_biography: {
    order: 7,
    label: "The Church, Mission, History & Biography",
    shortLabel: "Church & History",
    roleTag: "Community & Witness",
    coreQuestion:
      "How do I belong to Christ's body, share the gospel, and learn from 2,000 years of saints?",
    desc: "Local church community, ministry gifts, evangelism, justice, church history, and Christian biography.",
  },
} as const;
export type SpiritualPillar = keyof typeof SPIRITUAL_PILLARS;
export const SPIRITUAL_PILLAR_KEYS = Object.keys(
  SPIRITUAL_PILLARS,
) as SpiritualPillar[];

export const SPIRITUAL_SUBCATEGORIES = {
  // Pillar 1
  god_character_majesty: {
    pillar: "knowing_god_scripture" as SpiritualPillar,
    code: "1A",
    label: "Character, Majesty & Triune Nature of God",
    shortLabel: "Character of God",
  },
  apologetics_foundations: {
    pillar: "knowing_god_scripture" as SpiritualPillar,
    code: "1B",
    label: "Apologetics & Mere Christian Foundations",
    shortLabel: "Apologetics",
  },
  redemption_grace_identity: {
    pillar: "knowing_god_scripture" as SpiritualPillar,
    code: "1C",
    label: "Redemption, Grace & Union in Christ",
    shortLabel: "Redemption & Identity",
  },
  scripture_interpretation: {
    pillar: "knowing_god_scripture" as SpiritualPillar,
    code: "1D",
    label: "Bible Study & Scripture Storyline",
    shortLabel: "Bible Study",
  },
  // Pillar 2
  abiding_presence: {
    pillar: "intimacy_prayer_disciplines" as SpiritualPillar,
    code: "2A",
    label: "Abiding, Presence & Walking With God",
    shortLabel: "Abiding & Presence",
  },
  spiritual_disciplines: {
    pillar: "intimacy_prayer_disciplines" as SpiritualPillar,
    code: "2B",
    label: "Spiritual Disciplines & Rule of Life",
    shortLabel: "Disciplines",
  },
  prayer_worship: {
    pillar: "intimacy_prayer_disciplines" as SpiritualPillar,
    code: "2C",
    label: "Prayer, Intercession & Worship",
    shortLabel: "Prayer & Worship",
  },
  // Pillar 3
  sin_idols_purity: {
    pillar: "sanctification_holiness" as SpiritualPillar,
    code: "3A",
    label: "Killing Sin, Uprooting Idols & Purity",
    shortLabel: "Sin, Idols & Purity",
  },
  crucified_self_maturity: {
    pillar: "sanctification_holiness" as SpiritualPillar,
    code: "3B",
    label: "The Crucified Self & Spiritual Maturity",
    shortLabel: "Crucified Self",
  },
  agape_character_wholeness: {
    pillar: "sanctification_holiness" as SpiritualPillar,
    code: "3C",
    label: "Agape Love, Character & Emotional Health",
    shortLabel: "Love & Wholeness",
  },
  // Pillar 4
  holy_spirit_leading: {
    pillar: "holy_spirit_faith_power" as SpiritualPillar,
    code: "4A",
    label: "Person, Fullness & Leading of the Holy Spirit",
    shortLabel: "Spirit's Leading",
  },
  spiritual_gifts_supernatural: {
    pillar: "holy_spirit_faith_power" as SpiritualPillar,
    code: "4B",
    label: "Spiritual Gifts, Prophecy & the Supernatural",
    shortLabel: "Gifts & Supernatural",
  },
  faith_healing: {
    pillar: "holy_spirit_faith_power" as SpiritualPillar,
    code: "4C",
    label: "Faith, Spoken Word & Divine Healing",
    shortLabel: "Faith & Healing",
  },
  // Pillar 5
  spiritual_authority_warfare: {
    pillar: "warfare_suffering_trials" as SpiritualPillar,
    code: "5A",
    label: "Spiritual Authority, Deliverance & Discernment",
    shortLabel: "Authority & Warfare",
  },
  suffering_grief_endurance: {
    pillar: "warfare_suffering_trials" as SpiritualPillar,
    code: "5B",
    label: "Crisis, Suffering, Lament & Endurance",
    shortLabel: "Suffering & Endurance",
  },
  // Pillar 6
  kingdom_purpose_vocation: {
    pillar: "kingdom_purpose_stewardship" as SpiritualPillar,
    code: "6A",
    label: "Kingdom Worldview, Purpose, Vocation & Wisdom",
    shortLabel: "Kingdom & Purpose",
  },
  christian_leadership: {
    pillar: "kingdom_purpose_stewardship" as SpiritualPillar,
    code: "6B",
    label: "Christian Leadership & Mentoring",
    shortLabel: "Leadership",
  },
  financial_stewardship: {
    pillar: "kingdom_purpose_stewardship" as SpiritualPillar,
    code: "6C",
    label: "Financial Stewardship, Generosity & Provision",
    shortLabel: "Finances",
  },
  marriage_family: {
    pillar: "kingdom_purpose_stewardship" as SpiritualPillar,
    code: "6D",
    label: "Singleness, Marriage, Parenting & Family",
    shortLabel: "Marriage & Family",
  },
  // Pillar 7
  church_community: {
    pillar: "church_mission_biography" as SpiritualPillar,
    code: "7A",
    label: "The Church, Community & Ministry Gifts",
    shortLabel: "Local Church",
  },
  evangelism_mission: {
    pillar: "church_mission_biography" as SpiritualPillar,
    code: "7B",
    label: "Evangelism, Global Witness & Justice",
    shortLabel: "Mission & Witness",
  },
  church_history_biography: {
    pillar: "church_mission_biography" as SpiritualPillar,
    code: "7C",
    label: "Church History, Biography & Persecuted Witness",
    shortLabel: "History & Biography",
  },
} as const;
export type SpiritualSubcategory = keyof typeof SPIRITUAL_SUBCATEGORIES;
export const SPIRITUAL_SUBCATEGORY_KEYS = Object.keys(
  SPIRITUAL_SUBCATEGORIES,
) as SpiritualSubcategory[];

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------
// All take `string` instead of the strict union types because the value
// usually comes from Firestore — old documents may have legacy keys no
// longer in the type union. Falling back to the raw key keeps the UI
// rendering instead of crashing the entire page.

export function domainLabel(key: string): string {
  return LIFE_DOMAINS[key as LifeDomain] ?? key;
}
export function stageLabel(key: string): string {
  return LIFE_STAGES[key as LifeStage] ?? key;
}
export function roomLabel(key: string): string {
  return ROOMS[key as Room]?.label ?? key;
}
export function levelLabel(key: string): string {
  return READER_LEVELS[key as ReaderLevel] ?? key;
}
export function modeLabel(key: string): string {
  return READING_MODES[key as ReadingMode] ?? key;
}
export function contextLabel(key: string): string {
  return CULTURAL_CONTEXTS[key as CulturalContext] ?? key;
}
export function spiritualPillarLabel(key: string): string {
  return SPIRITUAL_PILLARS[key as SpiritualPillar]?.label ?? key;
}
export function spiritualPillarShortLabel(key: string): string {
  return SPIRITUAL_PILLARS[key as SpiritualPillar]?.shortLabel ?? key;
}
export function spiritualSubcategoryLabel(key: string): string {
  return SPIRITUAL_SUBCATEGORIES[key as SpiritualSubcategory]?.label ?? key;
}
export function spiritualSubcategoryShortLabel(key: string): string {
  return (
    SPIRITUAL_SUBCATEGORIES[key as SpiritualSubcategory]?.shortLabel ?? key
  );
}
export function subcategoriesForPillar(
  pillar: SpiritualPillar,
): SpiritualSubcategory[] {
  return SPIRITUAL_SUBCATEGORY_KEYS.filter(
    (k) => SPIRITUAL_SUBCATEGORIES[k].pillar === pillar,
  );
}
