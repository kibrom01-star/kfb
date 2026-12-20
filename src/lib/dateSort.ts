export type DateSortOrder = "desc" | "asc";

function normalizeDateKey(value: string | undefined | null): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return raw;
}

/**
 * Compares two records by calendar date (`YYYY-MM-DD`) and optional `created_at` tie-breaker.
 * Records without a date are always pushed to the bottom in either sort direction.
 */
export function compareByDate(
  aDate: string | undefined | null,
  bDate: string | undefined | null,
  order: DateSortOrder = "desc",
  aCreatedAt?: string | null,
  bCreatedAt?: string | null
): number {
  const da = normalizeDateKey(aDate);
  const db = normalizeDateKey(bDate);

  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return order === "asc" ? da.localeCompare(db) : db.localeCompare(da);
  }

  const ca = String(aCreatedAt || aDate || "").trim();
  const cb = String(bCreatedAt || bDate || "").trim();
  if (ca !== cb) {
    if (!ca) return 1;
    if (!cb) return -1;
    return order === "asc" ? ca.localeCompare(cb) : cb.localeCompare(ca);
  }

  return 0;
}

export function sortByDateOrder<T>(
  items: readonly T[],
  getDate: (item: T) => string | undefined | null,
  order: DateSortOrder = "desc",
  getCreatedAt?: (item: T) => string | undefined | null
): T[] {
  return [...items].sort((a, b) =>
    compareByDate(
      getDate(a),
      getDate(b),
      order,
      getCreatedAt ? getCreatedAt(a) : undefined,
      getCreatedAt ? getCreatedAt(b) : undefined
    )
  );
}
