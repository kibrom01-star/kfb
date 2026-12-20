import React, { useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { RefreshCw, ShieldCheck, X } from "lucide-react";
import { notify } from "../../lib/notify";
import { APP_VERSION_LABEL } from "../../lib/version";

export const APP_PWA_CHECK_UPDATE_EVENT = "app:pwa-check-update";
export const APP_PWA_STATUS_EVENT = "app:pwa-status";

export interface PWAUpdateStatusDetail {
  supported: boolean;
  hasRegistration: boolean;
  needRefresh: boolean;
  checking: boolean;
}

export function requestPWAUpdateCheck() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(APP_PWA_CHECK_UPDATE_EVENT));
}

function hasActiveDataEntry(): boolean {
  if (typeof document === "undefined") return false;
  const openModal = document.querySelector(
    '.glass-popup:not(.glass-dropdown-panel), .print-modal-backdrop, div.fixed.inset-0[class*="bg-black"]'
  );
  if (openModal) return true;
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.tagName === "SELECT") &&
    active.closest("form")
  ) {
    return true;
  }
  return false;
}

function emitStatus(detail: PWAUpdateStatusDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<PWAUpdateStatusDetail>(APP_PWA_STATUS_EVENT, { detail }));
}

const PWAUpdateWorker: React.FC = () => {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastAutoCheckRef = useRef<number>(0);
  const [dismissed, setDismissed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        registrationRef.current = registration;
        emitStatus({
          supported: true,
          hasRegistration: true,
          needRefresh: Boolean(registration.waiting),
          checking: false,
        });
      }
    },
    onRegisterError(error) {
      console.warn("Service worker registration error:", error);
    },
  });

  useEffect(() => {
    emitStatus({
      supported: "serviceWorker" in navigator,
      hasRegistration: Boolean(registrationRef.current),
      needRefresh,
      checking,
    });
  }, [needRefresh, checking]);

  useEffect(() => {
    if (!offlineReady) return;
    notify.success(`App ${APP_VERSION_LABEL} is cached for offline use.`);
    setOfflineReady(false);
  }, [offlineReady, setOfflineReady]);

  useEffect(() => {
    if (needRefresh) {
      setDismissed(false);
    }
  }, [needRefresh]);

  useEffect(() => {
    const checkSilently = () => {
      const reg = registrationRef.current;
      if (!reg || !navigator.onLine || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastAutoCheckRef.current < 15 * 60 * 1000) return;
      lastAutoCheckRef.current = now;
      reg.update().catch(() => {});
    };

    window.addEventListener("online", checkSilently);
    document.addEventListener("visibilitychange", checkSilently);
    return () => {
      window.removeEventListener("online", checkSilently);
      document.removeEventListener("visibilitychange", checkSilently);
    };
  }, []);

  useEffect(() => {
    const handleManualCheck = async () => {
      if (needRefresh) {
        setDismissed(false);
        notify.info("A new app update is ready. Tap Update Now when convenient.");
        return;
      }

      if (!navigator.onLine) {
        notify.info("You are currently offline. Connect to the internet to check for app updates.");
        return;
      }

      let reg = registrationRef.current;
      if (!reg && "serviceWorker" in navigator) {
        try {
          reg = (await navigator.serviceWorker.getRegistration()) || null;
          registrationRef.current = reg;
        } catch {
          reg = null;
        }
      }

      if (!reg) {
        notify.info("Offline service worker is initializing. Reload once when online if needed.");
        return;
      }

      setChecking(true);
      try {
        await reg.update();
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (reg.waiting || reg.installing) {
          setDismissed(false);
          notify.info("New version detected. Tap Update Now to apply safely.");
        } else {
          notify.success(`App is up to date (${APP_VERSION_LABEL}).`);
        }
      } catch {
        notify.info("Unable to reach update server right now. Offline functionality remains active.");
      } finally {
        setChecking(false);
      }
    };

    window.addEventListener(APP_PWA_CHECK_UPDATE_EVENT, handleManualCheck);
    return () => {
      window.removeEventListener(APP_PWA_CHECK_UPDATE_EVENT, handleManualCheck);
    };
  }, [needRefresh]);

  if (!needRefresh || dismissed) {
    return null;
  }

  const editingActive = hasActiveDataEntry();

  const handleApplyUpdate = async () => {
    setUpdating(true);
    try {
      await updateServiceWorker(true);
    } catch {
      setUpdating(false);
      notify.error("Could not apply update yet. Please try again.");
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[calc(4rem+env(safe-area-inset-top))] sm:top-4 inset-x-3 sm:left-auto sm:right-4 sm:max-w-sm z-[75] print:hidden no-print"
    >
      <div className="rounded-2xl border border-sky-300/70 dark:border-sky-400/35 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl p-3.5 shadow-2xl text-slate-900 dark:text-slate-100 space-y-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold tracking-tight text-slate-900 dark:text-white">
                App Update Ready
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug mt-0.5">
                {editingActive
                  ? "Finish or save your open entry before updating. Your local records will not be affected."
                  : "A newer version is cached and ready. Your local business records stay safe."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss update notification"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Local data preserved
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDismissed(true);
                setNeedRefresh(true);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              Later
            </button>
            <button
              type="button"
              disabled={updating}
              onClick={handleApplyUpdate}
              className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 hover:bg-black dark:hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
            >
              {updating ? "Updating..." : "Update Now"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const PWAUpdatePrompt: React.FC = () => {
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const handleDevCheck = () => {
      notify.info(`Running development build (${APP_VERSION_LABEL}). Production PWA updates activate after build/deploy.`);
    };
    window.addEventListener(APP_PWA_CHECK_UPDATE_EVENT, handleDevCheck);
    return () => {
      window.removeEventListener(APP_PWA_CHECK_UPDATE_EVENT, handleDevCheck);
    };
  }, []);

  if (import.meta.env.DEV) {
    return null;
  }

  return <PWAUpdateWorker />;
};
