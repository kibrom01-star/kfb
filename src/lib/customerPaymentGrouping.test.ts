import test from "node:test";
import assert from "node:assert/strict";
import { groupCustomerPayments } from "./customerPaymentGrouping";
import type { CustomerPayment, SaleRecord } from "../types";

const makeSale = (id: string, invoiceNo: string, customerName = "Acme Builders"): SaleRecord => ({
  id,
  invoice_no: invoiceNo,
  date: "2026-12-01",
  customer_id: "cust-1",
  customer_name: customerName,
  machine_id: "m-1",
  hcb_type_id: "hcb-20",
  quantity: 100,
  unit_price: 50,
  total_price: 5000,
  loading_status: "Not Loaded by Labour",
  site_delivery: false,
  created_at: "2026-12-01T10:00:00.000Z",
});

test("groupCustomerPayments consolidates payments sharing a batch_id into one bulk row", () => {
  const sales = [makeSale("s-1", "INV-001"), makeSale("s-2", "INV-002"), makeSale("s-3", "INV-003")];
  const payments: CustomerPayment[] = [
    {
      id: "pay-cust-1",
      sale_id: "s-1",
      batch_id: "pbatch-100",
      amount: 5000,
      method: "CBE - 10001234",
      reference_number: "REC-010",
      date: "2026-12-05",
      note: "Bulk settlement",
      created_at: "2026-12-05T10:00:00.000Z",
    },
    {
      id: "pay-cust-2",
      sale_id: "s-2",
      batch_id: "pbatch-100",
      amount: 5000,
      method: "CBE - 10001234",
      reference_number: "REC-010",
      date: "2026-12-05",
      note: "Bulk settlement",
      created_at: "2026-12-05T10:00:00.000Z",
    },
    {
      id: "pay-cust-3",
      sale_id: "s-3",
      batch_id: "pbatch-100",
      amount: 3500,
      method: "CBE - 10001234",
      reference_number: "REC-010",
      date: "2026-12-05",
      note: "Bulk settlement",
      created_at: "2026-12-05T10:00:00.000Z",
    },
  ];

  const groups = groupCustomerPayments(payments, sales);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].isBulk, true);
  assert.equal(groups[0].totalAmount, 13500);
  assert.deepEqual(groups[0].paymentIds, ["pay-cust-1", "pay-cust-2", "pay-cust-3"]);
  assert.deepEqual(groups[0].invoiceNos, ["INV-001", "INV-002", "INV-003"]);
  assert.equal(groups[0].reference, "REC-010");
  assert.equal(groups[0].customerName, "Acme Builders");
});

test("groupCustomerPayments consolidates legacy pay-cust slices created together while keeping separate payments separate", () => {
  const sales = [makeSale("s-1", "INV-001"), makeSale("s-2", "INV-002"), makeSale("s-3", "INV-003")];
  const payments: CustomerPayment[] = [
    // Two legacy slices from one bulk submission (2ms apart)
    {
      id: "pay-cust-a",
      sale_id: "s-1",
      amount: 5000,
      method: "Cash",
      reference_number: "REC-001",
      date: "2026-12-05",
      note: "Customer account payment (Acme Builders)",
      created_at: "2026-12-05T09:00:00.999Z",
    },
    {
      id: "pay-cust-b",
      sale_id: "s-2",
      amount: 5000,
      method: "Cash",
      reference_number: "REC-001",
      date: "2026-12-05",
      note: "Customer account payment (Acme Builders)",
      created_at: "2026-12-05T09:00:01.002Z",
    },
    // Separate later payment on the same day -> must NOT merge
    {
      id: "pay-cust-c",
      sale_id: "s-3",
      amount: 2000,
      method: "Cash",
      reference_number: "REC-002",
      date: "2026-12-05",
      note: "Customer account payment (Acme Builders)",
      created_at: "2026-12-05T14:00:00.000Z",
    },
    // Direct single-sale payment -> always single row
    {
      id: "pay-single-1",
      sale_id: "s-3",
      amount: 1000,
      method: "Cash",
      reference_number: "REC-003",
      date: "2026-12-05",
      note: "Single invoice settlement",
      created_at: "2026-12-05T15:00:00.000Z",
    },
  ];

  const groups = groupCustomerPayments(payments, sales);
  assert.equal(groups.length, 3);
  const bulk = groups.find((g) => g.isBulk)!;
  assert.ok(bulk);
  assert.equal(bulk.totalAmount, 10000);
  assert.deepEqual(bulk.paymentIds, ["pay-cust-a", "pay-cust-b"]);
});
