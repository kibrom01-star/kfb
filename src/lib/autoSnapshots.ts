export const AUTO_SNAPSHOTS_STORAGE_KEY = "app_auto_snapshots_v1";
export const APP_SNAPSHOTS_CHANGED_EVENT = "app-auto-snapshots-changed";
export const MAX_AUTO_SNAPSHOTS = 5;

export interface AutoSnapshotMeta {
  id: string;
  createdAt: string;
  reason: string;
  recordCount: number;
  sizeBytes: number;
}

interface StoredAutoSnapshot extends AutoSnapshotMeta {
  payloadJson: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage) return storage;
  if (typeof localStorage !== "undefined") return localStorage;
  return null;
}

function readAllStored(storage?: StorageLike | null): StoredAutoSnapshot[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(AUTO_SNAPSHOTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredAutoSnapshot =>
        Boolean(item && typeof item.id === "string" && typeof item.payloadJson === "string")
    );
  } catch {
    return [];
  }
}

function writeAllStored(list: StoredAutoSnapshot[], storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  let candidate = list.slice(0, MAX_AUTO_SNAPSHOTS);
  while (candidate.length > 0) {
    try {
      store.setItem(AUTO_SNAPSHOTS_STORAGE_KEY, JSON.stringify(candidate));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(APP_SNAPSHOTS_CHANGED_EVENT));
      }
      return true;
    } catch {
      // Storage quota tight: drop oldest snapshot and retry
      candidate = candidate.slice(0, candidate.length - 1);
    }
  }
  return false;
}

export function countSnapshotRecords(bundle: Record<string, unknown>): number {
  const keys = [
    "customers",
    "orders",
    "productions",
    "sales",
    "payments",
    "materialPurchases",
    "pumicePurchases",
    "expenses",
    "labourPayments",
    "vatPurchases",
    "payrollTaxes",
    "taxSettlements",
    "manualVatSales",
    "internalTransfers",
    "pumiceTransactions",
    "proformaInvoices",
    "officialLetters",
    "supplyAgreements",
  ];
  return keys.reduce((sum, key) => {
    const val = bundle[key];
    return sum + (Array.isArray(val) ? val.length : 0);
  }, 0);
}

export function listAutoSnapshots(storage?: StorageLike | null): AutoSnapshotMeta[] {
  return readAllStored(storage).map(({ id, createdAt, reason, recordCount, sizeBytes }) => ({
    id,
    createdAt,
    reason,
    recordCount,
    sizeBytes,
  }));
}

export function saveAutoSnapshot(
  reason: string,
  bundle: Record<string, unknown>,
  options?: { storage?: StorageLike | null; minIntervalMs?: number }
): AutoSnapshotMeta | null {
  const recordCount = countSnapshotRecords(bundle);
  if (recordCount === 0) return null;

  const existing = readAllStored(options?.storage);
  const now = Date.now();
  const minIntervalMs = options?.minIntervalMs ?? 0;
  if (minIntervalMs > 0 && existing.length > 0) {
    const lastTs = Date.parse(existing[0].createdAt);
    if (Number.isFinite(lastTs) && now - lastTs < minIntervalMs) {
      return null;
    }
  }

  const payloadJson = JSON.stringify(bundle);
  const entry: StoredAutoSnapshot = {
    id: `snap-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date(now).toISOString(),
    reason,
    recordCount,
    sizeBytes: payloadJson.length,
    payloadJson,
  };

  const next = [entry, ...existing].slice(0, MAX_AUTO_SNAPSHOTS);
  const ok = writeAllStored(next, options?.storage);
  if (!ok) return null;
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    reason: entry.reason,
    recordCount: entry.recordCount,
    sizeBytes: entry.sizeBytes,
  };
}

export function getAutoSnapshotPayload(
  id: string,
  storage?: StorageLike | null
): string | null {
  const found = readAllStored(storage).find((s) => s.id === id);
  return found ? found.payloadJson : null;
}

export function deleteAutoSnapshot(id: string, storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  const next = readAllStored(store).filter((s) => s.id !== id);
  if (next.length === 0) {
    try {
      store.removeItem(AUTO_SNAPSHOTS_STORAGE_KEY);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(APP_SNAPSHOTS_CHANGED_EVENT));
      }
    } catch {
      // ignore
    }
    return;
  }
  writeAllStored(next, store);
}
