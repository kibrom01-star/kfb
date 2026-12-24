import { cn } from "../../lib/format";
import { useData } from "../../context/DataContext";

interface BrandProps {
  compact?: boolean;
  className?: string;
}

export function Brand({ compact = false, className }: BrandProps) {
  const { company } = useData();
  const displayName = (company?.company_name || "").trim();

  return (
    <div className={cn("flex items-center gap-2.5 select-none", className)}>
      <img
        src="/assets/kfb-logo-accent.png"
        alt={displayName || "KFB logo"}
        draggable={false}
        className="h-8 w-8 shrink-0 bg-transparent object-contain"
      />

      {!compact && displayName && (
        <div className="leading-tight">
          <div className="text-sm font-black tracking-tight text-slate-900">{displayName}</div>
        </div>
      )}
    </div>
  );
}
