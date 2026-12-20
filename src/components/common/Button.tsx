import React from "react";
import { cn } from "../../lib/format";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link" | "black";
  size?: "default" | "sm" | "lg" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "default", ...props }, ref) => {
    const base =
      "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded text-sm font-semibold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-50 cursor-pointer";

    const variants = {
      default:
        "bg-slate-900 text-white border border-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:border-sky-500 dark:hover:bg-sky-500 dark:text-white",
      destructive:
        "bg-red-700 text-white border border-red-700 hover:bg-red-800 dark:bg-rose-600 dark:border-rose-500 dark:hover:bg-rose-500",
      outline:
        "border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:bg-slate-700 dark:text-slate-100",
      secondary:
        "bg-slate-100 text-slate-900 border border-slate-300 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700 dark:hover:bg-slate-700",
      ghost:
        "hover:bg-slate-100 text-slate-900 dark:text-slate-100 dark:hover:bg-slate-800/80",
      link: "text-blue-700 dark:text-sky-400 underline-offset-4 hover:underline",
      black:
        "bg-slate-100 text-slate-900 border border-slate-300 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700 dark:hover:bg-slate-700",
    };

    const sizes = {
      default: "h-9 px-3.5 py-1.5",
      sm: "h-8 rounded px-3 text-xs",
      lg: "h-10 rounded px-6 text-sm",
      icon: "h-8 w-8 p-0",
    };

    return (
      <button
        ref={ref}
        className={cn(base, variants[variant], sizes[size], className)}
        {...props}
      />
    );
  }
);

Button.displayName = "Button";
