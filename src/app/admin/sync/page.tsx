"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";

export default function AdminDesktopSyncPage() {
  return (
    <AuthGuard requireAdmin>
      <Header />
      <DesktopSyncSetup />
    </AuthGuard>
  );
}

function DesktopSyncSetup() {
  const { firebaseUser } = useAuth();
  const [token, setToken] = useState("");
  const [configured, setConfigured] = useState(false);
  const [envOverride, setEnvOverride] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [copied, setCopied] = useState<"url" | "token" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spaceUrl, setSpaceUrl] = useState("https://my-library-gold.vercel.app");

  useEffect(() => {
    setSpaceUrl(window.location.origin);
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    (async () => {
      try {
        const idToken = await firebaseUser.getIdToken();
        const res = await fetch("/api/admin/desktop-sync", {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load sync config");
        setConfigured(Boolean(data.configured));
        setToken(String(data.token || ""));
        setEnvOverride(Boolean(data.envOverride));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [firebaseUser]);

  async function handleGenerateToken() {
    if (!firebaseUser || rotating) return;
    setRotating(true);
    setError(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch("/api/admin/desktop-sync", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate token");
      setToken(String(data.token || ""));
      setConfigured(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRotating(false);
    }
  }

  async function copyText(kind: "url" | "token", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {}
  }

  return (
    <main className="mx-auto max-w-4xl px-4 pb-20 pt-8 sm:px-6">
      <header className="mb-8 border-b ml-hairline pb-4">
        <Link
          href="/admin"
          className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700 hover:underline"
        >
          ← Back to Admin
        </Link>
        <h1 className="mt-2 font-display text-3xl tracking-tightest sm:text-4xl">
          Desktop Studio Sync (Chapter Reader)
        </h1>
        <p className="mt-1.5 text-sm text-ink-600">
          Connect your offline Windows Desktop <strong>Chapter Reader Studio</strong> directly to My Library. Checked books upload their PDF, receive automatic AI Fill metadata &amp; cover lookup, and stay in two-way sync across PC and phone.
        </p>
      </header>

      {error && (
        <div className="mb-6 rounded-sm border border-oxblood-700/40 bg-oxblood-700/10 px-4 py-3 text-xs text-oxblood-700">
          {error}
        </div>
      )}

      <div className="space-y-6">
        {/* Credentials Card */}
        <section className="ml-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="rounded-full border ml-hairline bg-parchment-100 p-2 text-oxblood-700">
                <Laptop size={18} />
              </span>
              <div>
                <h2 className="font-display text-xl">Connection Credentials</h2>
                <p className="text-xs text-ink-600">
                  Paste these two values into Desktop Chapter Reader → Cloud Sync.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="primary"
              disabled={rotating || loading}
              onClick={handleGenerateToken}
            >
              <RefreshCw size={14} />
              {configured ? "Rotate Sync Token" : "Generate Sync Token"}
            </Button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.16em] text-ink-600">
                1. Cloud Space URL
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  readOnly
                  value={spaceUrl}
                  className="flex-1 rounded-sm border border-ink-500/25 bg-parchment-100 px-3 py-2 font-mono text-xs text-ink-900"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => copyText("url", spaceUrl)}
                >
                  {copied === "url" ? <Check size={14} /> : <Copy size={14} />}
                  {copied === "url" ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>

            <div>
              <label className="block font-mono text-[0.62rem] uppercase tracking-[0.16em] text-ink-600">
                2. Sync Token (X-Sync-Token)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  readOnly
                  value={
                    loading
                      ? "Loading…"
                      : token || "Click 'Generate Sync Token' above to create your private token"
                  }
                  className="flex-1 rounded-sm border border-ink-500/25 bg-parchment-100 px-3 py-2 font-mono text-xs text-ink-900"
                />
                {token && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => copyText("token", token)}
                  >
                    {copied === "token" ? <Check size={14} /> : <Copy size={14} />}
                    {copied === "token" ? "Copied" : "Copy"}
                  </Button>
                )}
              </div>
              {envOverride && (
                <p className="mt-1 text-xs text-forest-700">
                  <ShieldCheck size={12} className="mr-1 inline" />
                  <code>DESKTOP_SYNC_TOKEN</code> environment variable is also active on the server.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className="ml-card p-6 space-y-3">
          <p className="flex items-center gap-1.5 font-mono text-[0.65rem] uppercase tracking-[0.2em] text-oxblood-700">
            <Sparkles size={13} />
            Automatic AI Metadata Pipeline on Sync
          </p>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-700">
            <li>
              Open <strong>Chapter Reader Studio</strong> on your Windows laptop and open the{" "}
              <strong>Cloud / Sync</strong> panel.
            </li>
            <li>
              Set <strong>Space URL</strong> to <code>{spaceUrl}</code> and paste your{" "}
              <strong>Sync Token</strong> above.
            </li>
            <li>
              Check any local book as <strong>Visible Online</strong> and click{" "}
              <strong>Sync Now</strong>:
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-ink-600">
                <li>Uploads the PDF securely to Cloudinary.</li>
                <li>Extracts the first 25 pages, exact page count, and chapter outline.</li>
                <li>
                  Runs full My Library <strong>AI Fill</strong> (11 Rooms, 26 Life Domains, 7 Life Stages, Outcomes, Curator Note, and ISBN cover art).
                </li>
                <li>
                  Keeps your reading place (page/sentence/word), preferred voice, completed chapters, bookmarks, and annotations synchronized two-way between Desktop and Phone PWA!
                </li>
              </ul>
            </li>
          </ol>
        </section>
      </div>
    </main>
  );
}
