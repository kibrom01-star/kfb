import { APP_DRAFTS_HYDRATED_EVENT, saveKvMirror } from "./draftStorage";

export const BACKUP_EXTRA_STORAGE_KEYS = {
  proformas: "app_proforma_invoices_v1",
  officialLetters: "app_official_letters_v1",
  supplyAgreements: "app_supply_agreements_v1",
  savedPumiceVendors: "app_pumice_saved_vendors_v1",
  priceCalculatorHistory: "app_price_calculator_history",
  hcbValuationRates: "app_hcb_valuation_rates",
  loadedByHistory: "app_loaded_by_history_v1",
  customShortcuts: "app_custom_shortcuts_v1",
} as const;

export const LAST_BACKUP_AT_KEY = "app_last_backup_at";
export const BACKUP_REMINDER_SNOOZED_UNTIL_KEY = "app_backup_snoozed_until";
export const APP_BACKUP_STATUS_CHANGED_EVENT = "app-backup-status-changed";
export const APP_EXTRAS_RESTORED_EVENT = "app-extras-restored";

export const BACKUP_REMINDER_INTERVAL_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BackupExtrasBundle {
  proformas?: unknown[];
  officialLetters?: unknown[];
  supplyAgreements?: unknown[];
  savedPumiceVendors?: unknown[];
  priceCalculatorHistory?: unknown[];
  hcbValuationRates?: Record<string, unknown>;
  loadedByHistory?: unknown[];
  customShortcuts?: Record<string, unknown>;
}

export interface BackupReminderStatus {
  shouldRemind: boolean;
  neverBackedUp: boolean;
  lastBackupAt: string | null;
  daysSinceBackup: number | null;
  isSnoozed: boolean;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage) return storage;
  if (typeof localStorage !== "undefined") return localStorage;
  return null;
}

function safeParseJson<T>(raw: string | null): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export function collectBackupExtras(storage?: StorageLike | null): BackupExtrasBundle {
  const store = resolveStorage(storage);
  if (!store) return {};

  const extras: BackupExtrasBundle = {};

  const proformas = safeParseJson<unknown[]>(store.getItem(BACKUP_EXTRA_STORAGE_KEYS.proformas));
  if (Array.isArray(proformas)) extras.proformas = proformas;

  const officialLetters = safeParseJson<unknown[]>(
    store.getItem(BACKUP_EXTRA_STORAGE_KEYS.officialLetters)
  );
  if (Array.isArray(officialLetters)) extras.officialLetters = officialLetters;

  const supplyAgreements = safeParseJson<unknown[]>(
    store.getItem(BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements)
  );
  if (Array.isArray(supplyAgreements)) extras.supplyAgreements = supplyAgreements;

  const savedPumiceVendors = safeParseJson<unknown[]>(
    store.getItem(BACKUP_EXTRA_STORAGE_KEYS.savedPumiceVendors)
  );
  if (Array.isArray(savedPumiceVendors)) extras.savedPumiceVendors = savedPumiceVendors;

  const priceCalculatorHistory = safeParseJson<unknown[]>(
    store.getItem(BACKUP_EXTRA_STORAGE_KEYS.priceCalculatorHistory)
  );
  if (Array.isArray(priceCalculatorHistory)) {
    extras.priceCalculatorHistory = priceCalculatorHistory;
  }

  const hcbValuationRates = safeParseJson<Record<string, unknown>>(
    store.getItem(BACKUP_EXTRA_STORAGE_KEYS.hcbValuationRates)
  );
  if (hcbValuationRates && typeof hcbValuationRates === "object" && !Array.isArray(hcbValuationRates)) {
    extras.hcbValuationRates = hcbValuationRates;
  }

  const loadedByHistory = safeParseJson<unknown[]>(
    store.getItem(BACKUP_EXTRA_STORAGE_KEYS.loadedByHistory)
  );
  if (Array.isArray(loadedByHistory)) extras.loadedByHistory = loadedByHistory;

  const customShortcuts = safeParseJson<Record<string, unknown>>(
    store.getItem(BACKUP_EXTRA_STORAGE_KEYS.customShortcuts)
  );
  if (customShortcuts && typeof customShortcuts === "object" && !Array.isArray(customShortcuts)) {
    extras.customShortcuts = customShortcuts;
  }

  return extras;
}

export function restoreBackupExtras(
  bundle: Record<string, unknown>,
  options?: { storage?: StorageLike | null; skipMirror?: boolean }
): BackupExtrasBundle {
  const store = resolveStorage(options?.storage);
  const rawExtras =
    bundle.extras && typeof bundle.extras === "object" && !Array.isArray(bundle.extras)
      ? (bundle.extras as Record<string, unknown>)
      : {};

  const pickArray = (key: keyof BackupExtrasBundle): unknown[] | undefined => {
    const candidate = rawExtras[key] ?? bundle[key];
    return Array.isArray(candidate) ? candidate : undefined;
  };

  const pickObject = (key: keyof BackupExtrasBundle): Record<string, unknown> | undefined => {
    const candidate = rawExtras[key] ?? bundle[key];
    return candidate && typeof candidate === "object" && !Array.isArray(candidate)
      ? (candidate as Record<string, unknown>)
      : undefined;
  };

  const restored: BackupExtrasBundle = {};

  const writeArray = (
    prop:
      | "proformas"
      | "officialLetters"
      | "supplyAgreements"
      | "savedPumiceVendors"
      | "priceCalculatorHistory"
      | "loadedByHistory",
    storageKey: string,
    mirror = true
  ) => {
    const val = pickArray(prop);
    if (!val) return;
    restored[prop] = val;
    if (store) {
      try {
        store.setItem(storageKey, JSON.stringify(val));
      } catch {
        // ignore storage quota errors
      }
    }
    if (mirror && !options?.skipMirror && typeof window !== "undefined") {
      saveKvMirror(storageKey, val);
    }
  };

  const writeObject = (
    prop: "hcbValuationRates" | "customShortcuts",
    storageKey: string
  ) => {
    const val = pickObject(prop);
    if (!val) return;
    restored[prop] = val;
    if (store) {
      try {
        store.setItem(storageKey, JSON.stringify(val));
      } catch {
        // ignore storage quota errors
      }
    }
  };

  writeArray("proformas", BACKUP_EXTRA_STORAGE_KEYS.proformas, true);
  writeArray("officialLetters", BACKUP_EXTRA_STORAGE_KEYS.officialLetters, true);
  writeArray("supplyAgreements", BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements, true);
  writeArray("savedPumiceVendors", BACKUP_EXTRA_STORAGE_KEYS.savedPumiceVendors, true);
  writeArray("priceCalculatorHistory", BACKUP_EXTRA_STORAGE_KEYS.priceCalculatorHistory, true);
  writeArray("loadedByHistory", BACKUP_EXTRA_STORAGE_KEYS.loadedByHistory, true);
  writeObject("hcbValuationRates", BACKUP_EXTRA_STORAGE_KEYS.hcbValuationRates);
  writeObject("customShortcuts", BACKUP_EXTRA_STORAGE_KEYS.customShortcuts);

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APP_DRAFTS_HYDRATED_EVENT));
    window.dispatchEvent(new CustomEvent(APP_EXTRAS_RESTORED_EVENT, { detail: restored }));
  }

  return restored;
}

export function recordBackupCompleted(
  nowMs: number = Date.now(),
  storage?: StorageLike | null
): string {
  const iso = new Date(nowMs).toISOString();
  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(LAST_BACKUP_AT_KEY, iso);
      store.removeItem(BACKUP_REMINDER_SNOOZED_UNTIL_KEY);
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APP_BACKUP_STATUS_CHANGED_EVENT));
  }
  return iso;
}

export function snoozeBackupReminder(
  hours: number = 24,
  nowMs: number = Date.now(),
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  if (store) {
    try {
      const untilMs = nowMs + Math.max(1, hours) * 60 * 60 * 1000;
      store.setItem(BACKUP_REMINDER_SNOOZED_UNTIL_KEY, String(untilMs));
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APP_BACKUP_STATUS_CHANGED_EVENT));
  }
}

export function getBackupReminderStatus(params: {
  hasData: boolean;
  nowMs?: number;
  storage?: StorageLike | null;
}): BackupReminderStatus {
  const nowMs = params.nowMs ?? Date.now();
  const store = resolveStorage(params.storage);

  const lastBackupRaw = store?.getItem(LAST_BACKUP_AT_KEY) || null;
  const lastBackupMs = lastBackupRaw ? Date.parse(lastBackupRaw) : NaN;
  const validLastBackup = Number.isFinite(lastBackupMs) && lastBackupMs > 0;

  const snoozedRaw = store?.getItem(BACKUP_REMINDER_SNOOZED_UNTIL_KEY) || null;
  const snoozedMs = snoozedRaw ? Number(snoozedRaw) : NaN;
  const isSnoozed = Number.isFinite(snoozedMs) && snoozedMs > nowMs;

  if (!validLastBackup) {
    return {
      shouldRemind: params.hasData && !isSnoozed,
      neverBackedUp: true,
      lastBackupAt: null,
      daysSinceBackup: null,
      isSnoozed,
    };
  }

  const elapsedMs = Math.max(0, nowMs - lastBackupMs);
  const daysSinceBackup = Math.floor(elapsedMs / MS_PER_DAY);
  const isDue = elapsedMs >= BACKUP_REMINDER_INTERVAL_DAYS * MS_PER_DAY;

  return {
    shouldRemind: params.hasData && isDue && !isSnoozed,
    neverBackedUp: false,
    lastBackupAt: new Date(lastBackupMs).toISOString(),
    daysSinceBackup,
    isSnoozed,
  };
}

export function clearAllBackupExtras(
  options?: { storage?: StorageLike | null; skipMirror?: boolean }
): void {
  const store = resolveStorage(options?.storage);
  const arrayKeys = [
    BACKUP_EXTRA_STORAGE_KEYS.proformas,
    BACKUP_EXTRA_STORAGE_KEYS.officialLetters,
    BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements,
    BACKUP_EXTRA_STORAGE_KEYS.savedPumiceVendors,
    BACKUP_EXTRA_STORAGE_KEYS.priceCalculatorHistory,
    BACKUP_EXTRA_STORAGE_KEYS.loadedByHistory,
  ];
  const objectKeys = [
    BACKUP_EXTRA_STORAGE_KEYS.customShortcuts,
  ];

  if (store) {
    for (const key of [...arrayKeys, ...objectKeys]) {
      try {
        store.removeItem(key);
      } catch {
        // ignore storage errors
      }
    }
  }

  if (!options?.skipMirror && typeof window !== "undefined") {
    for (const key of arrayKeys) {
      saveKvMirror(key, []);
    }
    window.dispatchEvent(new CustomEvent(APP_DRAFTS_HYDRATED_EVENT));
    window.dispatchEvent(new CustomEvent(APP_EXTRAS_RESTORED_EVENT, { detail: {} }));
  }
}
