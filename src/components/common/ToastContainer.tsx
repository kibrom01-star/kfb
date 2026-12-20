import { useEffect, useState } from "react";
import { subscribeToasts, removeToast, ToastItem } from "../../lib/notify";

export function ToastContainer() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    return subscribeToasts((list) => setToasts(list));
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-[calc(0.75rem+env(safe-area-inset-top))] inset-x-3 sm:left-auto sm:right-3 z-[80] flex flex-col gap-2 pointer-events-none sm:max-w-sm sm:w-full print:hidden">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-2 rounded-xl p-2.5 border border-slate-300 dark:border-white/18 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-900 dark:text-slate-100 shadow-lg"
        >
          {toast.type === "success" && (
            <span className="shrink-0 rounded border border-emerald-300 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
              OK
            </span>
          )}
          {toast.type === "error" && (
            <span className="shrink-0 rounded border border-red-300 dark:border-rose-500/35 bg-red-50 dark:bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-800 dark:text-rose-300">
              ERR
            </span>
          )}
          {toast.type === "info" && (
            <span className="shrink-0 rounded border border-blue-300 dark:border-sky-500/35 bg-blue-50 dark:bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-800 dark:text-sky-300">
              INFO
            </span>
          )}
          <div className="flex-1 min-w-0 pt-0.5">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">{toast.message}</p>
          </div>
          <button
            type="button"
            onClick={() => removeToast(toast.id)}
            className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-1.5 py-0.5 border border-slate-300 dark:border-white/15 rounded bg-slate-50 dark:bg-slate-800 cursor-pointer"
          >
            x
          </button>
        </div>
      ))}
    </div>
  );
}

