import type {
  BankAccount,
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
import {
  formatBankAccountLabel,
  isBankPaymentMethod,
  isExternalDepositSource,
  isUnassignedTransferAccount,
  matchPaymentMethodToBankAccount,
  UNASSIGNED_TRANSFER_BANK_ID,
  UNASSIGNED_TRANSFER_BANK_LABEL,
} from "./bankAccounts";
import { groupCustomerPayments } from "./customerPaymentGrouping";
import { groupSupplierPayments } from "./supplierPaymentGrouping";

export type BankTransactionSource =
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

export interface BankStatementEntry {
  id: string;
  date: string;
  created_at: string;
  bank_id: string;
  bank_label: string;
  raw_method: string;
  direction: "in" | "out";
  source: BankTransactionSource;
  reference: string;
  party: string;
  description: string;
  in_amount: number;
  out_amount: number;
  running_balance: number;
  in_range: boolean;
}

export interface BankAccountStatementSummary {
  bank_id: string;
  bank_name: string;
  account_number: string;
  account_holder?: string;
  label: string;
  is_unassigned?: boolean;
  base_opening_balance: number;
  period_opening_balance: number;
  total_in: number;
  total_out: number;
  net_change: number;
  closing_balance: number;
  tx_count: number;
  is_out_of_balance: boolean;
  has_negative_running_balance: boolean;
  min_running_balance: number;
  negative_tx_count: number;
}

export interface BuildBankStatementInput {
  bankAccounts: BankAccount[];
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
  selectedBankId?: string;
  startFromZero?: boolean;
  excludedEntryIds?: string[];
}

export interface BankStatementReport {
  summaries: BankAccountStatementSummary[];
  entries: BankStatementEntry[];
  totalOpeningBalance: number;
  totalIn: number;
  totalOut: number;
  totalClosingBalance: number;
  hasUnassignedTransfers: boolean;
  outOfBalanceBankIds: string[];
  negativeEntryCount: number;
}

function normalizeDateKey(d?: string): string {
  return String(d || "").split("T")[0];
}

export function buildBankStatementReport(input: BuildBankStatementInput): BankStatementReport {
  const {
    bankAccounts,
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
    selectedBankId,
    startFromZero = false,
    excludedEntryIds = [],
  } = input;

  const saleById = new Map<string, SaleRecord>();
  for (const s of sales) {
    saleById.set(s.id, s);
  }

  const resolveBankBucket = (rawMethod?: string): { bank_id: string; bank_label: string } | null => {
    if (!isBankPaymentMethod(rawMethod)) return null;
    if (isUnassignedTransferAccount(rawMethod)) {
      return {
        bank_id: UNASSIGNED_TRANSFER_BANK_ID,
        bank_label: UNASSIGNED_TRANSFER_BANK_LABEL,
      };
    }
    const matched = matchPaymentMethodToBankAccount(rawMethod, bankAccounts);
    if (matched) {
      return {
        bank_id: matched.id,
        bank_label: formatBankAccountLabel(matched),
      };
    }
    return {
      bank_id: UNASSIGNED_TRANSFER_BANK_ID,
      bank_label: UNASSIGNED_TRANSFER_BANK_LABEL,
    };
  };

  interface RawTx {
    id: string;
    legacyExcludedIds?: string[];
    date: string;
    created_at: string;
    bank_id: string;
    bank_label: string;
    raw_method: string;
    direction: "in" | "out";
    source: BankTransactionSource;
    reference: string;
    party: string;
    description: string;
    amount: number;
  }

  const rawTxs: RawTx[] = [];

  // 1. IN: Customer Receipts paid via bank transfer / bank account (bulk allocations consolidated into 1 row)
  const customerPaymentGroups = groupCustomerPayments(payments, sales);
  for (const grp of customerPaymentGroups) {
    if (grp.totalAmount <= 0) continue;
    const bucket = resolveBankBucket(grp.method);
    if (!bucket) continue;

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
        : `Bulk receipt for ${invPreview}`
      : grp.note || (grp.invoiceNos[0] ? `Receipt for ${grp.invoiceNos[0]}` : "Customer bank deposit");

    rawTxs.push({
      id: grp.isBulk ? `in-pay-grp-${grp.groupId}` : `in-pay-${grp.representativeId}`,
      legacyExcludedIds: grp.isBulk ? grp.paymentIds.map((pid) => `in-pay-${pid}`) : undefined,
      date: normalizeDateKey(grp.date),
      created_at: grp.createdAt || `${normalizeDateKey(grp.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: grp.method,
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

  // 2. OUT: Expenses paid via bank (skip % of VAT expenses already netted via VAT Purchase Return)
  for (const exp of expenses) {
    if (exp.linked_vat_purchase_id || exp.payment_method === "Deducted from VAT Return") {
      continue;
    }
    const amt = Number(exp.price) || 0;
    if (amt <= 0) continue;
    const bucket = resolveBankBucket(exp.payment_method);
    if (!bucket) continue;
    rawTxs.push({
      id: `out-exp-${exp.id}`,
      date: normalizeDateKey(exp.date),
      created_at: exp.created_at || `${normalizeDateKey(exp.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: exp.payment_method,
      direction: "out",
      source: "Expense",
      reference: (exp.receipt_no || "").trim() || "-",
      party: (exp.paid_to || "").trim() || exp.expense_type,
      description: exp.title || exp.expense_type,
      amount: amt,
    });
  }

  // 3. OUT: Labour Payroll paid via bank
  for (const lp of labourPayments) {
    const amt = Number(lp.total_amount) || 0;
    if (amt <= 0) continue;
    const bucket = resolveBankBucket(lp.payment_method);
    if (!bucket) continue;
    rawTxs.push({
      id: `out-lab-${lp.id}`,
      date: normalizeDateKey(lp.date),
      created_at: lp.created_at || `${normalizeDateKey(lp.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: lp.payment_method,
      direction: "out",
      source: "Labour Payroll",
      reference: (lp.voucher_no || "").trim() || "-",
      party: lp.worker_name || "Worker",
      description: lp.labour_rate_type || "Labour Wage",
      amount: amt,
    });
  }

  // 4. OUT: Supplier Payments (covers Material & Pumice initial + settlement payments; bulk batches combined into 1 row)
  const linkedPurchaseIds = new Set<string>();
  for (const sp of supplierPayments) {
    if (sp.purchase_id) {
      linkedPurchaseIds.add(sp.purchase_id);
    }
  }

  for (const grp of groupSupplierPayments(supplierPayments, materialPurchases, pumicePurchases)) {
    if (grp.totalAmount <= 0) continue;
    const bucket = resolveBankBucket(grp.method);
    if (!bucket) continue;

    const source: BankTransactionSource = grp.hasLinkedMaterialPurchase
      ? "Material Purchase"
      : grp.isPumice
      ? "Pumice Purchase"
      : "Supplier Payment";

    const count = grp.purchaseIds.length || grp.payments.length;
    const description = grp.isBulk
      ? `Combined payment (${count} ${grp.isPumice ? "Pumice deliveries" : "purchases"})`
      : grp.notes || (grp.materials[0] ? `${grp.materials[0]} payment` : "Supplier settlement");

    rawTxs.push({
      id: grp.isBulk ? `out-sp-grp-${grp.groupId}` : `out-sp-${grp.representativeId}`,
      legacyExcludedIds: grp.isBulk ? grp.paymentIds.map((pid) => `out-sp-${pid}`) : undefined,
      date: normalizeDateKey(grp.date),
      created_at: grp.createdAt || `${normalizeDateKey(grp.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: grp.method,
      direction: "out",
      source,
      reference: grp.reference || "-",
      party: grp.supplierName || "Supplier",
      description,
      amount: grp.totalAmount,
    });
  }

  // Fallback for legacy MaterialPurchases that have paid_amount > 0 without a linked SupplierPayment
  for (const mp of materialPurchases) {
    if (linkedPurchaseIds.has(mp.id)) continue;
    const paid =
      mp.paid_amount !== undefined
        ? Number(mp.paid_amount) || 0
        : mp.payment_status === "Credit"
        ? 0
        : Number(mp.total_price) || 0;
    if (paid <= 0) continue;
    const bucket = resolveBankBucket(mp.payment_method);
    if (!bucket) continue;
    rawTxs.push({
      id: `out-mp-legacy-${mp.id}`,
      date: normalizeDateKey(mp.date),
      created_at: mp.created_at || `${normalizeDateKey(mp.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: mp.payment_method,
      direction: "out",
      source: "Material Purchase",
      reference: (mp.reference_no || "").trim() || "-",
      party: mp.supplier_name || "Supplier",
      description: `${mp.material_name} (${mp.quantity} ${mp.unit})`,
      amount: paid,
    });
  }

  // Fallback for legacy PumicePurchases that have paid_amount > 0 without a linked SupplierPayment
  for (const pp of pumicePurchases) {
    if (linkedPurchaseIds.has(pp.id)) continue;
    const paid =
      pp.paid_amount !== undefined
        ? Number(pp.paid_amount) || 0
        : pp.payment_status === "Credit"
        ? 0
        : Number(pp.total_price) || 0;
    if (paid <= 0) continue;
    const bucket = resolveBankBucket(pp.payment_method);
    if (!bucket) continue;
    rawTxs.push({
      id: `out-pp-legacy-${pp.id}`,
      date: normalizeDateKey(pp.date),
      created_at: pp.created_at || `${normalizeDateKey(pp.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: pp.payment_method,
      direction: "out",
      source: "Pumice Purchase",
      reference: (pp.reference_no || pp.truck_plate_number || "").trim() || "-",
      party: pp.owner_name || pp.supplier_driver_name || "Pumice Vendor",
      description: `Pumice (${pp.quantity_trucks} ${pp.unit})`,
      amount: paid,
    });
  }

  // 5. IN: Manual VAT Sales deposited into a bank account (net received after WHT)
  for (const ms of manualVatSales) {
    const wht = ms.with_wht ? Number(ms.wht_amount) || 0 : 0;
    const netReceived = Math.max(0, Math.round(((Number(ms.total_amount) || 0) - wht) * 100) / 100);
    if (netReceived <= 0) continue;
    const bucket = resolveBankBucket(ms.deposit_account);
    if (!bucket) continue;
    rawTxs.push({
      id: `in-mvs-${ms.id}`,
      date: normalizeDateKey(ms.date),
      created_at: ms.created_at || `${normalizeDateKey(ms.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: String(ms.deposit_account || ""),
      direction: "in",
      source: "Manual VAT Sale",
      reference: (ms.invoice_no || "").trim() || "-",
      party: ms.customer_name || "Manual Sale",
      description: (ms.notes || "").trim() || "Manual VAT sale deposit",
      amount: netReceived,
    });
  }

  // 6. OUT & RETURN IN: VAT Purchases paid via bank account (and optional return to another bank after % of VAT deduction)
  for (const vp of vatPurchases) {
    if (vp.payment_status === "Unpaid") continue;
    const wht = vp.with_wht ? Number(vp.wht_amount) || 0 : 0;
    const netPaid = Math.max(0, Math.round(((Number(vp.total_amount) || 0) - wht) * 100) / 100);
    if (netPaid <= 0) continue;
    const bucket = resolveBankBucket(vp.payment_method);
    if (bucket) {
      rawTxs.push({
        id: `out-vp-${vp.id}`,
        date: normalizeDateKey(vp.date),
        created_at: vp.created_at || `${normalizeDateKey(vp.date)}T00:00:00.000Z`,
        bank_id: bucket.bank_id,
        bank_label: bucket.bank_label,
        raw_method: String(vp.payment_method || ""),
        direction: "out",
        source: "VAT Purchase",
        reference: (vp.invoice_no || "").trim() || "-",
        party: vp.supplier_name || "Supplier",
        description: vp.material_or_service || "VAT Purchase",
        amount: netPaid,
      });
    }

    if (vp.return_enabled) {
      const vatDeduction =
        vp.vat_deduction_amount !== undefined
          ? Number(vp.vat_deduction_amount) || 0
          : Math.round(
              (Number(vp.vat_amount) || 0) * ((Number(vp.vat_deduction_pct) || 0) / 100) * 100
            ) / 100;
      const returnedAmt =
        vp.returned_amount !== undefined
          ? Number(vp.returned_amount) || 0
          : Math.max(0, Math.round((netPaid - vatDeduction) * 100) / 100);
      if (returnedAmt > 0) {
        const returnBucket = resolveBankBucket(vp.return_account);
        if (returnBucket) {
          rawTxs.push({
            id: `in-vp-ret-${vp.id}`,
            date: normalizeDateKey(vp.date),
            created_at: vp.created_at || `${normalizeDateKey(vp.date)}T00:00:00.000Z`,
            bank_id: returnBucket.bank_id,
            bank_label: returnBucket.bank_label,
            raw_method: String(vp.return_account || ""),
            direction: "in",
            source: "VAT Purchase Return",
            reference: (vp.invoice_no || "").trim() || "-",
            party: vp.supplier_name || "Supplier",
            description: vp.vat_deduction_pct
              ? `VAT purchase return (${vp.vat_deduction_pct}% VAT deducted)`
              : "VAT purchase return",
            amount: returnedAmt,
          });
        }
      }
    }
  }

  // 7. OUT: Government Tax Settlements paid via bank account
  for (const ts of taxSettlements) {
    const amt = Number(ts.amount_paid) || 0;
    if (amt <= 0) continue;
    const bucket = resolveBankBucket(ts.payment_method);
    if (!bucket) continue;
    rawTxs.push({
      id: `out-ts-${ts.id}`,
      date: normalizeDateKey(ts.date),
      created_at: ts.created_at || `${normalizeDateKey(ts.date)}T00:00:00.000Z`,
      bank_id: bucket.bank_id,
      bank_label: bucket.bank_label,
      raw_method: ts.payment_method,
      direction: "out",
      source: "Tax Payment",
      reference: (ts.reference_no || "").trim() || "-",
      party: (ts.tax_office || "").trim() || "ERCA / Revenue Authority",
      description: ts.tax_period ? `${ts.tax_type} (${ts.tax_period})` : ts.tax_type,
      amount: amt,
    });
  }

  // 8. IN/OUT: Account Deposits & Internal Transfers (Cash <-> Bank or Bank <-> Bank)
  for (const tr of internalTransfers) {
    const amt = Number(tr.amount) || 0;
    if (amt <= 0) continue;
    const toBucket = resolveBankBucket(tr.to_account);
    const dateKey = normalizeDateKey(tr.date);
    const created = tr.created_at || `${dateKey}T00:00:00.000Z`;
    const ref = (tr.reference_no || "").trim() || "-";

    const isDeposit =
      tr.entry_type === "deposit" || isExternalDepositSource(tr.from_account);

    if (isDeposit) {
      if (toBucket) {
        const sourceLabel = String(tr.from_account || "").trim();
        const party =
          sourceLabel && !isExternalDepositSource(sourceLabel)
            ? sourceLabel
            : "Owner / Direct Deposit";
        rawTxs.push({
          id: `dep-in-${tr.id}`,
          date: dateKey,
          created_at: created,
          bank_id: toBucket.bank_id,
          bank_label: toBucket.bank_label,
          raw_method: String(tr.to_account || ""),
          direction: "in",
          source: "Account Deposit",
          reference: ref,
          party,
          description: (tr.notes || "").trim() || `Deposit to ${toBucket.bank_label}`,
          amount: amt,
        });
      }
      continue;
    }

    const fromBucket = resolveBankBucket(tr.from_account);

    if (fromBucket) {
      rawTxs.push({
        id: `tr-out-${tr.id}`,
        date: dateKey,
        created_at: created,
        bank_id: fromBucket.bank_id,
        bank_label: fromBucket.bank_label,
        raw_method: String(tr.from_account || ""),
        direction: "out",
        source: "Internal Transfer",
        reference: ref,
        party: String(tr.to_account || "Target Account"),
        description: (tr.notes || "").trim() || `Transfer out to ${tr.to_account}`,
        amount: amt,
      });
    }

    if (toBucket) {
      rawTxs.push({
        id: `tr-in-${tr.id}`,
        date: dateKey,
        created_at: created,
        bank_id: toBucket.bank_id,
        bank_label: toBucket.bank_label,
        raw_method: String(tr.to_account || ""),
        direction: "in",
        source: "Internal Transfer",
        reference: ref,
        party: String(tr.from_account || "Source Account"),
        description: (tr.notes || "").trim() || `Transfer in from ${tr.from_account}`,
        amount: amt,
      });
    }
  }

  const excludedSet = new Set(excludedEntryIds.filter(Boolean));
  const activeRawTxs =
    excludedSet.size > 0
      ? rawTxs.filter(
          (tx) =>
            !excludedSet.has(tx.id) &&
            !(
              tx.legacyExcludedIds &&
              tx.legacyExcludedIds.length > 0 &&
              tx.legacyExcludedIds.every((lid) => excludedSet.has(lid))
            )
        )
      : rawTxs;

  // Sort chronologically (oldest -> newest) for deterministic running balance calculation
  activeRawTxs.sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    const cc = a.created_at.localeCompare(b.created_at);
    if (cc !== 0) return cc;
    return a.id.localeCompare(b.id);
  });

  const hasUnassignedTransfers = activeRawTxs.some(
    (t) => t.bank_id === UNASSIGNED_TRANSFER_BANK_ID
  );

  // Build ordered list of bank buckets
  const bankMetaList: Array<{
    bank_id: string;
    bank_name: string;
    account_number: string;
    account_holder?: string;
    label: string;
    base_opening_balance: number;
    is_unassigned: boolean;
  }> = bankAccounts.map((b) => ({
    bank_id: b.id,
    bank_name: b.bank_name,
    account_number: b.account_number,
    account_holder: b.account_holder,
    label: formatBankAccountLabel(b),
    base_opening_balance: startFromZero ? 0 : Number(b.opening_balance) || 0,
    is_unassigned: false,
  }));

  if (hasUnassignedTransfers) {
    bankMetaList.push({
      bank_id: UNASSIGNED_TRANSFER_BANK_ID,
      bank_name: "Unassigned / Pending",
      account_number: "",
      label: UNASSIGNED_TRANSFER_BANK_LABEL,
      base_opening_balance: 0,
      is_unassigned: true,
    });
  }

  const runningByBank = new Map<string, number>();
  const periodOpeningByBank = new Map<string, number>();
  const totalInByBank = new Map<string, number>();
  const totalOutByBank = new Map<string, number>();
  const txCountByBank = new Map<string, number>();
  const minRunningByBank = new Map<string, number>();
  const negativeTxCountByBank = new Map<string, number>();

  for (const meta of bankMetaList) {
    runningByBank.set(meta.bank_id, meta.base_opening_balance);
    periodOpeningByBank.set(meta.bank_id, meta.base_opening_balance);
    totalInByBank.set(meta.bank_id, 0);
    totalOutByBank.set(meta.bank_id, 0);
    txCountByBank.set(meta.bank_id, 0);
    negativeTxCountByBank.set(meta.bank_id, 0);
  }

  const entries: BankStatementEntry[] = [];

  for (const tx of activeRawTxs) {
    const beforeFrom = Boolean(dateFrom && tx.date < dateFrom);
    const afterTo = Boolean(dateTo && tx.date > dateTo);
    const inRange = !beforeFrom && !afterTo;

    if (startFromZero && beforeFrom) {
      continue;
    }

    const prevBal = runningByBank.get(tx.bank_id) || 0;
    const inAmt = tx.direction === "in" ? tx.amount : 0;
    const outAmt = tx.direction === "out" ? tx.amount : 0;
    const nextBal = Math.round((prevBal + inAmt - outAmt) * 100) / 100;
    runningByBank.set(tx.bank_id, nextBal);

    if (beforeFrom) {
      periodOpeningByBank.set(tx.bank_id, nextBal);
    }

    if (inRange) {
      totalInByBank.set(tx.bank_id, (totalInByBank.get(tx.bank_id) || 0) + inAmt);
      totalOutByBank.set(tx.bank_id, (totalOutByBank.get(tx.bank_id) || 0) + outAmt);
      txCountByBank.set(tx.bank_id, (txCountByBank.get(tx.bank_id) || 0) + 1);

      const currentMin = minRunningByBank.has(tx.bank_id)
        ? (minRunningByBank.get(tx.bank_id) as number)
        : (periodOpeningByBank.get(tx.bank_id) ?? 0);
      minRunningByBank.set(tx.bank_id, Math.round(Math.min(currentMin, nextBal) * 100) / 100);
      if (nextBal < 0) {
        negativeTxCountByBank.set(tx.bank_id, (negativeTxCountByBank.get(tx.bank_id) || 0) + 1);
      }

      if (!selectedBankId || selectedBankId === "all" || selectedBankId === tx.bank_id) {
        entries.push({
          id: tx.id,
          date: tx.date,
          created_at: tx.created_at,
          bank_id: tx.bank_id,
          bank_label: tx.bank_label,
          raw_method: tx.raw_method,
          direction: tx.direction,
          source: tx.source,
          reference: tx.reference,
          party: tx.party,
          description: tx.description,
          in_amount: inAmt,
          out_amount: outAmt,
          running_balance: nextBal,
          in_range: true,
        });
      }
    }
  }

  const summaries: BankAccountStatementSummary[] = bankMetaList.map((meta) => {
    const opening = Math.round((periodOpeningByBank.get(meta.bank_id) ?? meta.base_opening_balance) * 100) / 100;
    const totIn = Math.round((totalInByBank.get(meta.bank_id) || 0) * 100) / 100;
    const totOut = Math.round((totalOutByBank.get(meta.bank_id) || 0) * 100) / 100;
    const closing = Math.round((opening + totIn - totOut) * 100) / 100;
    const minRunning = minRunningByBank.has(meta.bank_id)
      ? Math.round((minRunningByBank.get(meta.bank_id) as number) * 100) / 100
      : Math.round(Math.min(opening, closing) * 100) / 100;
    const negCount = negativeTxCountByBank.get(meta.bank_id) || 0;
    const isOutOfBalance = closing < 0;
    const hasNegRunning = isOutOfBalance || minRunning < 0 || negCount > 0;
    return {
      bank_id: meta.bank_id,
      bank_name: meta.bank_name,
      account_number: meta.account_number,
      account_holder: meta.account_holder,
      label: meta.label,
      is_unassigned: meta.is_unassigned,
      base_opening_balance: meta.base_opening_balance,
      period_opening_balance: opening,
      total_in: totIn,
      total_out: totOut,
      net_change: Math.round((totIn - totOut) * 100) / 100,
      closing_balance: closing,
      tx_count: txCountByBank.get(meta.bank_id) || 0,
      is_out_of_balance: isOutOfBalance,
      has_negative_running_balance: hasNegRunning,
      min_running_balance: minRunning,
      negative_tx_count: negCount,
    };
  });

  const activeSummaries =
    selectedBankId && selectedBankId !== "all"
      ? summaries.filter((s) => s.bank_id === selectedBankId)
      : summaries;

  const totalOpeningBalance =
    Math.round(activeSummaries.reduce((sum, s) => sum + s.period_opening_balance, 0) * 100) / 100;
  const totalIn = Math.round(activeSummaries.reduce((sum, s) => sum + s.total_in, 0) * 100) / 100;
  const totalOut = Math.round(activeSummaries.reduce((sum, s) => sum + s.total_out, 0) * 100) / 100;
  const totalClosingBalance =
    Math.round(activeSummaries.reduce((sum, s) => sum + s.closing_balance, 0) * 100) / 100;
  const outOfBalanceBankIds = activeSummaries
    .filter((s) => s.is_out_of_balance)
    .map((s) => s.bank_id);
  const negativeEntryCount = entries.filter((e) => e.running_balance < 0).length;

  return {
    summaries,
    entries,
    totalOpeningBalance,
    totalIn,
    totalOut,
    totalClosingBalance,
    hasUnassignedTransfers,
    outOfBalanceBankIds,
    negativeEntryCount,
  };
}
