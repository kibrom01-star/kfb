import type {
  CustomerPayment,
  ExpenseRecord,
  InternalTransferRecord,
  LabourPayment,
  ManualVatSaleRecord,
  MaterialPurchase,
  PumicePurchase,
  SaleRecord,
  SupplierPayment,
  TaxSettlementRecord,
  VatPurchaseRecord,
} from "../types";
import { isCashPaymentMethod, isExternalDepositSource } from "./bankAccounts";
import { groupCustomerPayments } from "./customerPaymentGrouping";
import { groupSupplierPayments } from "./supplierPaymentGrouping";

export type CashTransactionSource =
  | "Customer Receipt"
  | "Manual VAT Sale"
  | "Expense"
  | "Labour Payroll"
  | "Material Purchase"
  | "Pumice Purchase"
  | "Supplier Payment"
  | "VAT Purchase"
  | "VAT Purchase Return"
  | "Tax Payment"
  | "Account Deposit"
  | "Internal Transfer";

export interface CashBookEntry {
  id: string;
  date: string;
  created_at: string;
  direction: "in" | "out";
  source: CashTransactionSource;
  reference: string;
  party: string;
  description: string;
  in_amount: number;
  out_amount: number;
  running_balance: number;
}

export interface BuildCashBookInput {
  cashOpeningBalance?: number;
  payments: CustomerPayment[];
  sales: SaleRecord[];
  expenses: ExpenseRecord[];
  labourPayments: LabourPayment[];
  supplierPayments: SupplierPayment[];
  materialPurchases: MaterialPurchase[];
  pumicePurchases: PumicePurchase[];
  manualVatSales?: ManualVatSaleRecord[];
  vatPurchases?: VatPurchaseRecord[];
  taxSettlements?: TaxSettlementRecord[];
  internalTransfers?: InternalTransferRecord[];
  dateFrom?: string;
  dateTo?: string;
  startFromZero?: boolean;
}

export interface CashBookReport {
  baseOpeningBalance: number;
  periodOpeningBalance: number;
  totalIn: number;
  totalOut: number;
  netChange: number;
  closingBalance: number;
  entries: CashBookEntry[];
  isOutOfBalance: boolean;
  hasNegativeRunningBalance: boolean;
  minRunningBalance: number;
  negativeEntryCount: number;
}

function normalizeDateKey(d?: string): string {
  return String(d || "").split("T")[0];
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function buildCashBookReport(input: BuildCashBookInput): CashBookReport {
  const {
    cashOpeningBalance = 0,
    payments,
    sales,
    expenses,
    labourPayments,
    supplierPayments,
    materialPurchases,
    pumicePurchases,
    manualVatSales = [],
    vatPurchases = [],
    taxSettlements = [],
    internalTransfers = [],
    dateFrom,
    dateTo,
    startFromZero = false,
  } = input;

  const saleById = new Map<string, SaleRecord>();
  for (const s of sales) {
    saleById.set(s.id, s);
  }

  const purchaseById = new Map<string, MaterialPurchase>();
  for (const mp of materialPurchases) {
    purchaseById.set(mp.id, mp);
  }
  const pumiceById = new Map<string, PumicePurchase>();
  for (const pp of pumicePurchases) {
    pumiceById.set(pp.id, pp);
  }

  interface RawCashTx {
    id: string;
    date: string;
    created_at: string;
    direction: "in" | "out";
    source: CashTransactionSource;
    reference: string;
    party: string;
    description: string;
    amount: number;
  }

  const rawTxs: RawCashTx[] = [];

  // 1. IN: Cash Customer Receipts (bulk allocations consolidated into 1 row)
  const customerPaymentGroups = groupCustomerPayments(payments, sales);
  for (const grp of customerPaymentGroups) {
    if (grp.totalAmount <= 0 || !isCashPaymentMethod(grp.method)) continue;
    const dk = normalizeDateKey(grp.date);
    const invPreview =
      grp.invoiceNos.length === 1
        ? grp.invoiceNos[0]
        : grp.invoiceNos.length > 1
        ? `${grp.invoiceNos.length} sales (${grp.invoiceNos.slice(0, 2).join(", ")}${
            grp.invoiceNos.length > 2 ? ` +${grp.invoiceNos.length - 2}` : ""
          })`
        : `${grp.saleIds.length} sales`;
    const isGenericNote = /^Customer account payment/i.test(grp.note);
    const description = grp.isBulk
      ? grp.note && !isGenericNote
        ? `${grp.note} (${invPreview})`
        : `Bulk cash receipt for ${invPreview}`
      : grp.note || (grp.invoiceNos[0] ? `Cash receipt for ${grp.invoiceNos[0]}` : "Cash sales receipt");

    rawTxs.push({
      id: grp.isBulk ? `cash-in-pay-grp-${grp.groupId}` : `cash-in-pay-${grp.representativeId}`,
      date: dk,
      created_at: grp.createdAt || `${dk}T00:00:00.000Z`,
      direction: "in",
      source: "Customer Receipt",
      reference:
        grp.reference ||
        (grp.invoiceNos.length === 1
          ? grp.invoiceNos[0]
          : grp.invoiceNos.length > 1
          ? `${grp.invoiceNos.length} Sales`
          : "-"),
      party: grp.customerName || "Customer Receipt",
      description,
      amount: grp.totalAmount,
    });
  }

  // 2. OUT: Cash Expenses (skip linked % of VAT return expense)
  for (const exp of expenses) {
    if (exp.linked_vat_purchase_id || exp.payment_method === "Deducted from VAT Return") {
      continue;
    }
    const amt = Number(exp.price) || 0;
    if (amt <= 0 || !isCashPaymentMethod(exp.payment_method)) continue;
    const dk = normalizeDateKey(exp.date);
    rawTxs.push({
      id: `cash-out-exp-${exp.id}`,
      date: dk,
      created_at: exp.created_at || `${dk}T00:00:00.000Z`,
      direction: "out",
      source: "Expense",
      reference: (exp.receipt_no || "").trim() || "-",
      party: (exp.paid_to || "").trim() || exp.expense_type,
      description: exp.title || exp.expense_type,
      amount: amt,
    });
  }

  // 3. OUT: Cash Labour Payroll
  for (const lp of labourPayments) {
    const amt = Number(lp.total_amount) || 0;
    if (amt <= 0 || !isCashPaymentMethod(lp.payment_method)) continue;
    const dk = normalizeDateKey(lp.date);
    rawTxs.push({
      id: `cash-out-lab-${lp.id}`,
      date: dk,
      created_at: lp.created_at || `${dk}T00:00:00.000Z`,
      direction: "out",
      source: "Labour Payroll",
      reference: (lp.voucher_no || "").trim() || "-",
      party: lp.worker_name || "Worker",
      description: lp.labour_rate_type || "Labour Wage",
      amount: amt,
    });
  }

  // 4. OUT: Cash Supplier Payments + legacy purchases (bulk batches combined into 1 row)
  const linkedPurchaseIds = new Set<string>();
  for (const sp of supplierPayments) {
    if (sp.purchase_id) {
      linkedPurchaseIds.add(sp.purchase_id);
    }
  }

  for (const grp of groupSupplierPayments(supplierPayments, materialPurchases, pumicePurchases)) {
    if (grp.totalAmount <= 0 || !isCashPaymentMethod(grp.method)) continue;

    const source: CashTransactionSource = grp.hasLinkedMaterialPurchase
      ? "Material Purchase"
      : grp.isPumice
      ? "Pumice Purchase"
      : "Supplier Payment";

    const count = grp.purchaseIds.length || grp.payments.length;
    const description = grp.isBulk
      ? `Combined cash payment (${count} ${grp.isPumice ? "Pumice deliveries" : "purchases"})`
      : grp.notes || (grp.materials[0] ? `${grp.materials[0]} cash payment` : "Supplier cash settlement");

    const dk = normalizeDateKey(grp.date);
    rawTxs.push({
      id: grp.isBulk ? `cash-out-sp-grp-${grp.groupId}` : `cash-out-sp-${grp.representativeId}`,
      date: dk,
      created_at: grp.createdAt || `${dk}T00:00:00.000Z`,
      direction: "out",
      source,
      reference: grp.reference || "-",
      party: grp.supplierName || "Supplier",
      description,
      amount: grp.totalAmount,
    });
  }

  for (const mp of materialPurchases) {
    if (linkedPurchaseIds.has(mp.id)) continue;
    const paid =
      mp.paid_amount !== undefined
        ? Number(mp.paid_amount) || 0
        : mp.payment_status === "Credit"
        ? 0
        : Number(mp.total_price) || 0;
    if (paid <= 0 || !isCashPaymentMethod(mp.payment_method)) continue;
    const dk = normalizeDateKey(mp.date);
    rawTxs.push({
      id: `cash-out-mp-${mp.id}`,
      date: dk,
      created_at: mp.created_at || `${dk}T00:00:00.000Z`,
      direction: "out",
      source: "Material Purchase",
      reference: (mp.reference_no || "").trim() || "-",
      party: mp.supplier_name || "Supplier",
      description: `${mp.material_name} (${mp.quantity} ${mp.unit})`,
      amount: paid,
    });
  }

  for (const pp of pumicePurchases) {
    if (linkedPurchaseIds.has(pp.id)) continue;
    const paid =
      pp.paid_amount !== undefined
        ? Number(pp.paid_amount) || 0
        : pp.payment_status === "Credit"
        ? 0
        : Number(pp.total_price) || 0;
    if (paid <= 0 || !isCashPaymentMethod(pp.payment_method)) continue;
    const dk = normalizeDateKey(pp.date);
    rawTxs.push({
      id: `cash-out-pp-${pp.id}`,
      date: dk,
      created_at: pp.created_at || `${dk}T00:00:00.000Z`,
      direction: "out",
      source: "Pumice Purchase",
      reference: (pp.reference_no || pp.truck_plate_number || "").trim() || "-",
      party: pp.owner_name || pp.supplier_driver_name || "Pumice Vendor",
      description: `Pumice (${pp.quantity_trucks} ${pp.unit})`,
      amount: paid,
    });
  }

  // 5. IN: Cash Manual VAT Sales
  for (const ms of manualVatSales) {
    const wht = ms.with_wht ? Number(ms.wht_amount) || 0 : 0;
    const netReceived = Math.max(0, round2((Number(ms.total_amount) || 0) - wht));
    if (netReceived <= 0 || !isCashPaymentMethod(ms.deposit_account || "Cash")) continue;
    const dk = normalizeDateKey(ms.date);
    rawTxs.push({
      id: `cash-in-mvs-${ms.id}`,
      date: dk,
      created_at: ms.created_at || `${dk}T00:00:00.000Z`,
      direction: "in",
      source: "Manual VAT Sale",
      reference: (ms.invoice_no || "").trim() || "-",
      party: ms.customer_name || "Manual Sale",
      description: (ms.notes || "").trim() || "Cash manual VAT sale",
      amount: netReceived,
    });
  }

  // 6. OUT & RETURN IN: Cash VAT Purchases
  for (const vp of vatPurchases) {
    if (vp.payment_status === "Unpaid") continue;
    const wht = vp.with_wht ? Number(vp.wht_amount) || 0 : 0;
    const netPaid = Math.max(0, round2((Number(vp.total_amount) || 0) - wht));
    if (netPaid <= 0) continue;
    const dk = normalizeDateKey(vp.date);

    if (isCashPaymentMethod(vp.payment_method)) {
      rawTxs.push({
        id: `cash-out-vp-${vp.id}`,
        date: dk,
        created_at: vp.created_at || `${dk}T00:00:00.000Z`,
        direction: "out",
        source: "VAT Purchase",
        reference: (vp.invoice_no || "").trim() || "-",
        party: vp.supplier_name || "Supplier",
        description: vp.material_or_service || "VAT Purchase",
        amount: netPaid,
      });
    }

    if (vp.return_enabled && isCashPaymentMethod(vp.return_account)) {
      const vatDeduction =
        vp.vat_deduction_amount !== undefined
          ? Number(vp.vat_deduction_amount) || 0
          : round2((Number(vp.vat_amount) || 0) * ((Number(vp.vat_deduction_pct) || 0) / 100));
      const returnedAmt =
        vp.returned_amount !== undefined
          ? Number(vp.returned_amount) || 0
          : Math.max(0, round2(netPaid - vatDeduction));
      if (returnedAmt > 0) {
        rawTxs.push({
          id: `cash-in-vp-ret-${vp.id}`,
          date: dk,
          created_at: vp.created_at || `${dk}T00:00:00.000Z`,
          direction: "in",
          source: "VAT Purchase Return",
          reference: (vp.invoice_no || "").trim() || "-",
          party: vp.supplier_name || "Supplier",
          description: vp.vat_deduction_pct
            ? `VAT purchase cash return (${vp.vat_deduction_pct}% VAT deducted)`
            : "VAT purchase cash return",
          amount: returnedAmt,
        });
      }
    }
  }

  // 7. OUT: Cash Tax Settlements
  for (const ts of taxSettlements) {
    const amt = Number(ts.amount_paid) || 0;
    if (amt <= 0 || !isCashPaymentMethod(ts.payment_method)) continue;
    const dk = normalizeDateKey(ts.date);
    rawTxs.push({
      id: `cash-out-ts-${ts.id}`,
      date: dk,
      created_at: ts.created_at || `${dk}T00:00:00.000Z`,
      direction: "out",
      source: "Tax Payment",
      reference: (ts.reference_no || "").trim() || "-",
      party: (ts.tax_office || "").trim() || "ERCA / Revenue Authority",
      description: ts.tax_period ? `${ts.tax_type} (${ts.tax_period})` : ts.tax_type,
      amount: amt,
    });
  }

  // 8. IN / OUT: Direct Cash Deposits & Internal Transfers involving Cash
  for (const tr of internalTransfers) {
    const amt = Number(tr.amount) || 0;
    if (amt <= 0) continue;
    const dk = normalizeDateKey(tr.date);
    const created = tr.created_at || `${dk}T00:00:00.000Z`;
    const ref = (tr.reference_no || "").trim() || "-";

    const isDeposit =
      tr.entry_type === "deposit" || isExternalDepositSource(tr.from_account);

    if (isDeposit) {
      if (isCashPaymentMethod(tr.to_account)) {
        const sourceLabel = String(tr.from_account || "").trim();
        const party =
          sourceLabel && !isExternalDepositSource(sourceLabel)
            ? sourceLabel
            : "Owner / Direct Deposit";
        rawTxs.push({
          id: `cash-dep-in-${tr.id}`,
          date: dk,
          created_at: created,
          direction: "in",
          source: "Account Deposit",
          reference: ref,
          party,
          description: (tr.notes || "").trim() || "Direct deposit to Cash on Hand",
          amount: amt,
        });
      }
      continue;
    }

    if (isCashPaymentMethod(tr.from_account) && !isCashPaymentMethod(tr.to_account)) {
      rawTxs.push({
        id: `cash-tr-out-${tr.id}`,
        date: dk,
        created_at: created,
        direction: "out",
        source: "Internal Transfer",
        reference: ref,
        party: String(tr.to_account || "Bank"),
        description: (tr.notes || "").trim() || `Cash deposit to ${tr.to_account}`,
        amount: amt,
      });
    } else if (!isCashPaymentMethod(tr.from_account) && isCashPaymentMethod(tr.to_account)) {
      rawTxs.push({
        id: `cash-tr-in-${tr.id}`,
        date: dk,
        created_at: created,
        direction: "in",
        source: "Internal Transfer",
        reference: ref,
        party: String(tr.from_account || "Bank"),
        description: (tr.notes || "").trim() || `Cash withdrawal from ${tr.from_account}`,
        amount: amt,
      });
    }
  }

  rawTxs.sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    const cc = a.created_at.localeCompare(b.created_at);
    if (cc !== 0) return cc;
    return a.id.localeCompare(b.id);
  });

  const baseOpeningBalance = startFromZero ? 0 : round2(cashOpeningBalance);
  let running = baseOpeningBalance;
  let periodOpeningBalance = baseOpeningBalance;
  let totalIn = 0;
  let totalOut = 0;
  let minRunningBalance = baseOpeningBalance;
  let negativeEntryCount = 0;
  let minInitialized = false;

  const entries: CashBookEntry[] = [];

  for (const tx of rawTxs) {
    const beforeFrom = Boolean(dateFrom && tx.date < dateFrom);
    const afterTo = Boolean(dateTo && tx.date > dateTo);
    const inRange = !beforeFrom && !afterTo;

    if (startFromZero && beforeFrom) {
      continue;
    }

    const inAmt = tx.direction === "in" ? tx.amount : 0;
    const outAmt = tx.direction === "out" ? tx.amount : 0;
    running = round2(running + inAmt - outAmt);

    if (beforeFrom) {
      periodOpeningBalance = running;
      continue;
    }

    if (inRange) {
      if (!minInitialized) {
        minRunningBalance = periodOpeningBalance;
        minInitialized = true;
      }
      totalIn = round2(totalIn + inAmt);
      totalOut = round2(totalOut + outAmt);
      minRunningBalance = round2(Math.min(minRunningBalance, running));
      if (running < 0) {
        negativeEntryCount += 1;
      }
      entries.push({
        id: tx.id,
        date: tx.date,
        created_at: tx.created_at,
        direction: tx.direction,
        source: tx.source,
        reference: tx.reference,
        party: tx.party,
        description: tx.description,
        in_amount: inAmt,
        out_amount: outAmt,
        running_balance: running,
      });
    }
  }

  const closingBalance = round2(periodOpeningBalance + totalIn - totalOut);
  if (!minInitialized) {
    minRunningBalance = round2(Math.min(periodOpeningBalance, closingBalance));
  }

  return {
    baseOpeningBalance,
    periodOpeningBalance,
    totalIn,
    totalOut,
    netChange: round2(totalIn - totalOut),
    closingBalance,
    entries,
    isOutOfBalance: closingBalance < 0,
    hasNegativeRunningBalance: closingBalance < 0 || minRunningBalance < 0 || negativeEntryCount > 0,
    minRunningBalance,
    negativeEntryCount,
  };
}
