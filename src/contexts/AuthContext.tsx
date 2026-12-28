"use client";

import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { onAuthStateChanged, User as FirebaseUser } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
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
      }
    });
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsub = onSnapshot(doc(db, "users", firebaseUser.uid), (snap) => {
      const next = snap.exists() ? (snap.data() as UserDoc) : null;
      setUserDoc(next);
      const admin = next?.role === "admin";
      setBooksViewerContext({
        uid: firebaseUser.uid,
        isAdmin: admin,
        canSeeLibrary: admin || next?.can_see_library !== false,
      });
    });
    return unsub;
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
