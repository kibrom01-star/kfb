"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/format";

export type LiquidGlassTheme = "system" | "light" | "dark";

export interface LiquidGlassTabBarProps {
  /** Labels for the tabs (supports 4-5 tabs; defaults to 5 tabs). */
  labels?: string[];
  /** Optional custom icon nodes matching the order of `labels`. */
  icons?: ReactNode[];
  /** Theme mode: syncs with OS / document light/dark when set to "system" (default). */
  theme?: LiquidGlassTheme;
  /** Tab selected on mount when uncontrolled. */
  defaultIndex?: number;
  /** Controlled active tab index. */
  activeIndex?: number;
  /** Called when the active tab changes. */
  onChange?: (index: number) => void;
  /** Called whenever a tab is pressed (even if already active). */
  onTabPress?: (index: number) => void;
  /** Layout variant kept for API compatibility ("dock" for compact mobile bottom bar). */
  variant?: "dock" | "stage";
  /** Optional background image prop kept for backward compatibility. */
  backgroundImage?: string;
  /** Optional pill opacity override (clamped to 0.15 - 0.25 for iOS 26 Liquid Glass). */
  pillOpacity?: number;
  className?: string;
}

interface SpringState {
  pos: number;
  vel: number;
  target: number;
}

function DefaultGlassIcon({ label, index }: { label: string; index: number }) {
  const key = label.toLowerCase();

  if (key.includes("home") || index === 0) {
    return (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-5.5a1.5 1.5 0 0 1 3 0V21H18a1 1 0 0 0 1-1V9.5" />
      </svg>
    );
  }

  if (key.includes("sale") || key.includes("receipt")) {
    return (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 3h16v18l-3-2-2.5 2L12 19l-2.5 2L7 19l-3 2V3Z" />
        <path d="M8 8h8M8 12h6" />
      </svg>
    );
  }

  if (key.includes("prod") || key.includes("factory")) {
    return (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 20h20V9l-6 4V9l-6 4V4H2v16Z" />
      </svg>
    );
  }

  if (key.includes("pumice") || key.includes("layer") || key.includes("stock")) {
    return (
      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
        <path d="m3 12 9 4.5 9-4.5" />
        <path d="m3 16.5 9 4.5 9-4.5" />
      </svg>
    );
  }

  return (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="4" x2="20" y1="7" y2="7" />
      <line x1="4" x2="20" y1="12" y2="12" />
      <line x1="4" x2="20" y1="17" y2="17" />
    </svg>
  );
}

export function useLiquidGlassDark(theme: LiquidGlassTheme = "system"): boolean {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (theme === "dark") return true;
    if (theme === "light") return false;
    if (typeof document !== "undefined" && document.documentElement.classList.contains("dark")) {
      return true;
    }
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  });

  useEffect(() => {
    if (theme === "dark") {
      setIsDark(true);
      return;
    }
    if (theme === "light") {
      setIsDark(false);
      return;
    }

    const syncTheme = () => {
      const hasDarkClass = document.documentElement.classList.contains("dark");
      const prefersDark =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      setIsDark(hasDarkClass || prefersDark);
    };

    syncTheme();

    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    mq?.addEventListener?.("change", syncTheme);

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      mq?.removeEventListener?.("change", syncTheme);
      observer.disconnect();
    };
  }, [theme]);

  return isDark;
}

export function getLiquidGlassSurfaceStyle(isDark: boolean, opacity = 0.68): CSSProperties {
  const baseFill = Math.max(0.58, Math.min(0.84, opacity < 0.4 ? (isDark ? 0.72 : 0.68) : opacity));
  return {
    WebkitBackdropFilter: "blur(20px) saturate(185%)",
    backdropFilter: "blur(20px) saturate(185%)",
    backgroundColor: isDark
      ? `rgba(15, 23, 42, ${baseFill})`
      : `rgba(255, 255, 255, ${baseFill})`,
    border: isDark
      ? "1px solid rgba(255, 255, 255, 0.20)"
      : "1px solid rgba(255, 255, 255, 0.75)",
    boxShadow: isDark
      ? [
          "inset 0 1px 0 0 rgba(255, 255, 255, 0.28)",
          "inset 0 -1px 0 0 rgba(255, 255, 255, 0.08)",
          "0 14px 34px -8px rgba(0, 0, 0, 0.55)",
          "0 4px 12px -2px rgba(0, 0, 0, 0.35)",
        ].join(", ")
      : [
          "inset 0 1px 0 0 rgba(255, 255, 255, 0.78)",
          "inset 0 -1px 0 0 rgba(255, 255, 255, 0.24)",
          "0 14px 34px -8px rgba(15, 23, 42, 0.20)",
          "0 4px 12px -2px rgba(15, 23, 42, 0.09)",
        ].join(", "),
  };
}

export function LiquidGlassTabBar({
  labels = ["Home", "Sales", "Production", "Pumice", "Menu"],
  icons,
  theme = "system",
  defaultIndex = 0,
  activeIndex: controlledIndex,
  pillOpacity = 0.2,
  onChange,
  onTabPress,
  className = "",
}: LiquidGlassTabBarProps) {
  const count = Math.max(1, labels.length);
  const clampIndex = (idx: number) => Math.max(0, Math.min(count - 1, idx));

  const [uncontrolledIndex, setUncontrolledIndex] = useState(() => clampIndex(defaultIndex));
  const activeIndex = controlledIndex !== undefined ? clampIndex(controlledIndex) : uncontrolledIndex;

  const isDark = useLiquidGlassDark(theme);

  const pillRef = useRef<HTMLDivElement>(null);
  const springRef = useRef<SpringState>({
    pos: activeIndex,
    vel: 0,
    target: activeIndex,
  });
  const rafRef = useRef<number>(0);

  // Transform-only spring animation loop (zero layout reads or geometric writes)
  useEffect(() => {
    const pillEl = pillRef.current;
    if (!pillEl) return;

    const spring = springRef.current;
    spring.target = activeIndex;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const applyTransform = (pos: number, vel: number) => {
      // Subtle liquid stretch along movement direction using scaleX/scaleY only
      const speed = Math.min(1, Math.abs(vel) * 0.045);
      const scaleX = 1 + speed * 0.14;
      const scaleY = 1 - speed * 0.06;
      pillEl.style.transform = `translate3d(${pos * 100}%, 0, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;
    };

    if (prefersReducedMotion) {
      spring.pos = activeIndex;
      spring.vel = 0;
      applyTransform(activeIndex, 0);
      return;
    }

    cancelAnimationFrame(rafRef.current);

    let lastTime = performance.now();
    // Stiff, critically-slightly-underdamped iOS spring feel
    const stiffness = 340;
    const damping = 26;

    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const displacement = spring.pos - spring.target;
      const springForce = -stiffness * displacement;
      const dampingForce = -damping * spring.vel;
      const accel = springForce + dampingForce;

      spring.vel += accel * dt;
      spring.pos += spring.vel * dt;

      const settled =
        Math.abs(spring.pos - spring.target) < 0.0008 &&
        Math.abs(spring.vel) < 0.002;

      if (settled) {
        spring.pos = spring.target;
        spring.vel = 0;
        applyTransform(spring.pos, 0);
        return;
      }

      applyTransform(spring.pos, spring.vel);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, [activeIndex]);

  const handleSelect = (idx: number) => {
    const clamped = clampIndex(idx);
    if (controlledIndex === undefined) {
      setUncontrolledIndex(clamped);
    }
    if (clamped !== activeIndex) {
      onChange?.(clamped);
    }
    onTabPress?.(clamped);
  };

  // Keep translucent frosted fill readable across browsers and standalone WebViews
  const baseFill = Math.max(0.58, Math.min(0.84, pillOpacity < 0.4 ? (isDark ? 0.72 : 0.68) : pillOpacity));
  const dockStyle = getLiquidGlassSurfaceStyle(isDark, baseFill);

  const pillStyle: CSSProperties = {
    width: `${100 / count}%`,
    transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
    willChange: "transform",
    WebkitBackdropFilter: "blur(16px) saturate(180%)",
    backdropFilter: "blur(16px) saturate(180%)",
    background: isDark
      ? "linear-gradient(180deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.14) 100%)"
      : "linear-gradient(180deg, rgba(255, 255, 255, 0.92) 0%, rgba(241, 245, 249, 0.78) 100%)",
    boxShadow: isDark
      ? [
          "inset 0 1.5px 1px 0 rgba(255, 255, 255, 0.44)",
          "inset 0 -1px 1px 0 rgba(255, 255, 255, 0.14)",
          "0 6px 16px -4px rgba(0, 0, 0, 0.42)",
        ].join(", ")
      : [
          "inset 0 1.5px 1px 0 rgba(255, 255, 255, 0.90)",
          "inset 0 -1px 1px 0 rgba(255, 255, 255, 0.35)",
          "0 6px 16px -4px rgba(15, 23, 42, 0.16)",
        ].join(", "),
  };

  return (
    <div
      className={cn(
        "relative mx-auto w-full max-w-[428px] rounded-full p-1.5 select-none touch-pan-y",
        className
      )}
      style={dockStyle}
    >
      <div
        className="relative grid items-center"
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      >
        {/* Spring-animated sliding glass pill (transform only, no layout thrash) */}
        <div
          ref={pillRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 rounded-full"
          style={pillStyle}
        />

        {labels.map((label, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              key={`${label}-${idx}`}
              type="button"
              aria-pressed={isActive}
              aria-label={label}
              onClick={() => handleSelect(idx)}
              className={cn(
                "relative z-10 flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 cursor-pointer select-none",
                "transition-[color,transform,opacity] duration-200 ease-out",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-1",
                "active:scale-95",
                isDark
                  ? isActive
                    ? "text-white"
                    : "text-white/70 hover:text-white/95"
                  : isActive
                    ? "text-slate-950"
                    : "text-slate-800/75 hover:text-slate-950"
              )}
            >
              <span
                className={cn(
                  "flex h-[19px] w-[19px] items-center justify-center transition-transform duration-200 ease-out",
                  isActive ? "scale-105 -translate-y-[1px]" : "scale-100"
                )}
              >
                {icons?.[idx] ?? <DefaultGlassIcon label={label} index={idx} />}
              </span>
              <span
                className={cn(
                  "max-w-full truncate whitespace-nowrap text-[10px] leading-[12px] tracking-tight transition-opacity duration-200",
                  isActive ? "font-bold opacity-100" : "font-semibold opacity-80"
                )}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface LiquidGlassArrowToggleProps {
  open: boolean;
  onClick: () => void;
  theme?: LiquidGlassTheme;
  opacity?: number;
  className?: string;
}

export function LiquidGlassArrowToggle({
  open,
  onClick,
  theme = "system",
  opacity = 0.2,
  className = "",
}: LiquidGlassArrowToggleProps) {
  const isDark = useLiquidGlassDark(theme);
  const surfaceStyle = getLiquidGlassSurfaceStyle(isDark, opacity);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={open ? "Hide mobile navigation bar" : "Open mobile navigation bar"}
      aria-expanded={open}
      aria-pressed={open}
      title={open ? "Hide navigation bar" : "Open navigation bar"}
      style={surfaceStyle}
      className={cn(
        "w-11 h-11 rounded-full flex items-center justify-center cursor-pointer select-none",
        "transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-1",
        isDark ? "text-white" : "text-slate-950",
        className
      )}
    >
      <svg
        className={cn(
          "w-5 h-5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          open ? "rotate-180" : "rotate-0"
        )}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m18 15-6-6-6 6" />
      </svg>
    </button>
  );
}

export default LiquidGlassTabBar;
