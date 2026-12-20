import { desktopBridge } from "./desktopBridge";

export const FORM_DRAFTS_STORAGE_KEY = "app_form_drafts_v1";
export const APP_DRAFTS_CHANGED_EVENT = "app-drafts-changed";
export const APP_DRAFTS_HYDRATED_EVENT = "app-drafts-hydrated";

export const KV_MIRROR_KEYS = [
  "app_proforma_invoices_v1",
  "app_official_letters_v1",
  "app_supply_agreements_v1",
  "app_pumice_saved_vendors_v1",
  "app_price_calculator_history",
  "app_loaded_by_history_v1",
  "app_custom_shortcuts_v1",
] as const;

export type DraftKey =
  | "price_calculator"
  | "proforma_invoice"
  | "official_letter"
  | "sale_form"
  | "order_form"
  | "order_dispatch"
  | "production_form"
  | "material_purchase"
  | "pumice_purchase"
  | "expense_form"
  | "cement_other_use"
  | "customer_form";

export interface DraftMeta {
  label: string;
  route: string;
}

export const DRAFT_META: Record<DraftKey, DraftMeta> = {
  price_calculator: { label: "Price Calculator", route: "/price-calculator" },
  proforma_invoice: { label: "Proforma Invoice", route: "/proforma" },
  official_letter: { label: "Official Letter", route: "/letters" },
  sale_form: { label: "Sale Invoice", route: "/sales" },
  order_form: { label: "Customer Order", route: "/orders" },
  order_dispatch: { label: "Order Dispatch", route: "/orders" },
  production_form: { label: "Production Run", route: "/production" },
  material_purchase: { label: "Material Purchase", route: "/material-purchase" },
  pumice_purchase: { label: "Pumice Purchase", route: "/pumice-purchase" },
  expense_form: { label: "Expense Voucher", route: "/expenses" },
  cement_other_use: { label: "Cement Other Use", route: "/cement-other-use" },
  customer_form: { label: "Customer Profile", route: "/customers" },
};

export interface DraftEnvelope<T = any> {
  key: DraftKey;
  label: string;
  route: string;
  isOpen: boolean;
  updatedAt: number;
  summary?: string;
  data: T;
}

type DraftMap = Partial<Record<DraftKey, DraftEnvelope<any>>>;

let sqliteSyncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingDraftsForSqlite: DraftMap | null = null;

function readLocalDraftMap(): DraftMap {
  try {
    const raw = localStorage.getItem(FORM_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function flushDraftsToSqlite(map: DraftMap) {
  if (!desktopBridge.isDesktop()) return;
  pendingDraftsForSqlite = null;
  if (sqliteSyncTimer) {
    clearTimeout(sqliteSyncTimer);
    sqliteSyncTimer = null;
  }
  desktopBridge
    .saveEntity("kv_store", {
      key: FORM_DRAFTS_STORAGE_KEY,
      value: JSON.stringify(map),
    })
    .catch(() => {});
}

function scheduleSqliteSync(map: DraftMap) {
  if (!desktopBridge.isDesktop()) return;
  pendingDraftsForSqlite = map;
  if (sqliteSyncTimer) {
    clearTimeout(sqliteSyncTimer);
  }
  sqliteSyncTimer = setTimeout(() => {
    if (pendingDraftsForSqlite) {
      flushDraftsToSqlite(pendingDraftsForSqlite);
    }
  }, 180);
}

function writeDraftMap(map: DraftMap, immediateSqlite = false) {
  try {
    localStorage.setItem(FORM_DRAFTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APP_DRAFTS_CHANGED_EVENT));
  }

  if (immediateSqlite) {
    flushDraftsToSqlite(map);
  } else {
    scheduleSqliteSync(map);
  }
}

if (typeof window !== "undefined") {
  const flushPending = () => {
    if (pendingDraftsForSqlite) {
      flushDraftsToSqlite(pendingDraftsForSqlite);
    }
  };
  window.addEventListener("beforeunload", flushPending);
  window.addEventListener("pagehide", flushPending);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushPending();
    }
  });
}

export function loadDraft<T = any>(key: DraftKey): DraftEnvelope<T> | null {
  const map = readLocalDraftMap();
  const entry = map[key];
  if (!entry || typeof entry !== "object") return null;
  return entry as DraftEnvelope<T>;
}

export function saveDraft<T = any>(
  key: DraftKey,
  data: T,
  options?: { isOpen?: boolean; summary?: string; immediateSqlite?: boolean }
) {
  const meta = DRAFT_META[key];
  const map = readLocalDraftMap();
  map[key] = {
    key,
    label: meta.label,
    route: meta.route,
    isOpen: options?.isOpen ?? true,
    updatedAt: Date.now(),
    summary: options?.summary,
    data,
  };
  writeDraftMap(map, Boolean(options?.immediateSqlite));
}

export function clearDraft(key: DraftKey) {
  const map = readLocalDraftMap();
  if (!(key in map)) return;
  delete map[key];
  writeDraftMap(map, true);
}

export function clearAllDrafts(storage?: { removeItem(key: string): void } | null) {
  pendingDraftsForSqlite = null;
  if (sqliteSyncTimer) {
    clearTimeout(sqliteSyncTimer);
    sqliteSyncTimer = null;
  }

  const targetStorage = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (targetStorage) {
    try {
      targetStorage.removeItem(FORM_DRAFTS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APP_DRAFTS_CHANGED_EVENT));
    window.dispatchEvent(new CustomEvent(APP_DRAFTS_HYDRATED_EVENT));
  }

  flushDraftsToSqlite({});
}

export function getRecoverableModalDrafts(): DraftEnvelope<any>[] {
  const map = readLocalDraftMap();
  return Object.values(map)
    .filter((entry): entry is DraftEnvelope<any> => Boolean(entry && entry.isOpen))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Mirror critical standalone localStorage collections (Proformas, Letters, Price Calculator history)
 * into Desktop SQLite kv_store so they also survive browser cache loss or unexpected PC shutdowns.
 */
export function saveKvMirror(storageKey: string, value: unknown) {
  if (!desktopBridge.isDesktop()) return;
  try {
    desktopBridge
      .saveEntity("kv_store", {
        key: storageKey,
        value: JSON.stringify(value),
      })
      .catch(() => {});
  } catch {
    // ignore serialization error
  }
}

/**
 * Hydrate drafts & standalone kv_store collections recovered from Desktop SQLite on startup.
 */
export function hydrateDraftsAndKvFromDesktop(dbData: Record<string, any>) {
  if (!dbData || typeof dbData !== "object") return;

  // 1. Merge drafts by newest updatedAt
  const remoteDrafts = dbData[FORM_DRAFTS_STORAGE_KEY];
  if (remoteDrafts && typeof remoteDrafts === "object" && !Array.isArray(remoteDrafts)) {
    const localDrafts = readLocalDraftMap();
    const merged: DraftMap = { ...localDrafts };
    let changed = false;

    for (const [rawKey, remoteEntry] of Object.entries(remoteDrafts)) {
      const k = rawKey as DraftKey;
      const r = remoteEntry as DraftEnvelope<any> | undefined;
      if (!r || typeof r !== "object") continue;
      const l = localDrafts[k];
      if (!l || (Number(r.updatedAt) || 0) > (Number(l.updatedAt) || 0)) {
        merged[k] = r;
        changed = true;
      }
    }

    if (changed) {
      try {
        localStorage.setItem(FORM_DRAFTS_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore quota error
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(APP_DRAFTS_CHANGED_EVENT));
        window.dispatchEvent(new CustomEvent(APP_DRAFTS_HYDRATED_EVENT));
      }
    }
  }

  // 2. Hydrate standalone kv_store collections if localStorage is empty/missing
  for (const key of KV_MIRROR_KEYS) {
    const remoteVal = dbData[key];
    if (Array.isArray(remoteVal) && remoteVal.length > 0) {
      try {
        const localRaw = localStorage.getItem(key);
        const localParsed = localRaw ? JSON.parse(localRaw) : null;
        if (!Array.isArray(localParsed) || localParsed.length === 0) {
          localStorage.setItem(key, JSON.stringify(remoteVal));
        }
      } catch {
        // ignore parse/storage error
      }
    }
  }
}
