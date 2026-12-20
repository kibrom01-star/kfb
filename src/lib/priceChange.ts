import type { MaterialPurchase, PumicePurchase } from "../types";
import { normalizeEntityKey } from "./format";

export interface PriceChangeIndicator {
  direction: "up" | "down";
  /** Signed difference expressed in current purchase's unit (positive = price rose, negative = price dropped). */
  delta: number;
  absDelta: number;
  /** Signed percentage change compared to previous purchase from same vendor. */
  pctChange: number;
  /** Previous unit price converted into current purchase's unit. */
  previousPrice: number;
  previousDate: string;
  previousRawPrice: number;
  previousRawUnit: string;
  currentUnit: string;
}

function compareChronological(
  a: { date: string; created_at?: string; id: string },
  b: { date: string; created_at?: string; id: string }
): number {
  const dateDiff = (a.date || "").localeCompare(b.date || "");
  if (dateDiff !== 0) return dateDiff;
  const createdDiff = (a.created_at || "").localeCompare(b.created_at || "");
  if (createdDiff !== 0) return createdDiff;
  return (a.id || "").localeCompare(b.id || "");
}

function isComparableCementUnit(unit: string): boolean {
  return unit === "Bags" || unit === "Quintals";
}

function getMaterialComparisonKey(materialName: string, unit: string, supplierName: string): string | null {
  const vendorKey = normalizeEntityKey(supplierName);
  if (!vendorKey) return null;
  const mat = (materialName || "").trim().toLowerCase();
  const u = (unit || "").trim();
  if (!mat || !u) return null;
  if (materialName === "Cement" && isComparableCementUnit(u)) {
    return `${vendorKey}::cement::bag_equiv`;
  }
  return `${vendorKey}::${mat}::${u.toLowerCase()}`;
}

function convertPrevPriceToCurrentUnit(
  materialName: string,
  prevPrice: number,
  prevUnit: string,
  currUnit: string
): number {
  if (
    materialName === "Cement" &&
    isComparableCementUnit(prevUnit) &&
    isComparableCementUnit(currUnit) &&
    prevUnit !== currUnit
  ) {
    // 1 Quintal = 2 Bags (50kg)
    const prevPerBag = prevUnit === "Quintals" ? prevPrice / 2 : prevPrice;
    return currUnit === "Quintals" ? prevPerBag * 2 : prevPerBag;
  }
  return prevPrice;
}

function buildIndicator(
  currPrice: number,
  currUnit: string,
  prevPriceRaw: number,
  prevUnitRaw: string,
  prevDate: string,
  materialName: string
): PriceChangeIndicator | null {
  if (!(currPrice > 0) || !(prevPriceRaw > 0)) return null;
  const prevConverted = convertPrevPriceToCurrentUnit(materialName, prevPriceRaw, prevUnitRaw, currUnit);
  if (!(prevConverted > 0)) return null;

  const delta = currPrice - prevConverted;
  if (Math.abs(delta) < 0.01) return null;

  const pctChange = Number(((delta / prevConverted) * 100).toFixed(1));
  return {
    direction: delta > 0 ? "up" : "down",
    delta,
    absDelta: Math.abs(delta),
    pctChange,
    previousPrice: prevConverted,
    previousDate: prevDate,
    previousRawPrice: prevPriceRaw,
    previousRawUnit: prevUnitRaw,
    currentUnit: currUnit,
  };
}

export function computeMaterialPurchasePriceChanges(
  purchases: MaterialPurchase[]
): Record<string, PriceChangeIndicator> {
  const result: Record<string, PriceChangeIndicator> = {};
  const sorted = [...purchases].sort(compareChronological);
  const lastByGroup = new Map<string, MaterialPurchase>();

  for (const p of sorted) {
    const key = getMaterialComparisonKey(p.material_name, p.unit, p.supplier_name);
    if (!key) continue;
    const currPrice = Number(p.unit_price) || 0;
    const prev = lastByGroup.get(key);
    if (prev && currPrice > 0 && (Number(prev.unit_price) || 0) > 0) {
      const indicator = buildIndicator(
        currPrice,
        p.unit,
        Number(prev.unit_price),
        prev.unit,
        prev.date,
        p.material_name
      );
      if (indicator) {
        result[p.id] = indicator;
      }
    }
    if (currPrice > 0) {
      lastByGroup.set(key, p);
    }
  }

  return result;
}

export function getMaterialPurchaseLivePriceComparison(
  draft: {
    editingId?: string | null;
    supplier_name: string;
    material_name: string;
    unit: string;
    unit_price: number | string;
    date?: string;
  },
  purchases: MaterialPurchase[]
): PriceChangeIndicator | null {
  const currPrice = Number(draft.unit_price) || 0;
  const key = getMaterialComparisonKey(draft.material_name, draft.unit, draft.supplier_name);
  if (!key || !(currPrice > 0)) return null;

  const candidates = purchases
    .filter((p) => {
      if (draft.editingId && p.id === draft.editingId) return false;
      if (!((Number(p.unit_price) || 0) > 0)) return false;
      if (draft.date && p.date && p.date > draft.date) return false;
      return getMaterialComparisonKey(p.material_name, p.unit, p.supplier_name) === key;
    })
    .sort(compareChronological);

  const prev = candidates[candidates.length - 1];
  if (!prev) return null;

  return buildIndicator(
    currPrice,
    draft.unit,
    Number(prev.unit_price),
    prev.unit,
    prev.date,
    draft.material_name
  );
}

function getPumiceVendorKey(ownerName?: string, driverName?: string): string {
  return normalizeEntityKey(ownerName) || normalizeEntityKey(driverName);
}

export function computePumicePurchasePriceChanges(
  purchases: PumicePurchase[]
): Record<string, PriceChangeIndicator> {
  const result: Record<string, PriceChangeIndicator> = {};
  const sorted = [...purchases].sort(compareChronological);
  const lastByVendor = new Map<string, PumicePurchase>();

  for (const p of sorted) {
    const vendorKey = getPumiceVendorKey(p.owner_name, p.supplier_driver_name);
    if (!vendorKey) continue;
    const currPrice = Number(p.unit_price) || 0;
    const prev = lastByVendor.get(vendorKey);
    if (prev && currPrice > 0 && (Number(prev.unit_price) || 0) > 0) {
      const indicator = buildIndicator(
        currPrice,
        "Trip",
        Number(prev.unit_price),
        "Trip",
        prev.date,
        "Pumice"
      );
      if (indicator) {
        result[p.id] = indicator;
      }
    }
    if (currPrice > 0) {
      lastByVendor.set(vendorKey, p);
    }
  }

  return result;
}

export function getPumicePurchaseLivePriceComparison(
  draft: {
    editingId?: string | null;
    owner_name?: string;
    supplier_driver_name?: string;
    unit_price: number | string;
    date?: string;
  },
  purchases: PumicePurchase[]
): PriceChangeIndicator | null {
  const currPrice = Number(draft.unit_price) || 0;
  const vendorKey = getPumiceVendorKey(draft.owner_name, draft.supplier_driver_name);
  if (!vendorKey || !(currPrice > 0)) return null;

  const candidates = purchases
    .filter((p) => {
      if (draft.editingId && p.id === draft.editingId) return false;
      if (!((Number(p.unit_price) || 0) > 0)) return false;
      if (draft.date && p.date && p.date > draft.date) return false;
      return getPumiceVendorKey(p.owner_name, p.supplier_driver_name) === vendorKey;
    })
    .sort(compareChronological);

  const prev = candidates[candidates.length - 1];
  if (!prev) return null;

  return buildIndicator(
    currPrice,
    "Trip",
    Number(prev.unit_price),
    "Trip",
    prev.date,
    "Pumice"
  );
}
