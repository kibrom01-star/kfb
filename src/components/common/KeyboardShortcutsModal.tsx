import React, { useEffect, useState } from "react";
import {
  SHORTCUT_CATEGORY_TITLES,
  type ResolvedShortcutBinding,
  type ShortcutCategory,
  type ShortcutCombo,
  eventToShortcutCombo,
  findConflictingBinding,
  formatComboKeys,
  formatComboLabel,
  useShortcutsConfig,
} from "../../lib/shortcuts";
import { notifySuccess } from "../../lib/notify";

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate?: (path: string) => void;
}

const CATEGORIES: ShortcutCategory[] = ["action", "nav_ops", "nav_more"];

export function KeyboardShortcutsModal({
  open,
  onClose,
  onNavigate,
}: KeyboardShortcutsModalProps) {
  const {
    bindings,
    hasCustomBindings,
    updateShortcutBinding,
    swapOrReplaceShortcutBinding,
    resetShortcutBinding,
    resetAllShortcuts,
  } = useShortcutsConfig();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    targetId: string;
    combo: ShortcutCombo;
    conflict: ResolvedShortcutBinding;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setCaptureError(null);
      setPendingConflict(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !editingId) return;

    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setEditingId(null);
        setCaptureError(null);
        setPendingConflict(null);
        return;
      }

      const combo = eventToShortcutCombo(e);
      if (!combo) {
        if (
          ![
            "AltLeft",
            "AltRight",
            "ControlLeft",
            "ControlRight",
            "ShiftLeft",
            "ShiftRight",
            "MetaLeft",
            "MetaRight",
          ].includes(e.code)
        ) {
          setCaptureError("Use Alt, Ctrl, or a Function key (F1–F12) + key (e.g. Alt+Q, F2).");
        }
        return;
      }

      const conflict = findConflictingBinding(bindings, editingId, combo);
      if (conflict) {
        setCaptureError(null);
        setPendingConflict({
          targetId: editingId,
          combo,
          conflict,
        });
        return;
      }

      updateShortcutBinding(editingId, combo);
      const editedLabel = bindings.find((b) => b.id === editingId)?.label || "Shortcut";
      notifySuccess(`${editedLabel} shortcut updated to ${formatComboLabel(combo)}`);
      setEditingId(null);
      setCaptureError(null);
      setPendingConflict(null);
    };

    window.addEventListener("keydown", handleCaptureKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleCaptureKeyDown, { capture: true });
  }, [open, editingId, bindings, updateShortcutBinding]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60 print:hidden"
      data-shortcut-capturing={editingId ? "true" : "false"}
    >
      <div
        className="glass-popup w-full max-w-3xl my-auto max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded border border-slate-400 text-foreground overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
      >
        <div className="flex items-center justify-between gap-2 p-4 border-b border-border bg-slate-50 dark:bg-slate-800/60 shrink-0">
          <div>
            <h3 className="text-base font-black text-foreground">
              Keyboard Shortcuts — View &amp; Customize
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Click <strong>Edit</strong> on any row and press your new key combination (e.g.{" "}
              <span className="font-mono font-bold">Alt+J</span>,{" "}
              <span className="font-mono font-bold">Ctrl+Shift+N</span>, or{" "}
              <span className="font-mono font-bold">F2</span>)
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasCustomBindings && (
              <button
                type="button"
                onClick={() => {
                  resetAllShortcuts();
                  setEditingId(null);
                  setPendingConflict(null);
                  setCaptureError(null);
                  notifySuccess("All keyboard shortcuts reset to defaults.");
                }}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Reset All
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-5 text-xs">
          {captureError && (
            <div className="p-2.5 rounded border border-amber-400 bg-amber-50 text-amber-900 font-semibold">
              {captureError}
            </div>
          )}

          {pendingConflict && (
            <div className="p-3 rounded border border-amber-400 bg-amber-50 text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold font-mono">{formatComboLabel(pendingConflict.combo)}</span>{" "}
                is already assigned to <strong>{pendingConflict.conflict.label}</strong>.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    swapOrReplaceShortcutBinding(
                      pendingConflict.targetId,
                      pendingConflict.combo,
                      pendingConflict.conflict.id
                    );
                    notifySuccess(
                      `Swapped shortcut ${formatComboLabel(pendingConflict.combo)} cleanly.`
                    );
                    setEditingId(null);
                    setPendingConflict(null);
                  }}
                  className="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-bold hover:bg-black cursor-pointer"
                >
                  Swap Keys
                </button>
                <button
                  type="button"
                  onClick={() => setPendingConflict(null)}
                  className="px-2 py-1 rounded border border-slate-300 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Pick Different Key
                </button>
              </div>
            </div>
          )}

          {CATEGORIES.map((category) => {
            const items = bindings.filter((b) => b.category === category);
            return (
              <div key={category} className="space-y-2">
                <h4 className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                  {SHORTCUT_CATEGORY_TITLES[category]}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {items.map((item) => {
                    const isEditing = editingId === item.id;
                    const keys = formatComboKeys(item.combo);
                    const canNavigate = Boolean(item.route && onNavigate && !editingId);

                    return (
                      <div
                        key={item.id}
                        className={`p-2.5 rounded border transition flex items-start justify-between gap-2.5 ${
                          isEditing
                            ? "border-slate-900 bg-slate-100 dark:bg-slate-800 ring-2 ring-slate-900/20"
                            : "border-border bg-slate-50/70 dark:bg-slate-800/40"
                        }`}
                      >
                        <div
                          onClick={() => {
                            if (canNavigate && item.route && onNavigate) {
                              onNavigate(item.route);
                              onClose();
                            }
                          }}
                          className={`min-w-0 flex-1 ${canNavigate ? "cursor-pointer" : ""}`}
                        >
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-bold text-foreground leading-snug">{item.label}</p>
                            {item.isCustom && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-900 text-white text-[9px] font-black uppercase">
                                Custom
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                            {isEditing
                              ? "Press new shortcut keys now... (Esc to cancel)"
                              : item.secondaryAlias
                              ? `${item.description} · Also: ${item.secondaryAlias}`
                              : item.description}
                          </p>
                        </div>

                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <div className="flex items-center gap-1">
                            {isEditing ? (
                              <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold animate-pulse">
                                Press keys...
                              </span>
                            ) : (
                              keys.map((k, idx) => (
                                <React.Fragment key={`${k}-${idx}`}>
                                  {idx > 0 && (
                                    <span className="text-[10px] text-muted-foreground font-bold">+</span>
                                  )}
                                  <kbd className="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-mono font-black text-foreground shadow-xs">
                                    {k}
                                  </kbd>
                                </React.Fragment>
                              ))
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            {isEditing ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(null);
                                  setCaptureError(null);
                                  setPendingConflict(null);
                                }}
                                className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                              >
                                Cancel
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setCaptureError(null);
                                  setPendingConflict(null);
                                  setEditingId(item.id);
                                }}
                                className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                              >
                                Edit
                              </button>
                            )}
                            {item.isCustom && !isEditing && (
                              <button
                                type="button"
                                onClick={() => {
                                  resetShortcutBinding(item.id);
                                  notifySuccess(`${item.label} reset to default.`);
                                }}
                                className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[10px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-4 py-2.5 border-t border-border bg-slate-50 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground shrink-0">
          <span>
            Saved automatically on this PC. Press <strong className="font-mono text-foreground">Esc</strong> anytime to close modals.
          </span>
          <span className="font-mono font-bold text-foreground">Esc to close</span>
        </div>
      </div>
    </div>
  );
}
