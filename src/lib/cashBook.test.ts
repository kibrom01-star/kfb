import test from "node:test";
import assert from "node:assert/strict";
import { buildCashBookReport } from "./cashBook";

test("buildCashBookReport computes carried opening, cash receipts, expenses, payroll, supplier dedup, VAT, and transfers", () => {
  const report = buildCashBookReport({
    cashOpeningBalance: 10000,
    sales: [
      {
        id: "s1",
        invoice_no: "GDN-001",
        date: "2026-03-02",
        customer_id: "c1",
        customer_name: "Abebe Construction",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        quantity: 200,
        unit_price: 55,
        total_price: 11000,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_at: "2026-03-02T09:00:00Z",
      },
    ],
    payments: [
      // Prior period cash receipt -> raises periodOpeningBalance by 5,000 to 15,000
      {
        id: "p0",
        sale_id: "s1",
        amount: 5000,
        method: "Cash",
        date: "2026-02-20",
        created_at: "2026-02-20T09:00:00Z",
      },
      // In-period cash receipt
      {
        id: "p1",
        sale_id: "s1",
        amount: 6000,
        method: "Cash",
        date: "2026-03-02",
        created_at: "2026-03-02T10:00:00Z",
      },
      // Bank transfer must be ignored in cash book
      {
        id: "p-bank",
        sale_id: "s1",
        amount: 9000,
        method: "CBE - 1000123456789",
        date: "2026-03-02",
        created_at: "2026-03-02T11:00:00Z",
      },
    ],
    expenses: [
      {
        id: "e1",
        date: "2026-03-03",
        expense_type: "Transport",
        title: "Daily Fuel",
        price: 1500,
        paid_to: "Driver",
        payment_method: "Cash",
        created_at: "2026-03-03T10:00:00Z",
      },
      // Linked % of VAT return expense must be skipped
      {
        id: "e-vat",
        date: "2026-03-04",
        expense_type: "% of VAT",
        title: "40% VAT deduction",
        price: 600,
        paid_to: "Supplier",
        payment_method: "Deducted from VAT Return",
        linked_vat_purchase_id: "vp-1",
        created_at: "2026-03-04T10:00:00Z",
      },
    ],
    labourPayments: [
      {
        id: "l1",
        date: "2026-03-04",
        worker_name: "Dawit",
        labour_rate_id: "lr-1",
        labour_rate_type: "Production",
        quantity_or_units: 100,
        unit_rate: 12,
        total_amount: 1200,
        payment_method: "Cash",
        created_at: "2026-03-04T12:00:00Z",
      },
    ],
    materialPurchases: [
      {
        id: "mp1",
        date: "2026-03-05",
        material_name: "Sand",
        supplier_name: "River Sand",
        quantity: 2,
        unit: "Trips",
        unit_price: 2000,
        total_price: 4000,
        payment_status: "Paid",
        paid_amount: 4000,
        payment_method: "Cash",
        created_at: "2026-03-05T08:00:00Z",
      },
    ],
    pumicePurchases: [],
    supplierPayments: [
      // Linked to mp1 -> should not double-count mp1
      {
        id: "sp1",
        date: "2026-03-05",
        supplier_name: "River Sand",
        purchase_id: "mp1",
        material_name: "Sand",
        amount: 4000,
        method: "Cash",
        created_at: "2026-03-05T08:00:00Z",
      },
    ],
    vatPurchases: [
      {
        id: "vp-1",
        date: "2026-03-06",
        supplier_name: "Hardware",
        invoice_no: "FS-1",
        material_or_service: "Tools",
        before_vat_amount: 1000,
        vat_amount: 150,
        with_wht: false,
        wht_amount: 0,
        total_amount: 1150,
        payment_method: "Cash",
        payment_status: "Paid",
        return_enabled: true,
        return_account: "Cash",
        vat_deduction_pct: 40,
        vat_deduction_amount: 60,
        returned_amount: 1090,
      },
    ],
    internalTransfers: [
      {
        id: "tr-dep",
        date: "2026-03-07",
        from_account: "Cash",
        to_account: "CBE - 1000123456789",
        amount: 5000,
        created_at: "2026-03-07T09:00:00Z",
      },
      {
        id: "tr-wd",
        date: "2026-03-08",
        from_account: "CBE - 1000123456789",
        to_account: "Cash",
        amount: 2000,
        created_at: "2026-03-08T09:00:00Z",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  // Base 10,000 + prior receipt 5,000 = 15,000 period opening
  assert.equal(report.periodOpeningBalance, 15000);
  // Inflows: 6,000 (receipt) + 1,090 (VAT return) + 2,000 (bank withdrawal) = 9,090
  assert.equal(report.totalIn, 9090);
  // Outflows: 1,500 (expense) + 1,200 (labour) + 4,000 (sand once) + 1,150 (VAT purchase) + 5,000 (cash deposit) = 12,850
  assert.equal(report.totalOut, 12850);
  assert.equal(report.closingBalance, 15000 + 9090 - 12850);
  assert.equal(report.isOutOfBalance, false);
  assert.equal(report.hasNegativeRunningBalance, false);
});

test("buildCashBookReport detects negative cash running balance and out-of-balance state", () => {
  const report = buildCashBookReport({
    cashOpeningBalance: 1000,
    sales: [],
    payments: [],
    expenses: [
      {
        id: "e-over",
        date: "2026-03-05",
        expense_type: "Repair",
        title: "Emergency Parts",
        price: 3500,
        paid_to: "Shop",
        payment_method: "Cash",
        created_at: "2026-03-05T10:00:00Z",
      },
    ],
    labourPayments: [],
    supplierPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  assert.equal(report.closingBalance, -2500);
  assert.equal(report.isOutOfBalance, true);
  assert.equal(report.hasNegativeRunningBalance, true);
  assert.equal(report.minRunningBalance, -2500);
  assert.equal(report.negativeEntryCount, 1);
});

test("buildCashBookReport reflects direct deposits to Cash and ignores external deposits to bank accounts", () => {
  const report = buildCashBookReport({
    cashOpeningBalance: 5000,
    sales: [],
    payments: [],
    expenses: [],
    labourPayments: [],
    supplierPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    internalTransfers: [
      {
        id: "dep-bank",
        entry_type: "deposit",
        date: "2026-03-04",
        from_account: "Owner / External Deposit",
        to_account: "CBE - 1000123456789",
        amount: 40000,
        created_at: "2026-03-04T09:00:00Z",
      },
      {
        id: "dep-cash",
        entry_type: "deposit",
        date: "2026-03-05",
        from_account: "Owner / External Deposit (Owner)",
        to_account: "Cash",
        amount: 3500,
        reference_no: "CASH-DEP-1",
        created_at: "2026-03-05T10:00:00Z",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  assert.equal(report.totalIn, 3500);
  assert.equal(report.totalOut, 0);
  assert.equal(report.closingBalance, 8500);
  assert.equal(report.entries.length, 1);
  assert.equal(report.entries[0]?.source, "Account Deposit");
});

test("buildCashBookReport supports startFromZero and deducts Cash transferred to Unassigned Transfer", () => {
  const report = buildCashBookReport({
    cashOpeningBalance: 50000,
    sales: [],
    payments: [
      {
        id: "p-prior",
        sale_id: "s1",
        date: "2026-02-20",
        amount: 20000,
        method: "Cash",
        created_at: "2026-02-20T09:00:00Z",
      },
      {
        id: "p-in",
        sale_id: "s1",
        date: "2026-03-05",
        amount: 15000,
        method: "Cash",
        created_at: "2026-03-05T09:00:00Z",
      },
    ],
    expenses: [],
    labourPayments: [],
    supplierPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    internalTransfers: [
      {
        id: "tr-hold",
        entry_type: "transfer",
        date: "2026-03-06",
        from_account: "Cash",
        to_account: "Unassigned Transfer",
        amount: 6000,
        created_at: "2026-03-06T10:00:00Z",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
    startFromZero: true,
  });

  assert.equal(report.periodOpeningBalance, 0);
  assert.equal(report.totalIn, 15000);
  assert.equal(report.totalOut, 6000);
  assert.equal(report.closingBalance, 9000);
});

test("buildCashBookReport consolidates bulk cash customer payments across multiple sales into one row", () => {
  const sales = [1, 2, 3].map((n) => ({
    id: `cs-${n}`,
    invoice_no: `GDN-00${n}`,
    date: "2026-03-02",
    customer_id: "c1",
    customer_name: "Selam Hardware",
    machine_id: "m-1",
    hcb_type_id: "hcb-20",
    quantity: 100,
    unit_price: 50,
    total_price: 5000,
    loading_status: "Not Loaded by Labour" as const,
    site_delivery: false,
    created_at: "2026-03-02T09:00:00Z",
  }));

  const payments = sales.map((s, idx) => ({
    id: `pay-cust-${idx + 1}`,
    sale_id: s.id,
    batch_id: "pbatch-cash-1",
    amount: 5000,
    method: "Cash",
    reference_number: "REC-020",
    date: "2026-03-05",
    note: "Customer account payment (Selam Hardware)",
    created_at: "2026-03-05T11:00:00Z",
  }));

  const report = buildCashBookReport({
    cashOpeningBalance: 1000,
    sales,
    payments,
    expenses: [],
    labourPayments: [],
    supplierPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  assert.equal(report.entries.length, 1);
  assert.equal(report.entries[0].in_amount, 15000);
  assert.equal(report.totalIn, 15000);
  assert.equal(report.closingBalance, 16000);
});

test("buildCashBookReport consolidates bulk cash supplier payments into one row without double counting", () => {
  const pumicePurchases = [1, 2].map((n) => ({
    id: `pp-cash-${n}`,
    date: "2026-03-14",
    machine_id: "m-1",
    owner_name: "Mojo Pumice",
    supplier_driver_name: `Driver ${n}`,
    truck_plate_number: `AA-20${n}`,
    material_place: "Mojo",
    quantity_trucks: 1,
    unit: "Trip" as const,
    unit_price: 12000,
    total_price: 12000,
    payment_status: "Paid" as const,
    paid_amount: 12000,
    payment_method: "Cash",
    created_at: "2026-03-14T09:00:00Z",
  }));

  const supplierPayments = pumicePurchases.map((pp, idx) => ({
    id: `sp-cash-${idx}`,
    batch_id: "spbatch-cash-1",
    date: "2026-03-14",
    supplier_name: "Mojo Pumice",
    purchase_id: pp.id,
    material_name: "Pumice",
    amount: 12000,
    method: "Cash",
    reference_no: "CASH-V-1",
    notes: "Pumice delivery payment",
    created_at: "2026-03-14T09:00:00Z",
  }));

  const report = buildCashBookReport({
    cashOpeningBalance: 30000,
    sales: [],
    payments: [],
    expenses: [],
    labourPayments: [],
    supplierPayments,
    materialPurchases: [],
    pumicePurchases,
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  assert.equal(report.entries.length, 1);
  assert.equal(report.entries[0].out_amount, 24000);
  assert.equal(report.totalOut, 24000);
  assert.equal(report.closingBalance, 6000);
});



