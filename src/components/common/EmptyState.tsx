import React from "react";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-8 text-center border border-dashed border-slate-300 rounded bg-slate-50">
      <p className="text-sm font-bold text-foreground">{title}</p>
      {description && <p className="mt-1 text-xs text-muted-foreground max-w-md">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

