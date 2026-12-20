import { useNavigate } from "react-router-dom";
import { useData } from "../../context/DataContext";
import { Button } from "./Button";
import { OwnerPinDialog } from "./OwnerPinDialog";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "destructive" | "default";
  requirePin?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "destructive",
  requirePin,
  onConfirm,
}: ConfirmDialogProps) {
  const { company } = useData();
  const navigate = useNavigate();

  const shouldRequirePin = requirePin ?? variant === "destructive";

  if (!open) return null;

  if (shouldRequirePin) {
    return (
      <OwnerPinDialog
        open={open}
        title={title}
        description={description}
        confirmLabel={confirmLabel}
        ownerPin={company?.owner_security_pin}
        requirePin
        danger={variant === "destructive"}
        onSetupPin={() => {
          onOpenChange(false);
          navigate("/settings#manager-security-pin");
        }}
        onCancel={() => onOpenChange(false)}
        onConfirm={() => {
          onConfirm();
          onOpenChange(false);
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto flex items-center justify-center p-4 bg-black/50">
      <div
        className="glass-popup w-full max-w-md my-auto p-4"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between border-b border-slate-300 dark:border-white/15 pb-2.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 uppercase">{title}</h3>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
          >
            Close
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{description}</p>

        <div className="mt-4 pt-3 border-t border-slate-200 dark:border-white/12 flex items-center justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button
            variant={variant === "destructive" ? "destructive" : "default"}
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
