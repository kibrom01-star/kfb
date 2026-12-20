import type { PumicePurchase, PumiceStockTransaction } from "../types";

export interface PumiceStockLedgerRow {
  id: string;
  date: string;
  type: PumiceStockTransaction["type"];
  quantity_trucks: number;
  running_balance: number;
  notes?: string;
  ref_id?: string;
  created_at: string;
  is_derived_purchase?: boolean;
}

export interface PumiceStockSummary {
  purchasedTrucks: number;
  openingAndAdjustments: number;
  usedTrucks: number;
  balanceTrucks: number;
  status: "normal" | "low" | "out";
  lowThreshold: number;
  ledger: PumiceStockLedgerRow[];
}

function round2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function computePumiceStockSummary(params: {
  pumicePurchases: PumicePurchase[];
  pumiceTransactions?: PumiceStockTransaction[];
  lowThreshold?: number;
}): PumiceStockSummary {
  const { pumicePurchases, pumiceTransactions = [], lowThreshold = 0 } = params;

  const purchaseTxRefIds = new Set(
    pumiceTransactions
      .filter((t) => t.type === "Purchase" && t.ref_id)
      .map((t) => String(t.ref_id))
  );

  const combined: Array<{
    id: string;
    date: string;
    type: PumiceStockTransaction["type"];
    quantity_trucks: number;
    notes?: string;
    ref_id?: string;
    created_at: string;
    is_derived_purchase?: boolean;
  }> = pumiceTransactions.map((t) => ({
    id: t.id,
    date: t.date,
    type: t.type,
    quantity_trucks: Number(t.quantity_trucks) || 0,
    notes: t.notes,
    ref_id: t.ref_id,
    created_at: t.created_at,
  }));

  // Ensure all legacy PumicePurchase records without an explicit PumiceStockTransaction appear in the stock ledger
  for (const pp of pumicePurchases) {
    if (purchaseTxRefIds.has(pp.id)) continue;
    const qty = Number(pp.quantity_trucks) || 0;
    if (qty <= 0) continue;
    const vendorLabel = (pp.owner_name || pp.supplier_driver_name || "Vendor").trim();
    combined.push({
      id: `ptx-derived-${pp.id}`,
      date: pp.date,
      type: "Purchase",
      quantity_trucks: qty,
      ref_id: pp.id,
      notes: [vendorLabel, pp.material_place, pp.truck_plate_number].filter(Boolean).join(" • "),
      created_at: pp.created_at || `${pp.date}T00:00:00.000Z`,
      is_derived_purchase: true,
    });
  }

  combined.sort((a, b) => {
    const dc = (a.date || "").localeCompare(b.date || "");
    if (dc !== 0) return dc;
    const cc = (a.created_at || "").localeCompare(b.created_at || "");
    if (cc !== 0) return cc;
    return a.id.localeCompare(b.id);
  });

  let purchasedTrucks = 0;
  let openingAndAdjustments = 0;
  let usedTrucks = 0;
  let running = 0;

  const ledger: PumiceStockLedgerRow[] = combined.map((tx) => {
    const qty = round2(tx.quantity_trucks);
    if (tx.type === "Purchase") {
      purchasedTrucks = round2(purchasedTrucks + qty);
    } else if (tx.type === "Production Usage") {
      usedTrucks = round2(usedTrucks + Math.abs(qty));
    } else {
      openingAndAdjustments = round2(openingAndAdjustments + qty);
    }
    running = round2(running + qty);
    return {
      ...tx,
      quantity_trucks: qty,
      running_balance: running,
    };
  });

  const balanceTrucks = round2(running);
  const safeThreshold = Math.max(0, Number(lowThreshold) || 0);
  const status: PumiceStockSummary["status"] =
    balanceTrucks <= 0 && (purchasedTrucks > 0 || pumiceTransactions.length > 0)
      ? "out"
      : safeThreshold > 0 && balanceTrucks <= safeThreshold
      ? "low"
      : "normal";

  return {
    purchasedTrucks,
    openingAndAdjustments,
    usedTrucks,
    balanceTrucks,
    status,
    lowThreshold: safeThreshold,
    ledger,
  };
}
