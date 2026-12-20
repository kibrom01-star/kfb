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
        src="/pwa-192x192.png"
        alt={displayName || "Logo"}
        className="h-9 w-9 shrink-0 rounded-lg bg-black object-cover border border-slate-900/15 shadow-sm"
      />

      {!compact && displayName && (
        <div className="leading-tight">
          <div className="text-sm font-black tracking-tight text-slate-900">{displayName}</div>
        </div>
      )}
    </div>
  );
}
