import React from "react";
import { cn } from "../../lib/format";

export type BadgeTone =
  | "normal"
  | "success"
  | "low"
  | "warning"
  | "critical"
  | "out"
  | "danger"
  | "neutral"
  | "primary"
  | "secondary"
  | "outline";

interface BadgeProps {
  children: React.ReactNode;
  tone?: BadgeTone;
  variant?: BadgeTone | string;
  className?: string;
}

const toneMap: Record<string, string> = {
  normal:
    "bg-slate-900/5 text-slate-900 border border-slate-900/12 dark:bg-white/10 dark:text-slate-100 dark:border-white/15",
  success:
    "bg-emerald-500/12 text-emerald-800 border border-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/30",
  low:
    "bg-amber-500/12 text-amber-800 border border-amber-500/25 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/30",
  warning:
    "bg-amber-500/12 text-amber-800 border border-amber-500/25 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/30",
  critical:
    "bg-rose-500/12 text-rose-800 border border-rose-500/25 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-400/30",
  out:
    "bg-rose-500/12 text-rose-800 border border-rose-500/25 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-400/30",
  danger:
    "bg-rose-500/12 text-rose-800 border border-rose-500/25 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-400/30",
  neutral:
    "bg-slate-900/5 text-slate-800 border border-slate-900/12 dark:bg-white/10 dark:text-slate-200 dark:border-white/15",
  primary:
    "bg-slate-900/10 text-slate-900 border border-slate-900/20 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-400/35",
  secondary:
    "bg-slate-900/5 text-slate-800 border border-slate-900/12 dark:bg-white/10 dark:text-slate-200 dark:border-white/15",
  outline:
    "bg-transparent text-slate-900 border border-slate-900/20 dark:text-slate-200 dark:border-white/25",
};

export function Badge({ children, tone, variant, className }: BadgeProps) {
  const activeTone = (variant as string) || tone || "neutral";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        toneMap[activeTone] || toneMap.neutral,
        className
      )}
    >
      {children}
    </span>
  );
}
