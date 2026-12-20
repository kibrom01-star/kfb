import React, { useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { usePWAInstall, useOnlineStatus } from "../../hooks/usePWAInstall";

interface PWAInstallButtonProps {
  variant?: "default" | "drawer" | "settings";
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = "default",
  className,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showAndroidGuide, setShowAndroidGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={[
          "inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer transition whitespace-nowrap min-h-[40px]",
          variant === "drawer"
            ? "w-full bg-white text-slate-950 hover:bg-slate-100 shadow-sm"
            : "bg-slate-900 dark:bg-sky-600 hover:bg-black dark:hover:bg-sky-500 text-white border border-slate-900 dark:border-sky-400/40 shadow-sm",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  if (isAndroid) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowAndroidGuide(true)}
          className={[
            "inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer transition whitespace-nowrap min-h-[40px]",
            variant === "drawer"
              ? "w-full border border-white/25 bg-white/10 text-white hover:bg-white/20"
              : "border border-slate-300 dark:border-slate-700 bg-white/90 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-foreground",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Install on Android</span>
        </button>

        {showAndroidGuide && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="android-install-title"
              className="glass-popup w-full max-w-sm rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3.5 text-slate-900 dark:text-slate-100 shadow-2xl"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-sky-600 text-white flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="android-install-title" className="text-sm font-black uppercase tracking-tight">
                    Install App on Android
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Works completely offline after installation
                  </p>
                </div>
              </div>
              <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed list-decimal pl-4">
                <li>
                  Open this page in <strong>Google Chrome</strong> (or Edge) over HTTPS.
                </li>
                <li>
                  Tap the <strong>⋮ Menu</strong> button at the top-right corner of the browser.
                </li>
                <li>
                  Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>) and confirm{" "}
                  <strong>Install</strong>.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowAndroidGuide(false)}
                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-sky-600 text-xs font-bold text-white hover:bg-black dark:hover:bg-sky-500 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={[
            "inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer transition whitespace-nowrap min-h-[40px]",
            variant === "drawer"
              ? "w-full border border-white/25 bg-white/10 text-white hover:bg-white/20"
              : "border border-slate-300 dark:border-slate-700 bg-white/90 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-foreground",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Install Offline</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              className="glass-popup w-full max-w-sm rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3 text-slate-900 dark:text-slate-100 shadow-2xl"
            >
              <h3 id="ios-install-title" className="text-sm font-black uppercase">
                Install on iPhone / iPad
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari toolbar.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-bold text-foreground hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      title="Offline Mode — Working from local offline storage"
      aria-label="Offline Mode"
      className="fixed bottom-20 md:bottom-3 left-3 z-40 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/60 bg-slate-900/95 px-2.5 py-1 text-[11px] font-bold text-white shadow-lg print:hidden no-print"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
      <span>Offline Mode</span>
    </div>
  );
};
