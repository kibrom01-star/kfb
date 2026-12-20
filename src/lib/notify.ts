type ToastType = "success" | "error" | "info";

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

type ToastListener = (toasts: ToastItem[]) => void;

let toasts: ToastItem[] = [];
const listeners: Set<ToastListener> = new Set();

function emit() {
  listeners.forEach((listener) => listener([...toasts]));
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  listener([...toasts]);
  return () => {
    listeners.delete(listener);
  };
}

export function notifySuccess(message: string): void {
  const id = Math.random().toString(36).substring(2, 9);
  toasts.push({ id, type: "success", message });
  emit();
  setTimeout(() => {
    removeToast(id);
  }, 4000);
}

export function notifyError(message: string): void {
  const id = Math.random().toString(36).substring(2, 9);
  toasts.push({ id, type: "error", message });
  emit();
  setTimeout(() => {
    removeToast(id);
  }, 5000);
}

export function notifyInfo(message: string): void {
  const id = Math.random().toString(36).substring(2, 9);
  toasts.push({ id, type: "info", message });
  emit();
  setTimeout(() => {
    removeToast(id);
  }, 4000);
}

export function removeToast(id: string): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export const notify = {
  success: notifySuccess,
  error: notifyError,
  info: notifyInfo,
};

