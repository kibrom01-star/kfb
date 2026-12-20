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

const REDIRECT_PENDING_KEY = "app_google_redirect_pending";

function isDesktopWebView2Host(): boolean {
  return typeof window !== "undefined" && Boolean((window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview);
}

function isEmbeddedIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const mq = (query: string) => {
    try {
      return window.matchMedia?.(query).matches === true;
    } catch {
      return false;
    }
  };
  return (
    mq("(display-mode: standalone)") ||
    mq("(display-mode: fullscreen)") ||
    mq("(display-mode: minimal-ui)") ||
    mq("(display-mode: window-controls-overlay)") ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith("android-app://")
  );
}

function isMobileDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isIOSSafariStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return isIOS && isStandalonePwa();
}

function canRedirectSignIn(): boolean {
  return !isEmbeddedIframe() && !isDesktopWebView2Host();
}

function isFirebaseAuthUrl(url: string | URL | undefined): boolean {
  if (!url) return false;
  const value = String(url);
  return value.includes("/__/auth/") || value.includes("accounts.google.com");
}

function writeTabLoadingScreen(tab: Window): void {
  try {
    tab.document.title = "Google Sign-In";
    tab.document.body.style.margin = "0";
    tab.document.body.style.minHeight = "100vh";
    tab.document.body.style.display = "flex";
    tab.document.body.style.alignItems = "center";
    tab.document.body.style.justifyContent = "center";
    tab.document.body.style.fontFamily = "system-ui, -apple-system, sans-serif";
    tab.document.body.style.background = "#1e293b";
    tab.document.body.style.color = "#ffffff";
    tab.document.body.textContent = "Opening Google Sign-In...";
  } catch {
    // Ignore cross-origin or restricted tab write errors
  }
}

/**
 * Forces Firebase signInWithPopup to run inside a full desktop browser tab
 * instead of a sized popup window, while keeping window.opener intact so
 * OAuth completes cleanly without cross-origin redirect storage issues.
 * Opening the tab synchronously inside the click handler also prevents
 * browsers from blocking the window after Firebase's async URL setup.
 */
async function signInWithGoogleInNewTab(): Promise<ReturnType<typeof signInWithPopup>> {
  const preOpenedTab = window.open("", "_blank");
  if (!preOpenedTab) {
    const blockedErr = new Error("New tab blocked") as Error & { code?: string };
    blockedErr.code = "auth/popup-blocked";
    throw blockedErr;
  }

  writeTabLoadingScreen(preOpenedTab);

  const originalOpen = window.open;
  let restored = false;
  let redirectedTab = false;

  const restoreOpen = () => {
    if (!restored) {
      restored = true;
      window.open = originalOpen;
    }
  };

  const safetyTimer = window.setTimeout(restoreOpen, 5000);

  window.open = function patchedOpen(
    url?: string | URL,
    target?: string,
    features?: string
  ): Window | null {
    if (isFirebaseAuthUrl(url)) {
      restoreOpen();
      window.clearTimeout(safetyTimer);
      redirectedTab = true;
      if (preOpenedTab.closed) {
        return null;
      }
      if (target && target !== "_blank" && target !== "_self") {
        try {
          preOpenedTab.name = target;
        } catch {
          // ignore window.name assignment restrictions
        }
      }
      try {
        preOpenedTab.location.replace(String(url));
        preOpenedTab.focus();
      } catch {
        // Fallback: open directly as a new tab without size features
        return originalOpen.call(window, url, "_blank");
      }
      return preOpenedTab;
    }
    return originalOpen.call(window, url, target, features);
  };

  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    if (!redirectedTab && !preOpenedTab.closed) {
      try {
        preOpenedTab.close();
      } catch {
        // ignore close failures
      }
    }
    throw err;
  } finally {
    window.clearTimeout(safetyTimer);
    restoreOpen();
  }
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  workspaceId: string | null;
  isWorkspaceOwner: boolean;
  authModalOpen: boolean;
  signingIn: boolean;
  canUseRedirectSignIn: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<boolean>;
  signInWithGoogleRedirect: () => Promise<boolean>;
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
  const canUseRedirectSignIn = canRedirectSignIn();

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
        try {
          sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        } catch {
          // ignore storage errors
        }
        void resolveWorkspace(firebaseUser);
      } else {
        setWorkspaceId(null);
        setIsWorkspaceOwner(true);
      }
      setAuthReady(true);
    });

    // Complete redirect-based sign-in when explicitly used or on iOS standalone PWAs
    void getRedirectResult(auth)
      .then(async (cred) => {
        let wasPending = false;
        try {
          wasPending = sessionStorage.getItem(REDIRECT_PENDING_KEY) === "1";
          sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        } catch {
          // ignore storage errors
        }
        if (cred?.user) {
          await resolveWorkspace(cred.user);
          setAuthModalOpen(false);
          notify.success(`Cloud sync active for ${cred.user.displayName || cred.user.email}.`);
        } else if (wasPending && !auth.currentUser) {
          const host = typeof window !== "undefined" ? window.location.hostname : "this domain";
          notify.info(
            `Google sign-in did not complete after returning. Use Continue with Google (new tab) or verify "${host}" is in Firebase Authorized domains.`
          );
        }
      })
      .catch((err: unknown) => {
        try {
          sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        } catch {
          // ignore storage errors
        }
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

  const signInWithGoogleRedirect = useCallback(async (): Promise<boolean> => {
    setSigningIn(true);
    try {
      try {
        sessionStorage.setItem(REDIRECT_PENDING_KEY, "1");
      } catch {
        // ignore storage errors
      }
      await signInWithRedirect(auth, googleProvider);
      return true;
    } catch (redirectErr: unknown) {
      try {
        sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      } catch {
        // ignore storage errors
      }
      const code = (redirectErr as { code?: string })?.code || "";
      if (code === "auth/unauthorized-domain") {
        const host = typeof window !== "undefined" ? window.location.hostname : "this domain";
        notify.error(`Sign-in blocked: add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`);
        return false;
      }
      console.error("Redirect sign-in error:", redirectErr);
      notify.error("Could not start Google redirect sign-in. Allow pop-ups or check Firebase Authorized domains.");
      return false;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    // iOS standalone PWAs always block or break pop-ups; go directly via same-tab redirect
    if (isIOSSafariStandalone() && canRedirectSignIn()) {
      return signInWithGoogleRedirect();
    }

    setSigningIn(true);
    const useNewTabDesktopFlow = !isDesktopWebView2Host() && !isMobileDevice();
    try {
      const cred = useNewTabDesktopFlow
        ? await signInWithGoogleInNewTab()
        : await signInWithPopup(auth, googleProvider);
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
        isMobileDevice() &&
        canRedirectSignIn()
      ) {
        // Only auto-fallback to redirect on mobile devices; desktop web stays tab-based
        return signInWithGoogleRedirect();
      }
      if (code === "auth/unauthorized-domain") {
        const host = typeof window !== "undefined" ? window.location.hostname : "this domain";
        notify.error(`Sign-in blocked: add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`);
        return false;
      }
      if (code === "auth/popup-blocked") {
        const host = typeof window !== "undefined" ? window.location.hostname : "this site";
        notify.error(`Browser blocked the new sign-in tab. Allow pop-ups for "${host}" and try again.`);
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
  }, [resolveWorkspace, signInWithGoogleRedirect]);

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
        canUseRedirectSignIn,
        openAuthModal: () => setAuthModalOpen(true),
        closeAuthModal: () => setAuthModalOpen(false),
        signInWithGoogle,
        signInWithGoogleRedirect,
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
