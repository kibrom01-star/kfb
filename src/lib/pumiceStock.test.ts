import test from "node:test";
import assert from "node:assert/strict";
import { computePumiceStockSummary } from "./pumiceStock";

test("computePumiceStockSummary deduplicates purchase ledger entries, tracks opening/usage/adjustments, and triggers thresholds", () => {
  const summary = computePumiceStockSummary({
    pumicePurchases: [
      // Linked purchase (has an explicit PumiceStockTransaction with matching ref_id)
      {
        id: "pp-1",
        date: "2026-03-02",
        owner_name: "Tadesse",
        supplier_driver_name: "Kebede",
        truck_plate_number: "AA-1234",
        material_place: "Koka",
        quantity_trucks: 4,
        unit: "Trucks",
        unit_price: 5000,
        total_price: 20000,
        payment_status: "Paid",
        paid_amount: 20000,
        payment_method: "Cash",
        created_at: "2026-03-02T09:00:00Z",
      },
      // Legacy purchase without an explicit PumiceStockTransaction -> should auto-derive
      {
        id: "pp-legacy",
        date: "2026-03-04",
        owner_name: "Abebe",
        supplier_driver_name: "Girma",
        truck_plate_number: "ET-5555",
        material_place: "Adama",
        quantity_trucks: 3,
        unit: "Trucks",
        unit_price: 5000,
        total_price: 15000,
        payment_status: "Paid",
        paid_amount: 15000,
        payment_method: "Cash",
        created_at: "2026-03-04T09:00:00Z",
      },
    ],
    pumiceTransactions: [
      {
        id: "ptx-open",
        date: "2026-03-01",
        type: "Opening Stock",
        quantity_trucks: 2,
        notes: "Initial yard pile",
        created_at: "2026-03-01T08:00:00Z",
      },
      {
        id: "ptx-pp1",
        date: "2026-03-02",
        type: "Purchase",
        quantity_trucks: 4,
        ref_id: "pp-1",
        notes: "Tadesse • Koka",
        created_at: "2026-03-02T09:00:00Z",
      },
      {
        id: "ptx-use",
        date: "2026-03-05",
        type: "Production Usage",
        quantity_trucks: -5,
        notes: "Weekly mixing",
        created_at: "2026-03-05T16:00:00Z",
      },
      {
        id: "ptx-adj",
        date: "2026-03-06",
        type: "Adjustment",
        quantity_trucks: -1.5,
        notes: "Spillage / shrinkage",
        created_at: "2026-03-06T17:00:00Z",
      },
    ],
    lowThreshold: 3,
  });

  // Opening (2) + pp-1 (4) + pp-legacy (3) - usage (5) - adjustment (1.5) = 2.5
  assert.equal(summary.purchasedTrucks, 7);
  assert.equal(summary.usedTrucks, 5);
  assert.equal(summary.openingAndAdjustments, 0.5);
  assert.equal(summary.balanceTrucks, 2.5);
  assert.equal(summary.status, "low");
  assert.equal(summary.ledger.length, 5);
  assert.deepEqual(
    summary.ledger.map((r) => r.running_balance),
    [2, 6, 9, 4, 2.5]
  );
});

test("computePumiceStockSummary flags out-of-stock when balance reaches zero or negative", () => {
  const summary = computePumiceStockSummary({
    pumicePurchases: [],
    pumiceTransactions: [
      {
        id: "ptx-1",
        date: "2026-03-01",
        type: "Opening Stock",
        quantity_trucks: 2,
        created_at: "2026-03-01T08:00:00Z",
      },
      {
        id: "ptx-2",
        date: "2026-03-02",
        type: "Production Usage",
        quantity_trucks: -2,
        created_at: "2026-03-02T08:00:00Z",
      },
    ],
    lowThreshold: 2,
  });

  assert.equal(summary.balanceTrucks, 0);
  assert.equal(summary.status, "out");
});
