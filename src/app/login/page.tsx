"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Sparkles } from "lucide-react";
import { Header } from "@/components/library/Header";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  onboardUser,
  resetPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from "@/lib/firebase/auth";
import { auth } from "@/lib/firebase/client";

type Mode = "signin" | "signup";

// Friendly translations for Firebase Auth's terse error codes.
function humanizeAuthError(err: unknown): string {
  const raw =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const codeMatch = raw.match(/\(auth\/[a-z0-9-]+\)/);
  const code = codeMatch ? codeMatch[0].slice(1, -1) : "";

  const map: Record<string, string> = {
    "auth/email-already-in-use":
      "An account with that email already exists. Try signing in instead.",
    "auth/invalid-email": "That email doesn't look right.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/wrong-password": "Wrong password. Try again or reset it.",
    "auth/invalid-credential":
      "Email or password is incorrect (or this account doesn't exist).",
    "auth/user-not-found":
      "No account with that email. Sign up if you have an invitation.",
    "auth/user-disabled": "This account has been disabled.",
    "auth/too-many-requests":
      "Too many attempts. Wait a moment and try again.",
    "auth/network-request-failed":
      "Network problem. Check your connection and retry.",
    "auth/popup-closed-by-user": "Google sign-in window was closed.",
    "auth/popup-blocked":
      "Your browser blocked the Google sign-in popup.",
    "auth/operation-not-allowed":
      "This sign-in method isn't enabled. Ask the librarian.",
    "auth/unauthorized-domain":
      "This domain isn't authorized in Firebase. Tell the librarian.",
  };

  if (code && map[code]) return map[code];

  // Fall back to a cleaned-up version of whatever Firebase said.
  const cleaned = raw
    .replace(/^Firebase:\s*/, "")
    .replace(/\s*\(auth\/[a-z0-9-]+\)\.?$/, "")
    .trim();
  return cleaned || "Sign-in failed. Try again.";
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invitedBanner, setInvitedBanner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qMode = params.get("mode");
    const qEmail = params.get("email");
    if (qMode === "signup") {
      setMode("signup");
      setInvitedBanner(true);
    }
    if (qEmail && qEmail.includes("@")) {
      setEmail(qEmail.trim().toLowerCase());
      setInvitedBanner(true);
    }
  }, []);

  async function afterAuth(displayName?: string) {
    const u = auth.currentUser;
    if (!u) throw new Error("No user after auth");
    const token = await u.getIdToken(/* forceRefresh */ true);
    await onboardUser(token, displayName);
    router.push("/library");
  }

  async function handleEmailSubmit() {
    setError(null);
    setNotice(null);
    if (!email || !password) {
      setError("Email and password required");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        await signUpWithEmail(email.trim().toLowerCase(), password);
      } else {
        await signInWithEmail(email.trim().toLowerCase(), password);
      }
      await afterAuth(mode === "signup" ? name : undefined);
    } catch (err: unknown) {
      setError(humanizeAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      await afterAuth();
    } catch (err: unknown) {
      setError(humanizeAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    setError(null);
    if (!email) {
      setError("Enter your email above first");
      return;
    }
    try {
      await resetPassword(email.trim().toLowerCase());
      setNotice("Password reset email sent. Check your inbox.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not send reset";
      setError(msg);
    }
  }

  return (
    <>
      <Header />

      <main className="mx-auto flex max-w-md flex-col gap-6 px-4 py-12 sm:px-6 sm:py-16">
        <div className="text-center">
          <h1 className="font-sans text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            {mode === "signup" ? "Claim your invitation" : "Welcome back"}
          </h1>
          <p className="mt-1.5 text-sm text-ink-500">
            {mode === "signup"
              ? "Sign up with your invited email to open your library."
              : "Sign in to open your reading desk."}
          </p>
        </div>

        <div className="ml-card p-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleEmailSubmit();
            }}
            className="flex flex-col gap-4"
          >
            {invitedBanner && (
              <div className="flex items-center gap-2 rounded-xl border border-forest-600/25 bg-forest-50 px-3.5 py-2.5 text-xs font-medium text-forest-700">
                <Sparkles size={14} className="shrink-0" />
                <span>You&apos;ve been invited! Create a password below or continue with Google.</span>
              </div>
            )}
            {mode === "signup" && (
              <Input
                label="Your Name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Samuel"
                autoComplete="name"
              />
            )}
            <Input
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="reader@example.com"
              autoComplete="email"
            />
            <Input
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
            />

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-xl border border-forest-600/30 bg-forest-50 px-3.5 py-2.5 text-xs text-forest-700">
                {notice}
              </div>
            )}

            <Button type="submit" disabled={busy}>
              {busy
                ? "Working…"
                : mode === "signup"
                  ? "Sign up"
                  : "Sign in"}
            </Button>

            <div className="flex items-center gap-3 py-1">
              <div className="h-px flex-1 bg-ink-500/20" />
              <span className="font-mono text-[0.6rem] uppercase tracking-[0.2em] text-ink-500">
                or
              </span>
              <div className="h-px flex-1 bg-ink-500/20" />
            </div>

            <Button type="button" variant="outline" onClick={handleGoogle} disabled={busy}>
              <Mail size={14} />
              Continue with Google
            </Button>
          </form>
        </div>

        <div className="flex items-center justify-between text-xs text-ink-600">
          <button
            type="button"
            onClick={() => {
              setMode(mode === "signin" ? "signup" : "signin");
              setError(null);
              setNotice(null);
            }}
            className="underline-offset-4 hover:underline"
          >
            {mode === "signin"
              ? "I have an invitation — sign up"
              : "I already have an account — sign in"}
          </button>
          {mode === "signin" && (
            <button
              type="button"
              onClick={handleReset}
              className="underline-offset-4 hover:underline"
            >
              Forgot password?
            </button>
          )}
        </div>
      </main>
    </>
  );
}
