import test from "node:test";
import assert from "node:assert/strict";
import { summarizeBlockTypesSold } from "./ledgerSummary";
import type { HcbType, SaleRecord } from "../types";

const hcbTypes: HcbType[] = [
  { id: "hcb-10", code: "HCB 10", name: "10cm Block", description: "", blocks_per_panel: 6, default_price: 25 },
  { id: "hcb-15", code: "HCB 15", name: "15cm Block", description: "", blocks_per_panel: 4, default_price: 30 },
  { id: "hcb-20", code: "HCB 20", name: "20cm Block", description: "", blocks_per_panel: 3, default_price: 34 },
];

test("summarizeBlockTypesSold sums single and multi-item invoices by block type and ignores 0-qty deposits", () => {
  const sales: SaleRecord[] = [
    {
      id: "s1",
      invoice_no: "INV-001",
      date: "2026-04-01",
      customer_id: "c1",
      customer_name: "Client A",
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      quantity: 500,
      unit_price: 34,
      total_price: 17000,
      loading_status: "Loaded by Labour",
      site_delivery: false,
      created_at: "2026-04-01T08:00:00Z",
    },
    {
      id: "s2",
      invoice_no: "INV-002",
      date: "2026-04-02",
      customer_id: "c1",
      customer_name: "Client A",
      machine_id: "m-1",
      hcb_type_id: "hcb-15",
      quantity: 700,
      unit_price: 32,
      items: [
        { hcb_type_id: "hcb-15", quantity: 300, unit_price: 30, machine_id: "m-1" },
        { hcb_type_id: "hcb-20", quantity: 400, unit_price: 34, machine_id: "m-2" },
      ],
      total_price: 22600,
      loading_status: "Loaded by Labour",
      site_delivery: false,
      created_at: "2026-04-02T08:00:00Z",
    },
    {
      id: "s-adv",
      invoice_no: "DEP-1000",
      date: "2026-04-03",
      customer_id: "c1",
      customer_name: "Client A",
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      quantity: 0,
      unit_price: 0,
      total_price: 0,
      loading_status: "Not Loaded by Labour",
      site_delivery: false,
      created_at: "2026-04-03T08:00:00Z",
    },
  ];

  // Duplicate s1 in input to verify deduplication by id
  const result = summarizeBlockTypesSold([...sales, sales[0]], hcbTypes);
  assert.deepEqual(
    result.byType.map((b) => ({ code: b.code, quantity: b.quantity })),
    [
      { code: "HCB 15", quantity: 300 },
      { code: "HCB 20", quantity: 900 },
    ]
  );
  assert.equal(result.totalBlocks, 1200);
});
