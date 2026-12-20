import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MaterialPurchase, PumicePurchase } from "../types";
import {
  computeMaterialPurchasePriceChanges,
  computePumicePurchasePriceChanges,
  getMaterialPurchaseLivePriceComparison,
  getPumicePurchaseLivePriceComparison,
} from "./priceChange";

const makeMaterialPurchase = (overrides: Partial<MaterialPurchase>): MaterialPurchase => ({
  id: "mp-1",
  date: "2026-12-01",
  machine_id: "m-1",
  material_name: "Cement",
  supplier_name: "Dangote",
  quantity: 10,
  unit: "Quintals",
  unit_price: 2200,
  total_price: 22000,
  payment_status: "Paid",
  payment_method: "Transfer",
  created_at: "2026-12-01T08:00:00.000Z",
  ...overrides,
});

const makePumicePurchase = (overrides: Partial<PumicePurchase>): PumicePurchase => ({
  id: "pm-1",
  date: "2026-12-01",
  machine_id: "m-1",
  owner_name: "Tesfaye",
  supplier_driver_name: "Kebede",
  truck_plate_number: "AA 3-11111",
  material_place: "Nazret",
  quantity_trucks: 1,
  unit: "Trip",
  unit_price: 15000,
  total_price: 15000,
  paid_amount: 15000,
  payment_status: "Paid",
  payment_method: "Transfer",
  created_at: "2026-12-01T08:00:00.000Z",
  ...overrides,
});

describe("material purchase unit price change detection", () => {
  it("flags price increases and drops per supplier, normalizing Cement Quintals vs Bags", () => {
    const purchases: MaterialPurchase[] = [
      makeMaterialPurchase({ id: "p1", date: "2026-12-01", unit: "Quintals", unit_price: 2200 }), // 1100/bag
      makeMaterialPurchase({ id: "p2", date: "2026-12-03", unit: "Bags", unit_price: 1150 }), // +50/bag vs 1100
      makeMaterialPurchase({ id: "p3", date: "2026-12-05", unit: "Quintals", unit_price: 2200 }), // 1100/bag -> -100/quintal vs 2300
      makeMaterialPurchase({
        id: "p4",
        date: "2026-12-06",
        supplier_name: "Mugher",
        unit: "Quintals",
        unit_price: 2400,
      }), // first from Mugher -> no change
    ];

    const map = computeMaterialPurchasePriceChanges(purchases);
    assert.equal(map["p1"], undefined);

    assert.equal(map["p2"]?.direction, "up");
    assert.equal(map["p2"]?.absDelta, 50);
    assert.equal(map["p2"]?.pctChange, 4.5);

    assert.equal(map["p3"]?.direction, "down");
    assert.equal(map["p3"]?.absDelta, 100);
    assert.equal(map["p3"]?.pctChange, -4.3);

    assert.equal(map["p4"], undefined);
  });

  it("computes live modal price comparison while excluding record being edited", () => {
    const existing: MaterialPurchase[] = [
      makeMaterialPurchase({ id: "p1", date: "2026-12-01", unit: "Quintals", unit_price: 2200 }),
      makeMaterialPurchase({ id: "p2", date: "2026-12-04", unit: "Quintals", unit_price: 2350 }),
    ];

    const newEntry = getMaterialPurchaseLivePriceComparison(
      {
        supplier_name: "Dangote",
        material_name: "Cement",
        unit: "Quintals",
        unit_price: 2500,
        date: "2026-12-06",
      },
      existing
    );
    assert.equal(newEntry?.direction, "up");
    assert.equal(newEntry?.absDelta, 150);

    const editingP2 = getMaterialPurchaseLivePriceComparison(
      {
        editingId: "p2",
        supplier_name: "Dangote",
        material_name: "Cement",
        unit: "Quintals",
        unit_price: 2100,
        date: "2026-12-04",
      },
      existing
    );
    assert.equal(editingP2?.direction, "down");
    assert.equal(editingP2?.absDelta, 100);
  });
});

describe("pumice purchase unit price change detection", () => {
  it("flags trip price increases and drops compared to same vendor history", () => {
    const purchases: PumicePurchase[] = [
      makePumicePurchase({ id: "pm1", date: "2026-12-01", owner_name: "Tesfaye", unit_price: 15000 }),
      makePumicePurchase({ id: "pm2", date: "2026-12-02", owner_name: "Abebe", unit_price: 14500 }),
      makePumicePurchase({ id: "pm3", date: "2026-12-05", owner_name: "Tesfaye", unit_price: 16200 }),
      makePumicePurchase({ id: "pm4", date: "2026-12-07", owner_name: "Tesfaye", unit_price: 15800 }),
    ];

    const map = computePumicePurchasePriceChanges(purchases);
    assert.equal(map["pm1"], undefined);
    assert.equal(map["pm2"], undefined);

    assert.equal(map["pm3"]?.direction, "up");
    assert.equal(map["pm3"]?.absDelta, 1200);
    assert.equal(map["pm3"]?.pctChange, 8);

    assert.equal(map["pm4"]?.direction, "down");
    assert.equal(map["pm4"]?.absDelta, 400);
    assert.equal(map["pm4"]?.pctChange, -2.5);

    const live = getPumicePurchaseLivePriceComparison(
      { owner_name: "Tesfaye", supplier_driver_name: "Kebede", unit_price: 16000, date: "2026-12-08" },
      purchases
    );
    assert.equal(live?.direction, "up");
    assert.equal(live?.absDelta, 200);
  });
});
