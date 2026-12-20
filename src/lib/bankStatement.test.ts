import test from "node:test";
import assert from "node:assert/strict";
import { buildBankStatementReport } from "./bankStatement";
import {
  formatBankAccountLabel,
  getConfiguredBankAccounts,
  isBankPaymentMethod,
  isCashPaymentMethod,
  matchPaymentMethodToBankAccount,
  UNASSIGNED_TRANSFER_BANK_ID,
} from "./bankAccounts";
import type { BankAccount } from "../types";

const BANKS: BankAccount[] = [
  {
    id: "bank-cbe",
    bank_name: "CBE",
    account_number: "1000123456789",
    opening_balance: 50000,
  },
  {
    id: "bank-awash",
    bank_name: "Awash Bank",
    account_number: "013209876543",
    opening_balance: 20000,
  },
];

test("bank account helpers distinguish cash vs bank methods and match configured accounts", () => {
  assert.equal(isCashPaymentMethod("Cash"), true);
  assert.equal(isCashPaymentMethod("CBE - 1000123456789"), false);
  assert.equal(isBankPaymentMethod("Cash"), false);
  assert.equal(isBankPaymentMethod("CBE - 1000123456789"), true);
  assert.equal(isBankPaymentMethod("Transfer"), true);

  assert.equal(formatBankAccountLabel(BANKS[0]), "CBE - 1000123456789");
  assert.equal(matchPaymentMethodToBankAccount("CBE - 1000123456789", BANKS)?.id, "bank-cbe");
  assert.equal(matchPaymentMethodToBankAccount("013209876543", BANKS)?.id, "bank-awash");
  assert.equal(matchPaymentMethodToBankAccount("Transfer", BANKS), null);

  const migrated = getConfiguredBankAccounts({ bank_account: "CBE 1000123456789" });
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].bank_name, "CBE");
  assert.equal(migrated[0].account_number, "1000123456789");
});

test("buildBankStatementReport computes opening, in, out, and chronological running balance per bank", () => {
  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [
      {
        id: "s1",
        invoice_no: "INV-001",
        date: "2026-03-02",
        customer_id: "c1",
        customer_name: "Abebe Construction",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        quantity: 1000,
        unit_price: 57.5,
        total_price: 56000,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_at: "2026-03-02T09:00:00Z",
      },
    ],
    payments: [
      // Prior period deposit to CBE: 10,000 -> CBE opening becomes 60,000 for dateFrom 2026-03-01
      {
        id: "p0",
        sale_id: "s1",
        amount: 10000,
        method: "CBE - 1000123456789",
        date: "2026-02-25",
        reference_number: "RCPT-000",
        created_at: "2026-02-25T10:00:00Z",
      },
      // Cash payment must be excluded from bank statement
      {
        id: "p-cash",
        sale_id: "s1",
        amount: 5000,
        method: "Cash",
        date: "2026-03-02",
        reference_number: "RCPT-001",
        created_at: "2026-03-02T10:00:00Z",
      },
      // In-period CBE deposit: +30,000 -> CBE balance 90,000
      {
        id: "p1",
        sale_id: "s1",
        amount: 30000,
        method: "CBE - 1000123456789",
        date: "2026-03-02",
        reference_number: "RCPT-002",
        created_at: "2026-03-02T11:00:00Z",
      },
      // Legacy Transfer deposit: goes to unassigned bucket
      {
        id: "p-legacy",
        sale_id: "s1",
        amount: 4000,
        method: "Transfer",
        date: "2026-03-03",
        reference_number: "RCPT-003",
        created_at: "2026-03-03T11:00:00Z",
      },
    ],
    expenses: [
      {
        id: "e1",
        date: "2026-03-04",
        expense_type: "Fuel",
        title: "Diesel Fuel",
        price: 5000,
        paid_to: "NOC",
        payment_method: "Awash Bank - 013209876543",
        created_at: "2026-03-04T09:00:00Z",
      },
    ],
    labourPayments: [
      {
        id: "l1",
        date: "2026-03-05",
        worker_name: "Alemayehu",
        labour_rate_id: "lr-3",
        labour_rate_type: "Operator",
        quantity_or_units: 1,
        unit_rate: 2800,
        total_amount: 2800,
        payment_method: "CBE - 1000123456789",
        created_at: "2026-03-05T14:00:00Z",
      },
    ],
    materialPurchases: [
      {
        id: "mp1",
        date: "2026-03-03",
        material_name: "Cement",
        supplier_name: "Dangote",
        quantity: 100,
        unit: "Bags",
        unit_price: 900,
        total_price: 90000,
        payment_status: "Partial",
        paid_amount: 12000,
        payment_method: "CBE - 1000123456789",
        created_at: "2026-03-03T08:00:00Z",
      },
    ],
    pumicePurchases: [],
    supplierPayments: [
      // Linked to mp1 -> must NOT double-count mp1
      {
        id: "sp1",
        date: "2026-03-03",
        supplier_name: "Dangote",
        purchase_id: "mp1",
        material_name: "Cement",
        amount: 12000,
        method: "CBE - 1000123456789",
        created_at: "2026-03-03T08:00:00Z",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  const cbe = report.summaries.find((s) => s.bank_id === "bank-cbe");
  const awash = report.summaries.find((s) => s.bank_id === "bank-awash");
  const unassigned = report.summaries.find((s) => s.bank_id === UNASSIGNED_TRANSFER_BANK_ID);

  assert.ok(cbe);
  assert.equal(cbe.period_opening_balance, 60000);
  assert.equal(cbe.total_in, 30000);
  assert.equal(cbe.total_out, 14800); // 12,000 + 2,800 (no double count)
  assert.equal(cbe.closing_balance, 75200);

  assert.ok(awash);
  assert.equal(awash.period_opening_balance, 20000);
  assert.equal(awash.total_in, 0);
  assert.equal(awash.total_out, 5000);
  assert.equal(awash.closing_balance, 15000);

  assert.ok(unassigned);
  assert.equal(unassigned.total_in, 4000);
  assert.equal(unassigned.closing_balance, 4000);
  assert.equal(report.hasUnassignedTransfers, true);
});

test("buildBankStatementReport reflects Manual VAT Sales (IN), VAT Purchases (OUT), and Tax Settlements (OUT)", () => {
  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [],
    payments: [],
    expenses: [],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    manualVatSales: [
      {
        id: "mvs-1",
        date: "2026-03-10",
        invoice_no: "M-INV-001",
        customer_name: "Corporate Buyer",
        before_vat_amount: 10000,
        with_vat: true,
        vat_amount: 1500,
        with_wht: true,
        wht_amount: 300,
        total_amount: 11500, // Net deposited = 11,500 - 300 = 11,200
        deposit_account: "CBE - 1000123456789",
      },
      {
        id: "mvs-cash",
        date: "2026-03-10",
        invoice_no: "M-INV-002",
        customer_name: "Walk-in Cash",
        before_vat_amount: 2000,
        with_vat: true,
        vat_amount: 300,
        with_wht: false,
        wht_amount: 0,
        total_amount: 2300,
        deposit_account: "Cash", // Excluded from bank statement
      },
    ],
    vatPurchases: [
      {
        id: "vp-1",
        date: "2026-03-11",
        supplier_name: "Dangote",
        invoice_no: "PUR-VAT-001",
        material_or_service: "Cement",
        before_vat_amount: 10000,
        vat_amount: 1500,
        with_wht: true,
        wht_amount: 300,
        total_amount: 11500, // Net paid = 11,500 - 300 = 11,200
        payment_method: "Awash Bank - 013209876543",
        payment_status: "Paid",
      },
    ],
    taxSettlements: [
      {
        id: "ts-1",
        date: "2026-03-15",
        tax_type: "VAT Settlement",
        tax_period: "Megabit 2018 E.C.",
        amount_paid: 4500,
        payment_method: "CBE - 1000123456789",
        reference_no: "ERCA-001",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  const cbe = report.summaries.find((s) => s.bank_id === "bank-cbe");
  const awash = report.summaries.find((s) => s.bank_id === "bank-awash");

  assert.ok(cbe);
  assert.equal(cbe.total_in, 11200);
  assert.equal(cbe.total_out, 4500);
  assert.equal(cbe.closing_balance, 50000 + 11200 - 4500);

  assert.ok(awash);
  assert.equal(awash.total_in, 0);
  assert.equal(awash.total_out, 11200);
  assert.equal(awash.closing_balance, 20000 - 11200);
});

test("buildBankStatementReport handles VAT Purchase return to another bank and skips linked % of VAT expense", () => {
  // Purchase: 100,000 before VAT + 15,000 VAT - 3,000 WHT = 112,000 paid from Awash Bank
  // Return enabled: 40% of 15,000 VAT = 6,000 (% of VAT expense), 112,000 - 6,000 = 106,000 returned to CBE
  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [],
    payments: [],
    expenses: [
      {
        id: "exp-vat-1",
        date: "2026-03-12",
        expense_type: "% of VAT",
        title: "40% of VAT — Cement",
        price: 6000,
        paid_to: "Dangote",
        payment_method: "Deducted from VAT Return",
        receipt_no: "PUR-VAT-002",
        linked_vat_purchase_id: "vp-ret-1",
        created_at: "2026-03-12T10:00:00Z",
      },
    ],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    vatPurchases: [
      {
        id: "vp-ret-1",
        date: "2026-03-12",
        supplier_name: "Dangote",
        invoice_no: "PUR-VAT-002",
        material_or_service: "Cement",
        before_vat_amount: 100000,
        vat_amount: 15000,
        with_wht: true,
        wht_amount: 3000,
        total_amount: 115000,
        payment_method: "Awash Bank - 013209876543",
        payment_status: "Paid",
        return_enabled: true,
        return_account: "CBE - 1000123456789",
        vat_deduction_pct: 40,
        vat_deduction_amount: 6000,
        returned_amount: 106000,
        linked_expense_id: "exp-vat-1",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  const cbe = report.summaries.find((s) => s.bank_id === "bank-cbe");
  const awash = report.summaries.find((s) => s.bank_id === "bank-awash");

  assert.ok(cbe);
  assert.equal(cbe.total_in, 106000);
  assert.equal(cbe.total_out, 0);
  assert.equal(cbe.closing_balance, 50000 + 106000);

  assert.ok(awash);
  assert.equal(awash.total_in, 0);
  assert.equal(awash.total_out, 112000);
  assert.equal(awash.closing_balance, 20000 - 112000);

  assert.equal(report.hasUnassignedTransfers, false);
  assert.equal(awash.is_out_of_balance, true);
  assert.deepEqual(report.outOfBalanceBankIds, ["bank-awash"]);
});

test("buildBankStatementReport flags mid-period negative running balance separately from closing out-of-balance", () => {
  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [{ id: "s1", invoice_no: "INV-1", customer_name: "Client", total_price: 80000 } as any],
    payments: [
      {
        id: "p1",
        sale_id: "s1",
        date: "2026-03-10",
        amount: 80000,
        method: "CBE - 1000123456789",
        created_at: "2026-03-10T10:00:00Z",
      },
    ],
    expenses: [
      {
        id: "e1",
        date: "2026-03-05",
        expense_type: "Fuel",
        title: "Fuel Outflow",
        price: 75000,
        paid_to: "Station",
        payment_method: "CBE - 1000123456789",
        receipt_no: "R1",
        created_at: "2026-03-05T10:00:00Z",
      },
      {
        id: "e2",
        date: "2026-03-06",
        expense_type: "Utilities",
        title: "Overdraft Outflow",
        price: 30000,
        paid_to: "Utility",
        payment_method: "Awash Bank - 013209876543",
        receipt_no: "R2",
        created_at: "2026-03-06T10:00:00Z",
      },
    ],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  const cbe = report.summaries.find((s) => s.bank_id === "bank-cbe")!;
  const awash = report.summaries.find((s) => s.bank_id === "bank-awash")!;

  assert.equal(cbe.period_opening_balance, 50000);
  assert.equal(cbe.closing_balance, 55000);
  assert.equal(cbe.min_running_balance, -25000);
  assert.equal(cbe.is_out_of_balance, false);
  assert.equal(cbe.has_negative_running_balance, true);
  assert.equal(cbe.negative_tx_count, 1);

  assert.equal(awash.closing_balance, -10000);
  assert.equal(awash.is_out_of_balance, true);
  assert.equal(awash.has_negative_running_balance, true);
  assert.deepEqual(report.outOfBalanceBankIds, ["bank-awash"]);
  assert.equal(report.negativeEntryCount, 2);
});

test("buildBankStatementReport handles internal transfers (Cash <-> Bank and Bank <-> Bank)", () => {
  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [],
    payments: [],
    expenses: [],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    internalTransfers: [
      {
        id: "tr-1",
        date: "2026-03-05",
        from_account: "Cash",
        to_account: "CBE - 1000123456789",
        amount: 15000,
        reference_no: "DEP-01",
        notes: "Cash deposit to CBE",
        created_at: "2026-03-05T09:00:00Z",
      },
      {
        id: "tr-2",
        date: "2026-03-06",
        from_account: "CBE - 1000123456789",
        to_account: "Awash Bank - 013209876543",
        amount: 8000,
        reference_no: "INT-02",
        notes: "Rebalance Awash",
        created_at: "2026-03-06T10:00:00Z",
      },
      {
        id: "tr-3",
        date: "2026-03-07",
        from_account: "Awash Bank - 013209876543",
        to_account: "Cash",
        amount: 3000,
        reference_no: "WD-03",
        notes: "Petty cash withdrawal",
        created_at: "2026-03-07T11:00:00Z",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  const cbe = report.summaries.find((s) => s.bank_id === "bank-cbe")!;
  const awash = report.summaries.find((s) => s.bank_id === "bank-awash")!;

  assert.equal(cbe.total_in, 15000);
  assert.equal(cbe.total_out, 8000);
  assert.equal(cbe.closing_balance, 50000 + 15000 - 8000);

  assert.equal(awash.total_in, 8000);
  assert.equal(awash.total_out, 3000);
  assert.equal(awash.closing_balance, 20000 + 8000 - 3000);
});

test("buildBankStatementReport reflects direct external/owner deposits into a bank without deducting from other accounts or creating unassigned entries", () => {
  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [],
    payments: [],
    expenses: [],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    internalTransfers: [
      {
        id: "dep-1",
        entry_type: "deposit",
        date: "2026-03-10",
        from_account: "Owner / External Deposit",
        to_account: "CBE - 1000123456789",
        amount: 25000,
        reference_no: "SLIP-99",
        notes: "Working capital deposit",
        created_at: "2026-03-10T09:00:00Z",
      },
      {
        id: "dep-cash",
        entry_type: "deposit",
        date: "2026-03-11",
        from_account: "Owner / External Deposit",
        to_account: "Cash",
        amount: 5000,
        reference_no: "CASH-1",
        created_at: "2026-03-11T09:00:00Z",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
  });

  const cbe = report.summaries.find((s) => s.bank_id === "bank-cbe")!;
  const awash = report.summaries.find((s) => s.bank_id === "bank-awash")!;

  const cbeEntries = report.entries.filter((e) => e.bank_id === "bank-cbe");
  assert.equal(cbe.total_in, 25000);
  assert.equal(cbe.total_out, 0);
  assert.equal(cbe.closing_balance, 75000);
  assert.equal(cbeEntries.length, 1);
  assert.equal(cbeEntries[0]?.source, "Account Deposit");

  assert.equal(awash.total_in, 0);
  assert.equal(awash.total_out, 0);
  assert.equal(awash.closing_balance, 20000);

  assert.equal(report.hasUnassignedTransfers, false);
});

test("buildBankStatementReport supports startFromZero and Unassigned Transfer holding bucket", () => {
  const baseInput = {
    bankAccounts: BANKS,
    sales: [],
    payments: [
      {
        id: "p-prior",
        sale_id: "s1",
        date: "2026-02-15",
        amount: 25000,
        method: "CBE - 1000123456789",
        created_at: "2026-02-15T10:00:00Z",
      },
      {
        id: "p-curr",
        sale_id: "s1",
        date: "2026-03-04",
        amount: 12000,
        method: "CBE - 1000123456789",
        created_at: "2026-03-04T10:00:00Z",
      },
    ],
    expenses: [],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    internalTransfers: [
      {
        id: "tr-unassigned",
        entry_type: "transfer" as const,
        date: "2026-03-08",
        from_account: "Cash",
        to_account: "Unassigned Transfer",
        amount: 9000,
        reference_no: "HOLD-01",
        notes: "Pending bank deposit",
        created_at: "2026-03-08T10:00:00Z",
      },
    ],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
    startFromZero: true,
  };

  const zeroReport = buildBankStatementReport(baseInput);
  const cbeZero = zeroReport.summaries.find((s) => s.bank_id === "bank-cbe")!;
  const unassignedZero = zeroReport.summaries.find((s) => s.bank_id === UNASSIGNED_TRANSFER_BANK_ID)!;

  assert.equal(cbeZero.period_opening_balance, 0);
  assert.equal(cbeZero.total_in, 12000);
  assert.equal(cbeZero.closing_balance, 12000);

  assert.equal(unassignedZero.total_in, 9000);
  assert.equal(unassignedZero.closing_balance, 9000);
  assert.equal(zeroReport.hasUnassignedTransfers, true);
});

test("buildBankStatementReport supports transferring from Unassigned Transfer to a bank account and excluding deleted entries", () => {
  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [
      {
        id: "s-un",
        invoice_no: "GDN-010",
        date: "2026-03-02",
        customer_id: "c1",
        customer_name: "Abebe",
        machine_id: "m-1",
        hcb_type_id: "h1",
        quantity: 100,
        unit_price: 100,
        total_price: 10000,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_at: "2026-03-02T08:00:00Z",
      },
    ],
    payments: [
      {
        id: "p-un-1",
        sale_id: "s-un",
        date: "2026-03-02",
        amount: 10000,
        method: "Unassigned Transfer",
        created_at: "2026-03-02T09:00:00Z",
      },
      {
        id: "p-cbe-hide",
        sale_id: "s-un",
        date: "2026-03-03",
        amount: 5000,
        method: "CBE - 1000123456789",
        created_at: "2026-03-03T09:00:00Z",
      },
    ],
    expenses: [
      {
        id: "exp-hide",
        date: "2026-03-04",
        expense_type: "Fuel",
        title: "Diesel",
        price: 2000,
        paid_to: "Total",
        payment_method: "CBE - 1000123456789",
        created_at: "2026-03-04T09:00:00Z",
      },
    ],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    internalTransfers: [
      {
        id: "tr-from-unassigned",
        entry_type: "transfer",
        date: "2026-03-05",
        from_account: "Unassigned Transfer",
        to_account: "Awash Bank - 013209876543",
        amount: 6000,
        reference_no: "TT-555",
        created_at: "2026-03-05T10:00:00Z",
      },
    ],
    excludedEntryIds: ["in-pay-p-cbe-hide", "out-exp-exp-hide"],
  });

  const unassigned = report.summaries.find((s) => s.bank_id === UNASSIGNED_TRANSFER_BANK_ID)!;
  const awash = report.summaries.find((s) => s.bank_id === "bank-awash")!;
  const cbe = report.summaries.find((s) => s.bank_id === "bank-cbe")!;

  assert.equal(unassigned.total_in, 10000);
  assert.equal(unassigned.total_out, 6000);
  assert.equal(unassigned.closing_balance, 4000);

  assert.equal(awash.total_in, 6000);
  assert.equal(awash.closing_balance, 26000);

  // Both excluded CBE entries (in-pay-p-cbe-hide and out-exp-exp-hide) are omitted from CBE totals & entries
  assert.equal(cbe.total_in, 0);
  assert.equal(cbe.total_out, 0);
  assert.equal(cbe.closing_balance, 50000);
  assert.equal(
    report.entries.some((e) => e.id === "in-pay-p-cbe-hide" || e.id === "out-exp-exp-hide"),
    false
  );
});

test("buildBankStatementReport consolidates a 10-sale bulk customer payment into a single statement row", () => {
  const sales = Array.from({ length: 10 }, (_, idx) => ({
    id: `sale-b-${idx + 1}`,
    invoice_no: `INV-${String(idx + 1).padStart(3, "0")}`,
    customer_id: "cust-bulk",
    customer_name: "Abebe Contracting",
    total_price: 10000,
  })) as any[];

  const payments = sales.map((s, idx) => ({
    id: `pay-cust-b-${idx + 1}`,
    sale_id: s.id,
    batch_id: "pbatch-999",
    date: "2026-03-10",
    amount: 10000,
    method: "CBE - 1000123456789",
    reference_number: "REC-050",
    note: "Customer account payment (Abebe Contracting)",
    created_at: "2026-03-10T10:00:00Z",
  }));

  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales,
    payments,
    expenses: [],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases: [],
    supplierPayments: [],
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
    selectedBankId: "bank-cbe",
  });

  assert.equal(report.entries.length, 1);
  assert.equal(report.entries[0].in_amount, 100000);
  assert.equal(report.entries[0].party, "Abebe Contracting");
  assert.equal(report.entries[0].reference, "REC-050");
  assert.ok(report.entries[0].description.includes("10 sales"));
  assert.equal(report.totalIn, 100000);
});

test("buildBankStatementReport consolidates bulk vendor/supplier payments into one row without legacy fallback duplicates", () => {
  const pumicePurchases = [1, 2, 3].map((n) => ({
    id: `pp-bulk-${n}`,
    date: "2026-03-12",
    machine_id: "m-1",
    owner_name: "Nazret Quarry",
    supplier_driver_name: `Driver ${n}`,
    truck_plate_number: `AA-10${n}`,
    material_place: "Nazret",
    quantity_trucks: 1,
    unit: "Trip" as const,
    unit_price: 15000,
    total_price: 15000,
    payment_status: "Paid" as const,
    paid_amount: 15000,
    payment_method: "CBE - 1000123456789",
    created_at: "2026-03-12T08:30:00Z",
  }));

  const supplierPayments = pumicePurchases.map((pp, idx) => ({
    id: `sp-b-${idx + 1}`,
    batch_id: "spbatch-pum-1",
    date: "2026-03-12",
    supplier_name: "Nazret Quarry",
    purchase_id: pp.id,
    material_name: "Pumice",
    amount: 15000,
    method: "CBE - 1000123456789",
    reference_no: "TRF-PUM-1",
    notes: "Pumice delivery payment (1 Trip)",
    created_at: "2026-03-12T08:30:00Z",
  }));

  const report = buildBankStatementReport({
    bankAccounts: BANKS,
    sales: [],
    payments: [],
    expenses: [],
    labourPayments: [],
    materialPurchases: [],
    pumicePurchases,
    supplierPayments,
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
    selectedBankId: "bank-cbe",
  });

  assert.equal(report.entries.length, 1);
  assert.equal(report.entries[0].out_amount, 45000);
  assert.equal(report.entries[0].party, "Nazret Quarry");
  assert.equal(report.totalOut, 45000);
});


