import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import type {
  CustomerPayment,
  ExpenseRecord,
  LabourPayment,
  PaymentMethod,
  SupplierPayment,
  TaxSettlementRecord,
} from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { Pagination } from "../common/Pagination";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import { EXPENSE_TYPES } from "../../lib/constants";
import {
  formatBankAccountLabel,
  getConfiguredBankAccounts,
  isBankPaymentMethod,
  isCashPaymentMethod,
  matchPaymentMethodToBankAccount,
} from "../../lib/bankAccounts";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";
import {
  formatCurrency,
  formatDateWithDay,
  formatShortDateWithDay,
  formatTime,
  todayISO,
} from "../../lib/format";
import { notifyError, notifySuccess } from "../../lib/notify";
import { groupCustomerPayments } from "../../lib/customerPaymentGrouping";
import { groupSupplierPayments } from "../../lib/supplierPaymentGrouping";

type DirectionFilter = "all" | "in" | "out";
type EntryKind =
  | "customer-receipt"
  | "supplier-payment"
  | "expense"
  | "labour-payment"
  | "tax-settlement";
type CategoryFilter = "all" | EntryKind;

interface UnifiedReceiptPaymentEntry {
  key: string;
  id: string;
  paymentIds?: string[];
  saleCount?: number;
  supplierPaymentIds?: string[];
  purchaseCount?: number;
  kind: EntryKind;
  direction: "in" | "out";
  date: string;
  createdAt: string;
  kindLabel: string;
  partyName: string;
  details: string;
  referenceNo: string;
  note: string;
  searchExtra?: string;
  method: PaymentMethod;
  amount: number;
  rawCustomerPayment?: CustomerPayment;
  rawSupplierPayment?: SupplierPayment;
  rawExpense?: ExpenseRecord;
  rawLabourPayment?: LabourPayment;
  rawTaxSettlement?: TaxSettlementRecord;
}

type EditModalState =
  | {
      kind: "customer-receipt";
      id: string;
      paymentIds: string[];
      saleCount: number;
      customerName: string;
      invoiceNo: string;
      date: string;
      amount: string;
      method: PaymentMethod;
      reference_number: string;
      note: string;
    }
  | {
      kind: "supplier-payment";
      id: string;
      paymentIds: string[];
      purchaseCount: number;
      materialName: string;
      purchaseId?: string;
      date: string;
      supplier_name: string;
      amount: string;
      method: PaymentMethod;
      reference_no: string;
      notes: string;
    }
  | {
      kind: "expense";
      id: string;
      date: string;
      expense_type: ExpenseRecord["expense_type"];
      title: string;
      paid_to: string;
      price: string;
      payment_method: PaymentMethod;
      receipt_no: string;
      notes: string;
      linked_vat_purchase_id?: string;
    }
  | {
      kind: "labour-payment";
      id: string;
      date: string;
      worker_name: string;
      labour_rate_type: string;
      total_amount: string;
      payment_method: PaymentMethod;
      voucher_no: string;
      notes: string;
    }
  | {
      kind: "tax-settlement";
      id: string;
      date: string;
      tax_type: string;
      tax_period: string;
      amount_paid: string;
      payment_method: PaymentMethod;
      reference_no: string;
      tax_office: string;
      notes: string;
    };

const KIND_LABELS: Record<EntryKind, string> = {
  "customer-receipt": "Customer Receipt",
  "supplier-payment": "Supplier Payment",
  expense: "Expense",
  "labour-payment": "Labour Payroll",
  "tax-settlement": "Tax Payment",
};

export function ReceiptsPaymentsView() {
  const {
    company,
    sales,
    payments,
    updateCustomerPayment,
    updateCustomerPaymentGroup,
    deleteCustomerPayment,
    supplierPayments,
    materialPurchases,
    pumicePurchases,
    updateSupplierPayment,
    updateSupplierPaymentGroup,
    deleteSupplierPayment,
    expenses,
    updateExpense,
    deleteExpense,
    labourPayments,
    updateLabourPayment,
    deleteLabourPayment,
    taxSettlements,
    updateTaxSettlement,
    deleteTaxSettlement,
    deleteReceiptsAndPaymentsBulk,
  } = useData();

  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [accountFilter, setAccountFilter] = useState<string>("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 50;

  const [editState, setEditState] = useState<EditModalState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UnifiedReceiptPaymentEntry | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [bulkDeleteTarget, setBulkDeleteTarget] = useState<{
    items: UnifiedReceiptPaymentEntry[];
    label: string;
  } | null>(null);

  const bankAccounts = useMemo(() => getConfiguredBankAccounts(company), [company]);

  const saleById = useMemo(() => {
    const map = new Map<string, (typeof sales)[number]>();
    for (const s of sales) {
      map.set(s.id, s);
    }
    return map;
  }, [sales]);

  const allEntries = useMemo<UnifiedReceiptPaymentEntry[]>(() => {
    const list: UnifiedReceiptPaymentEntry[] = [];

    for (const grp of groupCustomerPayments(payments, sales)) {
      const firstSale = grp.saleIds.length === 1 ? saleById.get(grp.saleIds[0]) : undefined;
      const details = grp.isBulk
        ? `Bulk Payment (${grp.invoiceNos.length || grp.saleIds.length} sales: ${grp.invoiceNos
            .slice(0, 3)
            .join(", ")}${grp.invoiceNos.length > 3 ? ` +${grp.invoiceNos.length - 3} more` : ""})`
        : firstSale
        ? `Invoice ${firstSale.invoice_no}${firstSale.fs_no ? ` • ${firstSale.fs_no}` : ""}`
        : "Customer Payment";
      list.push({
        key: grp.isBulk ? `cp-grp-${grp.groupId}` : `cp-${grp.representativeId}`,
        id: grp.representativeId,
        paymentIds: grp.paymentIds,
        saleCount: grp.saleIds.length,
        kind: "customer-receipt",
        direction: "in",
        date: grp.date || todayISO(),
        createdAt: grp.createdAt || grp.date || "",
        kindLabel: KIND_LABELS["customer-receipt"],
        partyName: grp.customerName || "Customer",
        details,
        referenceNo: grp.reference,
        note: grp.note,
        searchExtra: grp.invoiceNos.join(" "),
        method: grp.method || "Cash",
        amount: grp.totalAmount,
        rawCustomerPayment: grp.payments[0],
      });
    }

    for (const grp of groupSupplierPayments(supplierPayments, materialPurchases, pumicePurchases)) {
      const count = grp.purchaseIds.length || grp.payments.length;
      const details = grp.isBulk
        ? `Bulk Payment (${count} ${grp.isPumice ? "Pumice deliveries" : "purchases"})`
        : grp.materials[0]
        ? `${grp.materials[0]} Supply`
        : "Material / Supplier Balance";
      list.push({
        key: grp.isBulk ? `sp-grp-${grp.groupId}` : `sp-${grp.representativeId}`,
        id: grp.representativeId,
        supplierPaymentIds: grp.paymentIds,
        purchaseCount: count,
        kind: "supplier-payment",
        direction: "out",
        date: grp.date || todayISO(),
        createdAt: grp.createdAt || grp.date || "",
        kindLabel: KIND_LABELS["supplier-payment"],
        partyName: grp.supplierName || "Supplier",
        details,
        referenceNo: grp.reference,
        note: grp.notes,
        method: grp.method || "Cash",
        amount: grp.totalAmount,
        rawSupplierPayment: grp.payments[0],
      });
    }

    for (const exp of expenses) {
      if (
        exp.expense_type === "% of VAT" &&
        exp.linked_vat_purchase_id &&
        exp.payment_method === "Deducted from VAT Return"
      ) {
        continue;
      }
      list.push({
        key: `exp-${exp.id}`,
        id: exp.id,
        kind: "expense",
        direction: "out",
        date: exp.date || todayISO(),
        createdAt: exp.created_at || exp.date || "",
        kindLabel: KIND_LABELS.expense,
        partyName: exp.paid_to || "Vendor / Payee",
        details: exp.title ? `${exp.expense_type} — ${exp.title}` : exp.expense_type,
        referenceNo: exp.receipt_no || "",
        note: exp.notes || "",
        method: exp.payment_method || "Cash",
        amount: Number(exp.price) || 0,
        rawExpense: exp,
      });
    }

    for (const lp of labourPayments) {
      list.push({
        key: `lp-${lp.id}`,
        id: lp.id,
        kind: "labour-payment",
        direction: "out",
        date: lp.date || todayISO(),
        createdAt: lp.created_at || lp.date || "",
        kindLabel: KIND_LABELS["labour-payment"],
        partyName: lp.worker_name || "Worker",
        details: lp.labour_rate_type || "Labour Wage",
        referenceNo: lp.voucher_no || "",
        note: lp.notes || "",
        method: lp.payment_method || "Cash",
        amount: Number(lp.total_amount) || 0,
        rawLabourPayment: lp,
      });
    }

    for (const ts of taxSettlements) {
      list.push({
        key: `ts-${ts.id}`,
        id: ts.id,
        kind: "tax-settlement",
        direction: "out",
        date: ts.date || todayISO(),
        createdAt: ts.created_at || ts.date || "",
        kindLabel: KIND_LABELS["tax-settlement"],
        partyName: ts.tax_office || "Revenue Bureau (ERCA)",
        details: ts.tax_period ? `${ts.tax_type} (${ts.tax_period})` : ts.tax_type,
        referenceNo: ts.reference_no || "",
        note: ts.notes || "",
        method: ts.payment_method || "Cash",
        amount: Number(ts.amount_paid) || 0,
        rawTaxSettlement: ts,
      });
    }

    return list.sort((a, b) => compareByDate(a.date, b.date, dateSortOrder, a.createdAt, b.createdAt));
  }, [
    payments,
    sales,
    saleById,
    supplierPayments,
    materialPurchases,
    pumicePurchases,
    expenses,
    labourPayments,
    taxSettlements,
    dateSortOrder,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (directionFilter !== "all" && entry.direction !== directionFilter) return false;
      if (categoryFilter !== "all" && entry.kind !== categoryFilter) return false;

      if (accountFilter !== "all") {
        if (accountFilter === "cash") {
          if (!isCashPaymentMethod(entry.method)) return false;
        } else if (accountFilter === "unassigned") {
          if (
            !isBankPaymentMethod(entry.method) ||
            Boolean(matchPaymentMethodToBankAccount(entry.method, bankAccounts))
          ) {
            return false;
          }
        } else {
          const matched = matchPaymentMethodToBankAccount(entry.method, bankAccounts);
          if (!matched || matched.id !== accountFilter) return false;
        }
      }

      if (fromDate && entry.date < fromDate) return false;
      if (toDate && entry.date > toDate) return false;

      if (q) {
        const haystack = [
          entry.partyName,
          entry.details,
          entry.referenceNo,
          entry.note,
          entry.searchExtra || "",
          entry.method,
          entry.kindLabel,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [allEntries, directionFilter, categoryFilter, accountFilter, bankAccounts, fromDate, toDate, search]);

  const summary = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let inCount = 0;
    let outCount = 0;
    for (const item of filtered) {
      if (item.direction === "in") {
        totalIn += item.amount;
        inCount += 1;
      } else {
        totalOut += item.amount;
        outCount += 1;
      }
    }
    return {
      totalIn,
      totalOut,
      net: totalIn - totalOut,
      inCount,
      outCount,
      totalCount: filtered.length,
    };
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const entryByKey = useMemo(() => {
    const map = new Map<string, UnifiedReceiptPaymentEntry>();
    for (const item of filtered) {
      map.set(item.key, item);
    }
    return map;
  }, [filtered]);

  const selectedInView = useMemo(
    () => selectedKeys.filter((k) => entryByKey.has(k)),
    [selectedKeys, entryByKey]
  );

  const allPageSelected =
    paginated.length > 0 && paginated.every((entry) => selectedKeys.includes(entry.key));

  const toggleSelectKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSelectPage = () => {
    const pageKeys = paginated.map((e) => e.key);
    const pageKeySet = new Set(pageKeys);
    if (allPageSelected) {
      setSelectedKeys((prev) => prev.filter((k) => !pageKeySet.has(k)));
    } else {
      setSelectedKeys((prev) => Array.from(new Set([...prev, ...pageKeys])));
    }
  };

  const openEditModal = (entry: UnifiedReceiptPaymentEntry) => {
    if (entry.kind === "customer-receipt" && entry.rawCustomerPayment) {
      const p = entry.rawCustomerPayment;
      const linkedSale = saleById.get(p.sale_id);
      const ids = entry.paymentIds && entry.paymentIds.length > 0 ? entry.paymentIds : [p.id];
      const count = entry.saleCount || 1;
      setEditState({
        kind: "customer-receipt",
        id: p.id,
        paymentIds: ids,
        saleCount: count,
        customerName: entry.partyName || linkedSale?.customer_name || "Customer",
        invoiceNo: count > 1 ? `${count} sales` : linkedSale?.invoice_no || "",
        date: entry.date || p.date || todayISO(),
        amount: String(entry.amount ?? p.amount ?? ""),
        method: entry.method || p.method || "Cash",
        reference_number: entry.referenceNo || p.reference_number || p.reference_no || "",
        note: entry.note || p.note || "",
      });
      return;
    }

    if (entry.kind === "supplier-payment" && entry.rawSupplierPayment) {
      const sp = entry.rawSupplierPayment;
      const ids =
        entry.supplierPaymentIds && entry.supplierPaymentIds.length > 0
          ? entry.supplierPaymentIds
          : [sp.id];
      setEditState({
        kind: "supplier-payment",
        id: sp.id,
        paymentIds: ids,
        purchaseCount: entry.purchaseCount || 1,
        materialName: sp.material_name || "",
        purchaseId: sp.purchase_id,
        date: entry.date || sp.date || todayISO(),
        supplier_name: entry.partyName || sp.supplier_name || "",
        amount: String(entry.amount ?? sp.amount ?? ""),
        method: entry.method || sp.method || "Cash",
        reference_no: entry.referenceNo || sp.reference_no || "",
        notes: entry.note || sp.notes || "",
      });
      return;
    }

    if (entry.kind === "expense" && entry.rawExpense) {
      const exp = entry.rawExpense;
      setEditState({
        kind: "expense",
        id: exp.id,
        date: exp.date || todayISO(),
        expense_type: exp.expense_type,
        title: exp.title || "",
        paid_to: exp.paid_to || "",
        price: String(exp.price ?? ""),
        payment_method: exp.payment_method || "Cash",
        receipt_no: exp.receipt_no || "",
        notes: exp.notes || "",
        linked_vat_purchase_id: exp.linked_vat_purchase_id,
      });
      return;
    }

    if (entry.kind === "labour-payment" && entry.rawLabourPayment) {
      const lp = entry.rawLabourPayment;
      setEditState({
        kind: "labour-payment",
        id: lp.id,
        date: lp.date || todayISO(),
        worker_name: lp.worker_name || "",
        labour_rate_type: lp.labour_rate_type || "",
        total_amount: String(lp.total_amount ?? ""),
        payment_method: lp.payment_method || "Cash",
        voucher_no: lp.voucher_no || "",
        notes: lp.notes || "",
      });
      return;
    }

    if (entry.kind === "tax-settlement" && entry.rawTaxSettlement) {
      const ts = entry.rawTaxSettlement;
      setEditState({
        kind: "tax-settlement",
        id: ts.id,
        date: ts.date || todayISO(),
        tax_type: ts.tax_type || "",
        tax_period: ts.tax_period || "",
        amount_paid: String(ts.amount_paid ?? ""),
        payment_method: ts.payment_method || "Cash",
        reference_no: ts.reference_no || "",
        tax_office: ts.tax_office || "",
        notes: ts.notes || "",
      });
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editState) return;

    if (editState.kind === "customer-receipt") {
      const amt = Number(editState.amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        notifyError("Receipt amount must be greater than 0.");
        return;
      }
      const payload = {
        date: editState.date || todayISO(),
        amount: amt,
        method: editState.method || "Cash",
        reference_number: editState.reference_number.trim() || undefined,
        note: editState.note.trim() || undefined,
      };
      const ok =
        editState.paymentIds.length > 1
          ? updateCustomerPaymentGroup(editState.paymentIds, payload)
          : updateCustomerPayment(editState.id, payload);
      if (ok) setEditState(null);
      return;
    }

    if (editState.kind === "supplier-payment") {
      const amt = Number(editState.amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return;
      }
      if (!editState.supplier_name.trim()) {
        notifyError("Supplier / payee name is required.");
        return;
      }
      const payload = {
        date: editState.date || todayISO(),
        supplier_name: editState.supplier_name.trim(),
        amount: amt,
        method: editState.method || "Cash",
        reference_no: editState.reference_no.trim() || undefined,
        notes: editState.notes.trim() || undefined,
      };
      const ok =
        editState.paymentIds.length > 1
          ? updateSupplierPaymentGroup(editState.paymentIds, payload)
          : updateSupplierPayment(editState.id, payload);
      if (ok) setEditState(null);
      return;
    }

    if (editState.kind === "expense") {
      const amt = Number(editState.price);
      if (!Number.isFinite(amt) || amt <= 0) {
        notifyError("Expense amount must be greater than 0.");
        return;
      }
      if (!editState.title.trim()) {
        notifyError("Expense description / title is required.");
        return;
      }
      const ok = updateExpense(editState.id, {
        date: editState.date || todayISO(),
        expense_type: editState.expense_type,
        title: editState.title.trim(),
        paid_to: editState.paid_to.trim() || "Vendor",
        price: amt,
        payment_method: editState.payment_method || "Cash",
        receipt_no: editState.receipt_no.trim() || undefined,
        notes: editState.notes.trim() || undefined,
        linked_vat_purchase_id: editState.linked_vat_purchase_id,
      });
      if (ok) {
        notifySuccess("Expense payment updated.");
        setEditState(null);
      }
      return;
    }

    if (editState.kind === "labour-payment") {
      const amt = Number(editState.total_amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        notifyError("Labour payment amount must be greater than 0.");
        return;
      }
      if (!editState.worker_name.trim()) {
        notifyError("Worker / payee name is required.");
        return;
      }
      const ok = updateLabourPayment(editState.id, {
        date: editState.date || todayISO(),
        worker_name: editState.worker_name.trim(),
        labour_rate_type: editState.labour_rate_type.trim() || "Labour Wage",
        total_amount: amt,
        payment_method: editState.payment_method || "Cash",
        voucher_no: editState.voucher_no.trim() || undefined,
        notes: editState.notes.trim() || undefined,
      });
      if (ok) setEditState(null);
      return;
    }

    if (editState.kind === "tax-settlement") {
      const amt = Number(editState.amount_paid);
      if (!Number.isFinite(amt) || amt <= 0) {
        notifyError("Tax payment amount must be greater than 0.");
        return;
      }
      const ok = updateTaxSettlement(editState.id, {
        date: editState.date || todayISO(),
        tax_type: editState.tax_type.trim() || "Combined Tax Payment",
        tax_period: editState.tax_period.trim(),
        amount_paid: amt,
        payment_method: editState.payment_method || "Cash",
        reference_no: editState.reference_no.trim(),
        tax_office: editState.tax_office.trim() || undefined,
        notes: editState.notes.trim() || undefined,
      });
      if (ok) setEditState(null);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === "customer-receipt") {
      if (deleteTarget.paymentIds && deleteTarget.paymentIds.length > 1) {
        deleteReceiptsAndPaymentsBulk(
          deleteTarget.paymentIds.map((id) => ({ kind: "customer-receipt" as const, id }))
        );
      } else {
        deleteCustomerPayment(deleteTarget.id);
      }
    } else if (deleteTarget.kind === "supplier-payment") {
      if (deleteTarget.supplierPaymentIds && deleteTarget.supplierPaymentIds.length > 1) {
        deleteReceiptsAndPaymentsBulk(
          deleteTarget.supplierPaymentIds.map((id) => ({ kind: "supplier-payment" as const, id }))
        );
      } else {
        deleteSupplierPayment(deleteTarget.id);
      }
    } else if (deleteTarget.kind === "expense") {
      deleteExpense(deleteTarget.id);
    } else if (deleteTarget.kind === "labour-payment") {
      deleteLabourPayment(deleteTarget.id);
    } else if (deleteTarget.kind === "tax-settlement") {
      deleteTaxSettlement(deleteTarget.id);
    }
    setDeleteTarget(null);
  };

  const hasActiveFilters =
    directionFilter !== "all" ||
    categoryFilter !== "all" ||
    accountFilter !== "all" ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    Boolean(search.trim());

  const clearFilters = () => {
    setDirectionFilter("all");
    setCategoryFilter("all");
    setAccountFilter("all");
    setFromDate("");
    setToDate("");
    setSearch("");
    setCurrentPage(1);
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Rec & Pay" />

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="app-card p-3.5 border border-emerald-200 bg-emerald-50/40">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
            Money In ({summary.inCount})
          </div>
          <div className="text-lg sm:text-xl font-black text-emerald-700 tabular-nums mt-0.5">
            +{formatCurrency(summary.totalIn)}
          </div>
        </div>
        <div className="app-card p-3.5 border border-rose-200 bg-rose-50/40">
          <div className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
            Money Out ({summary.outCount})
          </div>
          <div className="text-lg sm:text-xl font-black text-rose-700 tabular-nums mt-0.5">
            −{formatCurrency(summary.totalOut)}
          </div>
        </div>
        <div className="app-card p-3.5 border border-slate-300 bg-slate-50/60">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Net Flow
          </div>
          <div
            className={`text-lg sm:text-xl font-black tabular-nums mt-0.5 ${
              summary.net >= 0 ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {summary.net >= 0 ? "+" : "−"}
            {formatCurrency(Math.abs(summary.net))}
          </div>
        </div>
        <div className="app-card p-3.5 border border-slate-300">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Entries
          </div>
          <div className="text-lg sm:text-xl font-black text-foreground tabular-nums mt-0.5">
            {summary.totalCount}
          </div>
        </div>
      </div>

      {/* Direction Tabs & Filters */}
      <div className="app-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded w-fit text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setDirectionFilter("all");
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded cursor-pointer ${
                directionFilter === "all"
                  ? "bg-white text-foreground border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({allEntries.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setDirectionFilter("in");
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded cursor-pointer ${
                directionFilter === "in"
                  ? "bg-emerald-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Money In
            </button>
            <button
              type="button"
              onClick={() => {
                setDirectionFilter("out");
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded cursor-pointer ${
                directionFilter === "out"
                  ? "bg-rose-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Money Out
            </button>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-bold text-slate-700 hover:text-slate-950 underline cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
          <div>
            <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
              Type
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as CategoryFilter);
                setCurrentPage(1);
              }}
              className="app-input h-9 text-xs"
            >
              <option value="all">All Types</option>
              <option value="customer-receipt">Customer Receipt (In)</option>
              <option value="supplier-payment">Supplier Payment (Out)</option>
              <option value="expense">Expense (Out)</option>
              <option value="labour-payment">Labour Payroll (Out)</option>
              <option value="tax-settlement">Tax Payment (Out)</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
              Account / Method
            </label>
            <select
              value={accountFilter}
              onChange={(e) => {
                setAccountFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="app-input h-9 text-xs"
            >
              <option value="all">All Accounts</option>
              <option value="cash">Cash</option>
              {bankAccounts.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {formatBankAccountLabel(bank)}
                </option>
              ))}
              <option value="unassigned">Unassigned Transfer</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
              From Date
            </label>
            <EthiopianDateInput
              value={fromDate}
              onChange={(val) => {
                setFromDate(val);
                setCurrentPage(1);
              }}
              className="h-9 text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
              To Date
            </label>
            <EthiopianDateInput
              value={toDate}
              onChange={(val) => {
                setToDate(val);
                setCurrentPage(1);
              }}
              className="h-9 text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
              Sort
            </label>
            <select
              value={dateSortOrder}
              onChange={(e) => {
                setDateSortOrder(e.target.value as DateSortOrder);
                setCurrentPage(1);
              }}
              className="app-input h-9 text-xs"
            >
              <option value="desc">Newest First</option>
              <option value="asc">Oldest First</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
              Search Party / Ref / Note
            </label>
            <input
              type="text"
              placeholder="Customer, supplier, worker, ref #..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="app-input h-9 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Ledger List */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No Matching Entries"
          description="Try clearing filters."
        />
      ) : (
        <>
          {/* Bulk Action Bar */}
          <div className="app-card px-3.5 py-2.5 bg-slate-50 border border-slate-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-black uppercase tracking-wider text-foreground">
                Ledger ({filtered.length})
              </span>
              {selectedInView.length > 0 && (
                <>
                  <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[11px]">
                    {selectedInView.length} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedKeys([])}
                    className="text-[11px] font-bold text-slate-600 underline hover:text-slate-900 cursor-pointer"
                  >
                    Clear Selection
                  </button>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedInView.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const items = selectedInView
                      .map((k) => entryByKey.get(k))
                      .filter((x): x is UnifiedReceiptPaymentEntry => Boolean(x));
                    if (items.length === 0) return;
                    setBulkDeleteTarget({
                      items,
                      label: `${items.length} selected ${items.length === 1 ? "entry" : "entries"}`,
                    });
                  }}
                  className="px-2.5 py-1 rounded border border-rose-500 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-bold cursor-pointer"
                >
                  Delete Selected ({selectedInView.length})
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setBulkDeleteTarget({
                    items: filtered,
                    label: `all ${filtered.length} shown ${filtered.length === 1 ? "entry" : "entries"}`,
                  })
                }
                className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold cursor-pointer"
              >
                All-in-One Delete ({filtered.length})
              </button>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="app-card hidden overflow-hidden lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-slate-50 text-[11px] uppercase text-muted-foreground font-semibold">
                    <th className="w-8 px-2 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={toggleSelectPage}
                        aria-label="Select all entries on this page"
                        className="h-3.5 w-3.5 accent-slate-900 cursor-pointer"
                      />
                    </th>
                    <th className="w-px whitespace-nowrap px-2 py-2.5 text-left">Date</th>
                    <th className="px-2 py-2.5 text-center">Flow</th>
                    <th className="px-2 py-2.5 text-left">Type</th>
                    <th className="px-2 py-2.5 text-left">Party</th>
                    <th className="px-2 py-2.5 text-left">Details</th>
                    <th className="px-2 py-2.5 text-left">Account</th>
                    <th className="px-2 py-2.5 text-right font-bold text-foreground">Amount</th>
                    <th className="px-2 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {paginated.map((entry) => {
                    const isIn = entry.direction === "in";
                    const isChecked = selectedKeys.includes(entry.key);
                    return (
                      <tr
                        key={entry.key}
                        className={`hover:bg-slate-50/80 transition ${isChecked ? "bg-rose-50/40" : ""}`}
                      >
                        <td className="w-8 px-2 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectKey(entry.key)}
                            aria-label={`Select ${entry.partyName}`}
                            className="h-3.5 w-3.5 accent-slate-900 cursor-pointer"
                          />
                        </td>
                        <td
                          className="w-px whitespace-nowrap px-2 py-2.5 text-muted-foreground"
                          title={formatDateWithDay(entry.date)}
                        >
                          <div className="font-medium text-foreground">
                            {formatShortDateWithDay(entry.date)}
                          </div>
                          {formatTime(entry.createdAt) && (
                            <span className="block text-[10px] font-mono text-muted-foreground/80">
                              {formatTime(entry.createdAt)}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                              isIn
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                : "bg-rose-100 text-rose-800 border border-rose-200"
                            }`}
                          >
                            {isIn ? "IN +" : "OUT −"}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center rounded bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                            {entry.kindLabel}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 max-w-[180px] whitespace-normal break-words leading-snug">
                          <div className="font-bold text-foreground">{entry.partyName}</div>
                        </td>
                        <td className="px-2 py-2.5 max-w-[230px] whitespace-normal break-words leading-snug">
                          <div className="font-medium text-foreground">{entry.details}</div>
                          {(entry.referenceNo || entry.note) && (
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                              {entry.referenceNo ? (
                                <span className="font-mono font-bold text-slate-700 mr-1.5">
                                  Ref: {entry.referenceNo}
                                </span>
                              ) : null}
                              {entry.note ? <span>{entry.note}</span> : null}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 max-w-[160px] whitespace-normal break-words leading-snug font-medium text-slate-700">
                          {entry.method || "Cash"}
                        </td>
                        <td
                          className={`px-2 py-2.5 text-right whitespace-nowrap tabular-nums font-black ${
                            isIn ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {isIn ? "+" : "−"}
                          {formatCurrency(entry.amount)}
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(entry)}
                              className="px-2 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-foreground text-[10px] font-bold cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(entry)}
                              className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
            />
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 lg:hidden">
            {paginated.map((entry) => {
              const isIn = entry.direction === "in";
              const isChecked = selectedKeys.includes(entry.key);
              return (
                <div
                  key={entry.key}
                  className={`app-card p-3.5 space-y-2 ${isChecked ? "border-rose-400 bg-rose-50/30" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectKey(entry.key)}
                        aria-label={`Select ${entry.partyName}`}
                        className="mt-0.5 h-4 w-4 accent-slate-900 cursor-pointer shrink-0"
                      />
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-black uppercase ${
                              isIn
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {isIn ? "IN +" : "OUT −"}
                          </span>
                          <span className="text-[11px] font-bold text-slate-700">
                            {entry.kindLabel}
                          </span>
                        </div>
                        <div className="font-black text-sm text-foreground mt-1">
                          {entry.partyName}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatDateWithDay(entry.date)}
                          {formatTime(entry.createdAt) ? ` • ${formatTime(entry.createdAt)}` : ""}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`text-sm font-black tabular-nums whitespace-nowrap ${
                        isIn ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {isIn ? "+" : "−"}
                      {formatCurrency(entry.amount)}
                    </div>
                  </div>

                  <div className="text-xs text-foreground border-t border-border/60 pt-2 space-y-0.5">
                    <div>{entry.details}</div>
                    <div className="text-muted-foreground">
                      Method: <span className="font-semibold text-foreground">{entry.method}</span>
                      {entry.referenceNo ? ` • Ref: ${entry.referenceNo}` : ""}
                    </div>
                    {entry.note && (
                      <div className="text-muted-foreground italic">{entry.note}</div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(entry)}
                      className="px-3 py-1 rounded border border-slate-300 bg-white text-xs font-bold text-foreground cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(entry)}
                      className="px-3 py-1 rounded border border-rose-300 text-xs font-bold text-rose-700 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
            />
          </div>
        </>
      )}

      {/* Edit Modal */}
      {editState &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
            <div className="glass-popup w-full max-w-lg my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 border border-slate-400 bg-white text-slate-900 space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div>
                  <h3 className="text-base font-black text-foreground">
                    Edit {KIND_LABELS[editState.kind]}
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setEditState(null)}
                  className="modal-close h-8 w-8 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold cursor-pointer"
                >
                  ×
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-3">
                {editState.kind === "customer-receipt" && (
                  <>
                    <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs">
                      <span className="font-bold text-emerald-900">Who Paid Us:</span>{" "}
                      <span className="font-black text-emerald-950">{editState.customerName}</span>
                      {editState.invoiceNo && (
                        <span className="ml-2 font-mono text-emerald-800">
                          ({editState.invoiceNo})
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Date</label>
                        <EthiopianDateInput
                          value={editState.date}
                          onChange={(val) => setEditState({ ...editState, date: val })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Amount (ETB) *</label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={editState.amount}
                          onChange={(e) => setEditState({ ...editState, amount: e.target.value })}
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Received Into (Method) *</label>
                      <PaymentMethodSelect
                        value={editState.method}
                        depositAmount={Number(editState.amount) || 0}
                        onChange={(val) => setEditState({ ...editState, method: val })}
                        required
                        className="app-input"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Receipt / Reference #</label>
                      <input
                        type="text"
                        value={editState.reference_number}
                        onChange={(e) =>
                          setEditState({ ...editState, reference_number: e.target.value })
                        }
                        className="app-input"
                        placeholder="Bank slip / receipt number"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Note</label>
                      <input
                        type="text"
                        value={editState.note}
                        onChange={(e) => setEditState({ ...editState, note: e.target.value })}
                        className="app-input"
                        placeholder="Optional note"
                      />
                    </div>
                  </>
                )}

                {editState.kind === "supplier-payment" && (
                  <>
                    {editState.paymentIds.length > 1 && (
                      <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                        <span className="font-bold">Combined Payment:</span>{" "}
                        <span className="font-mono font-bold">
                          {editState.purchaseCount} linked records
                        </span>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Date</label>
                        <EthiopianDateInput
                          value={editState.date}
                          onChange={(val) => setEditState({ ...editState, date: val })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Amount Paid (ETB) *</label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={editState.amount}
                          onChange={(e) => setEditState({ ...editState, amount: e.target.value })}
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Whom We Paid (Supplier) *</label>
                      <input
                        type="text"
                        required
                        value={editState.supplier_name}
                        onChange={(e) =>
                          setEditState({ ...editState, supplier_name: e.target.value })
                        }
                        className="app-input"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Paid From (Method) *</label>
                      <PaymentMethodSelect
                        value={editState.method}
                        paymentAmount={Number(editState.amount) || 0}
                        onChange={(val) => setEditState({ ...editState, method: val })}
                        required
                        className="app-input"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Reference #</label>
                      <input
                        type="text"
                        value={editState.reference_no}
                        onChange={(e) =>
                          setEditState({ ...editState, reference_no: e.target.value })
                        }
                        className="app-input"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Notes</label>
                      <input
                        type="text"
                        value={editState.notes}
                        onChange={(e) => setEditState({ ...editState, notes: e.target.value })}
                        className="app-input"
                      />
                    </div>
                  </>
                )}

                {editState.kind === "expense" && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Date</label>
                        <EthiopianDateInput
                          value={editState.date}
                          onChange={(val) => setEditState({ ...editState, date: val })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Expense Type</label>
                        <select
                          value={editState.expense_type}
                          onChange={(e) =>
                            setEditState({
                              ...editState,
                              expense_type: e.target.value as ExpenseRecord["expense_type"],
                            })
                          }
                          className="app-input"
                        >
                          {EXPENSE_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                          {!EXPENSE_TYPES.includes(editState.expense_type as any) && (
                            <option value={editState.expense_type}>
                              {editState.expense_type}
                            </option>
                          )}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Description / Title *</label>
                      <input
                        type="text"
                        required
                        value={editState.title}
                        onChange={(e) => setEditState({ ...editState, title: e.target.value })}
                        className="app-input"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Whom We Paid *</label>
                        <input
                          type="text"
                          required
                          value={editState.paid_to}
                          onChange={(e) => setEditState({ ...editState, paid_to: e.target.value })}
                          className="app-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Amount (ETB) *</label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={editState.price}
                          onChange={(e) => setEditState({ ...editState, price: e.target.value })}
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Paid From (Method) *</label>
                      <PaymentMethodSelect
                        value={editState.payment_method}
                        paymentAmount={Number(editState.price) || 0}
                        onChange={(val) => setEditState({ ...editState, payment_method: val })}
                        required
                        className="app-input"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Receipt #</label>
                        <input
                          type="text"
                          value={editState.receipt_no}
                          onChange={(e) =>
                            setEditState({ ...editState, receipt_no: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Notes</label>
                        <input
                          type="text"
                          value={editState.notes}
                          onChange={(e) => setEditState({ ...editState, notes: e.target.value })}
                          className="app-input"
                        />
                      </div>
                    </div>
                  </>
                )}

                {editState.kind === "labour-payment" && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Date</label>
                        <EthiopianDateInput
                          value={editState.date}
                          onChange={(val) => setEditState({ ...editState, date: val })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Amount Paid (ETB) *</label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={editState.total_amount}
                          onChange={(e) =>
                            setEditState({ ...editState, total_amount: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Worker / Payee Name *</label>
                        <input
                          type="text"
                          required
                          value={editState.worker_name}
                          onChange={(e) =>
                            setEditState({ ...editState, worker_name: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Labour Category</label>
                        <input
                          type="text"
                          value={editState.labour_rate_type}
                          onChange={(e) =>
                            setEditState({ ...editState, labour_rate_type: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Paid From (Method) *</label>
                      <PaymentMethodSelect
                        value={editState.payment_method}
                        paymentAmount={Number(editState.total_amount) || 0}
                        onChange={(val) => setEditState({ ...editState, payment_method: val })}
                        required
                        className="app-input"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Voucher #</label>
                        <input
                          type="text"
                          value={editState.voucher_no}
                          onChange={(e) =>
                            setEditState({ ...editState, voucher_no: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Notes</label>
                        <input
                          type="text"
                          value={editState.notes}
                          onChange={(e) => setEditState({ ...editState, notes: e.target.value })}
                          className="app-input"
                        />
                      </div>
                    </div>
                  </>
                )}

                {editState.kind === "tax-settlement" && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Date</label>
                        <EthiopianDateInput
                          value={editState.date}
                          onChange={(val) => setEditState({ ...editState, date: val })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Amount Paid (ETB) *</label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={editState.amount_paid}
                          onChange={(e) =>
                            setEditState({ ...editState, amount_paid: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Tax Type</label>
                        <input
                          type="text"
                          value={editState.tax_type}
                          onChange={(e) =>
                            setEditState({ ...editState, tax_type: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Tax Period</label>
                        <input
                          type="text"
                          value={editState.tax_period}
                          onChange={(e) =>
                            setEditState({ ...editState, tax_period: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Paid From (Method) *</label>
                      <PaymentMethodSelect
                        value={editState.payment_method}
                        paymentAmount={Number(editState.amount_paid) || 0}
                        onChange={(val) => setEditState({ ...editState, payment_method: val })}
                        required
                        className="app-input"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold mb-1">Tax Office / Payee</label>
                        <input
                          type="text"
                          value={editState.tax_office}
                          onChange={(e) =>
                            setEditState({ ...editState, tax_office: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold mb-1">Receipt / Ref #</label>
                        <input
                          type="text"
                          value={editState.reference_no}
                          onChange={(e) =>
                            setEditState({ ...editState, reference_no: e.target.value })
                          }
                          className="app-input"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">Notes</label>
                      <input
                        type="text"
                        value={editState.notes}
                        onChange={(e) => setEditState({ ...editState, notes: e.target.value })}
                        className="app-input"
                      />
                    </div>
                  </>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                  <Button type="button" variant="secondary" onClick={() => setEditState(null)}>
                    Cancel
                  </Button>
                  <Button type="submit">Save Changes</Button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={`Delete ${deleteTarget?.kindLabel || "Entry"}?`}
        description={
          deleteTarget
            ? `Delete ${deleteTarget.partyName} (${formatCurrency(deleteTarget.amount)})?`
            : ""
        }
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDialog
        open={Boolean(bulkDeleteTarget)}
        onOpenChange={(open) => {
          if (!open) setBulkDeleteTarget(null);
        }}
        title="Delete Multiple Entries?"
        description={
          bulkDeleteTarget
            ? `Delete ${bulkDeleteTarget.label}? Linked balances will be recalculated.`
            : ""
        }
        confirmLabel="Delete All"
        variant="destructive"
        onConfirm={() => {
          if (!bulkDeleteTarget) return;
          const flatItems = bulkDeleteTarget.items.flatMap((item) => {
            if (item.kind === "customer-receipt" && item.paymentIds && item.paymentIds.length > 1) {
              return item.paymentIds.map((id) => ({ kind: "customer-receipt" as const, id }));
            }
            if (
              item.kind === "supplier-payment" &&
              item.supplierPaymentIds &&
              item.supplierPaymentIds.length > 1
            ) {
              return item.supplierPaymentIds.map((id) => ({ kind: "supplier-payment" as const, id }));
            }
            return [{ kind: item.kind, id: item.id }];
          });
          const ok = deleteReceiptsAndPaymentsBulk(flatItems);
          if (ok) {
            const removedKeys = new Set(bulkDeleteTarget.items.map((i) => i.key));
            setSelectedKeys((prev) => prev.filter((k) => !removedKeys.has(k)));
          }
          setBulkDeleteTarget(null);
        }}
      />
    </div>
  );
}
