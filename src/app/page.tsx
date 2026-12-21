"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Calendar,
  Headphones,
  Library,
  Stethoscope,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Header } from "@/components/library/Header";

export default function WelcomePage() {
  const { firebaseUser, loading } = useAuth();
  const router = useRouter();

  // Signed-in readers go straight to Today's Desk — zero website landing friction
  useEffect(() => {
    if (!loading && firebaseUser) {
      router.replace("/library");
    }
  }, [firebaseUser, loading, router]);

  return (
    <div className="min-h-screen flex flex-col">
      <Header />

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-xl space-y-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-oxblood-600 text-white shadow-paper-lg">
            <Library size={26} />
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-4xl font-medium tracking-tight text-ink-900 sm:text-5xl">
              Read deeply. Grow whole.
            </h1>
            <p className="mx-auto max-w-md text-base leading-relaxed text-ink-600">
              Your personal reading studio — free neural voice narration,
              diagnostic book prescriptions, daily rhythm, and 1–2 day reading
              sprints.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 text-xs font-medium text-ink-700">
            <span className="ml-chip">
              <Headphones size={13} className="text-oxblood-600" />
              13 Free Neural Voices
            </span>
            <span className="ml-chip">
              <Stethoscope size={13} className="text-oxblood-600" />
              Book Prescriber
            </span>
            <span className="ml-chip">
              <Calendar size={13} className="text-oxblood-600" />
              Timetable &amp; Sprints
            </span>
          </div>

          <div className="pt-2">
            <Link
              href={firebaseUser ? "/library" : "/login"}
              className="inline-flex items-center gap-2 rounded-xl bg-oxblood-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-oxblood-700"
            >
              {firebaseUser ? "Open Your Desk" : "Sign in to Library Studio"}
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
