import "server-only";
import { adminDb } from "@/lib/firebase/admin";

/**
 * Which vendor serves the AI features. Keys are read from environment
 * variables only — never from Firestore, so an admin who can flip the
 * provider still can't read the credentials.
 */
export type AiProvider = "openrouter" | "anthropic" | "openai";

/**
 * Purpose-built 2026 model tiers:
 * - "flagship"  → Deepest literary & philosophical writing (Claude Sonnet 5.6)
 * - "synthesis" → Heavy cross-book / whole-book reasoning (Gemini 4 Neon)
 * - "smart"     → Sharp structured reasoning at half cost (GPT-6.1 Terra)
 * - "fast"      → Crisp warm everyday coaching & Q&A (Claude Haiku 5.5 → GPT-5.6 Luna)
 * - "ultra"     → High-frequency background JSON scoring (DeepSeek V4.1 Flash → GPT-5.6 Luna)
 */
export type ModelTier = "flagship" | "synthesis" | "smart" | "fast" | "ultra";

export interface AiImageInput {
  mimeType: string;
  base64: string;
}

export interface AiSettings {
  provider: AiProvider;
  openrouterFlagshipModel: string;
  openrouterSynthesisModel: string;
  openrouterSmartModel: string;
  openrouterFastModel: string;
  openrouterUltraModel: string;
  anthropicSmartModel: string;
  anthropicFastModel: string;
  openaiSmartModel: string;
  openaiFastModel: string;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: "openrouter",
  openrouterFlagshipModel: "anthropic/claude-sonnet-5.6",
  openrouterSynthesisModel: "google/gemini-4-neon",
  openrouterSmartModel: "openai/gpt-6.1-terra",
  openrouterFastModel: "anthropic/claude-haiku-5.5",
  openrouterUltraModel: "deepseek/deepseek-v4.1-flash",
  anthropicSmartModel: "claude-sonnet-5-6",
  anthropicFastModel: "claude-haiku-5-5",
  openaiSmartModel: "gpt-6.1-terra",
  openaiFastModel: "gpt-5.6-luna",
};

/** Accurate per-1M-token USD pricing table for live cost telemetry. */
function modelRatePerMillion(model: string): [number, number] {
  const m = model.toLowerCase();
  if (m.includes(":free")) return [0, 0];
  if (m.includes("deepseek-v4.1-flash")) return [0.05, 0.24];
  if (m.includes("deepseek-v4-flash")) return [0.06, 0.18];
  if (m.includes("deepseek-v4-pro")) return [0.89, 1.51];
  if (m.includes("claude-haiku-5")) return [0.1, 0.5];
  if (m.includes("claude-sonnet-5")) return [2.0, 10.0];
  if (m.includes("claude-opus-5")) return [4.0, 20.0];
  if (m.includes("gpt-5.6-luna")) return [0.2, 1.2];
  if (m.includes("gpt-6.1-terra")) return [1.0, 5.0];
  if (m.includes("gpt-6.2-sol") || m.includes("gpt-6.1-sol")) return [2.0, 10.0];
  if (m.includes("gpt-6.3-astra") || m.includes("gpt-6.2-astra")) return [8.0, 40.0];
  if (m.includes("gemini-4-neon")) return [3.0, 15.0];
  if (m.includes("gemini-4-hydrogen") || m.includes("gemini-helium")) return [1.5, 7.5];
  if (m.includes("gemini-3.8-flash") || m.includes("gemini-3.7-flash")) return [0.75, 3.75];
  if (m.includes("grok-4.7")) return [2.0, 6.0];
  if (/mini|haiku|flash|nano|luna|scout/i.test(m)) return [0.15, 0.6];
  return [2.0, 10.0];
}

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
  const [inRate, outRate] = modelRatePerMillion(model);
  const cost = (inTok / 1_000_000) * inRate + (outTok / 1_000_000) * outRate;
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

    // Auto-upgrade legacy pre-2026 defaults if untouched in Firestore
    const upgradeLegacy = (raw: string, legacySet: string[], nextDefault: string) =>
      legacySet.includes(raw.toLowerCase()) ? nextDefault : raw;

    const resolved: AiSettings = {
      provider,
      openrouterFlagshipModel: str(
        d.openrouter_flagship_model,
        DEFAULT_AI_SETTINGS.openrouterFlagshipModel,
      ),
      openrouterSynthesisModel: str(
        d.openrouter_synthesis_model,
        DEFAULT_AI_SETTINGS.openrouterSynthesisModel,
      ),
      openrouterSmartModel: upgradeLegacy(
        str(d.openrouter_smart_model, DEFAULT_AI_SETTINGS.openrouterSmartModel),
        ["anthropic/claude-sonnet-4.5", "anthropic/claude-3.5-sonnet"],
        DEFAULT_AI_SETTINGS.openrouterSmartModel,
      ),
      openrouterFastModel: upgradeLegacy(
        str(d.openrouter_fast_model, DEFAULT_AI_SETTINGS.openrouterFastModel),
        ["openai/gpt-4o-mini"],
        DEFAULT_AI_SETTINGS.openrouterFastModel,
      ),
      openrouterUltraModel: str(
        d.openrouter_ultra_model,
        DEFAULT_AI_SETTINGS.openrouterUltraModel,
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
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(40_000),
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === "TimeoutError"
          ? `${provider} request timed out after 40s`
          : err instanceof Error
            ? err.message
            : String(err);
      lastErr = msg;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      throw new Error(lastErr, { cause: err });
    }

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
  images?: AiImageInput[],
): Promise<string> {
  const headers = {
    Authorization: `Bearer ${keyFor("openrouter")}`,
    "HTTP-Referer": "https://my-library-gold.vercel.app",
    "X-Title": "My Library Studio",
  };
  const userContent =
    images && images.length > 0
      ? [
          { type: "text", text: user },
          ...images.map((img) => ({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
          })),
        ]
      : user;
  const messages = [
    { role: "system", content: system },
    { role: "user", content: userContent },
  ];

  const low = model.toLowerCase();
  // Note: Anthropic models via OpenRouter sometimes reject response_format: json_object,
  // so only pass response_format for OpenAI/Google/Qwen/DeepSeek models, or retry cleanly without it.
  const wantsJsonFormat = jsonMode && !low.startsWith("anthropic/");

  // Reasoning/adaptive-thinking models (DeepSeek V4, Gemini 4 Neon, Claude 5, GPT-6) share
  // max_tokens between hidden thinking and visible output — tune effort & add headroom so
  // responses NEVER truncate mid-JSON!
  let reasoningOpt: Record<string, unknown> | undefined;
  let effectiveMaxTokens = maxTokens;
  if (low.includes("deepseek-v4") && maxTokens <= 900) {
    reasoningOpt = { effort: "none" };
  } else if (low.includes("gemini-4-neon") || low.includes("gemini-4-carbon")) {
    reasoningOpt = maxTokens <= 600 ? { effort: "none" } : { effort: "low" };
    if (maxTokens > 600) effectiveMaxTokens = Math.max(maxTokens + 1500, 4500);
  } else if (low.includes("claude-sonnet-5") || low.includes("claude-opus-5")) {
    reasoningOpt = { effort: "low" };
    effectiveMaxTokens = Math.max(maxTokens + 1600, 3200);
  } else if (low.includes("gpt-6.")) {
    reasoningOpt = { effort: "low" };
    effectiveMaxTokens = Math.max(maxTokens + 1200, 2600);
  }

  let body: Record<string, unknown> = {
    model,
    messages,
    max_tokens: effectiveMaxTokens,
    ...(typeof temperature === "number" ? { temperature } : {}),
    ...(wantsJsonFormat ? { response_format: { type: "json_object" } } : {}),
    ...(reasoningOpt ? { reasoning: reasoningOpt } : {}),
  };

  let res = await postWithRetry(OPENROUTER_URL, headers, body, "openrouter");

  if (res.status === 400) {
    const errText = await res.text();
    if (
      errText.includes("response_format") ||
      errText.includes("json_object") ||
      errText.includes("temperature") ||
      errText.includes("reasoning")
    ) {
      body = { model, messages, max_tokens: effectiveMaxTokens };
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
  images?: AiImageInput[],
): Promise<string> {
  const userContent =
    images && images.length > 0
      ? [
          ...images.map((img) => ({
            type: "image",
            source: {
              type: "base64",
              media_type: img.mimeType,
              data: img.base64,
            },
          })),
          { type: "text", text: user },
        ]
      : user;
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
      messages: [{ role: "user", content: userContent }],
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
  images?: AiImageInput[],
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
      images,
    );
  }

  const headers = { Authorization: `Bearer ${key}` };
  const userContent =
    images && images.length > 0
      ? [
          { type: "text", text: user },
          ...images.map((img) => ({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
          })),
        ]
      : user;
  const messages = [
    { role: "system", content: system },
    { role: "user", content: userContent },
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

function openRouterCandidatesForTier(
  tier: ModelTier,
  settings: AiSettings,
): string[] {
  const raw: string[] =
    tier === "flagship"
      ? [
          settings.openrouterFlagshipModel,
          settings.openrouterSynthesisModel,
          settings.openrouterSmartModel,
        ]
      : tier === "synthesis"
        ? [
            settings.openrouterSynthesisModel,
            settings.openrouterFlagshipModel,
            settings.openrouterSmartModel,
          ]
        : tier === "smart"
          ? [
              settings.openrouterSmartModel,
              settings.openrouterFlagshipModel,
              settings.openrouterFastModel,
            ]
          : tier === "ultra"
            ? [
                settings.openrouterUltraModel,
                "openai/gpt-5.6-luna",
                settings.openrouterFastModel,
              ]
            : [
                settings.openrouterFastModel,
                "openai/gpt-5.6-luna",
                settings.openrouterUltraModel,
              ];
  const seen = new Set<string>();
  return raw.filter((m) => {
    const clean = (m ?? "").trim();
    if (!clean || seen.has(clean)) return false;
    seen.add(clean);
    return true;
  });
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
    images?: AiImageInput[];
  },
): Promise<string> {
  const jsonMode = opts.jsonMode ?? true;
  if (provider === "openrouter") {
    const candidates = openRouterCandidatesForTier(opts.tier, settings);
    let lastErr: Error | null = null;
    for (const model of candidates) {
      try {
        const out = await callOpenRouter(
          model,
          opts.system,
          opts.user,
          opts.maxTokens,
          jsonMode,
          opts.temperature,
          opts.images,
        );
        recordAiCall(
          provider,
          model,
          opts.feature,
          opts.system.length + opts.user.length,
          out.length,
        );
        return out;
      } catch (err) {
        if (err instanceof ProviderQuotaError) throw err;
        lastErr = err instanceof Error ? err : new Error(String(err));
        console.warn(
          `[openrouter] ${model} failed for tier=${opts.tier} (${lastErr.message.slice(0, 120)}); trying next model in fleet…`,
        );
      }
    }
    throw lastErr ?? new Error("All OpenRouter models in tier failed");
  }
  const isLight = opts.tier === "fast" || opts.tier === "ultra";
  if (provider === "openai") {
    const model = isLight ? settings.openaiFastModel : settings.openaiSmartModel;
    const out = await callOpenAi(
      model,
      opts.system,
      opts.user,
      opts.maxTokens,
      jsonMode,
      opts.temperature,
      opts.images,
    );
    recordAiCall(
      provider,
      model,
      opts.feature,
      opts.system.length + opts.user.length,
      out.length,
    );
    return out;
  }
  const model = isLight
    ? settings.anthropicFastModel
    : settings.anthropicSmartModel;
  const out = await callAnthropic(
    model,
    opts.system,
    opts.user,
    opts.maxTokens,
    opts.temperature,
    opts.images,
  );
  recordAiCall(
    provider,
    model,
    opts.feature,
    opts.system.length + opts.user.length,
    out.length,
  );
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
  images?: AiImageInput[];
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
      // Per-tier failover is already handled inside runOnProvider for OpenRouter
      continue;
    }
  }

  throw lastErr ?? new Error("No AI provider succeeded");
}
