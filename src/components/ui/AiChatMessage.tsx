"use client";

import { useState } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { Markdown } from "@/components/notes/Markdown";
import { cleanAiMarkdown } from "@/lib/ai/clean-reply";

/**
 * Clean ChatGPT / Claude / Gemini-style conversational message layout.
 * - User turns: calm right-aligned rounded pill
 * - Assistant turns: full-width unboxed editorial typography with subtle actions below
 */
export function AiChatMessage({
  role,
  content,
  assistantName,
  assistantIcon,
  actions,
}: {
  role: "user" | "assistant";
  content: string;
  assistantName?: string;
  assistantIcon?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  if (role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-3xl bg-parchment-200/85 px-4 py-2.5 text-[0.9375rem] leading-relaxed text-ink-900 shadow-2xs">
          <p className="whitespace-pre-wrap">{content}</p>
        </div>
      </div>
    );
  }

  const displayText = cleanAiMarkdown(content);

  async function handleCopy() {
    try {
      await navigator.clipboard?.writeText(displayText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  return (
    <article className="group flex items-start gap-3.5">
      {assistantIcon && (
        <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border ml-hairline bg-surface text-oxblood-600 shadow-2xs">
          {assistantIcon}
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-2">
        {assistantName && (
          <p className="text-xs font-semibold text-ink-900">{assistantName}</p>
        )}
        <Markdown text={displayText} variant="chat" />
        <div className="flex flex-wrap items-center gap-1.5 pt-1 opacity-80 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-500 transition-colors hover:bg-parchment-100 hover:text-ink-900"
            title="Copy response"
          >
            {copied ? (
              <>
                <Check size={12} className="text-forest-600" />
                Copied
              </>
            ) : (
              <>
                <Copy size={12} />
                Copy
              </>
            )}
          </button>
          {actions}
        </div>
      </div>
    </article>
  );
}

export function AiThinkingRow({
  icon,
  label = "Thinking…",
}: {
  icon?: React.ReactNode;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-3.5 py-1">
      {icon && (
        <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border ml-hairline bg-surface text-oxblood-600 shadow-2xs">
          {icon}
        </div>
      )}
      <div className="flex items-center gap-2 text-xs font-medium text-ink-500">
        <span className="inline-flex gap-1">
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-oxblood-600/70 [animation-delay:-0.2s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-oxblood-600/70 [animation-delay:-0.1s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-oxblood-600/70" />
        </span>
        <span>{label}</span>
      </div>
    </div>
  );
}

export function AiErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600">
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-oxblood-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-oxblood-700"
        >
          <RotateCcw size={12} />
          Retry
        </button>
      )}
    </div>
  );
}
