/**
 * Cleanly extracts readable Markdown from an AI reply even if a model
 * accidentally wrapped or truncated a JSON envelope like:
 *   ```json
 *   { "reply": "## Heading\n\nBody text...", ...
 */
function unescapeJsonFragment(fragment: string): string {
  let out = "";
  let i = 0;
  while (i < fragment.length) {
    const ch = fragment[i];
    if (ch === "\\" && i + 1 < fragment.length) {
      const next = fragment[i + 1];
      if (next === "n") {
        out += "\n";
        i += 2;
        continue;
      }
      if (next === "r") {
        i += 2;
        continue;
      }
      if (next === "t") {
        out += "\t";
        i += 2;
        continue;
      }
      if (next === '"' || next === "\\" || next === "/") {
        out += next;
        i += 2;
        continue;
      }
      if (next === "u" && i + 5 < fragment.length) {
        const hex = fragment.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
          continue;
        }
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Extracts the string value of `"reply": "..."` from either valid or truncated JSON.
 */
export function extractReplyFromJsonText(raw: string): string | null {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // Fast path: full valid JSON object
  if (unfenced.startsWith("{")) {
    try {
      const parsed = JSON.parse(unfenced) as { reply?: unknown };
      if (typeof parsed.reply === "string" && parsed.reply.trim()) {
        return parsed.reply.trim();
      }
    } catch {
      // Fall through to truncated-JSON string scanner
    }
  }

  // Locate `"reply"\s*:\s*"` and scan forward honoring JSON escapes
  const match = /"reply"\s*:\s*"/.exec(unfenced);
  if (!match) return null;

  let i = match.index + match[0].length;
  let buf = "";
  while (i < unfenced.length) {
    const ch = unfenced[i];
    if (ch === "\\") {
      if (i + 1 < unfenced.length) {
        buf += ch + unfenced[i + 1];
        i += 2;
        continue;
      }
      break;
    }
    if (ch === '"') {
      // Closing quote of `"reply"` string
      break;
    }
    buf += ch;
    i += 1;
  }

  const decoded = unescapeJsonFragment(buf).trim();
  return decoded || null;
}

/**
 * Guarantees a display-ready Markdown string — never raw ```json { "reply": ... }!
 */
export function cleanAiMarkdown(raw: string): string {
  const t = (raw || "").trim();
  if (!t) return "";
  if (
    /^```json\b/i.test(t) ||
    (/^\s*\{/.test(t) && /"reply"\s*:/.test(t))
  ) {
    const extracted = extractReplyFromJsonText(t);
    if (extracted) return extracted;
  }
  return t;
}
