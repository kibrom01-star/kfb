import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import { auth, googleProvider } from "../lib/firebase";
import { ensureUserWorkspace, joinSharedWorkspaceByOwnerId } from "../lib/firestoreSync";
import { notify } from "../lib/notify";

function isDesktopWebView2Host(): boolean {
  return typeof window !== "undefined" && Boolean((window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview);
}

function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  workspaceId: string | null;
  isWorkspaceOwner: boolean;
  authModalOpen: boolean;
  signingIn: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<boolean>;
  signOutCloud: () => Promise<void>;
  joinWorkspace: (workspaceOwnerId: string) => Promise<{ ok: boolean; error?: string }>;
  switchToPersonalWorkspace: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [isWorkspaceOwner, setIsWorkspaceOwner] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const resolveWorkspace = useCallback(async (firebaseUser: User) => {
    const email = firebaseUser.email;
    if (!email) {
      setWorkspaceId(firebaseUser.uid);
      setIsWorkspaceOwner(true);
      return;
    }
    const { workspaceId: resolvedId, isOwner } = await ensureUserWorkspace({
      uid: firebaseUser.uid,
      email,
      displayName: firebaseUser.displayName || email.split("@")[0] || "Staff",
    });
    setWorkspaceId(resolvedId);
    setIsWorkspaceOwner(isOwner);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        void resolveWorkspace(firebaseUser);
      } else {
        setWorkspaceId(null);
        setIsWorkspaceOwner(true);
      }
      setAuthReady(true);
    });

    // Complete redirect-based sign-in (used as fallback on installed standalone PWAs)
    void getRedirectResult(auth)
      .then(async (cred) => {
        if (cred?.user) {
          await resolveWorkspace(cred.user);
          setAuthModalOpen(false);
          notify.success(`Cloud sync active for ${cred.user.displayName || cred.user.email}.`);
        }
      })
      .catch((err: unknown) => {
        const code = (err as { code?: string })?.code || "";
        if (code === "auth/unauthorized-domain") {
          const host = typeof window !== "undefined" ? window.location.hostname : "this domain";
          notify.error(`Domain "${host}" is not authorized in Firebase Authentication settings.`);
        } else if (code && code !== "auth/popup-closed-by-user") {
          console.error("Redirect sign-in error:", err);
          notify.error(`Google sign-in failed (${code}).`);
        }
      });

    return () => unsubscribe();
  }, [resolveWorkspace]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setSigningIn(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        await resolveWorkspace(cred.user);
        setAuthModalOpen(false);
        notify.success(`Cloud sync active for ${cred.user.displayName || cred.user.email}.`);
        return true;
      }
      return false;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        return false;
      }
      if (
        (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") &&
        isStandalonePwa() &&
        !isDesktopWebView2Host()
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return true;
        } catch (redirectErr) {
          console.error("Redirect fallback error:", redirectErr);
          notify.error("Could not open Google sign-in in standalone mode. Open the app in your browser to sign in once.");
          return false;
        }
      }
      if (code === "auth/unauthorized-domain") {
        const host = typeof window !== "undefined" ? window.location.hostname : "this domain";
        notify.error(`Sign-in blocked: add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`);
        return false;
      }
      if (code === "auth/popup-blocked") {
        notify.error("Pop-up blocked by browser or app host. Allow pop-ups and try again.");
        return false;
      }
      if (code === "auth/network-request-failed") {
        notify.error("No internet connection. The app continues working offline.");
        return false;
      }
      notify.error(code ? `Google sign-in failed (${code}).` : "Google sign-in failed. Please try again.");
      console.error("Google sign-in error:", err);
      return false;
    } finally {
      setSigningIn(false);
    }
  }, [resolveWorkspace]);

  const signOutCloud = useCallback(async () => {
    try {
      await signOut(auth);
      setWorkspaceId(null);
      setIsWorkspaceOwner(true);
      notify.info("Signed out of cloud sync. Local records remain safely stored on this device.");
    } catch (err) {
      console.error("Sign-out error:", err);
      notify.error("Could not sign out right now.");
    }
  }, []);

  const joinWorkspace = useCallback(
    async (workspaceOwnerId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user || !user.email) {
        return { ok: false, error: "Sign in with Google first." };
      }
      const res = await joinSharedWorkspaceByOwnerId({
        workspaceOwnerId,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split("@")[0] || "Staff",
      });
      if (res.ok) {
        setWorkspaceId(workspaceOwnerId.trim());
        setIsWorkspaceOwner(workspaceOwnerId.trim() === user.uid);
        notify.success("Connected to shared workspace. Syncing now...");
      }
      return res;
    },
    [user]
  );

  const switchToPersonalWorkspace = useCallback(async () => {
    if (!user || !user.email) return;
    const res = await joinSharedWorkspaceByOwnerId({
      workspaceOwnerId: user.uid,
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || user.email.split("@")[0] || "Staff",
    });
    if (res.ok) {
      setWorkspaceId(user.uid);
      setIsWorkspaceOwner(true);
      notify.success("Switched back to your personal workspace.");
    }
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        workspaceId,
        isWorkspaceOwner,
        authModalOpen,
        signingIn,
        openAuthModal: () => setAuthModalOpen(true),
        closeAuthModal: () => setAuthModalOpen(false),
        signInWithGoogle,
        signOutCloud,
        joinWorkspace,
        switchToPersonalWorkspace,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
