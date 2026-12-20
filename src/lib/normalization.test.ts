import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLoadedPayload } from "../context/dataNormalization";

test("normalizeLoadedPayload deduplicates case-variant customers, remaps foreign keys, normalizes INV->GDN, and loads extras", () => {
  const normalized = normalizeLoadedPayload({
    customers: [
      {
        id: "c-lower",
        name: "abebe construction",
        phone: "",
        invoice_prefix: "INV",
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "c-upper",
        name: "Abebe Construction",
        phone: "0911223344",
        invoice_prefix: "ABE",
        created_at: "2026-01-02T00:00:00Z",
      },
    ],
    orders: [
      {
        id: "ord-1",
        customer_id: "c-upper",
        customer_name: "Abebe Construction",
        date: "2026-03-01",
        hcb_type_id: "hcb-20",
        quantity_ordered: 500,
        quantity_delivered: 200,
        unit_price: 55,
        total_amount: 27500,
        sale_invoice_no: "INV-001",
        status: "Partially Delivered",
        dispatches: [
          {
            id: "d-2",
            date: "2026-03-03",
            quantity_dispatched: 100,
            machine_id: "m-1",
            sale_invoice_no: "INV-002",
          },
          {
            id: "d-1",
            date: "2026-03-02",
            quantity_dispatched: 100,
            machine_id: "m-1",
            sale_invoice_no: "INV-001",
          },
        ],
        created_at: "2026-03-01T09:00:00Z",
      },
    ],
    sales: [
      {
        id: "sale-1",
        invoice_no: "INV-003",
        date: "2026-03-04",
        customer_id: "c-upper",
        customer_name: "Abebe Construction",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        quantity: 100,
        unit_price: 55,
        total_price: 5500,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_at: "2026-03-04T10:00:00Z",
      },
    ],
    materialPurchases: [
      {
        id: "mp-1",
        date: "2026-03-01",
        material_name: "Cement",
        supplier_name: "dangote cement",
        quantity: 50,
        unit: "Bags",
        unit_price: 900,
        total_price: 45000,
        payment_status: "Credit",
        payment_method: "Credit",
        created_at: "2026-03-01T08:00:00Z",
      },
      {
        id: "mp-2",
        date: "2026-03-02",
        material_name: "Cement",
        supplier_name: "Dangote Cement",
        quantity: 20,
        unit: "Bags",
        unit_price: 900,
        total_price: 18000,
        payment_status: "Credit",
        payment_method: "Credit",
        created_at: "2026-03-02T08:00:00Z",
      },
    ],
    supplierPayments: [
      {
        id: "sp-1",
        date: "2026-03-02",
        supplier_name: "DANGOTE CEMENT",
        amount: 20000,
        method: "Cash",
        created_at: "2026-03-02T08:00:00Z",
      },
    ],
    extras: {
      proformas: [{ id: "pro-1", proforma_no: "PF-001" }],
      officialLetters: [{ id: "let-1", reference_no: "LTR-001" }],
      supplyAgreements: [{ id: "agr-1", agreement_no: "AGR-001" }],
    },
  });

  // Case-variant customers merged to canonical id "c-lower", keeping non-INV prefix "ABE" and phone
  assert.equal(normalized.customers?.length, 1);
  assert.equal(normalized.customers?.[0].id, "c-lower");
  assert.equal(normalized.customers?.[0].name, "Abebe Construction");
  assert.equal(normalized.customers?.[0].invoice_prefix, "ABE");
  assert.equal(normalized.customers?.[0].phone, "0911223344");

  // Order & Sale customer_id remapped to "c-lower", INV normalized to GDN, dispatches sorted ascending
  assert.equal(normalized.orders?.[0].customer_id, "c-lower");
  assert.equal(normalized.orders?.[0].sale_invoice_no, "GDN-001");
  assert.equal(normalized.orders?.[0].dispatches?.[0].id, "d-1");
  assert.equal(normalized.orders?.[0].dispatches?.[0].sale_invoice_no, "GDN-001");
  assert.equal(normalized.orders?.[0].dispatches?.[1].sale_invoice_no, "GDN-002");

  assert.equal(normalized.sales?.[0].customer_id, "c-lower");
  assert.equal(normalized.sales?.[0].invoice_no, "GDN-003");

  // Supplier name canonicalized across supplierPayments
  assert.equal(normalized.supplierPayments?.[0].supplier_name, "Dangote Cement");

  // Extras extracted into top-level fields
  assert.equal(normalized.proformaInvoices?.length, 1);
  assert.equal(normalized.officialLetters?.length, 1);
  assert.equal(normalized.supplyAgreements?.length, 1);
});
