"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Sparkles,
  Zap,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { auth } from "@/lib/firebase/client";

type Provider = "openrouter" | "anthropic" | "openai";

interface Settings {
  provider: Provider;
  openrouterSmartModel: string;
  openrouterFastModel: string;
  anthropicSmartModel: string;
  anthropicFastModel: string;
  openaiSmartModel: string;
  openaiFastModel: string;
}

const PROVIDER_META: Record<
  Provider,
  { label: string; envName: string; desc: string }
> = {
  openrouter: {
    label: "OpenRouter (Recommended)",
    envName: "OPENROUTER_API_KEY",
    desc: "Unified gateway for Claude, GPT, and Gemini with automatic fallback.",
  },
  anthropic: {
    label: "Claude (Anthropic Direct)",
    envName: "ANTHROPIC_API_KEY",
    desc: "Direct Anthropic API access.",
  },
  openai: {
    label: "OpenAI Direct",
    envName: "OPENAI_API_KEY",
    desc: "Direct OpenAI API access.",
  },
};

export default function AdminAiPage() {
  return (
    <AuthGuard requireAdmin>
      <Header />
      <AiContent />
    </AuthGuard>
  );
}

function AiContent() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [configured, setConfigured] = useState<Record<Provider, boolean>>({
    openrouter: false,
    anthropic: false,
    openai: false,
  });
  const [usage, setUsage] = useState<{
    openrouter: {
      totalCredits: number;
      totalUsage: number;
      remaining: number;
      usageDaily: number;
      usageWeekly: number;
      usageMonthly: number;
      freeRemaining: number | null;
    } | null;
    runtime: {
      sinceIso: string;
      totalCalls: number;
      soundDirectorCalls: number;
      lastProvider: string | null;
      lastModel: string | null;
      estimatedCostUsd: number;
    } | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const authedFetch = useCallback(async (init?: RequestInit) => {
    const u = auth.currentUser;
    if (!u) throw new Error("Not signed in");
    const token = await u.getIdToken();
    return fetch("/api/admin/ai-settings", {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authedFetch();
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load settings");
      setSettings(data.settings);
      setConfigured(data.configured);
      setUsage(data.usage ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load settings");
    } finally {
      setLoading(false);
    }
  }, [authedFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await authedFetch({
        method: "PUT",
        body: JSON.stringify({
          provider: settings.provider,
          openrouter_smart_model: settings.openrouterSmartModel,
          openrouter_fast_model: settings.openrouterFastModel,
          anthropic_smart_model: settings.anthropicSmartModel,
          anthropic_fast_model: settings.anthropicFastModel,
          openai_smart_model: settings.openaiSmartModel,
          openai_fast_model: settings.openaiFastModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save");
      setSettings(data.settings);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  async function runLiveTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await authedFetch({ method: "POST" });
      const data = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        ms?: number;
        error?: string;
      };
      if (res.ok && data.ok) {
        setTestResult({
          ok: true,
          msg: `Connected in ${data.ms ?? 0}ms (reply: "${data.reply ?? "OK"}")`,
        });
      } else {
        setTestResult({
          ok: false,
          msg: data.error ?? `Test failed (${res.status})`,
        });
      }
    } catch (e) {
      setTestResult({
        ok: false,
        msg: e instanceof Error ? e.message : "Connection test failed",
      });
    } finally {
      setTesting(false);
    }
  }

  function set<K extends keyof Settings>(key: K, v: Settings[K]) {
    setSettings((s) => (s ? { ...s, [key]: v } : s));
    setSaved(false);
  }

  return (
    <main className="mx-auto max-w-4xl px-4 pb-24 pt-7 sm:px-8 sm:pt-10">
      <header className="mb-8 border-b ml-hairline pb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-oxblood-700">
          Admin · AI Engine
        </p>
        <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-ink-900">
          AI Provider & Models
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-600">
          Powers the Book Prescriber, Accountability Partner, Ask This Book Study
          Companion, and automatic book classification. If a primary provider runs
          out of credit, My Library Studio automatically fails over to OpenRouter.
        </p>
      </header>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-ink-500">
          <Loader2 size={15} className="animate-spin" /> Loading AI settings…
        </div>
      ) : !settings ? (
        <p className="text-sm text-oxblood-700">{error}</p>
      ) : (
        <div className="space-y-8">
          {/* Live AI Usage & Credits Card */}
          <section className="rounded-2xl border ml-hairline bg-surface p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-500">
                Live AI Usage & Credits
              </h2>
              <span className="rounded-full bg-parchment-100 px-2.5 py-0.5 text-[11px] font-medium text-ink-700">
                Sound Director cost: ~$0.0002 / scene (&lt;$0.01 / full book)
              </span>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5">
                <p className="text-[11px] font-medium text-ink-500">OpenRouter Balance</p>
                {usage?.openrouter ? (
                  <>
                    <p
                      className={`mt-1 text-2xl font-bold tabular-nums ${
                        usage.openrouter.remaining < 1 ? "text-amber-600" : "text-ink-900"
                      }`}
                    >
                      ${usage.openrouter.remaining.toFixed(2)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-500">
                      Used ${usage.openrouter.totalUsage.toFixed(2)} of ${usage.openrouter.totalCredits.toFixed(2)}
                    </p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-parchment-200">
                      <div
                        className={`h-full rounded-full ${
                          usage.openrouter.remaining < 1 ? "bg-amber-500" : "bg-forest-600"
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            usage.openrouter.totalCredits > 0
                              ? (usage.openrouter.totalUsage / usage.openrouter.totalCredits) * 100
                              : 0,
                          )}%`,
                        }}
                      />
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-ink-500">Unavailable</p>
                )}
              </div>

              <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5">
                <p className="text-[11px] font-medium text-ink-500">OpenRouter Spend</p>
                {usage?.openrouter ? (
                  <div className="mt-1.5 space-y-1 text-xs text-ink-700">
                    <div className="flex justify-between">
                      <span>Today</span>
                      <span className="font-semibold tabular-nums">${usage.openrouter.usageDaily.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>This Week</span>
                      <span className="font-semibold tabular-nums">${usage.openrouter.usageWeekly.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>This Month</span>
                      <span className="font-semibold tabular-nums">${usage.openrouter.usageMonthly.toFixed(4)}</span>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-ink-500">—</p>
                )}
              </div>

              <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5">
                <p className="text-[11px] font-medium text-ink-500">This Server Instance</p>
                <div className="mt-1.5 space-y-1 text-xs text-ink-700">
                  <div className="flex justify-between">
                    <span>Total AI calls</span>
                    <span className="font-semibold tabular-nums">{usage?.runtime?.totalCalls ?? 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Sound Director calls</span>
                    <span className="font-semibold tabular-nums">{usage?.runtime?.soundDirectorCalls ?? 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Est. instance spend</span>
                    <span className="font-semibold tabular-nums">
                      ${(usage?.runtime?.estimatedCostUsd ?? 0).toFixed(5)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-ink-500">
              Active Provider
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {(["openrouter", "anthropic", "openai"] as const).map((p) => {
                const active = settings.provider === p;
                const hasKey = configured[p];
                const meta = PROVIDER_META[p];
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => set("provider", p)}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      active
                        ? "border-oxblood-600 bg-oxblood-50/70 shadow-sm"
                        : "ml-hairline bg-surface hover:bg-parchment-100/60"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink-900">
                        {meta.label}
                      </span>
                      {active && (
                        <CheckCircle2 size={16} className="shrink-0 text-oxblood-600" />
                      )}
                    </span>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
                      {meta.desc}
                    </p>
                    <span
                      className={`mt-3 flex items-center gap-1.5 text-[0.7rem] font-medium ${
                        hasKey ? "text-forest-700" : "text-oxblood-700"
                      }`}
                    >
                      {hasKey ? (
                        <>
                          <CheckCircle2 size={12} /> Key configured
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={12} /> {meta.envName} missing
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="ml-card p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-ink-900">Model Selection</h2>
            <p className="mt-1 text-xs text-ink-500">
              <strong>Smart</strong> handles Book Prescriber consultations & full
              book classification. <strong>Fast</strong> handles Coach check-ins &
              Ask This Book. Changes apply immediately without redeploying.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <ModelRow
                label="OpenRouter · Smart"
                value={settings.openrouterSmartModel}
                onChange={(v) => set("openrouterSmartModel", v)}
                dim={settings.provider !== "openrouter"}
              />
              <ModelRow
                label="OpenRouter · Fast"
                value={settings.openrouterFastModel}
                onChange={(v) => set("openrouterFastModel", v)}
                dim={settings.provider !== "openrouter"}
              />
              <ModelRow
                label="Anthropic · Smart"
                value={settings.anthropicSmartModel}
                onChange={(v) => set("anthropicSmartModel", v)}
                dim={settings.provider !== "anthropic"}
              />
              <ModelRow
                label="Anthropic · Fast"
                value={settings.anthropicFastModel}
                onChange={(v) => set("anthropicFastModel", v)}
                dim={settings.provider !== "anthropic"}
              />
              <ModelRow
                label="OpenAI · Smart"
                value={settings.openaiSmartModel}
                onChange={(v) => set("openaiSmartModel", v)}
                dim={settings.provider !== "openai"}
              />
              <ModelRow
                label="OpenAI · Fast"
                value={settings.openaiFastModel}
                onChange={(v) => set("openaiFastModel", v)}
                dim={settings.provider !== "openai"}
              />
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={save} disabled={saving}>
              {saving ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Sparkles size={14} />
              )}
              Save Settings
            </Button>

            <Button variant="outline" onClick={runLiveTest} disabled={testing}>
              {testing ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Zap size={14} />
              )}
              Test Live AI Connection
            </Button>

            {saved && (
              <span className="flex items-center gap-1.5 text-xs font-medium text-forest-700">
                <CheckCircle2 size={14} /> Saved — using{" "}
                {PROVIDER_META[settings.provider].label}
              </span>
            )}
            {error && <span className="text-xs text-oxblood-700">{error}</span>}
          </div>

          {testResult && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs font-medium ${
                testResult.ok
                  ? "border-forest-600/30 bg-forest-50 text-forest-700"
                  : "border-oxblood-600/30 bg-oxblood-50 text-oxblood-700"
              }`}
            >
              {testResult.msg}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function ModelRow({
  label,
  value,
  onChange,
  dim,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  dim: boolean;
}) {
  return (
    <div className={dim ? "opacity-55" : undefined}>
      <label className="mb-1.5 block text-xs font-medium text-ink-600">
        {label}
      </label>
      <Input value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
