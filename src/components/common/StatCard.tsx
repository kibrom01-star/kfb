import { cn } from "../../lib/format";

export type StatTone = "primary" | "success" | "warning" | "danger" | "muted";

interface StatCardProps {
  label: string;
  value: string | number;
  sub?: string;
  tone?: StatTone;
  className?: string;
}

const toneMap: Record<StatTone, { value: string }> = {
  primary: {
    value: "text-primary",
  },
  success: {
    value: "text-emerald-700",
  },
  warning: {
    value: "text-amber-700",
  },
  danger: {
    value: "text-red-700",
  },
  muted: {
    value: "text-muted-foreground",
  },
};

export function StatCard({ label, value, sub, tone = "primary", className }: StatCardProps) {
  const currentTone = toneMap[tone] || toneMap.primary;

  return (
    <div className={cn("app-card p-3.5", className)}>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className={cn("mt-1 truncate text-xl font-black tabular-nums tracking-tight", currentTone.value)}>
          {value}
        </p>
        {sub && <p className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

