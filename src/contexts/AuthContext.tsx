"use client";

import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { onAuthStateChanged, User as FirebaseUser } from "firebase/auth";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/client";
import { setBooksViewerContext } from "@/lib/books";
import type { UserDoc } from "@/lib/types";

interface AuthState {
  /** Firebase auth user, null when signed out, undefined while loading. */
  firebaseUser: FirebaseUser | null | undefined;
  /** Firestore user document (role, display name, etc.). */
  userDoc: UserDoc | null | undefined;
  /** True until both auth and the user doc have resolved. */
  loading: boolean;
  /** Convenience flag. */
  isAdmin: boolean;
  /** True if the user can see the shared library catalog (`status === "published"`). */
  canSeeLibrary: boolean;
  /** True if the user is allowed to upload personal books. */
  canAddBooks: boolean;
}

const AuthCtx = createContext<AuthState>({
  firebaseUser: undefined,
  userDoc: undefined,
  loading: true,
  isAdmin: false,
  canSeeLibrary: false,
  canAddBooks: false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<
    FirebaseUser | null | undefined
  >(undefined);
  const [userDoc, setUserDoc] = useState<UserDoc | null | undefined>(undefined);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      if (!u) {
        setUserDoc(null);
        setBooksViewerContext({ uid: null, isAdmin: false, canSeeLibrary: false });
      } else {
        // Reset to loading (undefined) while switching from signed-out -> signed-in
        // so AuthGuard NEVER mistakes stale `null` for a missing Firestore member doc!
        setUserDoc(undefined);
      }
    });
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    let active = true;
    const applyDoc = (next: UserDoc | null) => {
      if (!active) return;
      setUserDoc(next);
      const admin = next?.role === "admin";
      setBooksViewerContext({
        uid: firebaseUser.uid,
        isAdmin: admin,
        canSeeLibrary: admin || next?.can_see_library !== false,
      });
    };
    const userRef = doc(db, "users", firebaseUser.uid);
    const unsub = onSnapshot(
      userRef,
      (snap) => {
        applyDoc(snap.exists() ? (snap.data() as UserDoc) : null);
      },
      (err) => {
        console.warn("[auth] users/{uid} snapshot error, trying one-shot getDoc:", err);
        void getDoc(userRef)
          .then((snap) => applyDoc(snap.exists() ? (snap.data() as UserDoc) : null))
          .catch(() => {
            // Leave existing state intact if offline; AuthGuard won't falsely sign out
          });
      },
    );
    return () => {
      active = false;
      unsub();
    };
  }, [firebaseUser]);

  const loading = firebaseUser === undefined || (firebaseUser !== null && userDoc === undefined);
  const isAdmin = userDoc?.role === "admin";
  const canSeeLibrary = isAdmin || userDoc?.can_see_library !== false;
  const canAddBooks = isAdmin || userDoc?.can_add_books === true;

  return (
    <AuthCtx.Provider
      value={{
        firebaseUser,
        userDoc,
        loading,
        isAdmin,
        canSeeLibrary,
        canAddBooks,
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth(): AuthState {
  return useContext(AuthCtx);
}
