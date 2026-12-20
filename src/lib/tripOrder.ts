export interface SortableDispatch {
  id?: string;
  trip_number?: number;
  date?: string;
  created_at?: string;
}

/**
 * Computes the next sequential Trip # for an order's dispatches.
 * Uses (max existing trip_number) + 1 so deleting earlier trips never creates duplicate trip numbers.
 */
export function getNextTripNumber(dispatches?: Array<{ trip_number?: number }> | null): number {
  if (!Array.isArray(dispatches) || dispatches.length === 0) return 1;
  let maxTrip = 0;
  for (const d of dispatches) {
    const n = Number(d?.trip_number);
    if (Number.isFinite(n) && n > maxTrip) {
      maxTrip = n;
    }
  }
  return maxTrip + 1;
}

/**
 * Returns dispatches sorted strictly in ascending order by trip_number (1, 2, 3, ...),
 * falling back to date, created_at, and id when trip numbers tie or are missing.
 */
export function sortDispatchesAsc<T extends SortableDispatch>(dispatches?: T[] | null): T[] {
  if (!Array.isArray(dispatches) || dispatches.length === 0) return [];
  return [...dispatches].sort((a, b) => {
    const ta = Number(a?.trip_number) || 0;
    const tb = Number(b?.trip_number) || 0;
    if (ta !== tb) return ta - tb;

    const da = String(a?.date || "");
    const db = String(b?.date || "");
    if (da !== db) return da.localeCompare(db);

    const ca = String(a?.created_at || "");
    const cb = String(b?.created_at || "");
    if (ca !== cb) return ca.localeCompare(cb);

    return String(a?.id || "").localeCompare(String(b?.id || ""));
  });
}
