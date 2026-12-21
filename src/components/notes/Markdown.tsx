import type { ReactNode } from "react";

/**
 * Clean, dependency-free ChatGPT / Claude-grade Markdown renderer.
 * Builds React nodes directly (zero dangerouslySetInnerHTML, zero XSS surface).
 *
 * Supports:
 * - # / ## / ### / #### headings
 * - paragraphs & soft line breaks
 * - unordered (-, *, •) & ordered (1.) lists
 * - > blockquotes
 * - ``` fenced code blocks
 * - --- horizontal dividers
 * - Markdown tables (| Col | Col |)
 * - inline **bold**, *italic*, `code`, and [links](https://...)
 */

function isSafeUrl(url: string): boolean {
  return /^(https?:\/\/|\/)/i.test(url.trim());
}

function renderInline(text: string, keyPrefix: string, invert = false): ReactNode[] {
  const inlinePatterns: Array<{
    re: RegExp;
    wrap: (m: RegExpExecArray, key: string) => ReactNode;
  }> = [
    {
      re: /\[([^\]]+)\]\(([^)]+)\)/,
      wrap: (m, key) =>
        isSafeUrl(m[2]) ? (
          <a
            key={key}
            href={m[2]}
            target={m[2].startsWith("http") ? "_blank" : undefined}
            rel={m[2].startsWith("http") ? "noopener noreferrer" : undefined}
            className={
              invert
                ? "underline underline-offset-2 opacity-95 hover:opacity-100"
                : "font-medium text-oxblood-700 underline decoration-oxblood-600/40 underline-offset-2 hover:decoration-oxblood-600"
            }
          >
            {renderInline(m[1], key, invert)}
          </a>
        ) : (
          <span key={key}>{m[1]}</span>
        ),
    },
    {
      re: /\*\*(.+?)\*\*/,
      wrap: (m, key) => (
        <strong
          key={key}
          className={invert ? "font-semibold text-white" : "font-semibold text-ink-900"}
        >
          {renderInline(m[1], key, invert)}
        </strong>
      ),
    },
    {
      re: /`([^`]+)`/,
      wrap: (m, key) => (
        <code
          key={key}
          className={
            invert
              ? "rounded-md bg-white/15 px-1.5 py-0.5 font-mono text-[0.85em]"
              : "rounded-md bg-parchment-200/75 px-1.5 py-0.5 font-mono text-[0.84em] text-ink-900"
          }
        >
          {m[1]}
        </code>
      ),
    },
    {
      re: /\*([^*\n]+)\*/,
      wrap: (m, key) => <em key={key}>{renderInline(m[1], key, invert)}</em>,
    },
  ];

  const nodes: ReactNode[] = [];
  let rest = text;
  let k = 0;

  while (rest.length > 0) {
    let best: {
      idx: number;
      len: number;
      match: RegExpExecArray;
      wrap: (m: RegExpExecArray, key: string) => ReactNode;
    } | null = null;

    for (const p of inlinePatterns) {
      const m = p.re.exec(rest);
      if (m && (best === null || m.index < best.idx)) {
        best = { idx: m.index, len: m[0].length, match: m, wrap: p.wrap };
      }
    }
    if (!best) {
      nodes.push(rest);
      break;
    }
    if (best.idx > 0) nodes.push(rest.slice(0, best.idx));
    nodes.push(best.wrap(best.match, `${keyPrefix}-i${k}`));
    rest = rest.slice(best.idx + best.len);
    k++;
  }
  return nodes;
}

const BLOCK_START = /^(#{1,4}\s|>\s?|[-*•]\s+|\d+\.\s+|```|---+\s*$|\*\*\*+\s*$|\|.+\|)/;

function headingClass(level: number, variant: "note" | "chat", invert: boolean): string {
  const tone = invert ? "text-white" : "text-ink-900";
  if (variant === "chat") {
    if (level === 1) return `mt-5 mb-2 font-sans text-lg font-bold tracking-tight first:mt-0 ${tone}`;
    if (level === 2) return `mt-5 mb-1.5 font-sans text-[1.02rem] font-bold tracking-tight first:mt-0 ${tone}`;
    if (level === 3) return `mt-4 mb-1 font-sans text-[0.94rem] font-semibold first:mt-0 ${tone}`;
    return `mt-3 mb-1 font-sans text-xs font-semibold uppercase tracking-[0.08em] ${invert ? "text-white/80" : "text-ink-600"}`;
  }
  if (level === 1) return `mt-1.5 font-display text-base font-semibold ${tone}`;
  if (level === 2) return `mt-1.5 font-display text-[0.95rem] font-semibold ${tone}`;
  return `mt-1.5 font-mono text-[0.7rem] uppercase tracking-[0.12em] ${invert ? "text-white/80" : "text-ink-600"}`;
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function parseBlocks(
  src: string,
  variant: "note" | "chat",
  invert: boolean,
): ReactNode[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Fenced code block ```
    if (/^```/.test(line.trim())) {
      const lang = line.trim().slice(3).trim();
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(
        <div
          key={`b${key++}`}
          className="my-3 overflow-x-auto rounded-xl border ml-hairline bg-parchment-100/90 text-xs"
        >
          {lang && (
            <div className="border-b ml-hairline px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-500">
              {lang}
            </div>
          )}
          <pre className="p-3 font-mono text-[12px] leading-relaxed text-ink-900">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>,
      );
      continue;
    }

    // Horizontal rule
    if (/^(---+|___+|\*\*\*+)\s*$/.test(line.trim())) {
      out.push(
        <hr
          key={`b${key++}`}
          className={
            variant === "chat"
              ? "my-4 border-0 border-t border-ink-500/15"
              : "my-2 border-0 border-t border-ink-500/15"
          }
        />,
      );
      i++;
      continue;
    }

    // Markdown table
    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\|?\s*[-:]+/.test(lines[i + 1].trim())
    ) {
      const headers = parseTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      out.push(
        <div
          key={`b${key++}`}
          className="my-3 overflow-x-auto rounded-xl border ml-hairline"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b ml-hairline bg-parchment-100/70">
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-semibold text-ink-900">
                    {renderInline(h, `th-${key}-${hi}`, invert)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-500/10">
              {rows.map((r, ri) => (
                <tr key={ri} className="hover:bg-parchment-50/50">
                  {r.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 text-ink-700">
                      {renderInline(cell, `td-${key}-${ri}-${ci}`, invert)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Headings
    const h = /^(#{1,4})\s+(.*)$/.exec(line.trim());
    if (h) {
      out.push(
        <p key={`b${key++}`} className={headingClass(h[1].length, variant, invert)}>
          {renderInline(h[2], `b${key}`, invert)}
        </p>,
      );
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line.trim())) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        buf.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      out.push(
        <blockquote
          key={`b${key++}`}
          className={
            "my-2.5 border-l-2 pl-3.5 italic " +
            (invert
              ? "border-white/50 text-white/90"
              : "border-oxblood-600/45 text-ink-700")
          }
        >
          {renderInline(buf.join(" "), `b${key}`, invert)}
        </blockquote>,
      );
      continue;
    }

    // Bullet list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ""));
        i++;
      }
      out.push(
        <ul
          key={`b${key++}`}
          className={
            variant === "chat"
              ? "my-2.5 list-disc space-y-1.5 pl-5 marker:text-ink-400"
              : "my-1.5 list-disc space-y-0.5 pl-5"
          }
        >
          {items.map((it, ii) => (
            <li key={ii} className="leading-relaxed">
              {renderInline(it, `b${key}-${ii}`, invert)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      out.push(
        <ol
          key={`b${key++}`}
          className={
            variant === "chat"
              ? "my-2.5 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-ink-500"
              : "my-1.5 list-decimal space-y-0.5 pl-5"
          }
        >
          {items.map((it, ii) => (
            <li key={ii} className="leading-relaxed">
              {renderInline(it, `b${key}-${ii}`, invert)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !BLOCK_START.test(lines[i].trim())
    ) {
      buf.push(lines[i]);
      i++;
    }
    out.push(
      <p
        key={`b${key++}`}
        className={
          variant === "chat"
            ? "my-2.5 leading-[1.72] first:mt-0 last:mb-0"
            : "my-1 leading-relaxed first:mt-0"
        }
      >
        {buf.flatMap((b, bi) =>
          bi === 0
            ? renderInline(b, `b${key}-${bi}`, invert)
            : [<br key={`br${bi}`} />, ...renderInline(b, `b${key}-${bi}`, invert)],
        )}
      </p>,
    );
  }

  return out;
}

export function Markdown({
  text,
  className,
  variant = "note",
  invert = false,
}: {
  text: string;
  className?: string;
  variant?: "note" | "chat";
  invert?: boolean;
}) {
  return (
    <div
      className={
        (variant === "chat"
          ? "text-[0.9375rem] text-ink-800 "
          : "") + (className ?? "")
      }
    >
      {parseBlocks(text, variant, invert)}
    </div>
  );
}
