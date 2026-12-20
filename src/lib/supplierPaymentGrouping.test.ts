import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupSupplierPayments } from "./supplierPaymentGrouping";
import type { MaterialPurchase, PumicePurchase, SupplierPayment } from "../types";

const mpBase = (id: string): MaterialPurchase => ({
  id,
  date: "2026-04-01",
  material_name: "Cement",
  machine_id: "m-1",
  supplier_name: "Mugher Supplier",
  quantity: 100,
  unit: "Bags",
  unit_price: 800,
  total_price: 80000,
  payment_status: "Paid",
  paid_amount: 80000,
  payment_method: "CBE",
  unloaded_by_labour: true,
  created_at: "2026-04-01T08:00:00.000Z",
});

const ppBase = (id: string): PumicePurchase => ({
  id,
  date: "2026-04-02",
  machine_id: "m-1",
  owner_name: "Abebe Quarry",
  supplier_driver_name: "Kebede",
  truck_plate_number: "ET-12345",
  material_place: "Nazret",
  quantity_trucks: 1,
  unit: "Trip",
  unit_price: 15000,
  total_price: 15000,
  payment_status: "Paid",
  paid_amount: 15000,
  payment_method: "CBE",
  created_at: "2026-04-02T09:00:00.000Z",
});

describe("groupSupplierPayments", () => {
  it("combines supplier payments sharing an explicit batch_id into one group", () => {
    const payments: SupplierPayment[] = [
      {
        id: "sp-1",
        batch_id: "spbatch-1",
        date: "2026-04-02",
        supplier_name: "Abebe Quarry",
        purchase_id: "pp-1",
        material_name: "Pumice",
        amount: 15000,
        method: "CBE",
        reference_no: "TRF-900",
        notes: "Pumice delivery payment (1 Trip)",
        created_at: "2026-04-02T09:00:00.000Z",
      },
      {
        id: "sp-2",
        batch_id: "spbatch-1",
        date: "2026-04-02",
        supplier_name: "Abebe Quarry",
        purchase_id: "pp-2",
        material_name: "Pumice",
        amount: 15000,
        method: "CBE",
        reference_no: "TRF-900",
        notes: "Pumice delivery payment (1 Trip)",
        created_at: "2026-04-02T09:00:00.000Z",
      },
      {
        id: "sp-3",
        batch_id: "spbatch-1",
        date: "2026-04-02",
        supplier_name: "Abebe Quarry",
        purchase_id: "pp-3",
        material_name: "Pumice",
        amount: 15000,
        method: "CBE",
        reference_no: "TRF-900",
        notes: "Pumice delivery payment (1 Trip)",
        created_at: "2026-04-02T09:00:00.000Z",
      },
    ];

    const groups = groupSupplierPayments(
      payments,
      [],
      [ppBase("pp-1"), ppBase("pp-2"), ppBase("pp-3")]
    );
    assert.equal(groups.length, 1);
    assert.equal(groups[0].isBulk, true);
    assert.equal(groups[0].totalAmount, 45000);
    assert.deepEqual(groups[0].purchaseIds, ["pp-1", "pp-2", "pp-3"]);
    assert.equal(groups[0].paymentIds.length, 3);
    assert.equal(groups[0].isPumice, true);
  });

  it("clusters legacy multi-delivery batch payments sharing the exact submission timestamp", () => {
    const payments: SupplierPayment[] = [
      {
        id: "sp-abc123-0",
        date: "2026-04-02",
        supplier_name: "Abebe Quarry",
        purchase_id: "pp-10",
        material_name: "Pumice",
        amount: 15000,
        method: "Awash",
        reference_no: "ET-12345",
        notes: "Pumice delivery payment (1 Trip)",
        created_at: "2026-04-02T10:15:00.123Z",
      },
      {
        id: "sp-def456-1",
        date: "2026-04-02",
        supplier_name: "Abebe Quarry",
        purchase_id: "pp-11",
        material_name: "Pumice",
        amount: 15000,
        method: "Awash",
        reference_no: "ET-12345",
        notes: "Pumice delivery payment (1 Trip)",
        created_at: "2026-04-02T10:15:00.123Z",
      },
    ];

    const groups = groupSupplierPayments(payments, [], [ppBase("pp-10"), ppBase("pp-11")]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].isBulk, true);
    assert.equal(groups[0].totalAmount, 30000);
  });

  it("keeps distinct individual supplier payments on the same day separate", () => {
    const payments: SupplierPayment[] = [
      {
        id: "sp-single-1",
        date: "2026-04-01",
        supplier_name: "Mugher Supplier",
        purchase_id: "mp-1",
        material_name: "Cement",
        amount: 80000,
        method: "CBE",
        reference_no: "TRF-1",
        created_at: "2026-04-01T08:00:00.000Z",
      },
      {
        id: "sp-single-2",
        date: "2026-04-01",
        supplier_name: "Mugher Supplier",
        purchase_id: "mp-2",
        material_name: "Cement",
        amount: 40000,
        method: "CBE",
        reference_no: "TRF-2",
        created_at: "2026-04-01T08:05:00.000Z",
      },
    ];

    const groups = groupSupplierPayments(payments, [mpBase("mp-1"), mpBase("mp-2")], []);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].isBulk, false);
    assert.equal(groups[1].isBulk, false);
  });
});
