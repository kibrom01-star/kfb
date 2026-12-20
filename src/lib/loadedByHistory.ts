import { saveKvMirror } from "./draftStorage";
import { chooseBetterDisplayCase, normalizeEntityKey, normalizeEntityName } from "./format";
import type { CustomerOrder, SaleRecord } from "../types";

export const LOADED_BY_STORAGE_KEY = "app_loaded_by_history_v1";
const MAX_SAVED_LOADED_BY = 25;

export function loadSavedLoadedByList(): string[] {
  try {
    const raw = localStorage.getItem(LOADED_BY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeEntityName(String(item || "")))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function mergeLoadedByLists(sources: Array<string | undefined | null>, limit = MAX_SAVED_LOADED_BY): string[] {
  const seen = new Map<string, string>();
  const order: string[] = [];

  for (const raw of sources) {
    const clean = normalizeEntityName(String(raw || ""));
    if (!clean) continue;
    const key = normalizeEntityKey(clean);
    if (!key) continue;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, clean);
      order.push(key);
    } else {
      seen.set(key, chooseBetterDisplayCase(existing, clean));
    }
  }

  return order.slice(0, limit).map((key) => seen.get(key)!);
}

export function buildLoadedBySuggestions(params: {
  sales?: SaleRecord[];
  orders?: CustomerOrder[];
  savedList?: string[];
}): string[] {
  const { sales = [], orders = [], savedList } = params;
  const saved = savedList ?? loadSavedLoadedByList();

  const sortedSales = [...sales].sort((a, b) =>
    (b.created_at || b.date || "").localeCompare(a.created_at || a.date || "")
  );

  const dispatchEntries: Array<{ date: string; loaded_by: string }> = [];
  for (const o of orders) {
    for (const d of o.dispatches || []) {
      if (d.loaded_by?.trim()) {
        dispatchEntries.push({
          date: d.date || o.created_at || "",
          loaded_by: d.loaded_by,
        });
      }
    }
  }
  dispatchEntries.sort((a, b) => b.date.localeCompare(a.date));

  return mergeLoadedByLists([
    ...saved,
    ...dispatchEntries.map((d) => d.loaded_by),
    ...sortedSales.map((s) => s.loaded_by),
  ]);
}

export function recordLoadedByInput(name: string | undefined | null): string[] {
  const clean = normalizeEntityName(String(name || ""));
  if (!clean) return loadSavedLoadedByList();
  const next = mergeLoadedByLists([clean, ...loadSavedLoadedByList()]);
  try {
    localStorage.setItem(LOADED_BY_STORAGE_KEY, JSON.stringify(next));
    saveKvMirror(LOADED_BY_STORAGE_KEY, next);
  } catch {
    // ignore storage errors
  }
  return next;
}

export function getLastLoadedBy(
  params?: { sales?: SaleRecord[]; orders?: CustomerOrder[] },
  fallback = "Abebe & Team (Labour Loading Crew)"
): string {
  const suggestions = buildLoadedBySuggestions(params || {});
  return suggestions[0] || fallback;
}
