import React from "react";
import { Cloud, ShieldCheck, Smartphone, WifiOff, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

export const AuthModal: React.FC = () => {
  const {
    authModalOpen,
    closeAuthModal,
    signInWithGoogle,
    signInWithGoogleRedirect,
    canUseRedirectSignIn,
    signingIn,
  } = useAuth();

  if (!authModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 print:hidden"
      onClick={closeAuthModal}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cloud-auth-title"
        onClick={(e) => e.stopPropagation()}
        className="glass-popup w-full max-w-md p-5 sm:p-6 space-y-5 text-slate-900 dark:text-slate-100"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="cloud-auth-title" className="text-base font-black tracking-tight">
                Multi-Device Cloud Sync
              </h2>
              <p className="text-xs text-muted-foreground">
                Keep phones synchronized in real time with offline caching
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
          <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
            <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>Sign in with the same Google account on each phone (or invite staff emails from Settings).</p>
          </div>
          <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
            <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>Entries saved offline queue automatically on the phone and sync once internet returns.</p>
          </div>
          <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>Your existing local records are preserved and synced to your workspace on first login.</p>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-black dark:hover:bg-sky-500 text-white text-sm font-bold flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 shadow-sm transition-colors"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.73h5.51c-.24 1.4-1.66 4.1-5.51 4.1-3.32 0-6.02-2.75-6.02-6.13s2.7-6.13 6.02-6.13c1.89 0 3.15.8 3.87 1.49l2.64-2.54C16.99 3.03 14.8 2 12.17 2 6.65 2 2.17 6.48 2.17 12s4.48 10 10 10c5.77 0 9.6-4.06 9.6-9.77 0-.66-.07-1.15-.42-1.13z"
              />
            </svg>
            <span>{signingIn ? "Connecting..." : "Continue with Google"}</span>
          </button>

          {canUseRedirectSignIn && (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogleRedirect()}
              className="w-full py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer disabled:opacity-60"
            >
              Use Same-Tab Redirect Sign-In
            </button>
          )}

          <button
            type="button"
            onClick={closeAuthModal}
            className="w-full py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            Keep Working Offline Only
          </button>
        </div>
      </div>
    </div>
  );
};
