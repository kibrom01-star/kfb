import React, { useState } from "react";
import { Shield, Key, Mail, Lock, ArrowRight, Building2 } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

export const AuthModal: React.FC = () => {
  const { isAuthenticated, adminEmail, login } = useAuth();
  const [emailInput, setEmailInput] = useState(adminEmail);
  const [passwordInput, setPasswordInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      login(emailInput, passwordInput);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4 print:hidden select-none">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shared-auth-title"
        className="app-card w-full max-w-md p-6 sm:p-8 space-y-6 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 shadow-2xl rounded-2xl"
      >
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-slate-900 dark:bg-sky-600 text-white flex items-center justify-center mx-auto shadow-lg">
            <Building2 className="w-7 h-7" aria-hidden="true" />
          </div>
          <div>
            <h1 id="shared-auth-title" className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
              Block Manufacturing Plant
            </h1>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
              Secure Shared Administrator Portal
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <span>Shared Authentication System</span>
          </div>
          <p className="leading-relaxed">
            Enter the administrator-configured email and password to access the company database and records.
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-1">
            Default credentials: <strong className="text-slate-800 dark:text-slate-200">{adminEmail}</strong> / <strong className="text-slate-800 dark:text-slate-200">admin123</strong>
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="app-label font-bold text-slate-700 dark:text-slate-300">
              Administrator Email
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Mail className="w-4 h-4" aria-hidden="true" />
              </span>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="admin@kfb.com"
                className="app-input pl-10 font-medium py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="app-label font-bold text-slate-700 dark:text-slate-300">
              Password
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <Lock className="w-4 h-4" aria-hidden="true" />
              </span>
              <input
                type="password"
                required
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Enter password..."
                className="app-input pl-10 font-mono py-2.5 text-sm"
                autoFocus
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-black dark:hover:bg-sky-500 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-md transition-all active:scale-[0.99]"
          >
            <span>{submitting ? "Authenticating..." : "Sign In to Database"}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>

        <div className="text-center pt-1 border-t border-slate-100 dark:border-slate-800">
          <p className="text-[11px] text-slate-400 dark:text-slate-500 font-medium">
            Offline-capable secure SQLite architecture · All company data preserved on sign-out
          </p>
        </div>
      </div>
    </div>
  );
};
