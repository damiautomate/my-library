"use client";

import { ReactNode, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { signOutUser } from "@/lib/firebase/auth";

interface AuthGuardProps {
  children: ReactNode;
  requireAdmin?: boolean;
}

export function AuthGuard({ children, requireAdmin = false }: AuthGuardProps) {
  const { firebaseUser, userDoc, loading, isAdmin } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!firebaseUser) {
      router.replace("/login");
      return;
    }
    // Signed in but no Firestore user doc means the allowlist rejected them
    // (or their account wasn't onboarded). Sign out cleanly so we never loop.
    if (firebaseUser && userDoc === null) {
      void signOutUser().finally(() => router.replace("/?invite_required=1"));
      return;
    }
    // Suspended by an admin → sign out, then back to landing
    if (userDoc?.disabled) {
      void signOutUser().finally(() => router.replace("/?suspended=1"));
      return;
    }
    if (requireAdmin && !isAdmin) {
      router.replace("/library");
    }
  }, [firebaseUser, userDoc, loading, isAdmin, requireAdmin, router]);

  if (loading || !firebaseUser || !userDoc) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className="font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-500">
          Opening the doors…
        </p>
      </div>
    );
  }

  if (requireAdmin && !isAdmin) return null;

  return <>{children}</>;
}
