"use client";

import { ReactNode, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { shouldSignOutForMissingUserDoc } from "@/lib/auth-guard";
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
    // Signed in but no Firestore user doc in snapshot yet: confirm once with a direct
    // read so a freshly onboarded invited user whose doc just landed isn't falsely
    // signed out during snapshot propagation, and transient offline errors never log
    // out a valid member. If offline prevented verification, re-verify once back online.
    if (firebaseUser && userDoc === null) {
      let cancelled = false;
      let verifying = false;
      const runVerification = () => {
        if (cancelled || verifying) return;
        verifying = true;
        void shouldSignOutForMissingUserDoc(firebaseUser.uid)
          .then((mustSignOut) => {
            if (cancelled || !mustSignOut) return;
            void signOutUser().finally(() => router.replace("/?invite_required=1"));
          })
          .finally(() => {
            verifying = false;
          });
      };
      runVerification();
      const handleOnline = () => runVerification();
      if (typeof window !== "undefined") {
        window.addEventListener("online", handleOnline);
      }
      return () => {
        cancelled = true;
        if (typeof window !== "undefined") {
          window.removeEventListener("online", handleOnline);
        }
      };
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

  if (loading || !firebaseUser || !userDoc || userDoc.disabled) {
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
