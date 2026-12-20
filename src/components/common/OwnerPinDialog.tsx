import React, { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "./Button";

interface OwnerPinDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmPhrase?: string;
  ownerPin?: string;
  requirePin?: boolean;
  danger?: boolean;
  onSetupPin?: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function OwnerPinDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  confirmPhrase = "CONFIRM",
  ownerPin,
  requirePin = false,
  danger = false,
  onSetupPin,
  onConfirm,
  onCancel,
}: OwnerPinDialogProps) {
  const [inputVal, setInputVal] = useState("");
  const [error, setError] = useState<string | null>(null);

  const hasPin = Boolean(ownerPin && ownerPin.trim().length > 0);
  const mustConfigurePinFirst = requirePin && !hasPin;
  const expectedPhrase = confirmPhrase.trim().toUpperCase() || "CONFIRM";

  useEffect(() => {
    if (open) {
      setInputVal("");
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mustConfigurePinFirst) {
      onSetupPin?.();
      onCancel();
      return;
    }
    if (hasPin) {
      if (inputVal.trim() !== ownerPin!.trim()) {
        setError("Incorrect Manager Security PIN.");
        return;
      }
    } else {
      if (inputVal.trim().toUpperCase() !== expectedPhrase) {
        setError(`Please type "${expectedPhrase}" to continue.`);
        return;
      }
    }
    setError(null);
    onConfirm();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm print:hidden">
      <div
        className="glass-popup w-full max-w-md rounded-2xl p-5 space-y-4 text-slate-900 dark:text-slate-100"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-900/10 dark:border-white/12">
          <div>
            <h3 className={`text-sm font-black uppercase tracking-tight ${danger ? "text-rose-700 dark:text-rose-400" : "text-slate-900 dark:text-slate-100"}`}>
              {title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{description}</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="px-2 py-0.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer shrink-0"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mustConfigurePinFirst ? (
            <div className="rounded-xl border border-amber-300/80 dark:border-amber-500/35 bg-amber-50/85 dark:bg-amber-500/15 p-3.5 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold">Manager Security PIN Required</p>
                <p className="text-[11px] leading-relaxed opacity-90">
                  Delete, clear, and restore actions are locked behind the Manager Security PIN. Please set a Manager PIN first before proceeding.
                </p>
              </div>
            </div>
          ) : (
            <div>
              <label className="app-label">
                {hasPin
                  ? "Enter Manager Security PIN to continue *"
                  : `Type ${expectedPhrase} to confirm *`}
              </label>
              <input
                type={hasPin ? "password" : "text"}
                autoFocus
                autoComplete="off"
                value={inputVal}
                onChange={(e) => {
                  setInputVal(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={hasPin ? "Enter Manager PIN..." : expectedPhrase}
                className="app-input font-mono font-bold text-sm"
              />
              {error && <p className="text-[11px] font-bold text-rose-700 dark:text-rose-400 mt-1">{error}</p>}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-900/10 dark:border-white/12">
            <Button type="button" variant="outline" onClick={onCancel} className="text-xs">
              Cancel
            </Button>
            {mustConfigurePinFirst ? (
              <Button type="submit" className="text-xs font-bold">
                Set Manager PIN
              </Button>
            ) : (
              <Button
                type="submit"
                variant={danger ? "destructive" : "default"}
                className="text-xs font-bold"
              >
                {confirmLabel}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
