import "server-only";
import { adminDb } from "@/lib/firebase/admin";

/**
 * Which vendor serves the AI features. Keys are read from environment
 * variables only — never from Firestore, so an admin who can flip the
 * provider still can't read the credentials.
 */
export type AiProvider = "openrouter" | "anthropic" | "openai";

/**
 * "smart" powers Book Prescriber & full book taxonomy classification.
 * "fast" powers Accountability Coach, Ask This Book, and narrator suggestions.
 */
export type ModelTier = "smart" | "fast";

export interface AiSettings {
  provider: AiProvider;
  openrouterSmartModel: string;
  openrouterFastModel: string;
  anthropicSmartModel: string;
  anthropicFastModel: string;
  openaiSmartModel: string;
  openaiFastModel: string;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: "openrouter",
  openrouterSmartModel: "anthropic/claude-sonnet-4.5",
  openrouterFastModel: "openai/gpt-4o-mini",
  anthropicSmartModel: "claude-sonnet-4-6",
  anthropicFastModel: "claude-haiku-4-5-20251001",
  openaiSmartModel: "gpt-4o",
  openaiFastModel: "gpt-4o-mini",
};

const SETTINGS_DOC = "settings/ai";

/** Per-instance cooldown cache when a vendor reports exhausted credits/quota. */
const exhaustedUntil = new Map<AiProvider, number>();
const EXHAUSTED_COOLDOWN_MS = 15 * 60 * 1000;

/** 5-minute in-memory cache for settings/ai so routine AI calls don't hit Firestore every time. */
let cachedAiSettings: { at: number; value: AiSettings } | null = null;
const SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000;

export function invalidateAiSettingsCache(): void {
  cachedAiSettings = null;
}

/** Lightweight per-instance runtime telemetry for /admin/ai */
export interface AiRuntimeStats {
  sinceIso: string;
  totalCalls: number;
  soundDirectorCalls: number;
  lastProvider: AiProvider | null;
  lastModel: string | null;
  lastCallAtIso: string | null;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
}

const runtimeStats: AiRuntimeStats = {
  sinceIso: new Date().toISOString(),
  totalCalls: 0,
  soundDirectorCalls: 0,
  lastProvider: null,
  lastModel: null,
  lastCallAtIso: null,
  estimatedInputTokens: 0,
  estimatedOutputTokens: 0,
  estimatedCostUsd: 0,
};

function recordAiCall(
  provider: AiProvider,
  model: string,
  feature: string | undefined,
  inputChars: number,
  outputChars: number,
): void {
  const inTok = Math.max(1, Math.round(inputChars / 4));
  const outTok = Math.max(1, Math.round(outputChars / 4));
  const isMini = /mini|haiku|flash/i.test(model);
  const cost = isMini
    ? (inTok / 1_000_000) * 0.15 + (outTok / 1_000_000) * 0.6
    : (inTok / 1_000_000) * 3.0 + (outTok / 1_000_000) * 15.0;
  runtimeStats.totalCalls += 1;
  if (feature === "sound-director") runtimeStats.soundDirectorCalls += 1;
  runtimeStats.lastProvider = provider;
  runtimeStats.lastModel = model;
  runtimeStats.lastCallAtIso = new Date().toISOString();
  runtimeStats.estimatedInputTokens += inTok;
  runtimeStats.estimatedOutputTokens += outTok;
  runtimeStats.estimatedCostUsd = Number((runtimeStats.estimatedCostUsd + cost).toFixed(6));
}

export function getAiRuntimeStats(): AiRuntimeStats {
  return { ...runtimeStats };
}

function openRouterKey(): string | undefined {
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    return process.env.OPENROUTER_API_KEY.trim();
  }
  // Also recognize OpenRouter keys stored in OPENAI_API_KEY (sk-or-...)
  const oai = process.env.OPENAI_API_KEY?.trim();
  if (oai && oai.startsWith("sk-or-")) return oai;
  return undefined;
}

/** Which providers have a key present. Never returns the keys themselves. */
export function configuredProviders(): Record<AiProvider, boolean> {
  const oai = process.env.OPENAI_API_KEY?.trim() ?? "";
  return {
    openrouter: Boolean(openRouterKey()),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    openai: Boolean(oai && !oai.startsWith("sk-or-")),
  };
}

/** Read the saved provider settings (cached 5 min), falling back to defaults per field. */
export async function getAiSettings(): Promise<AiSettings> {
  if (cachedAiSettings && Date.now() - cachedAiSettings.at < SETTINGS_CACHE_TTL_MS) {
    return cachedAiSettings.value;
  }
  const defaultProvider: AiProvider = configuredProviders().openrouter
    ? "openrouter"
    : configuredProviders().anthropic
      ? "anthropic"
      : "openai";

  const fallbackDefaults: AiSettings = {
    ...DEFAULT_AI_SETTINGS,
    provider: defaultProvider,
  };

  try {
    const snap = await adminDb.doc(SETTINGS_DOC).get();
    if (!snap.exists) {
      cachedAiSettings = { at: Date.now(), value: fallbackDefaults };
      return fallbackDefaults;
    }
    const d = snap.data() ?? {};

    let provider: AiProvider = defaultProvider;
    if (d.provider === "openrouter") provider = "openrouter";
    else if (d.provider === "openai") provider = "openai";
    else if (d.provider === "anthropic") provider = "anthropic";

    const str = (v: unknown, fallback: string) =>
      typeof v === "string" && v.trim() ? v.trim() : fallback;

    const resolved: AiSettings = {
      provider,
      openrouterSmartModel: str(
        d.openrouter_smart_model,
        DEFAULT_AI_SETTINGS.openrouterSmartModel,
      ),
      openrouterFastModel: str(
        d.openrouter_fast_model,
        DEFAULT_AI_SETTINGS.openrouterFastModel,
      ),
      anthropicSmartModel: str(
        d.anthropic_smart_model,
        DEFAULT_AI_SETTINGS.anthropicSmartModel,
      ),
      anthropicFastModel: str(
        d.anthropic_fast_model,
        DEFAULT_AI_SETTINGS.anthropicFastModel,
      ),
      openaiSmartModel: str(
        d.openai_smart_model,
        DEFAULT_AI_SETTINGS.openaiSmartModel,
      ),
      openaiFastModel: str(
        d.openai_fast_model,
        DEFAULT_AI_SETTINGS.openaiFastModel,
      ),
    };
    cachedAiSettings = { at: Date.now(), value: resolved };
    return resolved;
  } catch (err) {
    console.warn("[ai] could not read settings, using defaults", err);
    return fallbackDefaults;
  }
}

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

class ProviderQuotaError extends Error {
  provider: AiProvider;
  constructor(provider: AiProvider, message: string) {
    super(message);
    this.provider = provider;
  }
}

function looksLikeQuotaOrBillingError(status: number, body: string): boolean {
  if (status === 402 || status === 401 || status === 403) return true;
  const low = body.toLowerCase();
  return (
    low.includes("insufficient_quota") ||
    low.includes("no credits") ||
    low.includes("credit balance") ||
    low.includes("billing") ||
    low.includes("exceeded your current quota") ||
    low.includes("invalid_api_key")
  );
}

/** Statuses worth retrying: transient rate limit, overloaded, and 5xx. */
function isRetryable(status: number): boolean {
  return status === 429 || status === 529 || (status >= 500 && status < 600);
}

async function postWithRetry(
  url: string,
  headers: Record<string, string>,
  body: object,
  provider: AiProvider,
): Promise<Response> {
  let lastErr = "";

  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

    if (res.ok) return res;

    // Never retry quota / billing / auth failures — fail fast so automatic failover triggers immediately!
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      const errBody = await res.text().catch(() => "");
      throw new ProviderQuotaError(
        provider,
        `${provider} API ${res.status}: ${errBody.slice(0, 260)}`,
      );
    }

    if (!isRetryable(res.status)) return res;

    lastErr = await res.text().catch(() => "");
    if (looksLikeQuotaOrBillingError(res.status, lastErr)) {
      throw new ProviderQuotaError(
        provider,
        `${provider} quota/credits exhausted (${res.status}): ${lastErr.slice(0, 220)}`,
      );
    }

    const retryAfter = Number(res.headers.get("retry-after"));
    const fallback = Math.min(2 ** attempt * 1000 + Math.random() * 500, 6_000);
    const waitMs =
      Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 10
        ? retryAfter * 1000
        : fallback;

    console.warn(
      `[${provider}] ${res.status} on attempt ${attempt + 1}, waiting ${Math.round(waitMs / 1000)}s`,
    );
    await new Promise((r) => setTimeout(r, waitMs));
  }

  throw new Error(
    `${provider} rate-limited after 3 attempts. Last body: ${lastErr.slice(0, 220)}`,
  );
}

/** Strip a leading ```json / trailing ``` if the model added them. */
export function stripFences(s: string): string {
  return s
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

function keyFor(provider: AiProvider): string {
  const key =
    provider === "openrouter"
      ? openRouterKey()
      : provider === "openai"
        ? process.env.OPENAI_API_KEY?.trim()
        : process.env.ANTHROPIC_API_KEY?.trim();

  if (!key) {
    const envName =
      provider === "openrouter"
        ? "OPENROUTER_API_KEY"
        : provider === "openai"
          ? "OPENAI_API_KEY"
          : "ANTHROPIC_API_KEY";
    throw new ProviderQuotaError(
      provider,
      `${envName} is not set, but ${provider} is the selected AI provider.`,
    );
  }
  return key;
}

async function callOpenRouter(
  model: string,
  system: string,
  user: string,
  maxTokens: number,
  jsonMode = true,
  temperature?: number,
): Promise<string> {
  const headers = {
    Authorization: `Bearer ${keyFor("openrouter")}`,
    "HTTP-Referer": "https://my-library-gold.vercel.app",
    "X-Title": "My Library Studio",
  };
  const messages = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];

  // Note: Anthropic models via OpenRouter sometimes reject response_format: json_object,
  // so only pass response_format for OpenAI/Google/Qwen/DeepSeek models, or retry cleanly without it.
  const wantsJsonFormat =
    jsonMode && !model.toLowerCase().startsWith("anthropic/");

  let body: Record<string, unknown> = {
    model,
    messages,
    max_tokens: maxTokens,
    ...(typeof temperature === "number" ? { temperature } : {}),
    ...(wantsJsonFormat ? { response_format: { type: "json_object" } } : {}),
  };

  let res = await postWithRetry(OPENROUTER_URL, headers, body, "openrouter");

  if (res.status === 400) {
    const errText = await res.text();
    if (errText.includes("response_format") || errText.includes("json_object")) {
      body = { model, messages, max_tokens: maxTokens };
      res = await postWithRetry(OPENROUTER_URL, headers, body, "openrouter");
    } else {
      throw new Error(`OpenRouter API 400: ${errText.slice(0, 300)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (looksLikeQuotaOrBillingError(res.status, errText)) {
      throw new ProviderQuotaError(
        "openrouter",
        `OpenRouter API ${res.status}: ${errText.slice(0, 300)}`,
      );
    }
    throw new Error(`OpenRouter API ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error(
      data.error?.message ?? "OpenRouter returned no message content",
    );
  }
  return text;
}

async function callAnthropic(
  model: string,
  system: string,
  user: string,
  maxTokens: number,
  temperature?: number,
): Promise<string> {
  const res = await postWithRetry(
    ANTHROPIC_URL,
    {
      "x-api-key": keyFor("anthropic"),
      "anthropic-version": ANTHROPIC_VERSION,
    },
    {
      model,
      max_tokens: maxTokens,
      ...(typeof temperature === "number" ? { temperature } : {}),
      system,
      messages: [{ role: "user", content: user }],
    },
    "anthropic",
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (looksLikeQuotaOrBillingError(res.status, errText)) {
      throw new ProviderQuotaError(
        "anthropic",
        `Anthropic API ${res.status}: ${errText.slice(0, 300)}`,
      );
    }
    throw new Error(`Anthropic API ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  const text = data.content?.find((c) => c.type === "text")?.text;
  if (!text) throw new Error("Anthropic returned no text content");
  return text;
}

async function callOpenAi(
  model: string,
  system: string,
  user: string,
  maxTokens: number,
  jsonMode = true,
  temperature?: number,
): Promise<string> {
  const key = keyFor("openai");
  if (key.startsWith("sk-or-")) {
    return callOpenRouter(
      model.includes("/") ? model : `openai/${model}`,
      system,
      user,
      maxTokens,
      jsonMode,
      temperature,
    );
  }

  const headers = { Authorization: `Bearer ${key}` };
  const messages = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];

  let body: Record<string, unknown> = {
    model,
    messages,
    max_tokens: maxTokens,
    ...(typeof temperature === "number" ? { temperature } : {}),
    ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
  };

  let res = await postWithRetry(OPENAI_URL, headers, body, "openai");

  if (res.status === 400) {
    const errText = await res.text();
    const wantsCompletionTokens = errText.includes("max_completion_tokens");
    const rejectsJsonMode = errText.includes("response_format");

    if (wantsCompletionTokens || rejectsJsonMode) {
      body = { model, messages };
      if (wantsCompletionTokens) body.max_completion_tokens = maxTokens;
      else body.max_tokens = maxTokens;
      if (jsonMode && !rejectsJsonMode)
        body.response_format = { type: "json_object" };

      res = await postWithRetry(OPENAI_URL, headers, body, "openai");
    } else {
      throw new Error(`OpenAI API 400: ${errText.slice(0, 300)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (looksLikeQuotaOrBillingError(res.status, errText)) {
      throw new ProviderQuotaError(
        "openai",
        `OpenAI API ${res.status}: ${errText.slice(0, 300)}`,
      );
    }
    throw new Error(`OpenAI API ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("OpenAI returned no message content");
  return text;
}

async function runOnProvider(
  provider: AiProvider,
  settings: AiSettings,
  opts: {
    system: string;
    user: string;
    maxTokens: number;
    tier: ModelTier;
    jsonMode?: boolean;
    temperature?: number;
    feature?: string;
  },
): Promise<string> {
  const jsonMode = opts.jsonMode ?? true;
  if (provider === "openrouter") {
    const model =
      opts.tier === "fast"
        ? settings.openrouterFastModel
        : settings.openrouterSmartModel;
    const out = await callOpenRouter(model, opts.system, opts.user, opts.maxTokens, jsonMode, opts.temperature);
    recordAiCall(provider, model, opts.feature, opts.system.length + opts.user.length, out.length);
    return out;
  }
  if (provider === "openai") {
    const model =
      opts.tier === "fast" ? settings.openaiFastModel : settings.openaiSmartModel;
    const out = await callOpenAi(model, opts.system, opts.user, opts.maxTokens, jsonMode, opts.temperature);
    recordAiCall(provider, model, opts.feature, opts.system.length + opts.user.length, out.length);
    return out;
  }
  const model =
    opts.tier === "fast"
      ? settings.anthropicFastModel
      : settings.anthropicSmartModel;
  const out = await callAnthropic(model, opts.system, opts.user, opts.maxTokens, opts.temperature);
  recordAiCall(provider, model, opts.feature, opts.system.length + opts.user.length, out.length);
  return out;
}

/**
 * Run a system+user prompt through the configured provider, with instant
 * automatic failover to OpenRouter (or any other configured vendor) if the
 * primary vendor's key is missing or out of credits.
 */
export async function complete(opts: {
  system: string;
  user: string;
  maxTokens: number;
  tier: ModelTier;
  settings?: AiSettings;
  jsonMode?: boolean;
  temperature?: number;
  feature?: string;
}): Promise<string> {
  const settings = opts.settings ?? (await getAiSettings());
  const configured = configuredProviders();
  const now = Date.now();

  // Build ordered candidate list: selected provider first (unless recently marked quota-exhausted),
  // then OpenRouter (primary universal gateway), then remaining configured providers.
  const order: AiProvider[] = [];
  const pushIfReady = (p: AiProvider) => {
    if (!configured[p] || order.includes(p)) return;
    order.push(p);
  };

  const selectedExhausted = (exhaustedUntil.get(settings.provider) ?? 0) > now;
  if (!selectedExhausted) {
    pushIfReady(settings.provider);
  }
  pushIfReady("openrouter");
  pushIfReady("anthropic");
  pushIfReady("openai");
  // If every configured provider was marked exhausted, still try the selected one last
  if (order.length === 0) {
    order.push(settings.provider);
  }

  let lastErr: Error | null = null;
  for (const candidate of order) {
    try {
      return await runOnProvider(candidate, settings, opts);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (err instanceof ProviderQuotaError) {
        exhaustedUntil.set(candidate, Date.now() + EXHAUSTED_COOLDOWN_MS);
        console.warn(
          `[ai] ${candidate} unavailable (${lastErr.message.slice(0, 120)}); trying next provider…`,
        );
        continue;
      }
      // For OpenRouter model 404/400 fallback to gpt-4o-mini before giving up
      if (candidate === "openrouter" && opts.tier === "smart") {
        try {
          console.warn(
            `[ai] OpenRouter smart model failed (${lastErr.message.slice(0, 100)}), retrying with openai/gpt-4o-mini`,
          );
          return await callOpenRouter(
            "openai/gpt-4o-mini",
            opts.system,
            opts.user,
            opts.maxTokens,
            opts.jsonMode ?? true,
          );
        } catch (fallbackErr) {
          lastErr =
            fallbackErr instanceof Error
              ? fallbackErr
              : new Error(String(fallbackErr));
        }
      }
      continue;
    }
  }

  throw lastErr ?? new Error("No AI provider succeeded");
}
