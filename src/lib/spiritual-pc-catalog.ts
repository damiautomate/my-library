// ============================================================
// VERIFIED PC SPIRITUAL & CROSSOVER BOOK MANIFEST (203 FILES)
// Derived from spiritual_reading_framework.md & Desktop\Books.
// ============================================================

import type { Room, SpiritualPillar, SpiritualSubcategory } from "./taxonomy";

export const PC_BOOKS_ROOT =
  "C:\\Users\\HP ELITEBOOK 840\\OneDrive\\Desktop\\Books";

export interface PcSpiritualBook {
  id: string;
  title: string;
  authors: string[];
  /** Relative path under PC_BOOKS_ROOT (forward slashes). */
  pcRelPath: string;
  /** Human-readable folder breadcrumb, e.g. "Spiritual & Christian Living › Kenneth Hagin". */
  folderLabel: string;
  pillar: SpiritualPillar;
  subcategory: SpiritualSubcategory;
  isCornerstone: boolean;
  isCrossover: boolean;
  suggestedRoom: Room;
}

export function fullWindowsPcPath(pcRelPath: string): string {
  return PC_BOOKS_ROOT + "\\" + pcRelPath.replace(/\//g, "\\");
}

export const PC_SPIRITUAL_CATALOG: PcSpiritualBook[] = [
  {
    "id": "pc-sp-1",
    "title": "Knowing God",
    "authors": [
      "J. I. Packer"
    ],
    "pcRelPath": "Spiritual & Christian Living/Knowing God - J. I. Packer.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "god_character_majesty",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-2",
    "title": "The Knowledge of the Holy",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Knowledge of the Holy - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "knowing_god_scripture",
    "subcategory": "god_character_majesty",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-3",
    "title": "The Attributes of God",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Attributes of God - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "knowing_god_scripture",
    "subcategory": "god_character_majesty",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-4",
    "title": "The Wisdom of God",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Wisdom of God - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "knowing_god_scripture",
    "subcategory": "god_character_majesty",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-5",
    "title": "And He Dwelt Among Us",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/And He Dwelt Among Us - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "knowing_god_scripture",
    "subcategory": "god_character_majesty",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-6",
    "title": "Who Put Jesus on the Cross",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Who Put Jesus on the Cross - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "knowing_god_scripture",
    "subcategory": "god_character_majesty",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-7",
    "title": "Your God Is Too Small",
    "authors": [
      "J. B. Phillips"
    ],
    "pcRelPath": "Spiritual & Christian Living/_OceanofPDF.com_Your_God_Is_Too_Small_-_JB_Phillips.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "god_character_majesty",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-8",
    "title": "Mere Christianity",
    "authors": [
      "C. S. Lewis"
    ],
    "pcRelPath": "Spiritual & Christian Living/Mere Christianity - C. S. Lewis.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "apologetics_foundations",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-9",
    "title": "The Normal Christian Life",
    "authors": [
      "Watchman Nee"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Normal Christian Life - Watchman Nee.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-10",
    "title": "Sit Walk Stand",
    "authors": [
      "Watchman Nee"
    ],
    "pcRelPath": "Spiritual & Christian Living/Sit Walk Stand - Watchman Nee.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-11",
    "title": "Future Grace",
    "authors": [
      "John Piper"
    ],
    "pcRelPath": "Spiritual & Christian Living/Future Grace - John Piper.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-12",
    "title": "Covenant of Blood",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Covenant of Blood.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-13",
    "title": "Receive as a Child",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Receive as a Child.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-14",
    "title": "The Image of God in You",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Image of God in You.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-15",
    "title": "What Happened From the Cross to the Throne",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/What Happened From the Cross to the Throne - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-16",
    "title": "The Bible in the Light of Redemption",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/The Bible in the Light of Redemption - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-17",
    "title": "Identification",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/Identification - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-18",
    "title": "New Creation Realities",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/New Creation Realities - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-19",
    "title": "Two Kinds of Life",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/Two Kinds of Life - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-20",
    "title": "The Hidden Man",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/The Hidden Man - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-21",
    "title": "In Him",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/In Him - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-22",
    "title": "Zoe - The God Kind of Life",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Zoe - The God Kind of Life - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-23",
    "title": "Man on Three Dimensions",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Man on Three Dimensions - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-24",
    "title": "Redeemed from Poverty, Sickness and Death",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Redeemed from Poverty, Sickness and Death - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-25",
    "title": "Welcome to God's Family",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Welcome to God's Family - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-26",
    "title": "God's Life in You",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/God's Life in You - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "knowing_god_scripture",
    "subcategory": "redemption_grace_identity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-27",
    "title": "With",
    "authors": [
      "Skye Jethani"
    ],
    "pcRelPath": "Spiritual & Christian Living/With - Skye Jethani.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-28",
    "title": "The Practice of the Presence of God",
    "authors": [
      "Brother Lawrence"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Practice of the Presence of God - Brother Lawrence.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-29",
    "title": "Experiencing God",
    "authors": [
      "Henry T. Blackaby"
    ],
    "pcRelPath": "Spiritual & Christian Living/Experiencing God - Henry T. Blackaby.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-30",
    "title": "The Pursuit of God",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Pursuit of God - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-31",
    "title": "Delighting in God",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Delighting in God - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-32",
    "title": "The Fire of God's Presence",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Fire of God's Presence - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-33",
    "title": "Keys to the Deeper Life",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Keys to the Deeper Life - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-34",
    "title": "Of God and Men",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Of God and Men - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-35",
    "title": "Mornings with Tozer",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Mornings with Tozer - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-36",
    "title": "Pressing In",
    "authors": [
      "It's Worth It All"
    ],
    "pcRelPath": "Spiritual & Christian Living/Pressing In - It's Worth It All.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-37",
    "title": "No Deposit No Return",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/No Deposit No Return.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-38",
    "title": "Faith Food Devotions",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Faith Food Devotions - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "abiding_presence",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-39",
    "title": "Practicing the Way",
    "authors": [
      "John Mark Comer"
    ],
    "pcRelPath": "Spiritual & Christian Living/Practicing the Way - John Mark Comer.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "spiritual_disciplines",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-40",
    "title": "Spiritual Disciplines for the Christian Life",
    "authors": [
      "Donald S. Whitney"
    ],
    "pcRelPath": "Spiritual & Christian Living/Spiritual Disciplines for the Christian Life - Donald S. Whitney.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "spiritual_disciplines",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-41",
    "title": "Going Higher With God in Prayer",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Going Higher With God in Prayer - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-42",
    "title": "Authentic Worship",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Authentic Worship - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-43",
    "title": "The Purpose of Man",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Purpose of Man - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-44",
    "title": "The Christian Book of Mystical Verse",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Christian Book of Mystical Verse - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-45",
    "title": "Understanding the Purpose and Power of Prayer",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Understanding the Purpose and Power of Prayer - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-46",
    "title": "The Purpose and Power of Praise and Worship",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Purpose and Power of Praise and Worship - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-47",
    "title": "The Art of Prayer",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/The Art of Prayer - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-48",
    "title": "The Art of Intercession",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/The Art of Intercession - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "intimacy_prayer_disciplines",
    "subcategory": "prayer_worship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-49",
    "title": "Counterfeit Gods",
    "authors": [
      "Timothy Keller"
    ],
    "pcRelPath": "Spiritual & Christian Living/Counterfeit Gods - Timothy Keller.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-50",
    "title": "The Mortification of Sin",
    "authors": [
      "John Owen"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Mortification of Sin - John Owen.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-51",
    "title": "Finally Free",
    "authors": [
      "Heath Lambert"
    ],
    "pcRelPath": "Spiritual & Christian Living/Finally Free - Heath Lambert.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-52",
    "title": "100 Reasons Why Sex Must Wait Until Marriage",
    "authors": [
      "D. K. Olukoya"
    ],
    "pcRelPath": "Spiritual & Christian Living/100 Reasons Why Sex Must Wait Until Marriage - D. K. Olukoya.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-53",
    "title": "Dynamics of Holiness",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Dynamics of Holiness - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-54",
    "title": "Walking in the Newness of Life",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Walking in the Newness of Life - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-55",
    "title": "How to Discipline Your Flesh",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Copeland/How to Discipline Your Flesh - Kenneth Copeland.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Copeland",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-56",
    "title": "The Power to Be Forever Free",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Power to Be Forever Free.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-57",
    "title": "The Power to Live a New Life",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Power to Live a New Life.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-58",
    "title": "Pleasing the Father",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Pleasing the Father.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "sin_idols_purity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-59",
    "title": "The Crucified Life",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Crucified Life - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-60",
    "title": "The Dangers of a Shallow Faith",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Dangers of a Shallow Faith - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-61",
    "title": "The Pursuit of Christian Maturity",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/The Pursuit of Christian Maturity - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-62",
    "title": "Total Commitment to Christ",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Total Commitment to Christ - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-63",
    "title": "That Incredible Christian",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/That Incredible Christian - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-64",
    "title": "The Secrets of Spiritual Growth",
    "authors": [
      "D. K. Olukoya"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Secrets of Spiritual Growth - D. K. Olukoya.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-65",
    "title": "Growing Up Spiritually",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Growing Up Spiritually - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-66",
    "title": "The Decision Is Yours",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Decision Is Yours.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "crucified_self_maturity",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-67",
    "title": "The Power of Character in Leadership",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Power of Character in Leadership - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "sanctification_holiness",
    "subcategory": "agape_character_wholeness",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-68",
    "title": "Love, The Way to Victory",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Love, The Way to Victory - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "sanctification_holiness",
    "subcategory": "agape_character_wholeness",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-69",
    "title": "Love Never Fails",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Love Never Fails - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "sanctification_holiness",
    "subcategory": "agape_character_wholeness",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-70",
    "title": "Love Never Fails",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Love Never Fails.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "agape_character_wholeness",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-71",
    "title": "The Plan That Never Fails",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Plan That Never Fails.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "sanctification_holiness",
    "subcategory": "agape_character_wholeness",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-72",
    "title": "Keep in Step with the Spirit",
    "authors": [
      "J. I. Packer"
    ],
    "pcRelPath": "Spiritual & Christian Living/Keep in Step with the Spirit - J. I. Packer.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-73",
    "title": "The Most Important Person on Earth",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Most Important Person on Earth - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-74",
    "title": "The Holy Spirit, My Senior Partner",
    "authors": [
      "Yonggi Cho"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Holy Spirit, My Senior Partner - Yonggi Cho.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-75",
    "title": "How to Obtain Fullness of Power",
    "authors": [
      "R. A. Torrey"
    ],
    "pcRelPath": "Spiritual & Christian Living/How to Obtain Fullness of Power - R. A. Torrey.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-76",
    "title": "More of God",
    "authors": [
      "R. T. Kendall"
    ],
    "pcRelPath": "Spiritual & Christian Living/More of God - R. T. Kendall.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-77",
    "title": "Alive in the Spirit",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Alive in the Spirit - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-78",
    "title": "How to Be Filled with the Holy Spirit",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/How to Be Filled with the Holy Spirit - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-79",
    "title": "Paths to Power",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Paths to Power - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-80",
    "title": "How You Can Be Led by the Spirit of God",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/How You Can Be Led by the Spirit of God - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-81",
    "title": "How You Can Know the Will of God",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/How You Can Know the Will of God - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-82",
    "title": "The Spirit Within and the Spirit Upon",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/The Spirit Within and the Spirit Upon - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-83",
    "title": "The Purpose of Pentecost",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/The Purpose of Pentecost - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-84",
    "title": "Three Keys to the Book of Acts",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/Three Keys to the Book of Acts - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-85",
    "title": "There Is No High Like the Most High",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/There Is No High Like the Most High.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-86",
    "title": "Understanding the Anointing",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Understanding the Anointing - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-87",
    "title": "Anointing for Breakthrough",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Anointing for Breakthrough - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "holy_spirit_leading",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-88",
    "title": "The Holy Spirit and His Gifts",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/The Holy Spirit and His Gifts - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-89",
    "title": "Tongues Beyond the Upper Room",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Tongues Beyond the Upper Room - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-90",
    "title": "The Gift of Prophecy",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/The Gift of Prophecy - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-91",
    "title": "Ministry of a Prophet",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Ministry of a Prophet - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-92",
    "title": "I Believe in Visions",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/I Believe in Visions - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-93",
    "title": "Smith Wigglesworth on Manifestation",
    "authors": [
      "Smith Wigglesworth"
    ],
    "pcRelPath": "Spiritual & Christian Living/Smith Wigglesworth on Manifestation - Smith Wigglesworth.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-94",
    "title": "Commanding the Supernatural",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Commanding the Supernatural - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-95",
    "title": "Releasing the Supernatural",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Releasing the Supernatural - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-96",
    "title": "Put Your Angels to Work",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Put Your Angels to Work - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-97",
    "title": "Pillars of Destiny",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Pillars of Destiny - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "spiritual_gifts_supernatural",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-98",
    "title": "Two Kinds of Faith",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/Two Kinds of Faith - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-99",
    "title": "Power of Your Words",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/Power of Your Words - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-100",
    "title": "Mountain-Moving Faith",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Mountain-Moving Faith - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-101",
    "title": "Exceedingly Growing Faith",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Exceedingly Growing Faith - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-102",
    "title": "What to Do When Faith Seems Weak",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/What to Do When Faith Seems Weak - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-103",
    "title": "Understanding How to Fight the Good Fight of Faith",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Understanding How to Fight the Good Fight of Faith - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-104",
    "title": "You Can Have What You Say",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/You Can Have What You Say - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-105",
    "title": "7 Things You Should Know About Divine Healing",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/7 Things You Should Know About Divine Healing - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-106",
    "title": "Healing Anointing",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Healing Anointing - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-107",
    "title": "Exploits of Faith",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Exploits of Faith - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-108",
    "title": "Unlimited Power of Faith",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Unlimited Power of Faith - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-109",
    "title": "The Force of Freedom",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/The Force of Freedom - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-110",
    "title": "Keys to Divine Health",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Keys to Divine Health - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-111",
    "title": "You Shall Not Be Barren",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/You Shall Not Be Barren - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-112",
    "title": "Healing the Sick",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/Healing the Sick - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-113",
    "title": "Biblical Healing",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/Biblical Healing - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-114",
    "title": "Faith Testimony",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/Faith Testimony - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-115",
    "title": "The Power of Positive Desire",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/The Power of Positive Desire - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-116",
    "title": "Faith and Patience",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Faith and Patience.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-117",
    "title": "Fight On",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Fight On.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-118",
    "title": "God Has Your Miracle",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/God Has Your Miracle.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-119",
    "title": "Love Letters from Heaven",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Love Letters from Heaven.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "holy_spirit_faith_power",
    "subcategory": "faith_healing",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-120",
    "title": "The Believer's Authority",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/The Believer's Authority - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-121",
    "title": "I Talk Back to the Devil",
    "authors": [
      "A.W. Tozer"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/I Talk Back to the Devil - A.W. Tozer.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-122",
    "title": "Winning Invisible Battles",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Winning Invisible Battles - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-123",
    "title": "Satan Get Lost",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Satan Get Lost - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-124",
    "title": "Conquering Controlling Powers",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Conquering Controlling Powers - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-125",
    "title": "101 Weapons of Spiritual Warfare",
    "authors": [
      "D. K. Olukoya"
    ],
    "pcRelPath": "Spiritual & Christian Living/101 Weapons of Spiritual Warfare - D. K. Olukoya.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-126",
    "title": "Prayer Passport to Crush Oppression",
    "authors": [
      "Dr D K Olukoya"
    ],
    "pcRelPath": "Spiritual & Christian Living/Prayer Passport to Crush Oppression - Dr D K Olukoya.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-127",
    "title": "120 Facts About Dreams",
    "authors": [
      "D. K. Olukoya"
    ],
    "pcRelPath": "Spiritual & Christian Living/120 Facts About Dreams - D. K. Olukoya.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-128",
    "title": "Dancers at the Gate of Death",
    "authors": [
      "D. K. Olukoya"
    ],
    "pcRelPath": "Spiritual & Christian Living/Dancers at the Gate of Death - D. K. Olukoya.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-129",
    "title": "MFM 70-day Prayer and Fasting",
    "authors": [],
    "pcRelPath": "Spiritual & Christian Living/MFM 70-day Prayer and Fasting.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-130",
    "title": "MFM @35 Lectures & Power Hour Prayer Points",
    "authors": [],
    "pcRelPath": "Spiritual & Christian Living/MFM @35 Lectures & Power Hour Prayer Points.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-131",
    "title": "The Vision",
    "authors": [
      "David Wilkerson"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Vision - David Wilkerson.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "spiritual_authority_warfare",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-132",
    "title": "Overcoming Crisis (Expanded Ed)",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Overcoming Crisis (Expanded Ed) - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "warfare_suffering_trials",
    "subcategory": "suffering_grief_endurance",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-133",
    "title": "Sorrow Not",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Sorrow Not.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "suffering_grief_endurance",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-134",
    "title": "Shine On",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Shine On.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "warfare_suffering_trials",
    "subcategory": "suffering_grief_endurance",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-135",
    "title": "Don't Waste Your Life",
    "authors": [
      "John Piper"
    ],
    "pcRelPath": "Spiritual & Christian Living/Don't Waste Your Life - John Piper.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-136",
    "title": "Rediscovering the Kingdom",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Rediscovering the Kingdom - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-137",
    "title": "Kingdom Principles",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Kingdom Principles - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-138",
    "title": "Applying the Kingdom",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Applying the Kingdom - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-139",
    "title": "God's Big Idea",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/God's Big Idea - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-140",
    "title": "Understanding Your Place in God's Kingdom",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Understanding Your Place in God's Kingdom - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-141",
    "title": "The Principle of Power and Kingdom Citizenship",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Principle of Power and Kingdom Citizenship - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-142",
    "title": "The Purpose and Power of Authority",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Purpose and Power of Authority - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-143",
    "title": "Burden of Freedom",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Burden of Freedom - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-144",
    "title": "In Pursuit of Purpose",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/In Pursuit of Purpose - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-145",
    "title": "Unleashing Your Purpose",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Unleashing Your Purpose - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-146",
    "title": "Living with Purpose",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Living with Purpose - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-147",
    "title": "The Glory of Living",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Glory of Living - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-148",
    "title": "The Power of Vision",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Power of Vision - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-149",
    "title": "Maximizing Your Potential",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Maximizing Your Potential - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-150",
    "title": "Releasing Your Potential (Expanded Ed)",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Releasing Your Potential (Expanded Ed) - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-151",
    "title": "Understanding Your Potential",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Understanding Your Potential - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-152",
    "title": "The Principles and Benefits of Change",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Principles and Benefits of Change - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-153",
    "title": "Wisdom from Myles Munroe",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Wisdom from Myles Munroe - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-154",
    "title": "Following God's Plan for Your Life",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Following God's Plan for Your Life - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-155",
    "title": "Plans, Purposes and Pursuits",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Plans, Purposes and Pursuits - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-156",
    "title": "Following the Path of the Eagle",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Following the Path of the Eagle - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-157",
    "title": "The Excellency of Wisdom",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/The Excellency of Wisdom - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-158",
    "title": "Towards Mental Exploits",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Towards Mental Exploits - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-159",
    "title": "Success Buttons",
    "authors": [
      "David Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Success Buttons - David Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-160",
    "title": "Success Systems",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Success Systems - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-161",
    "title": "Exploits in Ministry",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Exploits in Ministry - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-162",
    "title": "Signposts on the Road to Success",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/Signposts on the Road to Success - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-163",
    "title": "God's Success",
    "authors": [
      "Gloria Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/God's Success.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-164",
    "title": "Lead Like Christ",
    "authors": [
      "A.W. Tozer & James L. Snyder"
    ],
    "pcRelPath": "Spiritual & Christian Living/A. W. Tozer/Lead Like Christ - A.W. Tozer & James L. Snyder.pdf",
    "folderLabel": "Spiritual & Christian Living › A. W. Tozer",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "christian_leadership",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-165",
    "title": "Becoming a Leader",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Becoming a Leader - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "christian_leadership",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-166",
    "title": "In Charge - Finding the Leader Within You",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/In Charge - Finding the Leader Within You - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "christian_leadership",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-167",
    "title": "Passing It On",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Passing It On - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "christian_leadership",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-168",
    "title": "How God Taught Me About Prosperity",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/How God Taught Me About Prosperity - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-169",
    "title": "Biblical Keys to Financial Prosperity",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Biblical Keys to Financial Prosperity - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-170",
    "title": "Financial Prosperity",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Financial Prosperity - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-171",
    "title": "Breaking Financial Hardship",
    "authors": [
      "David O. Oyedepo"
    ],
    "pcRelPath": "Spiritual & Christian Living/Bishop David Oyedepo/Breaking Financial Hardship - David O. Oyedepo.pdf",
    "folderLabel": "Spiritual & Christian Living › Bishop David Oyedepo",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-172",
    "title": "The Laws of Prosperity",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Copeland/The Laws of Prosperity - Kenneth Copeland.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Copeland",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-173",
    "title": "Managing God's Mutual Funds",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Copeland/Managing God's Mutual Funds - Kenneth Copeland.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Copeland",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-174",
    "title": "Blessed to Be a Blessing",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Copeland/Blessed to Be a Blessing - Kenneth Copeland.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Copeland",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-175",
    "title": "Build Your Financial Foundation",
    "authors": [
      "Kenneth Copeland"
    ],
    "pcRelPath": "Spiritual & Christian Living/Build Your Financial Foundation.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-176",
    "title": "Faith for Finances",
    "authors": [
      "E. W. Kenyon"
    ],
    "pcRelPath": "Spiritual & Christian Living/E. W. Kenyon/Faith for Finances - E. W. Kenyon.pdf",
    "folderLabel": "Spiritual & Christian Living › E. W. Kenyon",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-177",
    "title": "Affirmations and Scriptures (May 2024)",
    "authors": [
      "Kassidi Foy"
    ],
    "pcRelPath": "Spiritual & Christian Living/Affirmations and Scriptures (May 2024).pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "financial_stewardship",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-178",
    "title": "Waiting and Dating",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Waiting and Dating - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-179",
    "title": "Single, Married, Separated, and Life After Divorce",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Single, Married, Separated, and Life After Divorce - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-180",
    "title": "Keys for Marriage",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Keys for Marriage - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-181",
    "title": "The Power and Purpose of Love and Marriage",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Power and Purpose of Love and Marriage - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-182",
    "title": "The Fatherhood Principle",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/The Fatherhood Principle - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-183",
    "title": "Understanding the Purpose and Power of Men",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Understanding the Purpose and Power of Men - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-184",
    "title": "Understanding the Purpose and Power of Women",
    "authors": [
      "Myles Munroe"
    ],
    "pcRelPath": "Spiritual & Christian Living/Myles Munroe/Understanding the Purpose and Power of Women - Myles Munroe.pdf",
    "folderLabel": "Spiritual & Christian Living › Myles Munroe",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-185",
    "title": "Marriage, Divorce and Remarriage",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Marriage, Divorce and Remarriage - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-186",
    "title": "Ministering to Your Family",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/Ministering to Your Family - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-187",
    "title": "The Triumphant Church",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/The Triumphant Church - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "church_mission_biography",
    "subcategory": "church_community",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-188",
    "title": "He Gave Gifts Unto Men",
    "authors": [
      "Kenneth E. Hagin"
    ],
    "pcRelPath": "Spiritual & Christian Living/Kenneth Hagin/He Gave Gifts Unto Men - Kenneth E. Hagin.pdf",
    "folderLabel": "Spiritual & Christian Living › Kenneth Hagin",
    "pillar": "church_mission_biography",
    "subcategory": "church_community",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-189",
    "title": "Evangelism and the Sovereignty of God",
    "authors": [
      "J. I. Packer"
    ],
    "pcRelPath": "Spiritual & Christian Living/Evangelism and the Sovereignty of God - J. I. Packer.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "church_mission_biography",
    "subcategory": "evangelism_mission",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-190",
    "title": "Soul Winning",
    "authors": [
      "T. L. Osborn"
    ],
    "pcRelPath": "Spiritual & Christian Living/T. L. Osborn/Soul Winning - T. L. Osborn.pdf",
    "folderLabel": "Spiritual & Christian Living › T. L. Osborn",
    "pillar": "church_mission_biography",
    "subcategory": "evangelism_mission",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-191",
    "title": "The Hiding Place",
    "authors": [
      "Corrie ten Boom"
    ],
    "pcRelPath": "Spiritual & Christian Living/The Hiding Place - Corrie ten Boom.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "church_mission_biography",
    "subcategory": "church_history_biography",
    "isCornerstone": true,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-192",
    "title": "Evidence Not Seen",
    "authors": [
      "Darlene Deibler Rose"
    ],
    "pcRelPath": "Spiritual & Christian Living/Evidence Not Seen - Darlene Deibler Rose.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "church_mission_biography",
    "subcategory": "church_history_biography",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-193",
    "title": "God's Smuggler",
    "authors": [
      "Brother Andrew"
    ],
    "pcRelPath": "Spiritual & Christian Living/God's Smuggler - Brother Andrew.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "church_mission_biography",
    "subcategory": "church_history_biography",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-194",
    "title": "I Dared to Call Him Father",
    "authors": [
      "Bilquis Sheikh & Richard H. Schneider"
    ],
    "pcRelPath": "Spiritual & Christian Living/I Dared to Call Him Father - Bilquis Sheikh & Richard H. Schneider.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "church_mission_biography",
    "subcategory": "church_history_biography",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-195",
    "title": "Ruth, A Portrait",
    "authors": [
      "Patricia Cornwell"
    ],
    "pcRelPath": "Spiritual & Christian Living/Ruth, A Portrait - Patricia Cornwell.pdf",
    "folderLabel": "Spiritual & Christian Living",
    "pillar": "church_mission_biography",
    "subcategory": "church_history_biography",
    "isCornerstone": false,
    "isCrossover": false,
    "suggestedRoom": "chapel"
  },
  {
    "id": "pc-sp-196",
    "title": "Redeeming Your Time",
    "authors": [
      "Jordan Raynor"
    ],
    "pcRelPath": "Personal Growth & Mindset/Redeeming Your Time - Jordan Raynor.pdf",
    "folderLabel": "Personal Growth & Mindset",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": true,
    "isCrossover": true,
    "suggestedRoom": "foundation_room"
  },
  {
    "id": "pc-sp-197",
    "title": "What's Best Next",
    "authors": [
      "Matt Perman"
    ],
    "pcRelPath": "Personal Growth & Mindset/What's Best Next - Matt Perman.pdf",
    "folderLabel": "Personal Growth & Mindset",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": true,
    "suggestedRoom": "foundation_room"
  },
  {
    "id": "pc-sp-198",
    "title": "Do More Better",
    "authors": [
      "Tim Challies"
    ],
    "pcRelPath": "Personal Growth & Mindset/Do More Better - Tim Challies.pdf",
    "folderLabel": "Personal Growth & Mindset",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": true,
    "suggestedRoom": "foundation_room"
  },
  {
    "id": "pc-sp-199",
    "title": "Crazy Busy",
    "authors": [
      "Kevin DeYoung"
    ],
    "pcRelPath": "Personal Growth & Mindset/Crazy Busy - Kevin DeYoung.pdf",
    "folderLabel": "Personal Growth & Mindset",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": true,
    "suggestedRoom": "foundation_room"
  },
  {
    "id": "pc-sp-200",
    "title": "The Purpose Driven Life",
    "authors": [
      "Rick Warren"
    ],
    "pcRelPath": "Vision, Career & Purpose/The Purpose Driven Life - Rick Warren.pdf",
    "folderLabel": "Vision, Career & Purpose",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": true,
    "isCrossover": true,
    "suggestedRoom": "hall_of_awakening"
  },
  {
    "id": "pc-sp-201",
    "title": "Visioneering",
    "authors": [
      "Andy Stanley"
    ],
    "pcRelPath": "Vision, Career & Purpose/Visioneering - Andy Stanley.pdf",
    "folderLabel": "Vision, Career & Purpose",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": true,
    "suggestedRoom": "observatory"
  },
  {
    "id": "pc-sp-202",
    "title": "The Five Love Languages",
    "authors": [
      "Gary Chapman"
    ],
    "pcRelPath": "Communication & Relationships/The Five Love Languages - Gary Chapman.pdf",
    "folderLabel": "Communication & Relationships",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "marriage_family",
    "isCornerstone": true,
    "isCrossover": true,
    "suggestedRoom": "drawing_room"
  },
  {
    "id": "pc-sp-203",
    "title": "The Eye Is the Lamp of the Body",
    "authors": [],
    "pcRelPath": "Health & Fitness/The Eye Is the Lamp of the Body.pdf",
    "folderLabel": "Health & Fitness",
    "pillar": "kingdom_purpose_stewardship",
    "subcategory": "kingdom_purpose_vocation",
    "isCornerstone": false,
    "isCrossover": true,
    "suggestedRoom": "foundation_room"
  }
];
