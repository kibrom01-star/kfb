import test from "node:test";
import assert from "node:assert/strict";
import { mergeLoadedByLists, buildLoadedBySuggestions } from "./loadedByHistory";

test("mergeLoadedByLists preserves recent order and deduplicates case-insensitively", () => {
  const merged = mergeLoadedByLists([
    "Dawit & Team",
    "abebe crew",
    "  dawit   & team ",
    "Bekele Crew",
    "Abebe Crew",
  ]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0], "Dawit & Team");
  assert.equal(merged[1], "Abebe Crew");
  assert.equal(merged[2], "Bekele Crew");
});

test("buildLoadedBySuggestions puts saved recent names ahead of older sales/dispatches", () => {
  const list = buildLoadedBySuggestions({
    savedList: ["Selam Crew", "Dawit & Team"],
    orders: [
      {
        id: "o1",
        order_number: "ORD-001",
        customer_id: "c1",
        customer_name: "Test",
        customer_phone: "",
        customer_account_type: "Corporate",
        hcb_type_id: "hcb-20",
        quantity: 100,
        delivery_location: "",
        loading_status: "Loaded by Labour",
        status: "partially_dispatched",
        created_at: "2026-01-01T00:00:00.000Z",
        dispatches: [
          {
            id: "d1",
            order_id: "o1",
            order_number: "ORD-001",
            trip_number: 1,
            date: "2026-01-02",
            machine_id: "m-1",
            quantity: 50,
            loading_status: "Loaded by Labour",
            loaded_by: "Tadesse Crew",
            site_delivery: false,
            created_at: "2026-01-02T00:00:00.000Z",
          },
        ],
      },
    ],
    sales: [
      {
        id: "s1",
        invoice_no: "INV-001",
        date: "2026-01-03",
        customer_id: "c1",
        customer_name: "Test",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        quantity: 50,
        unit_price: 40,
        total_price: 2000,
        loading_status: "Loaded by Labour",
        loaded_by: "Dawit & Team",
        site_delivery: false,
        created_at: "2026-01-03T00:00:00.000Z",
      },
    ],
  });

  assert.deepEqual(list, ["Selam Crew", "Dawit & Team", "Tadesse Crew"]);
});
