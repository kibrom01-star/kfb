import React, { useEffect, useState } from "react";

interface SplashScreenProps {
  ready: boolean;
}

const MIN_DISPLAY_MS = 3400;
const MAX_DISPLAY_MS = 6500;
const FADE_DURATION_MS = 700;

export const SplashScreen: React.FC<SplashScreenProps> = ({ ready }) => {
  const [minElapsed, setMinElapsed] = useState(false);
  const [forceExit, setForceExit] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isMounted, setIsMounted] = useState(true);

  useEffect(() => {
    const minTimer = window.setTimeout(() => setMinElapsed(true), MIN_DISPLAY_MS);
    const maxTimer = window.setTimeout(() => setForceExit(true), MAX_DISPLAY_MS);
    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, []);

  useEffect(() => {
    if (!isLeaving && ((ready && minElapsed) || forceExit)) {
      setIsLeaving(true);
    }
  }, [ready, minElapsed, forceExit, isLeaving]);

  useEffect(() => {
    if (!isLeaving) return;
    const hideTimer = window.setTimeout(() => setIsMounted(false), FADE_DURATION_MS);
    return () => window.clearTimeout(hideTimer);
  }, [isLeaving]);

  if (!isMounted) return null;

  return (
    <div
      role="status"
      aria-label="Loading application"
      aria-live="polite"
      className={`kfb-splash-split fixed inset-0 z-[10000] flex flex-col items-center justify-center overflow-hidden select-none print:hidden transition-opacity duration-700 ease-out ${
        isLeaving ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      <div className="relative flex flex-col items-center">
        <div className="relative w-28 h-28 sm:w-36 sm:h-36 lg:w-44 lg:h-44">
          <img
            src="/pwa-512x512.png"
            alt="KFB"
            draggable={false}
            className="kfb-slice-k absolute inset-0 w-full h-full object-contain"
          />
          <img
            src="/pwa-512x512.png"
            alt=""
            aria-hidden="true"
            draggable={false}
            className="kfb-slice-f absolute inset-0 w-full h-full object-contain"
          />
          <img
            src="/pwa-512x512.png"
            alt=""
            aria-hidden="true"
            draggable={false}
            className="kfb-slice-b absolute inset-0 w-full h-full object-contain"
          />
        </div>

        <div className="kfb-slice-rule h-px w-16 sm:w-20 lg:w-24 mt-5 sm:mt-6 lg:mt-7" aria-hidden="true" />

        <div className="flex items-center gap-2 mt-4 sm:mt-5" aria-hidden="true">
          <span className="kfb-loader-dot" />
          <span className="kfb-loader-dot kfb-loader-dot-2" />
          <span className="kfb-loader-dot kfb-loader-dot-3" />
        </div>
      </div>
    </div>
  );
};
