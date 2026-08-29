/**
 * Turning a picked folder tree into an import plan.
 *
 * A browser folder picker hands back a flat File[] where the only trace of
 * structure is `webkitRelativePath` ("Books/Finance & Wealth/Rich Dad.pdf").
 * Everything here works off that string: which files to take, what to call
 * them, and which shelf the owner had already filed them under.
 */

/** Extensions the bulk pipeline can actually ingest. */
const SUPPORTED = /\.(pdf|epub)$/i;

export type BookKind = "pdf" | "epub";

export interface PlannedItem {
  file: File;
  /** "Books/Finance & Wealth/Rich Dad.pdf" */
  relPath: string;
  title: string;
  author?: string;
  /** "Finance & Wealth" — passed to the classifier as a strong hint. */
  folderHint: string;
  kind: BookKind;
}

export interface SkippedItem {
  relPath: string;
  reason: string;
}

export interface FolderPlan {
  items: PlannedItem[];
  skipped: SkippedItem[];
}

/**
 * Strip the noise scrapers leave on filenames before we try to read a title
 * out of them. "_OceanofPDF.com_The_crucified_life_-_A_W_Tozer.pdf" is a real
 * example from the shelf this was written for.
 */
function cleanStem(filename: string): string {
  return filename
    .replace(SUPPORTED, "")
    .replace(/^_?OceanofPDF\.com_?/i, "")
    .replace(/^\(?z-?lib(rary)?\.org\)?[_\s-]*/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Title-case a word, leaving alone the ones that carry their own casing.
 *
 * Naive title-casing mangles a real shelf: "$100M" becomes "$100m", "GEG 12X"
 * becomes "Geg 12x", "MFM" becomes "Mfm". Anything containing a digit is left
 * as-is, as are short all-caps runs (up to 3 letters — enough for GEG, MFM,
 * "A.W."), while longer all-caps like "LOST CHAPTERS" is still normalised.
 */
function titleCaseWord(w: string): string {
  if (/\d/.test(w)) return w;

  const letters = w.replace(/[^A-Za-z]/g, "");
  if (letters.length > 0 && letters.length <= 3 && letters === letters.toUpperCase()) {
    return w;
  }
  if (/[a-z]/.test(w) && /[A-Z]/.test(w)) return w; // iPhone, PhD

  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

const MINOR = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "nor",
  "of", "on", "or", "the", "to", "with", "vs",
]);

function titleCase(s: string): string {
  const words = s.split(/\s+/).filter(Boolean);
  return words
    .map((w, i) => {
      const isEdge = i === 0 || i === words.length - 1;
      // A minor word starting a new clause is capitalised: without this,
      // "100M Offers - The Lost Chapter" comes out as "- the Lost Chapter".
      const startsClause = i > 0 && /[-–—:;.!?]$/.test(words[i - 1]);
      return !isEdge && !startsClause && MINOR.has(w.toLowerCase())
        ? w.toLowerCase()
        : titleCaseWord(w);
    })
    .join(" ");
}

/**
 * Split "Deep Work - Cal Newport" into title and author.
 *
 * The convention on this shelf is "Title - Author", but plenty of files are
 * just a title, and some titles contain their own dash ("Man's Search for
 * Meaning - Viktor Frankl" vs "No Deposit No Return"). Only the LAST " - "
 * segment is treated as an author, and only when it looks like a person's
 * name — a few words, no digits — otherwise it stays part of the title.
 */
export function parseFilename(filename: string): {
  title: string;
  author?: string;
} {
  const stem = cleanStem(filename);
  const idx = stem.lastIndexOf(" - ");
  if (idx === -1) return { title: titleCase(stem) };

  const left = stem.slice(0, idx).trim();
  const right = stem.slice(idx + 3).trim();
  const wordCount = right.split(/\s+/).length;

  const looksLikeName =
    right.length > 0 &&
    wordCount <= 4 &&
    !/\d/.test(right) &&
    left.length >= 3;

  return looksLikeName
    ? { title: titleCase(left), author: titleCase(right) }
    : { title: titleCase(stem) };
}

/**
 * The shelf name, as the owner filed it: every path segment between the
 * picked root and the file itself. Nested folders are joined so
 * "Finance & Wealth/Communication" reads as one hint.
 */
export function folderHintFrom(relPath: string): string {
  const parts = relPath.split("/").filter(Boolean);
  parts.pop(); // the filename
  parts.shift(); // the picked root folder ("Books"), which says nothing
  return parts.join(" › ");
}

/**
 * Folders whose contents shouldn't be imported. Leading-underscore and
 * leading-dot names are the usual convention for "not real content" —
 * on this shelf that's `_Duplicates`, which holds deliberate copies.
 */
function skipReasonForPath(relPath: string): string | null {
  const parts = relPath.split("/").filter(Boolean);
  const dirs = parts.slice(1, -1);

  for (const d of dirs) {
    if (d.startsWith("_")) return `In "${d}" — set aside as not-for-import`;
    if (d.startsWith(".")) return `In hidden folder "${d}"`;
  }
  if (parts[parts.length - 1]?.startsWith(".")) return "Hidden file";
  return null;
}

/** Loose key for spotting the same book twice. */
export function titleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/["'’“”]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Build the import plan for a picked folder.
 *
 * Everything excluded is reported rather than silently dropped — with 280
 * files, a quiet skip is indistinguishable from a bug.
 */
export function planFolderImport(
  files: File[] | FileList,
  existingTitles: string[] = [],
): FolderPlan {
  const items: PlannedItem[] = [];
  const skipped: SkippedItem[] = [];

  // Kept apart so the two cases can be reported differently — "already
  // shelved" and "you have two copies of this in the folder" call for
  // different actions from whoever reads the skip list.
  const inLibrary = new Set(existingTitles.map(titleKey));
  const seenInBatch = new Map<string, string>();

  // PDFs first, so that when the same book is present as both a PDF and an
  // EPUB the PDF is the copy that survives dedupe. Only a PDF can be
  // text-mined for classification or rendered for a cover.
  const ordered = Array.from(files).sort((a, b) => {
    const aPdf = /\.pdf$/i.test(a.name) ? 0 : 1;
    const bPdf = /\.pdf$/i.test(b.name) ? 0 : 1;
    return aPdf - bPdf;
  });

  for (const file of ordered) {
    // Flat multi-select has no relative path; fall back to the bare name.
    const relPath = file.webkitRelativePath || file.name;

    if (!SUPPORTED.test(file.name)) {
      // Cover art, .txt notes and OS junk live alongside books; only mention
      // files a person might have expected to import.
      if (!/\.(jpg|jpeg|png|gif|webp|db|ini|ds_store|txt|md)$/i.test(file.name)) {
        skipped.push({ relPath, reason: "Not a PDF or EPUB" });
      }
      continue;
    }

    const pathSkip = skipReasonForPath(relPath);
    if (pathSkip) {
      skipped.push({ relPath, reason: pathSkip });
      continue;
    }

    const { title, author } = parseFilename(file.name);
    if (!title) {
      skipped.push({ relPath, reason: "Couldn't read a title from the filename" });
      continue;
    }

    const key = titleKey(title);
    if (inLibrary.has(key)) {
      skipped.push({ relPath, reason: `Already in the library: "${title}"` });
      continue;
    }
    const twin = seenInBatch.get(key);
    if (twin) {
      skipped.push({
        relPath,
        reason: `Same book as "${twin}" earlier in this folder`,
      });
      continue;
    }
    seenInBatch.set(key, title);

    items.push({
      file,
      relPath,
      title,
      author,
      folderHint: folderHintFrom(relPath),
      kind: /\.epub$/i.test(file.name) ? "epub" : "pdf",
    });
  }

  // Import in shelf order so a run reads like walking the shelves, and so
  // stopping early leaves whole categories finished rather than a scatter.
  items.sort(
    (a, b) =>
      a.folderHint.localeCompare(b.folderHint) ||
      a.title.localeCompare(b.title),
  );

  return { items, skipped };
}
