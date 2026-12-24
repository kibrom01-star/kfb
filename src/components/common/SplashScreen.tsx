import React, { useEffect, useRef, useState } from "react";

interface SplashScreenProps {
  ready: boolean;
}

const LOGO_SRC = "/assets/kfb-logo-accent.png";
const MIN_DISPLAY_MS = 1280;
const MAX_DISPLAY_MS = 3500;
const MORPH_DURATION_MS = 640;
const UNMOUNT_DELAY_MS = 740;
const REDUCED_MOTION_EXIT_MS = 260;

function findVisibleLogoTarget(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const candidates = document.querySelectorAll<HTMLElement>("[data-kfb-logo-target]");
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ ready }) => {
  const logoRef = useRef<HTMLDivElement | null>(null);
  const [minElapsed, setMinElapsed] = useState(false);
  const [forceExit, setForceExit] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isMounted, setIsMounted] = useState(true);
  const [morphTransform, setMorphTransform] = useState<string | null>(null);
  const [logoFadingOut, setLogoFadingOut] = useState(false);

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

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      setLogoFadingOut(true);
      const reducedTimer = window.setTimeout(() => setIsMounted(false), REDUCED_MOTION_EXIT_MS);
      return () => window.clearTimeout(reducedTimer);
    }

    const fromEl = logoRef.current;
    const toEl = findVisibleLogoTarget();

    if (fromEl && toEl) {
      const fromRect = fromEl.getBoundingClientRect();
      const toRect = toEl.getBoundingClientRect();

      if (fromRect.width > 0 && fromRect.height > 0 && toRect.width > 0 && toRect.height > 0) {
        const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
        const dy = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
        const scale = Math.min(toRect.width / fromRect.width, toRect.height / fromRect.height);
        setMorphTransform(`translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`);
      } else {
        setLogoFadingOut(true);
      }
    } else {
      setLogoFadingOut(true);
    }

    const crossfadeTimer = window.setTimeout(() => {
      setLogoFadingOut(true);
    }, MORPH_DURATION_MS - 60);

    const hideTimer = window.setTimeout(() => {
      setIsMounted(false);
    }, UNMOUNT_DELAY_MS);

    return () => {
      window.clearTimeout(crossfadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [isLeaving]);

  if (!isMounted) return null;

  return (
    <div
      role="status"
      aria-label="Loading application"
      aria-live="polite"
      className={`kfb-splash-split fixed inset-0 z-[10000] flex flex-col items-center justify-center select-none print:hidden ${
        isLeaving ? "pointer-events-none" : ""
      }`}
    >
      {/* Backdrop fades out independently so the flying logo stays crisp during exit */}
      <div
        aria-hidden="true"
        className={`kfb-splash-backdrop fixed inset-0 transition-opacity duration-500 ease-out ${
          isLeaving ? "opacity-0" : "opacity-100"
        }`}
      />

      {/* Assembled K (white) | F (red #d64527) | B (white) transparent logo that glides to exact top-bar / sidebar slot */}
      <div
        ref={logoRef}
        className={`relative z-10 w-36 sm:w-44 md:w-48 aspect-[258/256] origin-center will-change-transform ${
          logoFadingOut ? "opacity-0" : "opacity-100"
        }`}
        style={{
          transform: morphTransform ?? "translate3d(0, 0, 0) scale(1)",
          transition: isLeaving
            ? `transform ${MORPH_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease-out`
            : undefined,
        }}
      >
        <img
          src={LOGO_SRC}
          alt="KFB"
          draggable={false}
          className="kfb-slice-k absolute inset-0 w-full h-full object-contain"
        />
        <img
          src={LOGO_SRC}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="kfb-slice-f absolute inset-0 w-full h-full object-contain"
        />
        <img
          src={LOGO_SRC}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="kfb-slice-b absolute inset-0 w-full h-full object-contain"
        />
      </div>

      {/* Loading dots (underline rule removed) */}
      <div
        className={`relative z-10 flex items-center gap-2 mt-7 transition-opacity duration-200 ease-out ${
          isLeaving ? "opacity-0" : "opacity-100"
        }`}
        aria-hidden="true"
      >
        <span className="kfb-loader-dot" />
        <span className="kfb-loader-dot kfb-loader-dot-2" />
        <span className="kfb-loader-dot kfb-loader-dot-3" />
      </div>
    </div>
  );
};
