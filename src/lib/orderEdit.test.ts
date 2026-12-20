import test from "node:test";
import assert from "node:assert/strict";
import { computeUpdatedOrderTotals } from "./orderEdit";
import type { CustomerOrder } from "../types";

const baseOrder: CustomerOrder = {
  id: "ord-1",
  order_number: "ORD-001",
  customer_id: "cust-1",
  customer_name: "Test Client",
  customer_phone: "0911000000",
  customer_account_type: "Corporate",
  hcb_type_id: "hcb-20",
  quantity: 1000,
  dispatched_quantity: 400,
  items: [
    { hcb_type_id: "hcb-20", quantity: 1000, dispatched_quantity: 400, unit_price: 40 },
  ],
  dispatches: [
    {
      id: "dsp-1",
      order_id: "ord-1",
      order_number: "ORD-001",
      trip_number: 1,
      date: "2026-01-01",
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      quantity: 400,
      unit_price: 40,
      loading_status: "Loaded by Labour",
      site_delivery: false,
      created_at: "2026-01-01T00:00:00.000Z",
    },
  ],
  delivery_location: "Bole",
  loading_status: "Loaded by Labour",
  unit_price: 40,
  total_price: 40000,
  status: "partially_dispatched",
  created_at: "2026-01-01T00:00:00.000Z",
};

test("prevents reducing quantity below dispatched quantity", () => {
  const res = computeUpdatedOrderTotals(baseOrder, {
    items: [{ hcb_type_id: "hcb-20", quantity: 300, unit_price: 40 }],
  });
  assert.equal(res.ok, false);
});

test("recalculates remaining value while locking historical dispatches and updating status", () => {
  const res = computeUpdatedOrderTotals(baseOrder, {
    items: [
      { hcb_type_id: "hcb-20", quantity: 1200, unit_price: 45 },
      { hcb_type_id: "hcb-15", quantity: 500, unit_price: 35 },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.quantity, 1700);
  assert.equal(res.dispatched_quantity, 400);
  // Locked: 400 * 40 = 16000; Remaining: (800 * 45) + (500 * 35) = 36000 + 17500 = 53500 -> Total 69500
  assert.equal(res.total_price, 69500);
  assert.equal(res.status, "partially_dispatched");
});
