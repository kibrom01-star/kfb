import React, { useEffect, useMemo, useState } from "react";
import { useData } from "../../context/DataContext";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import {
  formatCurrency,
  formatDate,
  formatGregorianDate,
  getNextSequentialCode,
  todayISO,
} from "../../lib/format";
import { formatBankAccountLabel, getConfiguredBankAccounts } from "../../lib/bankAccounts";
import { ETHIOPIAN_MONTHS, toEthiopianDate } from "../../lib/ethiopianCalendar";
import {
  DEFAULT_VAT_FS_NO,
  buildTaxLedgerSummary,
  filterTaxLedgerRecordsByPeriod,
  formatNextFsCode,
  getEthiopianTaxPeriodRange,
  getLatestClosedEthiopianMonth,
  getPayableDueForTaxType,
  getVatPurchaseDisplayFsNo,
  isTaxPeriodClosed,
  normalizeVatFsCodeInput,
  round2,
  type OutputVatRow,
  type WhtReceivableRow,
} from "../../lib/taxLedger";
import { EXPENSE_TYPES } from "../../lib/constants";
import type {
  ExpenseRecord,
  PayrollTaxRecord,
  PaymentMethod,
  VatPurchaseRecord,
} from "../../types";
import { notifyError, notifySuccess } from "../../lib/notify";
import { ConvertToTaxSaleModal } from "../operations/ConvertToTaxSaleModal";

type TaxLedgerTab =
  | "summary"
  | "vat"
  | "wht"
  | "payroll"
  | "settlements";

type ActiveModal =
  | null
  | "manual-sale"
  | "vat-purchase"
  | "payroll"
  | "settlement";

type DeleteTarget =
  | null
  | { kind: "manual-sale"; id: string; label: string }
  | { kind: "vat-purchase"; id: string; label: string }
  | { kind: "payroll"; id: string; label: string }
  | { kind: "settlement"; id: string; label: string };

const SETTLEMENT_TAX_TYPES = [
  "Combined Tax Payment",
  "VAT Settlement",
  "Withholding Tax",
  "Payroll Tax",
] as const;

const PURCHASE_EXPENSE_TYPES = EXPENSE_TYPES.filter((t) => t !== "% of VAT");

function getDueBannerLabel(taxType: string): string {
  if (taxType === "VAT Settlement") return "VAT Payable Due";
  if (taxType === "Withholding Tax") return "Withholding Tax (3%) Payable Due";
  if (taxType === "Payroll Tax") return "Payroll Tax Payable Due";
  return "Auto-Calculated Balance Due";
}



function ReceiptNoInlineInput({
  value,
  onSave,
  placeholder = "Receipt #",
}: {
  value: string;
  onSave: (val: string) => void;
  placeholder?: string;
}) {
  const [editingVal, setEditingVal] = useState(value);
  useEffect(() => {
    setEditingVal(value);
  }, [value]);

  const handleCommit = () => {
    const trimmed = editingVal.trim();
    if (trimmed !== (value || "").trim()) {
      onSave(trimmed);
    }
  };

  return (
    <input
      type="text"
      value={editingVal}
      onChange={(e) => setEditingVal(e.target.value)}
      onBlur={handleCommit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
      placeholder={placeholder}
      className="w-28 sm:w-32 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-bold text-slate-800 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary uppercase transition"
      title="Click to edit Receipt No inline"
    />
  );
}

interface EditTaxRecordModalState {
  recordType: "output-vat" | "vat-purchase" | "wht-receivable" | "wht-payable";
  targetKind: "sale" | "batch" | "order" | "manual" | "vat-purchase";
  targetIds: string[];
  id: string;

  date: string;
  referenceNo: string;
  fsNo: string;
  receiptNo: string;
  entityName: string;
  entityTin: string;
  itemOrService: string;
  beforeVat: number | string;
  withVat: boolean;
  vatAmount: number | string;
  withWht: boolean;
  whtAmount: number | string;
  grossTotal: number | string;
  paymentMethod: PaymentMethod;
  notes: string;

  returnEnabled?: boolean;
  returnAccount?: PaymentMethod;
  vatDeductionPct?: number | string;
  isExpense?: boolean;
  expenseType?: ExpenseRecord["expense_type"];
  expenseDescription?: string;
}

export function TaxLedgerView() {
  const {
    company,
    sales,
    updateSale,
    orders,
    updateCustomerOrder,
    vatPurchases,
    addVatPurchase,
    updateVatPurchase,
    deleteVatPurchase,
    payrollTaxes,
    addPayrollTax,
    togglePayrollTaxStatus,
    deletePayrollTax,
    taxSettlements,
    addTaxSettlement,
    deleteTaxSettlement,
    manualVatSales,
    addManualVatSale,
    updateManualVatSale,
    deleteManualVatSale,
    updateTaxLedgerFsNumbers,
  } = useData();

  const [editTaxRecord, setEditTaxRecord] = useState<EditTaxRecordModalState | null>(null);

  const handleSaveInlineReceiptNo = (
    targetKind: "sale" | "batch" | "order" | "manual" | "vat-purchase",
    targetIds: string[],
    newReceiptNo: string
  ) => {
    updateTaxLedgerFsNumbers([
      {
        targetKind,
        targetIds,
        field: "wht_fs_no",
        value: newReceiptNo,
      },
    ]);
  };

  const openEditTaxRecordForOutputVat = (row: OutputVatRow) => {
    const matchedManual = manualVatSales.find(
      (m) => row.deletableManualId === m.id || row.targetIds.includes(m.id)
    );
    const matchedSale = sales.find((s) => row.targetIds.includes(s.id));
    const matchedOrder = orders.find((o) => row.targetIds.includes(o.id));

    setEditTaxRecord({
      recordType: "output-vat",
      targetKind: row.targetKind,
      targetIds: row.targetIds,
      id: row.id,
      date: row.date || todayISO(),
      referenceNo:
        row.referenceNo ||
        matchedManual?.invoice_no ||
        matchedSale?.invoice_no ||
        matchedOrder?.order_number ||
        "",
      fsNo:
        row.fsNo ||
        matchedManual?.fs_no ||
        matchedSale?.fs_no ||
        matchedOrder?.fs_no ||
        "",
      receiptNo:
        matchedManual?.wht_fs_no ||
        matchedSale?.wht_fs_no ||
        matchedOrder?.wht_fs_no ||
        "",
      entityName: row.customerName || "",
      entityTin:
        row.customerTin ||
        matchedManual?.customer_tin ||
        matchedSale?.customer_tin ||
        matchedOrder?.customer_tin ||
        "",
      itemOrService: matchedManual?.notes || "Concrete Blocks (HCB) Sales",
      beforeVat: row.beforeVat,
      withVat: true,
      vatAmount: row.vatAmount,
      withWht: Boolean(row.withWht),
      whtAmount: row.whtAmount || 0,
      grossTotal: row.grossTotal,
      paymentMethod:
        (row.depositAccount as PaymentMethod) ||
        matchedManual?.deposit_account ||
        defaultBankOrCash,
      notes:
        matchedManual?.notes ||
        matchedSale?.notes ||
        matchedOrder?.customer_notes ||
        "",
    });
  };

  const openEditTaxRecordForVatPurchase = (
    p: VatPurchaseRecord,
    isWhtContext = false
  ) => {
    setEditTaxRecord({
      recordType: isWhtContext ? "wht-payable" : "vat-purchase",
      targetKind: "vat-purchase",
      targetIds: [p.id],
      id: p.id,
      date: p.date || todayISO(),
      referenceNo: p.invoice_no || "",
      fsNo: p.fs_no || "",
      receiptNo: p.wht_fs_no || "",
      entityName: p.supplier_name || "",
      entityTin: p.supplier_tin || "",
      itemOrService: p.material_or_service || "",
      beforeVat: p.before_vat_amount,
      withVat: true,
      vatAmount: p.vat_amount,
      withWht: Boolean(p.with_wht),
      whtAmount: p.wht_amount || 0,
      grossTotal: p.total_amount,
      paymentMethod: p.payment_method || defaultBankOrCash,
      notes: p.notes || "",
      returnEnabled: Boolean(p.return_enabled),
      returnAccount: p.return_account || defaultReturnBankOrCash,
      vatDeductionPct: p.vat_deduction_pct || 0,
      isExpense: Boolean(p.is_expense),
      expenseType:
        p.expense_type && p.expense_type !== "% of VAT"
          ? p.expense_type
          : "Other",
      expenseDescription: p.expense_description || p.material_or_service || "",
    });
  };

  const openEditTaxRecordForWhtReceivable = (row: WhtReceivableRow) => {
    const matchedManual = manualVatSales.find((m) =>
      row.targetIds.includes(m.id)
    );
    const matchedSale = sales.find((s) => row.targetIds.includes(s.id));
    const matchedOrder = orders.find((o) => row.targetIds.includes(o.id));

    setEditTaxRecord({
      recordType: "wht-receivable",
      targetKind: row.targetKind,
      targetIds: row.targetIds,
      id: row.id,
      date: row.date || todayISO(),
      referenceNo:
        row.referenceNo ||
        matchedManual?.invoice_no ||
        matchedSale?.invoice_no ||
        matchedOrder?.order_number ||
        "",
      fsNo:
        matchedManual?.fs_no ||
        matchedSale?.fs_no ||
        matchedOrder?.fs_no ||
        "",
      receiptNo:
        row.whtFsNo ||
        matchedManual?.wht_fs_no ||
        matchedSale?.wht_fs_no ||
        matchedOrder?.wht_fs_no ||
        "",
      entityName: row.customerName || "",
      entityTin:
        row.customerTin ||
        matchedManual?.customer_tin ||
        matchedSale?.customer_tin ||
        matchedOrder?.customer_tin ||
        "",
      itemOrService: matchedManual?.notes || "3% WHT Receivable (Tax Credit)",
      beforeVat: row.beforeVat,
      withVat: true,
      vatAmount: round2(row.beforeVat * 0.15),
      withWht: true,
      whtAmount: row.whtCredit,
      grossTotal: round2(row.beforeVat * 1.15),
      paymentMethod:
        (matchedManual?.deposit_account as PaymentMethod) || defaultBankOrCash,
      notes:
        matchedManual?.notes ||
        matchedSale?.notes ||
        matchedOrder?.customer_notes ||
        "",
    });
  };

  const handleBeforeVatChange = (newVal: string) => {
    const numBefore = parseFloat(newVal);
    if (isNaN(numBefore) || numBefore < 0) {
      setEditTaxRecord((prev) => (prev ? { ...prev, beforeVat: newVal } : null));
      return;
    }
    setEditTaxRecord((prev) => {
      if (!prev) return null;
      const newVat = prev.withVat ? round2(numBefore * 0.15) : 0;
      const newWht = prev.withWht ? round2(numBefore * 0.03) : 0;
      const newGross = round2(numBefore + newVat);
      return {
        ...prev,
        beforeVat: newVal,
        vatAmount: newVat,
        whtAmount: newWht,
        grossTotal: newGross,
      };
    });
  };

  const handleToggleWithVat = (checked: boolean) => {
    setEditTaxRecord((prev) => {
      if (!prev) return null;
      const numBefore = Number(prev.beforeVat) || 0;
      const newVat = checked ? round2(numBefore * 0.15) : 0;
      const newGross = round2(numBefore + newVat);
      return {
        ...prev,
        withVat: checked,
        vatAmount: newVat,
        grossTotal: newGross,
      };
    });
  };

  const handleToggleWithWht = (checked: boolean) => {
    setEditTaxRecord((prev) => {
      if (!prev) return null;
      const numBefore = Number(prev.beforeVat) || 0;
      const newWht = checked ? round2(numBefore * 0.03) : 0;
      return {
        ...prev,
        withWht: checked,
        whtAmount: newWht,
      };
    });
  };

  const handleSaveEditTaxRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTaxRecord) return;

    const numBeforeVat = Math.max(0, Number(editTaxRecord.beforeVat) || 0);
    const numVat = editTaxRecord.withVat
      ? Math.max(0, Number(editTaxRecord.vatAmount) || 0)
      : 0;
    const numWht = editTaxRecord.withWht
      ? Math.max(0, Number(editTaxRecord.whtAmount) || 0)
      : 0;
    const numGross =
      Math.max(0, Number(editTaxRecord.grossTotal) || round2(numBeforeVat + numVat));
    const entityNameTrimmed = editTaxRecord.entityName.trim();
    const entityTinTrimmed = editTaxRecord.entityTin.trim();
    const refNoTrimmed = editTaxRecord.referenceNo.trim();
    const fsNoTrimmed = editTaxRecord.fsNo.trim();
    const receiptNoTrimmed = editTaxRecord.receiptNo.trim();
    const notesTrimmed = editTaxRecord.notes.trim();

    if (!entityNameTrimmed) {
      return;
    }

    if (editTaxRecord.targetKind === "vat-purchase") {
      updateVatPurchase(editTaxRecord.id, {
        date: editTaxRecord.date,
        supplier_name: entityNameTrimmed,
        supplier_tin: entityTinTrimmed,
        invoice_no: refNoTrimmed,
        fs_no: fsNoTrimmed,
        wht_fs_no: receiptNoTrimmed,
        material_or_service:
          editTaxRecord.itemOrService.trim() || "Materials / Services",
        before_vat_amount: numBeforeVat,
        vat_amount: numVat,
        with_wht: editTaxRecord.withWht,
        wht_amount: numWht,
        total_amount: numGross,
        payment_method: editTaxRecord.paymentMethod,
        notes: notesTrimmed,
        return_enabled: editTaxRecord.returnEnabled,
        return_account: editTaxRecord.returnAccount,
        vat_deduction_pct: Number(editTaxRecord.vatDeductionPct) || 0,
        is_expense: Boolean(editTaxRecord.isExpense),
        expense_type: editTaxRecord.isExpense
          ? editTaxRecord.expenseType || "Other"
          : undefined,
        expense_description: editTaxRecord.isExpense
          ? (editTaxRecord.expenseDescription || "").trim() ||
            editTaxRecord.itemOrService.trim() ||
            "Materials / Services"
          : undefined,
      });
      notifySuccess(`VAT purchase transaction updated for ${entityNameTrimmed}.`);
    } else if (editTaxRecord.targetKind === "manual") {
      updateManualVatSale(editTaxRecord.id, {
        date: editTaxRecord.date,
        customer_name: entityNameTrimmed,
        customer_tin: entityTinTrimmed,
        invoice_no: refNoTrimmed,
        fs_no: fsNoTrimmed,
        wht_fs_no: receiptNoTrimmed,
        before_vat_amount: numBeforeVat,
        with_vat: editTaxRecord.withVat,
        vat_amount: numVat,
        with_wht: editTaxRecord.withWht,
        wht_amount: numWht,
        total_amount: numGross,
        deposit_account: editTaxRecord.paymentMethod,
        notes: notesTrimmed,
      });
      notifySuccess(`Manual VAT transaction updated for ${entityNameTrimmed}.`);
    } else if (
      editTaxRecord.targetKind === "sale" ||
      editTaxRecord.targetKind === "batch"
    ) {
      updateTaxLedgerFsNumbers([
        {
          targetKind: editTaxRecord.targetKind,
          targetIds: editTaxRecord.targetIds,
          field: "fs_no",
          value: fsNoTrimmed,
        },
        {
          targetKind: editTaxRecord.targetKind,
          targetIds: editTaxRecord.targetIds,
          field: "wht_fs_no",
          value: receiptNoTrimmed,
        },
      ]);
      editTaxRecord.targetIds.forEach((saleId) => {
        updateSale(saleId, {
          customer_name: entityNameTrimmed,
          customer_tin: entityTinTrimmed,
          fs_no: fsNoTrimmed,
          wht_fs_no: receiptNoTrimmed,
          with_vat: editTaxRecord.withVat,
          with_wht: editTaxRecord.withWht,
          wht_amount: numWht,
          notes: notesTrimmed,
        });
      });
      notifySuccess(`Sales tax transaction updated for ${entityNameTrimmed}.`);
    } else if (editTaxRecord.targetKind === "order") {
      updateTaxLedgerFsNumbers([
        {
          targetKind: "order",
          targetIds: editTaxRecord.targetIds,
          field: "fs_no",
          value: fsNoTrimmed,
        },
        {
          targetKind: "order",
          targetIds: editTaxRecord.targetIds,
          field: "wht_fs_no",
          value: receiptNoTrimmed,
        },
      ]);
      editTaxRecord.targetIds.forEach((orderId) => {
        updateCustomerOrder(orderId, {
          customer_name: entityNameTrimmed,
          customer_tin: entityTinTrimmed,
          fs_no: fsNoTrimmed,
          wht_fs_no: receiptNoTrimmed,
          with_vat: editTaxRecord.withVat,
          with_wht: editTaxRecord.withWht,
          wht_amount: numWht,
          gross_total: numGross,
          owner_notes: notesTrimmed,
        });
      });
      notifySuccess(
        `Customer order tax transaction updated for ${entityNameTrimmed}.`
      );
    }

    setEditTaxRecord(null);
  };

  const handleEditRecordFsNo = (
    targetKind: "sale" | "batch" | "order" | "manual" | "vat-purchase",
    targetIds: string[],
    field: "fs_no" | "wht_fs_no",
    currentVal: string,
    label: string
  ) => {
    const newVal = window.prompt(
      `Edit ${field === "fs_no" ? "FS No" : "Receipt No"} for ${label}:`,
      currentVal
    );
    if (newVal === null) return;
    updateTaxLedgerFsNumbers([
      {
        targetKind,
        targetIds,
        field,
        value: newVal,
      },
    ]);
  };

  const currentEc = useMemo(() => toEthiopianDate(todayISO()), []);

  const [selectedEcYear, setSelectedEcYear] = useState<number | "all">(
    () => toEthiopianDate(new Date()).year
  );
  const [selectedEcMonth, setSelectedEcMonth] = useState<number | "all">(
    () => toEthiopianDate(new Date()).month
  );

  const [activeTab, setActiveTab] = useState<TaxLedgerTab>("summary");
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [convertModalOpen, setConvertModalOpen] = useState(false);

  const defaultBankOrCash = useMemo(() => {
    const banks = getConfiguredBankAccounts(company);
    return banks.length > 0 ? formatBankAccountLabel(banks[0]) : "Cash";
  }, [company]);

  const defaultReturnBankOrCash = useMemo(() => {
    const banks = getConfiguredBankAccounts(company);
    if (banks.length > 1) return formatBankAccountLabel(banks[1]);
    return banks.length > 0 ? formatBankAccountLabel(banks[0]) : "Cash";
  }, [company]);

  const availableEcYears = useMemo(() => {
    const years = new Set<number>([
      currentEc.year - 1,
      currentEc.year,
      currentEc.year + 1,
    ]);
    const registerIso = (d?: string) => {
      const clean = String(d || "").split("T")[0];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return;
      years.add(toEthiopianDate(clean).year);
    };
    sales.forEach((s) => {
      registerIso(s.date);
      if (s.tax_invoice_date) registerIso(s.tax_invoice_date);
    });
    manualVatSales.forEach((s) => registerIso(s.date));
    vatPurchases.forEach((p) => registerIso(p.date));
    payrollTaxes.forEach((p) => registerIso(p.date));
    taxSettlements.forEach((s) => registerIso(s.date));
    return Array.from(years).sort((a, b) => b - a);
  }, [
    currentEc.year,
    sales,
    manualVatSales,
    vatPurchases,
    payrollTaxes,
    taxSettlements,
  ]);

  const selectedPeriodRange = useMemo(
    () => getEthiopianTaxPeriodRange(selectedEcYear, selectedEcMonth),
    [selectedEcYear, selectedEcMonth]
  );

  const filteredData = useMemo(
    () =>
      filterTaxLedgerRecordsByPeriod({
        sales,
        orders,
        manualVatSales,
        vatPurchases,
        payrollTaxes,
        taxSettlements,
        range: selectedPeriodRange,
      }),
    [
      sales,
      orders,
      manualVatSales,
      vatPurchases,
      payrollTaxes,
      taxSettlements,
      selectedPeriodRange,
    ]
  );

  const summary = useMemo(
    () => buildTaxLedgerSummary(filteredData),
    [filteredData]
  );

  const handleShiftEcMonth = (delta: -1 | 1) => {
    if (selectedEcYear === "all") {
      setSelectedEcYear(currentEc.year);
      setSelectedEcMonth(currentEc.month);
      return;
    }
    if (selectedEcMonth === "all") {
      setSelectedEcYear(selectedEcYear + delta);
      return;
    }
    let nextMonth = selectedEcMonth + delta;
    let nextYear = selectedEcYear;
    if (nextMonth < 1) {
      nextMonth = 13;
      nextYear -= 1;
    } else if (nextMonth > 13) {
      nextMonth = 1;
      nextYear += 1;
    }
    setSelectedEcYear(nextYear);
    setSelectedEcMonth(nextMonth);
  };

  const handleResetCurrentEcMonth = () => {
    const nowEc = toEthiopianDate(todayISO());
    setSelectedEcYear(nowEc.year);
    setSelectedEcMonth(nowEc.month);
  };

  // Close topmost modal on Escape
  useEffect(() => {
    if (!activeModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveModal(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeModal]);

  // Modal 1: Add Manual VAT Sale state
  const [saleForm, setSaleForm] = useState({
    date: todayISO(),
    invoice_no: "",
    fs_no: "",
    customer_name: "",
    customer_tin: "",
    before_vat_amount: "",
    with_vat: true,
    with_wht: false,
    deposit_account: "Cash",
    notes: "",
  });

  const openManualSaleModal = () => {
    const nextInv = getNextSequentialCode(
      manualVatSales.map((s) => s.invoice_no),
      "M-INV",
      3
    );
    setSaleForm({
      date: todayISO(),
      invoice_no: nextInv,
      fs_no: "",
      customer_name: "",
      customer_tin: "",
      before_vat_amount: "",
      with_vat: true,
      with_wht: false,
      deposit_account: defaultBankOrCash,
      notes: "",
    });
    setActiveModal("manual-sale");
  };

  const salePreview = useMemo(() => {
    const beforeVat = Math.max(0, Number(saleForm.before_vat_amount) || 0);
    const vatAmount = saleForm.with_vat ? round2(beforeVat * 0.15) : 0;
    const whtAmount = saleForm.with_wht ? round2(beforeVat * 0.03) : 0;
    const grossTotal = round2(beforeVat + vatAmount);
    const netCash = Math.max(0, round2(grossTotal - whtAmount));
    return { beforeVat, vatAmount, whtAmount, grossTotal, netCash };
  }, [saleForm.before_vat_amount, saleForm.with_vat, saleForm.with_wht]);

  const handleSaveManualSale = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = addManualVatSale({
      date: saleForm.date,
      invoice_no: saleForm.invoice_no || "M-INV-001",
      fs_no: saleForm.fs_no.trim() ? normalizeVatFsCodeInput(saleForm.fs_no) : undefined,
      customer_name: saleForm.customer_name,
      customer_tin: saleForm.customer_tin,
      before_vat_amount: salePreview.beforeVat,
      with_vat: saleForm.with_vat,
      vat_amount: salePreview.vatAmount,
      with_wht: saleForm.with_wht,
      wht_amount: salePreview.whtAmount,
      total_amount: salePreview.grossTotal,
      deposit_account: saleForm.deposit_account || "Cash",
      notes: saleForm.notes,
    });
    if (ok) setActiveModal(null);
  };

  // Modal 2: Add VAT Purchase state
  const [purchaseForm, setPurchaseForm] = useState({
    date: todayISO(),
    invoice_no: "",
    fs_no: "",
    supplier_name: "",
    supplier_tin: "",
    material_or_service: "",
    before_vat_amount: "",
    with_wht: true,
    payment_method: "Cash",
    return_enabled: false,
    return_account: "Cash",
    vat_deduction_pct: "",
    is_expense: false,
    expense_type: "Other" as ExpenseRecord["expense_type"],
    expense_description: "",
    notes: "",
  });

  const openVatPurchaseModal = () => {
    const nextPur = getNextSequentialCode(
      vatPurchases.map((p) => p.invoice_no),
      "PUR-VAT",
      3
    );
    setPurchaseForm({
      date: todayISO(),
      invoice_no: nextPur,
      fs_no: "",
      supplier_name: "",
      supplier_tin: "",
      material_or_service: "",
      before_vat_amount: "",
      with_wht: true,
      payment_method: defaultBankOrCash,
      return_enabled: false,
      return_account: defaultReturnBankOrCash,
      vat_deduction_pct: "",
      is_expense: false,
      expense_type: "Other",
      expense_description: "",
      notes: "",
    });
    setActiveModal("vat-purchase");
  };

  const purchasePreview = useMemo(() => {
    const beforeVat = Math.max(0, Number(purchaseForm.before_vat_amount) || 0);
    const inputVat = round2(beforeVat * 0.15);
    const whtAmount = purchaseForm.with_wht ? round2(beforeVat * 0.03) : 0;
    const grossTotal = round2(beforeVat + inputVat);
    const netSupplierPayable = Math.max(0, round2(grossTotal - whtAmount));
    const vatDeductionPct = purchaseForm.return_enabled
      ? Math.max(0, Math.min(100, Number(purchaseForm.vat_deduction_pct) || 0))
      : 0;
    const vatDeductionAmount = purchaseForm.return_enabled
      ? round2(inputVat * (vatDeductionPct / 100))
      : 0;
    const returnedAmount = purchaseForm.return_enabled
      ? Math.max(0, round2(netSupplierPayable - vatDeductionAmount))
      : 0;
    return {
      beforeVat,
      inputVat,
      whtAmount,
      grossTotal,
      netSupplierPayable,
      vatDeductionPct,
      vatDeductionAmount,
      returnedAmount,
    };
  }, [
    purchaseForm.before_vat_amount,
    purchaseForm.with_wht,
    purchaseForm.return_enabled,
    purchaseForm.vat_deduction_pct,
  ]);

  const handleSaveVatPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = addVatPurchase({
      date: purchaseForm.date,
      invoice_no: purchaseForm.invoice_no,
      fs_no: purchaseForm.fs_no.trim() ? normalizeVatFsCodeInput(purchaseForm.fs_no) : undefined,
      supplier_name: purchaseForm.supplier_name,
      supplier_tin: purchaseForm.supplier_tin,
      material_or_service: purchaseForm.material_or_service,
      before_vat_amount: purchasePreview.beforeVat,
      vat_amount: purchasePreview.inputVat,
      with_wht: purchaseForm.with_wht,
      wht_amount: purchasePreview.whtAmount,
      total_amount: purchasePreview.grossTotal,
      payment_method: purchaseForm.payment_method || "Cash",
      payment_status: "Paid",
      return_enabled: purchaseForm.return_enabled,
      return_account: purchaseForm.return_enabled
        ? purchaseForm.return_account || "Cash"
        : undefined,
      vat_deduction_pct: purchaseForm.return_enabled
        ? purchasePreview.vatDeductionPct
        : undefined,
      vat_deduction_amount: purchaseForm.return_enabled
        ? purchasePreview.vatDeductionAmount
        : undefined,
      returned_amount: purchaseForm.return_enabled
        ? purchasePreview.returnedAmount
        : undefined,
      is_expense: purchaseForm.is_expense,
      expense_type: purchaseForm.is_expense ? purchaseForm.expense_type : undefined,
      expense_description: purchaseForm.is_expense
        ? purchaseForm.expense_description.trim() ||
          purchaseForm.material_or_service.trim()
        : undefined,
      notes: purchaseForm.notes,
    });
    if (ok) setActiveModal(null);
  };

  // Modal 3: Record Payroll Tax state
  const [payrollEcYear, setPayrollEcYear] = useState<number>(currentEc.year);
  const [payrollEcMonth, setPayrollEcMonth] = useState<number>(currentEc.month);
  const [payrollForm, setPayrollForm] = useState<{
    period: string;
    date: string;
    department_or_group: string;
    total_payable: string;
    status: PayrollTaxRecord["status"];
    notes: string;
  }>({
    period: "",
    date: todayISO(),
    department_or_group: "",
    total_payable: "",
    status: "Declared & Unpaid",
    notes: "",
  });

  const openPayrollModal = () => {
    const yr = selectedEcYear === "all" ? currentEc.year : selectedEcYear;
    const mo = selectedEcMonth === "all" ? currentEc.month : selectedEcMonth;
    const range = getEthiopianTaxPeriodRange(yr, mo);
    setPayrollEcYear(yr);
    setPayrollEcMonth(mo);
    setPayrollForm({
      period: range.labelEn,
      date: todayISO(),
      department_or_group: "",
      total_payable: "",
      status: "Declared & Unpaid",
      notes: "",
    });
    setActiveModal("payroll");
  };

  const handlePayrollEcChange = (nextYear: number, nextMonth: number) => {
    setPayrollEcYear(nextYear);
    setPayrollEcMonth(nextMonth);
    const range = getEthiopianTaxPeriodRange(nextYear, nextMonth);
    setPayrollForm((prev) => ({ ...prev, period: range.labelEn }));
  };

  const handleSavePayrollTax = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = addPayrollTax({
      period: payrollForm.period,
      date: payrollForm.date,
      department_or_group: payrollForm.department_or_group || "All Employees",
      total_payable: Number(payrollForm.total_payable) || 0,
      status: payrollForm.status,
      notes: payrollForm.notes,
    });
    if (ok) setActiveModal(null);
  };

  // Modal 4: Pay Tax to Govt state (Ethiopian Calendar Period + Dynamic Tax Type Payable Due)
  const [payEcYear, setPayEcYear] = useState<number | "all">(currentEc.year);
  const [payEcMonth, setPayEcMonth] = useState<number | "all">(currentEc.month);
  const [settlementForm, setSettlementForm] = useState({
    date: todayISO(),
    tax_type: "Combined Tax Payment",
    tax_period: "",
    amount_paid: "",
    payment_method: "Cash",
    reference_no: "",
    tax_office: "",
    notes: "",
  });

  const modalPeriodRange = useMemo(
    () => getEthiopianTaxPeriodRange(payEcYear, payEcMonth),
    [payEcYear, payEcMonth]
  );

  const modalSummary = useMemo(() => {
    const filtered = filterTaxLedgerRecordsByPeriod({
      sales,
      orders,
      manualVatSales,
      vatPurchases,
      payrollTaxes,
      taxSettlements,
      range: modalPeriodRange,
    });
    return buildTaxLedgerSummary(filtered);
  }, [
    sales,
    orders,
    manualVatSales,
    vatPurchases,
    payrollTaxes,
    taxSettlements,
    modalPeriodRange,
  ]);

  const modalSelectedDue = useMemo(
    () => getPayableDueForTaxType(modalSummary, settlementForm.tax_type),
    [modalSummary, settlementForm.tax_type]
  );

  const isSelectedPeriodClosed = useMemo(
    () => (selectedPeriodRange.year === "all" ? true : isTaxPeriodClosed(selectedPeriodRange)),
    [selectedPeriodRange]
  );

  const isModalPeriodClosed = useMemo(
    () => isTaxPeriodClosed(modalPeriodRange),
    [modalPeriodRange]
  );

  const openSettlementModal = () => {
    if (!isSelectedPeriodClosed) {
      notifyError(
        `Pay Tax to Govt is only open after ${selectedPeriodRange.labelEn} ends (${formatDate(
          selectedPeriodRange.endISO
        )}).`
      );
      return;
    }
    const latestClosed = getLatestClosedEthiopianMonth();
    const yr = selectedEcYear === "all" ? latestClosed.year : selectedEcYear;
    const mo = selectedEcYear === "all" ? latestClosed.month : selectedEcMonth;
    const range = getEthiopianTaxPeriodRange(yr, mo);
    const targetSummary = buildTaxLedgerSummary(
      filterTaxLedgerRecordsByPeriod({
        sales,
        orders,
        manualVatSales,
        vatPurchases,
        payrollTaxes,
        taxSettlements,
        range,
      })
    );
    const autoDue = getPayableDueForTaxType(
      targetSummary,
      "Combined Tax Payment"
    );
    const nextRef = getNextSequentialCode(
      taxSettlements.map((s) => s.reference_no),
      "ERCA",
      3
    );
    setPayEcYear(yr);
    setPayEcMonth(mo);
    setSettlementForm({
      date: todayISO(),
      tax_type: "Combined Tax Payment",
      tax_period: range.labelEn,
      amount_paid: autoDue > 0 ? String(autoDue) : "",
      payment_method: defaultBankOrCash,
      reference_no: nextRef,
      tax_office: "ERCA / Revenue Authority",
      notes: "",
    });
    setActiveModal("settlement");
  };

  const handleSettlementTaxTypeChange = (nextTaxType: string) => {
    const nextDue = getPayableDueForTaxType(modalSummary, nextTaxType);
    setSettlementForm((prev) => ({
      ...prev,
      tax_type: nextTaxType,
      amount_paid: nextDue > 0 ? String(nextDue) : "",
    }));
  };

  const handleSettlementEcPeriodChange = (
    nextYear: number | "all",
    nextMonth: number | "all"
  ) => {
    const normalizedMonth = nextYear === "all" ? "all" : nextMonth;
    setPayEcYear(nextYear);
    setPayEcMonth(normalizedMonth);
    const nextRange = getEthiopianTaxPeriodRange(nextYear, normalizedMonth);
    const nextSummary = buildTaxLedgerSummary(
      filterTaxLedgerRecordsByPeriod({
        sales,
        orders,
        manualVatSales,
        vatPurchases,
        payrollTaxes,
        taxSettlements,
        range: nextRange,
      })
    );
    const nextDue = getPayableDueForTaxType(
      nextSummary,
      settlementForm.tax_type
    );
    setSettlementForm((prev) => ({
      ...prev,
      tax_period: nextRange.labelEn,
      amount_paid: nextDue > 0 ? String(nextDue) : "",
    }));
  };

  const handleSaveSettlement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isModalPeriodClosed) {
      notifyError(
        `Cannot pay tax for ${modalPeriodRange.labelEn} until the month has passed.`
      );
      return;
    }
    const ok = addTaxSettlement({
      date: settlementForm.date,
      tax_type: settlementForm.tax_type,
      tax_period: settlementForm.tax_period,
      amount_paid: Number(settlementForm.amount_paid) || 0,
      payment_method: settlementForm.payment_method || "Cash",
      reference_no: settlementForm.reference_no,
      tax_office: settlementForm.tax_office,
      notes: settlementForm.notes,
    });
    if (ok) setActiveModal(null);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === "manual-sale") deleteManualVatSale(deleteTarget.id);
    if (deleteTarget.kind === "vat-purchase") deleteVatPurchase(deleteTarget.id);
    if (deleteTarget.kind === "payroll") deletePayrollTax(deleteTarget.id);
    if (deleteTarget.kind === "settlement") deleteTaxSettlement(deleteTarget.id);
    setDeleteTarget(null);
  };

  const sortedVatPurchases = useMemo(
    () =>
      [...filteredData.vatPurchases].sort((a, b) =>
        (b.date || "").localeCompare(a.date || "")
      ),
    [filteredData.vatPurchases]
  );

  const sortedWhtPurchases = useMemo(
    () =>
      sortedVatPurchases.filter(
        (p) => p.with_wht && (Number(p.wht_amount) || 0) > 0
      ),
    [sortedVatPurchases]
  );

  const sortedPayrollTaxes = useMemo(
    () =>
      [...filteredData.payrollTaxes].sort((a, b) =>
        (b.date || "").localeCompare(a.date || "")
      ),
    [filteredData.payrollTaxes]
  );

  const sortedSettlements = useMemo(
    () =>
      [...filteredData.taxSettlements].sort((a, b) =>
        (b.date || "").localeCompare(a.date || "")
      ),
    [filteredData.taxSettlements]
  );

  const handleOutputVatFsCommit = (rowIndex: number, rawInput: string) => {
    const target = summary.outputVatRows[rowIndex];
    if (!target) return;
    const trimmed = rawInput.trim();
    const normalized = trimmed ? normalizeVatFsCodeInput(trimmed) : "";
    if (!normalized || normalized === DEFAULT_VAT_FS_NO) {
      updateTaxLedgerFsNumbers([
        {
          targetKind: target.targetKind,
          targetIds: target.targetIds,
          field: "fs_no",
          value: "",
        },
      ]);
      return;
    }
    const updates = summary.outputVatRows.slice(rowIndex).map((row, offset) => ({
      targetKind: row.targetKind,
      targetIds: row.targetIds,
      field: "fs_no" as const,
      value: offset === 0 ? normalized : formatNextFsCode(normalized, offset),
    }));
    updateTaxLedgerFsNumbers(updates);
  };

  const handleInputVatFsCommit = (rowIndex: number, rawInput: string) => {
    const target = sortedVatPurchases[rowIndex];
    if (!target) return;
    const trimmed = rawInput.trim();
    const normalized = trimmed ? normalizeVatFsCodeInput(trimmed) : "";
    if (!normalized || normalized === DEFAULT_VAT_FS_NO) {
      updateTaxLedgerFsNumbers([
        {
          targetKind: "vat-purchase",
          targetIds: [target.id],
          field: "fs_no",
          value: "",
        },
      ]);
      return;
    }
    const updates = sortedVatPurchases.slice(rowIndex).map((p, offset) => ({
      targetKind: "vat-purchase" as const,
      targetIds: [p.id],
      field: "fs_no" as const,
      value: offset === 0 ? normalized : formatNextFsCode(normalized, offset),
    }));
    updateTaxLedgerFsNumbers(updates);
  };

  const isBalanceDue = summary.netGovernmentLiability > 0;
  const isInCredit = summary.netGovernmentLiability < 0;

  return (
    <div className="space-y-5">
      {/* Top Header & Quick Action Buttons */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">
            Government Tax &amp; VAT Ledger
          </h1>
          <p className="mt-0.5 text-xs font-medium text-muted-foreground">
            Track VAT Payable (Output vs Input), 3% WHT, Payroll Tax, and Net ERCA Liability
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConvertModalOpen(true)}
            className="whitespace-nowrap shrink-0"
          >
            Bulk Tax Changer (Inc-VAT)
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={openManualSaleModal}
            className="whitespace-nowrap shrink-0"
          >
            Add Sale Manually
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={openVatPurchaseModal}
            className="whitespace-nowrap shrink-0"
          >
            Add VAT Purchase
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={openPayrollModal}
            className="whitespace-nowrap shrink-0"
          >
            Record Payroll
          </Button>
          <Button
            size="sm"
            disabled={!isSelectedPeriodClosed}
            onClick={openSettlementModal}
            title={
              isSelectedPeriodClosed
                ? "Pay Tax to Govt (ERCA)"
                : `Opens after ${selectedPeriodRange.labelEn} ends (${formatDate(selectedPeriodRange.endISO)})`
            }
            className="whitespace-nowrap shrink-0"
          >
            {isSelectedPeriodClosed ? "Pay Tax to Govt" : "Pay Tax to Govt (Opens After Month Ends)"}
          </Button>
        </div>
      </div>

      {/* Ethiopian Calendar Monthly Selector */}
      <div className="app-card p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Ethiopian Calendar Tax Period
            </p>
            <div className="flex flex-wrap items-baseline gap-2 mt-0.5">
              <span className="text-sm sm:text-base font-black text-slate-900">
                {selectedPeriodRange.labelEn}
              </span>
              <span className="text-xs font-semibold text-slate-600">
                ({selectedPeriodRange.labelAm})
              </span>
              {selectedPeriodRange.startISO && selectedPeriodRange.endISO && (
                <span className="text-xs font-mono text-slate-500">
                  · {formatGregorianDate(selectedPeriodRange.startISO)} –{" "}
                  {formatGregorianDate(selectedPeriodRange.endISO)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Ethiopian Year"
            value={selectedEcYear === "all" ? "all" : String(selectedEcYear)}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "all") {
                setSelectedEcYear("all");
                setSelectedEcMonth("all");
              } else {
                const yr = parseInt(val, 10);
                setSelectedEcYear(yr);
                if (selectedEcMonth === "all") {
                  setSelectedEcMonth(currentEc.month);
                }
              }
            }}
            className="app-input h-8 text-xs font-bold w-auto"
          >
            <option value="all">All Time</option>
            {availableEcYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr} E.C.
              </option>
            ))}
          </select>

          {selectedEcYear !== "all" && (
            <select
              aria-label="Ethiopian Month"
              value={selectedEcMonth === "all" ? "all" : String(selectedEcMonth)}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedEcMonth(val === "all" ? "all" : parseInt(val, 10));
              }}
              className="app-input h-8 text-xs font-bold w-auto"
            >
              <option value="all">All Months (Full Year)</option>
              {ETHIOPIAN_MONTHS.map((m) => (
                <option key={m.index} value={m.index}>
                  {m.index}. {m.nameEn} ({m.nameAm})
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleShiftEcMonth(-1)}
            >
              &lt; Prev
            </Button>
            <Button
              type="button"
              variant={
                selectedEcYear === currentEc.year &&
                selectedEcMonth === currentEc.month
                  ? "default"
                  : "outline"
              }
              size="sm"
              onClick={handleResetCurrentEcMonth}
            >
              Current Month
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleShiftEcMonth(1)}
            >
              Next &gt;
            </Button>
          </div>
        </div>
      </div>
      {!isSelectedPeriodClosed && selectedPeriodRange.endISO && (
        <div className="rounded border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Pay Tax to Govt is locked</strong> for <strong>{selectedPeriodRange.labelEn}</strong> until the month passes (ends {formatDate(selectedPeriodRange.endISO)} / {formatGregorianDate(selectedPeriodRange.endISO)}). Switch to a completed past month to record government tax payments.
          </span>
          <button
            type="button"
            onClick={() => {
              const latest = getLatestClosedEthiopianMonth();
              setSelectedEcYear(latest.year);
              setSelectedEcMonth(latest.month);
            }}
            className="px-2.5 py-1 rounded bg-amber-900 text-white text-[11px] font-bold hover:bg-amber-950 cursor-pointer shrink-0"
          >
            View Latest Closed Month
          </button>
        </div>
      )}

      {/* 5 Summary KPI Cards Bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div
          className={`rounded border p-3.5 ${
            isBalanceDue
              ? "border-rose-300 bg-rose-50/70"
              : "border-emerald-300 bg-emerald-50/70"
          }`}
        >
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            Net Tax Owed
          </p>
          <p
            className={`mt-1 text-xl font-black tabular-nums ${
              isBalanceDue ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {formatCurrency(Math.abs(summary.netGovernmentLiability))}
          </p>
          <p
            className={`mt-1 text-[11px] font-semibold ${
              isBalanceDue ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {isBalanceDue
              ? "Balance due to ERCA"
              : isInCredit
              ? "In credit / carry-forward"
              : "Fully settled (0 due)"}
          </p>
        </div>

        <div className="app-card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Net VAT Payable
          </p>
          <p className="mt-1 text-xl font-black tabular-nums text-foreground">
            {formatCurrency(summary.netVatPayable)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            Output {formatCurrency(summary.outputVatTotal)} · Input{" "}
            {formatCurrency(summary.inputVatTotal)}
          </p>
        </div>

        <div className="app-card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            WHT Credit (3%)
          </p>
          <p className="mt-1 text-xl font-black tabular-nums text-emerald-700">
            {formatCurrency(summary.whtReceivableTotal)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Withheld by clients · Deductible
          </p>
        </div>

        <div className="app-card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            WHT Payable (3%)
          </p>
          <p className="mt-1 text-xl font-black tabular-nums text-foreground">
            {formatCurrency(summary.whtPayableTotal)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Withheld on supplier purchases
          </p>
        </div>

        <div className="app-card p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Payroll Tax
          </p>
          <p className="mt-1 text-xl font-black tabular-nums text-foreground">
            {formatCurrency(summary.payrollTaxPayable)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Unpaid employee tax &amp; pension
          </p>
        </div>
      </div>

      {/* Tabbed Ledger Navigation */}
      <div className="flex flex-wrap items-center gap-1 rounded border border-slate-300 bg-slate-200/70 p-1">
        {(
          [
            { id: "summary", label: "Executive Summary" },
            { id: "vat", label: "VAT Ledger (Output & Input)" },
            { id: "wht", label: "Withholding Tax (WHT 3%)" },
            { id: "payroll", label: "Payroll Tax Ledger" },
            { id: "settlements", label: "Tax Settlements" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? "bg-slate-900 text-white"
                : "text-slate-700 hover:bg-white hover:text-slate-900"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Executive Summary */}
      {activeTab === "summary" && (
        <div className="app-card overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-foreground">
                ERCA Net Tax Liability Statement ({selectedPeriodRange.labelEn})
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Live statutory reconciliation across sales, orders, VAT purchases, payroll declarations, and tax vouchers
              </p>
            </div>
            <Button
              size="sm"
              disabled={!isSelectedPeriodClosed}
              onClick={openSettlementModal}
              title={
                isSelectedPeriodClosed
                  ? "Auto-Pay Tax for this closed period"
                  : `Opens after ${selectedPeriodRange.labelEn} ends`
              }
              className="whitespace-nowrap shrink-0"
            >
              {isSelectedPeriodClosed ? "Auto-Pay Tax" : "Locked Until Month Ends"}
            </Button>
          </div>

          <div className="divide-y divide-slate-200 text-xs sm:text-sm">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold text-slate-700">
                (+) Total Output VAT (15% on VAT Sales &amp; Orders)
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatCurrency(summary.outputVatTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold text-slate-700">
                (-) Total Input VAT (15% on Registered Purchases)
              </span>
              <span className="font-mono font-bold tabular-nums text-emerald-700">
                − {formatCurrency(summary.inputVatTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between bg-slate-50 px-4 py-3">
              <span className="font-bold text-slate-900">
                (=) Net VAT Payable to Government
              </span>
              <span className="font-mono font-black tabular-nums text-slate-950">
                {formatCurrency(summary.netVatPayable)}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold text-slate-700">
                (+) Withholding Tax Payable (3% from Suppliers)
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatCurrency(summary.whtPayableTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold text-slate-700">
                (+) Payroll Tax &amp; Pension Payable (Unpaid)
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatCurrency(summary.payrollTaxPayable)}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold text-slate-700">
                (-) Withholding Tax Receivable (3% Sales Credit)
              </span>
              <span className="font-mono font-bold tabular-nums text-emerald-700">
                − {formatCurrency(summary.whtReceivableTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-3">
              <span className="font-semibold text-slate-700">
                (-) Total Tax Settlements Paid ({selectedPeriodRange.labelEn})
              </span>
              <span className="font-mono font-bold tabular-nums text-emerald-700">
                − {formatCurrency(summary.totalSettlementsPaid)}
              </span>
            </div>
          </div>

          <div className="bg-slate-900 px-4 py-4 text-white flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-slate-300">
                (=) TOTAL NET BALANCE DUE TO GOVT (ERCA)
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isBalanceDue
                  ? "Net liability payable to Revenue Authority"
                  : isInCredit
                  ? "WHT credits and settlements exceed current payable obligations"
                  : "All declared tax obligations are settled"}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span
                className={`font-mono text-xl font-black tabular-nums ${
                  isBalanceDue ? "text-rose-300" : "text-emerald-300"
                }`}
              >
                {isBalanceDue
                  ? formatCurrency(summary.netGovernmentLiability)
                  : isInCredit
                  ? `Credit ${formatCurrency(Math.abs(summary.netGovernmentLiability))}`
                  : formatCurrency(0)}
              </span>
              <button
                type="button"
                disabled={!isSelectedPeriodClosed}
                onClick={openSettlementModal}
                className={`rounded border px-3 py-1.5 text-xs font-black whitespace-nowrap ${
                  isSelectedPeriodClosed
                    ? "border-white/30 bg-white text-slate-900 hover:bg-slate-100 cursor-pointer"
                    : "border-white/20 bg-slate-700 text-slate-300 cursor-not-allowed opacity-75"
                }`}
              >
                {isSelectedPeriodClosed ? "Auto-Pay Tax" : "Opens After Month Ends"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: VAT Ledger (Output & Input) */}
      {activeTab === "vat" && (
        <div className="space-y-5">
          {/* Table 1: Output VAT */}
          <div className="app-card overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-foreground">
                  Output VAT (15%) — Sales &amp; Active Orders
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  {summary.outputVatRows.length} taxable record{summary.outputVatRows.length === 1 ? "" : "s"} · Total Output VAT{" "}
                  <span className="font-bold text-foreground tabular-nums">
                    {formatCurrency(summary.outputVatTotal)}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setConvertModalOpen(true)}>
                  Bulk Tax Changer (Inc-VAT)
                </Button>
                <Button size="sm" variant="outline" onClick={openManualSaleModal}>
                  Add Sale Manually
                </Button>
              </div>
            </div>

            {summary.outputVatRows.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No Output VAT Sales in Selected Period"
                  description="Inc. VAT sales with tax attachment, active orders, and manual VAT sales in this Ethiopian month will appear here automatically."
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => setConvertModalOpen(true)}>
                        Bulk Tax Changer (Inc-VAT)
                      </Button>
                      <Button size="sm" onClick={openManualSaleModal}>
                        Add Sale Manually
                      </Button>
                    </div>
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                      <th className="px-3 py-2.5 text-left">Date</th>
                      <th className="px-3 py-2.5 text-left">FS No #</th>
                      <th className="px-3 py-2.5 text-left">Customer Name</th>
                      <th className="px-3 py-2.5 text-right">Gross Total</th>
                      <th className="px-3 py-2.5 text-right">Before VAT</th>
                      <th className="px-3 py-2.5 text-right font-bold text-slate-800">
                        Output VAT (15%)
                      </th>
                      <th className="px-3 py-2.5 text-right">Source / Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {summary.outputVatRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                          {formatDate(row.date)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono font-bold text-slate-800">
                          {row.fsNo || DEFAULT_VAT_FS_NO}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-foreground">
                          <span>{row.customerName}</span>
                          {row.customerTin && (
                            <span className="ml-2 text-[11px] font-mono text-muted-foreground">
                              TIN {row.customerTin}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {formatCurrency(row.grossTotal)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {formatCurrency(row.beforeVat)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-black text-foreground">
                          {formatCurrency(row.vatAmount)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditTaxRecordForOutputVat(row)}
                              className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary hover:bg-primary/20 cursor-pointer"
                            >
                              Edit
                            </button>
                            {row.deletableManualId ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: "manual-sale",
                                    id: row.deletableManualId!,
                                    label: `${row.referenceNo} (${row.customerName})`,
                                  })
                                }
                                className="rounded border border-rose-300 px-2 py-0.5 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                Delete
                              </button>
                            ) : (
                              <span className="text-[11px] font-semibold text-slate-500">
                                {row.source}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                      <td className="px-3 py-2.5" colSpan={5}>
                        Total Output VAT ({summary.outputVatRows.length} items)
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                        {formatCurrency(summary.outputVatTotal)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Table 2: Input VAT */}
          <div className="app-card overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-foreground">
                  Input VAT (15%) — Registered Supplier Purchases
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  {sortedVatPurchases.length} purchase{sortedVatPurchases.length === 1 ? "" : "s"} · Total Input VAT{" "}
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {formatCurrency(summary.inputVatTotal)}
                  </span>
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={openVatPurchaseModal}>
                Add VAT Purchase
              </Button>
            </div>

            {sortedVatPurchases.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No VAT Purchases in Selected Period"
                  description="Record supplier VAT invoices (cement, pumice, sand, spare parts, services) to offset Output VAT."
                  action={
                    <Button size="sm" onClick={openVatPurchaseModal}>
                      Add VAT Purchase
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                      <th className="px-3 py-2.5 text-left">Date</th>
                      <th className="px-3 py-2.5 text-left">Supplier Name</th>
                      <th className="px-3 py-2.5 text-left">FS No #</th>
                      <th className="px-3 py-2.5 text-left">Item / Service</th>
                      <th className="px-3 py-2.5 text-left">Payment</th>
                      <th className="px-3 py-2.5 text-right">Before VAT</th>
                      <th className="px-3 py-2.5 text-right font-bold text-emerald-800">
                        Input VAT (15%)
                      </th>
                      <th className="px-3 py-2.5 text-right">WHT (3%)</th>
                      <th className="px-3 py-2.5 text-right">Gross Total</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sortedVatPurchases.map((p, idx) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                          {formatDate(p.date)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-foreground">
                          <span>{p.supplier_name}</span>
                          {p.supplier_tin && (
                            <span className="ml-2 text-[11px] font-mono text-muted-foreground">
                              TIN {p.supplier_tin}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono font-bold text-slate-800">
                          {getVatPurchaseDisplayFsNo(p) || DEFAULT_VAT_FS_NO}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          <span>{p.material_or_service}</span>
                          {p.is_expense && (
                            <span className="block text-[10px] font-semibold text-indigo-700">
                              Expense ({p.expense_type || "Other"})
                              {p.expense_description &&
                              p.expense_description !== p.material_or_service
                                ? `: ${p.expense_description}`
                                : ""}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                          <span>{p.payment_method || "Cash"}</span>
                          {p.return_enabled && (
                            <span className="block text-[10px] font-semibold text-emerald-700">
                              Returned {formatCurrency(p.returned_amount || 0)} → {p.return_account || "Cash"} ({p.vat_deduction_pct || 0}% VAT exp: {formatCurrency(p.vat_deduction_amount || 0)})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {formatCurrency(p.before_vat_amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-black text-emerald-700">
                          {formatCurrency(p.vat_amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {p.with_wht ? formatCurrency(p.wht_amount) : "-"}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-foreground">
                          {formatCurrency(p.total_amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditTaxRecordForVatPurchase(p, false)}
                              className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary hover:bg-primary/20 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: "vat-purchase",
                                  id: p.id,
                                  label: `${p.invoice_no || "Invoice"} (${p.supplier_name})`,
                                })
                              }
                              className="rounded border border-rose-300 px-2 py-0.5 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                      <td className="px-3 py-2.5" colSpan={6}>
                        Total Input VAT ({sortedVatPurchases.length} items)
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">
                        {formatCurrency(summary.inputVatTotal)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">
                        {formatCurrency(summary.whtPayableTotal)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">
                        {formatCurrency(
                          sortedVatPurchases.reduce(
                            (s, p) => s + (Number(p.total_amount) || 0),
                            0
                          )
                        )}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Withholding Tax (WHT 3%) */}
      {activeTab === "wht" && (
        <div className="space-y-5">
          {/* Table 1: WHT Receivable (3% Sales Credit) */}
          <div className="app-card overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-foreground">
                  WHT Receivable (3% Sales Credit)
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  3% withheld by corporate buyers on VAT sales &amp; orders · Deductible tax credit{" "}
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {formatCurrency(summary.whtReceivableTotal)}
                  </span>
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={openManualSaleModal}>
                Add Sale Manually
              </Button>
            </div>

            {summary.whtReceivableRows.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No WHT Receivable Credits"
                  description="Corporate sales, active orders, and manual VAT sales flagged with 3% WHT will appear here as deductible tax credits."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                      <th className="px-3 py-2.5 text-left">Date</th>
                      <th className="px-3 py-2.5 text-left">Receipt No #</th>
                      <th className="px-3 py-2.5 text-left">Customer Name</th>
                      <th className="px-3 py-2.5 text-left">Source</th>
                      <th className="px-3 py-2.5 text-right">Before VAT</th>
                      <th className="px-3 py-2.5 text-right font-bold text-emerald-800">
                        Deducted Credit (3%)
                      </th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {summary.whtReceivableRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                          {formatDate(row.date)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <ReceiptNoInlineInput
                            value={row.whtFsNo || ""}
                            onSave={(newVal) =>
                              handleSaveInlineReceiptNo(
                                row.targetKind,
                                row.targetIds,
                                newVal
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-foreground">
                          {row.customerName}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                          {row.source}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {formatCurrency(row.beforeVat)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-black text-emerald-700">
                          {formatCurrency(row.whtCredit)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditTaxRecordForWhtReceivable(row)}
                            className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary hover:bg-primary/20 cursor-pointer"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                      <td className="px-3 py-2.5" colSpan={5}>
                        Total WHT Credit Receivable ({summary.whtReceivableRows.length} items)
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">
                        {formatCurrency(summary.whtReceivableTotal)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Table 2: WHT Payable (3% Withheld from Suppliers) */}
          <div className="app-card overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-foreground">
                  WHT Payable (3% Withheld from Suppliers)
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  3% withheld from supplier payments to remit to ERCA · Total Payable{" "}
                  <span className="font-bold text-rose-700 tabular-nums">
                    {formatCurrency(summary.whtPayableTotal)}
                  </span>
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={openVatPurchaseModal}>
                Add VAT Purchase
              </Button>
            </div>

            {sortedWhtPurchases.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No Supplier WHT Payable"
                  description="VAT purchases with 3% WHT withholding enabled will appear here."
                  action={
                    <Button size="sm" onClick={openVatPurchaseModal}>
                      Add VAT Purchase
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                 <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                      <th className="px-3 py-2.5 text-left">Date</th>
                      <th className="px-3 py-2.5 text-left">Receipt No #</th>
                      <th className="px-3 py-2.5 text-left">Supplier Name</th>
                      <th className="px-3 py-2.5 text-left">Item / Service</th>
                      <th className="px-3 py-2.5 text-right">Before VAT</th>
                      <th className="px-3 py-2.5 text-right font-bold text-rose-700">
                        WHT Payable (3%)
                      </th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sortedWhtPurchases.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                          {formatDate(p.date)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <ReceiptNoInlineInput
                            value={p.wht_fs_no || ""}
                            onSave={(newVal) =>
                              handleSaveInlineReceiptNo(
                                "vat-purchase",
                                [p.id],
                                newVal
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-foreground">
                          {p.supplier_name}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          {p.material_or_service}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                          {formatCurrency(p.before_vat_amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-black text-rose-700">
                          {formatCurrency(p.wht_amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditTaxRecordForVatPurchase(p, true)}
                              className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary hover:bg-primary/20 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: "vat-purchase",
                                  id: p.id,
                                  label: `${p.invoice_no || "Invoice"} (${p.supplier_name})`,
                                })
                              }
                              className="rounded border border-rose-300 px-2 py-0.5 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                      <td className="px-3 py-2.5" colSpan={5}>
                        Total WHT Payable ({sortedWhtPurchases.length} items)
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-rose-700">
                        {formatCurrency(summary.whtPayableTotal)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Payroll Tax Ledger */}
      {activeTab === "payroll" && (
        <div className="app-card overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-foreground">
                Payroll Tax &amp; Pension Ledger
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Unpaid Liability:{" "}
                <span className="font-bold text-rose-700 tabular-nums">
                  {formatCurrency(summary.payrollTaxPayable)}
                </span>{" "}
                · Marked Paid:{" "}
                <span className="font-bold text-emerald-700 tabular-nums">
                  {formatCurrency(summary.payrollTaxPaidTotal)}
                </span>
              </p>
            </div>
            <Button size="sm" onClick={openPayrollModal}>
              Record Payroll
            </Button>
          </div>

          {sortedPayrollTaxes.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title="No Payroll Tax Entries"
                description="Record monthly employee income tax and pension obligations payable to the Revenue Authority."
                action={
                  <Button size="sm" onClick={openPayrollModal}>
                    Record Payroll
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <th className="px-3 py-2.5 text-left">Period</th>
                    <th className="px-3 py-2.5 text-left">Date</th>
                    <th className="px-3 py-2.5 text-left">Description</th>
                    <th className="px-3 py-2.5 text-right font-bold text-slate-800">
                      Tax to Pay (Br)
                    </th>
                    <th className="px-3 py-2.5 text-left">Status</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedPayrollTaxes.map((pt) => {
                    const isPaid = pt.status === "Paid to Revenue Bureau";
                    return (
                      <tr key={pt.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-bold text-foreground whitespace-nowrap">
                          {pt.period}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                          {formatDate(pt.date)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          <span className="font-semibold text-foreground">
                            {pt.department_or_group}
                          </span>
                          {pt.notes && (
                            <span className="block text-[11px] text-muted-foreground">
                              {pt.notes}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-black text-foreground">
                          {formatCurrency(pt.total_payable)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`text-xs font-bold ${
                              isPaid ? "text-emerald-700" : "text-amber-700"
                            }`}
                          >
                            {pt.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => togglePayrollTaxStatus(pt.id)}
                              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              {isPaid ? "Mark Unpaid" : "Mark Paid"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: "payroll",
                                  id: pt.id,
                                  label: `${pt.period} (${formatCurrency(pt.total_payable)})`,
                                })
                              }
                              className="rounded border border-rose-300 px-2 py-0.5 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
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
          )}
        </div>
      )}

      {/* TAB 5: Tax Settlements */}
      {activeTab === "settlements" && (
        <div className="app-card overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-foreground">
                Tax Settlements Paid to Revenue Authority (ERCA)
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {sortedSettlements.length} voucher{sortedSettlements.length === 1 ? "" : "s"} · Total Settled{" "}
                <span className="font-bold text-emerald-700 tabular-nums">
                  {formatCurrency(summary.totalSettlementsPaid)}
                </span>
              </p>
            </div>
            <Button
              size="sm"
              disabled={!isSelectedPeriodClosed}
              onClick={openSettlementModal}
            >
              {isSelectedPeriodClosed ? "Pay Tax to Govt" : "Opens After Month Ends"}
            </Button>
          </div>

          {sortedSettlements.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title="No Tax Settlements Recorded"
                description={
                  isSelectedPeriodClosed
                    ? "Record payments remitted to ERCA so your net government tax balance stays accurate."
                    : `Government tax payment for ${selectedPeriodRange.labelEn} opens after ${formatDate(selectedPeriodRange.endISO)} when the month has passed.`
                }
                action={
                  <Button
                    size="sm"
                    disabled={!isSelectedPeriodClosed}
                    onClick={openSettlementModal}
                  >
                    {isSelectedPeriodClosed ? "Pay Tax to Govt" : "Opens After Month Ends"}
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <th className="px-3 py-2.5 text-left">Date</th>
                    <th className="px-3 py-2.5 text-left">Tax Type</th>
                    <th className="px-3 py-2.5 text-left">Period</th>
                    <th className="px-3 py-2.5 text-left">Payment Method</th>
                    <th className="px-3 py-2.5 text-left">Reference #</th>
                    <th className="px-3 py-2.5 text-right font-bold text-emerald-800">
                      Amount Paid
                    </th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedSettlements.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(s.date)}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-foreground">
                        <span>{s.tax_type}</span>
                        {s.tax_office && (
                          <span className="block text-[11px] font-normal text-muted-foreground">
                            {s.tax_office}
                            {s.notes ? ` · ${s.notes}` : ""}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">
                        {s.tax_period}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">
                        {s.payment_method}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs font-bold text-foreground whitespace-nowrap">
                        {s.reference_no}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-black text-emerald-700">
                        {formatCurrency(s.amount_paid)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: "settlement",
                              id: s.id,
                              label: `${s.reference_no} (${formatCurrency(s.amount_paid)})`,
                            })
                          }
                          className="rounded border border-rose-300 px-2 py-0.5 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                    <td className="px-3 py-2.5" colSpan={5}>
                      Total Tax Settlements Paid ({sortedSettlements.length} vouchers)
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">
                      {formatCurrency(summary.totalSettlementsPaid)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: Add Manual VAT Sale */}
      {activeModal === "manual-sale" && (
        <div
          className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModal(null);
          }}
        >
          <div className="glass-popup w-full max-w-md my-auto p-5 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <h3 className="text-base font-black text-foreground">
                Add Manual VAT Sale
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setActiveModal(null)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveManualSale} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <EthiopianDateInput
                  label="Sale Date"
                  required
                  value={saleForm.date}
                  onChange={(d) => setSaleForm({ ...saleForm, date: d })}
                />
                <div>
                  <label className="app-label">FS No # (Optional)</label>
                  <input
                    type="text"
                    placeholder={DEFAULT_VAT_FS_NO}
                    value={saleForm.fs_no}
                    onChange={(e) =>
                      setSaleForm({ ...saleForm, fs_no: e.target.value })
                    }
                    className="app-input font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Ref No *</label>
                  <input
                    type="text"
                    required
                    value={saleForm.invoice_no}
                    onChange={(e) =>
                      setSaleForm({ ...saleForm, invoice_no: e.target.value })
                    }
                    className="app-input font-mono text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Customer Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Corporate Buyer PLC"
                    value={saleForm.customer_name}
                    onChange={(e) =>
                      setSaleForm({ ...saleForm, customer_name: e.target.value })
                    }
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Customer TIN (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 0041234567"
                    value={saleForm.customer_tin}
                    onChange={(e) =>
                      setSaleForm({ ...saleForm, customer_tin: e.target.value })
                    }
                    className="app-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Amount Before VAT (Br) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    placeholder="Pre-VAT sales amount"
                    value={saleForm.before_vat_amount}
                    onChange={(e) =>
                      setSaleForm({
                        ...saleForm,
                        before_vat_amount: e.target.value,
                      })
                    }
                    className="app-input font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="app-label">Deposit Account *</label>
                  <PaymentMethodSelect
                    required
                    value={saleForm.deposit_account}
                    depositAmount={salePreview.netCash}
                    onChange={(val) =>
                      setSaleForm({ ...saleForm, deposit_account: val })
                    }
                    cashLabel="Cash (Cash Box)"
                    className="app-input text-xs font-bold"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3">
                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={saleForm.with_vat}
                      onChange={(e) =>
                        setSaleForm({ ...saleForm, with_vat: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-400"
                    />
                    Include 15% VAT
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatCurrency(salePreview.vatAmount)}
                  </span>
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={saleForm.with_wht}
                      onChange={(e) =>
                        setSaleForm({ ...saleForm, with_wht: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-400"
                    />
                    Trigger 3% WHT Receivable
                  </span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    {formatCurrency(salePreview.whtAmount)}
                  </span>
                </label>
              </div>

              <div className="rounded border border-slate-300 bg-slate-900 p-3 text-white space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Gross Invoice Total</span>
                  <span className="font-mono text-base font-black tabular-nums">
                    {formatCurrency(salePreview.grossTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-emerald-300">
                  <span>
                    Net Deposited to {saleForm.deposit_account || "Account"}
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatCurrency(salePreview.netCash)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveModal(null)}
                >
                  Cancel
                </Button>
                <Button type="submit">Save Manual Sale</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Add VAT Purchase (Input VAT) */}
      {activeModal === "vat-purchase" && (
        <div
          className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModal(null);
          }}
        >
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <h3 className="text-base font-black text-foreground">
                Add VAT Purchase (Input VAT)
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setActiveModal(null)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveVatPurchase} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <EthiopianDateInput
                  label="Purchase Date"
                  required
                  value={purchaseForm.date}
                  onChange={(d) => setPurchaseForm({ ...purchaseForm, date: d })}
                />
                <div>
                  <label className="app-label">FS No # (Optional)</label>
                  <input
                    type="text"
                    placeholder={DEFAULT_VAT_FS_NO}
                    value={purchaseForm.fs_no}
                    onChange={(e) =>
                      setPurchaseForm({ ...purchaseForm, fs_no: e.target.value })
                    }
                    className="app-input font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Ref No *</label>
                  <input
                    type="text"
                    required
                    value={purchaseForm.invoice_no}
                    onChange={(e) =>
                      setPurchaseForm({ ...purchaseForm, invoice_no: e.target.value })
                    }
                    className="app-input font-mono text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Supplier Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Dangote Cement PLC"
                    value={purchaseForm.supplier_name}
                    onChange={(e) =>
                      setPurchaseForm({
                        ...purchaseForm,
                        supplier_name: e.target.value,
                      })
                    }
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Supplier TIN (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 0019283746"
                    value={purchaseForm.supplier_tin}
                    onChange={(e) =>
                      setPurchaseForm({
                        ...purchaseForm,
                        supplier_tin: e.target.value,
                      })
                    }
                    className="app-input font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Material / Service *</label>
                <input
                  type="text"
                  required
                  placeholder="Enter cement, pumice, sand, spare parts, or service..."
                  value={purchaseForm.material_or_service}
                  onChange={(e) =>
                    setPurchaseForm({
                      ...purchaseForm,
                      material_or_service: e.target.value,
                    })
                  }
                  className="app-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Amount Before VAT (Br) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    placeholder="Pre-VAT invoice amount"
                    value={purchaseForm.before_vat_amount}
                    onChange={(e) =>
                      setPurchaseForm({
                        ...purchaseForm,
                        before_vat_amount: e.target.value,
                      })
                    }
                    className="app-input font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="app-label">Payment Method *</label>
                  <PaymentMethodSelect
                    required
                    value={purchaseForm.payment_method}
                    paymentAmount={purchasePreview.netSupplierPayable}
                    onChange={(val) =>
                      setPurchaseForm({ ...purchaseForm, payment_method: val })
                    }
                    className="app-input text-xs font-bold"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex items-center justify-between font-bold text-slate-800">
                  <span>Input VAT (15% Auto-Calculated)</span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    {formatCurrency(purchasePreview.inputVat)}
                  </span>
                </div>

                <label className="flex items-center justify-between gap-2 font-bold text-slate-800 cursor-pointer pt-1 border-t border-slate-200">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={purchaseForm.with_wht}
                      onChange={(e) =>
                        setPurchaseForm({
                          ...purchaseForm,
                          with_wht: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-400"
                    />
                    Withholding Tax (WHT 3%)
                  </span>
                  <span className="font-mono tabular-nums text-rose-700">
                    {formatCurrency(purchasePreview.whtAmount)}
                  </span>
                </label>

                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <label className="flex items-center justify-between gap-2 font-bold text-slate-800 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={purchaseForm.is_expense}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setPurchaseForm((prev) => ({
                            ...prev,
                            is_expense: checked,
                            expense_description:
                              checked && !prev.expense_description.trim()
                                ? prev.material_or_service
                                : prev.expense_description,
                          }));
                        }}
                        className="h-4 w-4 rounded border-slate-400"
                      />
                      This purchase is an Expense (Also goes to Expenses)
                    </span>
                    {purchaseForm.is_expense && (
                      <span className="font-mono tabular-nums text-indigo-700">
                        {formatCurrency(purchasePreview.netSupplierPayable)}
                      </span>
                    )}
                  </label>

                  {purchaseForm.is_expense && (
                    <div className="space-y-2.5 rounded border border-slate-300 bg-white p-2.5">
                      <div>
                        <label className="app-label">Expense Category *</label>
                        <select
                          value={purchaseForm.expense_type}
                          onChange={(e) =>
                            setPurchaseForm({
                              ...purchaseForm,
                              expense_type: e.target.value as ExpenseRecord["expense_type"],
                            })
                          }
                          className="app-input text-xs font-bold"
                        >
                          {PURCHASE_EXPENSE_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="app-label">Expense Description *</label>
                        <input
                          type="text"
                          required
                          placeholder={
                            purchaseForm.material_or_service ||
                            "Describe this expense..."
                          }
                          value={purchaseForm.expense_description}
                          onChange={(e) =>
                            setPurchaseForm({
                              ...purchaseForm,
                              expense_description: e.target.value,
                            })
                          }
                          className="app-input text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <label className="flex items-center justify-between gap-2 font-bold text-slate-800 cursor-pointer pt-2 border-t border-slate-200">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={purchaseForm.return_enabled}
                      onChange={(e) =>
                        setPurchaseForm({
                          ...purchaseForm,
                          return_enabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 rounded border-slate-400"
                    />
                    Return Money to Another Bank (Deduct % of VAT)
                  </span>
                  {purchaseForm.return_enabled && (
                    <span className="font-mono tabular-nums text-emerald-700">
                      {formatCurrency(purchasePreview.returnedAmount)}
                    </span>
                  )}
                </label>

                {purchaseForm.return_enabled && (
                  <div className="mt-2 space-y-2.5 rounded border border-slate-300 bg-white p-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="app-label">Return To Bank / Account *</label>
                        <PaymentMethodSelect
                          required
                          value={purchaseForm.return_account}
                          depositAmount={purchasePreview.returnedAmount}
                          onChange={(val) =>
                            setPurchaseForm({ ...purchaseForm, return_account: val })
                          }
                          className="app-input text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="app-label">% of Purchased VAT Deducted *</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          max="100"
                          required
                          placeholder="e.g. 30"
                          value={purchaseForm.vat_deduction_pct}
                          onChange={(e) =>
                            setPurchaseForm({
                              ...purchaseForm,
                              vat_deduction_pct: e.target.value,
                            })
                          }
                          className="app-input font-bold tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200">
                      <span className="font-semibold text-slate-600">
                        Expense ({purchasePreview.vatDeductionPct}% of VAT → Expenses as &quot;% of VAT&quot;)
                      </span>
                      <span className="font-mono font-bold tabular-nums text-rose-700">
                        − {formatCurrency(purchasePreview.vatDeductionAmount)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded border border-slate-300 bg-slate-900 p-3 text-white space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Gross Invoice Total (Incl. 15% VAT)</span>
                  <span className="font-mono text-base font-black tabular-nums">
                    {formatCurrency(purchasePreview.grossTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>
                    Net Paid from {purchaseForm.payment_method || "Account"}
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatCurrency(purchasePreview.netSupplierPayable)}
                  </span>
                </div>
                {purchaseForm.is_expense && (
                  <div className="flex items-center justify-between text-[11px] text-sky-300">
                    <span>
                      Also Logged to Expenses ({purchaseForm.expense_type})
                    </span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatCurrency(purchasePreview.netSupplierPayable)}
                    </span>
                  </div>
                )}
                {purchaseForm.return_enabled && (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-amber-300">
                      <span>
                        Deducted {purchasePreview.vatDeductionPct}% of VAT (Expense: % of VAT)
                      </span>
                      <span className="font-mono font-bold tabular-nums">
                        − {formatCurrency(purchasePreview.vatDeductionAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-emerald-300 pt-1 border-t border-white/15">
                      <span>
                        Returned to {purchaseForm.return_account || "Account"}
                      </span>
                      <span className="font-mono font-bold tabular-nums">
                        +{formatCurrency(purchasePreview.returnedAmount)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveModal(null)}
                >
                  Cancel
                </Button>
                <Button type="submit">Save VAT Purchase</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Record Payroll Tax */}
      {activeModal === "payroll" && (
        <div
          className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModal(null);
          }}
        >
          <div className="glass-popup w-full max-w-md my-auto p-5 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <h3 className="text-base font-black text-foreground">
                Record Payroll Tax
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setActiveModal(null)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSavePayrollTax} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Ethiopian Month *</label>
                  <select
                    value={payrollEcMonth}
                    onChange={(e) =>
                      handlePayrollEcChange(
                        payrollEcYear,
                        parseInt(e.target.value, 10)
                      )
                    }
                    className="app-input text-xs font-bold"
                  >
                    {ETHIOPIAN_MONTHS.map((m) => (
                      <option key={m.index} value={m.index}>
                        {m.index}. {m.nameEn} ({m.nameAm})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="app-label">Ethiopian Year *</label>
                  <select
                    value={payrollEcYear}
                    onChange={(e) =>
                      handlePayrollEcChange(
                        parseInt(e.target.value, 10),
                        payrollEcMonth
                      )
                    }
                    className="app-input text-xs font-bold"
                  >
                    {availableEcYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr} E.C.
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Tax Period Label *</label>
                  <input
                    type="text"
                    required
                    value={payrollForm.period}
                    onChange={(e) =>
                      setPayrollForm({ ...payrollForm, period: e.target.value })
                    }
                    className="app-input font-semibold text-xs"
                  />
                </div>
                <EthiopianDateInput
                  label="Declaration Date"
                  required
                  value={payrollForm.date}
                  onChange={(d) => setPayrollForm({ ...payrollForm, date: d })}
                />
              </div>

              <div>
                <label className="app-label">Department / Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Plant Operators & Admin Staff"
                  value={payrollForm.department_or_group}
                  onChange={(e) =>
                    setPayrollForm({
                      ...payrollForm,
                      department_or_group: e.target.value,
                    })
                  }
                  className="app-input"
                />
              </div>

              <div className="rounded border-2 border-slate-900 bg-amber-50/70 p-3.5">
                <label className="block text-xs font-black uppercase tracking-wide text-slate-900 mb-1.5">
                  How much I will pay (Total Payroll Tax Box) (Br) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  placeholder="Total employee income tax + pension in Br"
                  value={payrollForm.total_payable}
                  onChange={(e) =>
                    setPayrollForm({
                      ...payrollForm,
                      total_payable: e.target.value,
                    })
                  }
                  className="app-input h-10 text-base font-black tabular-nums border-slate-900"
                />
                <p className="mt-1 text-[11px] text-slate-600">
                  Single entry combining monthly employee income tax and employer/employee pension payable to ERCA.
                </p>
              </div>

              <div>
                <label className="app-label">Status</label>
                <select
                  value={payrollForm.status}
                  onChange={(e) =>
                    setPayrollForm({
                      ...payrollForm,
                      status: e.target.value as PayrollTaxRecord["status"],
                    })
                  }
                  className="app-input font-semibold"
                >
                  <option value="Declared & Unpaid">Declared &amp; Unpaid</option>
                  <option value="Paid to Revenue Bureau">Paid to Revenue Bureau</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveModal(null)}
                >
                  Cancel
                </Button>
                <Button type="submit">Save Payroll Tax</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Pay Tax to Govt (Tax Settlement) */}
      {activeModal === "settlement" && (
        <div
          className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveModal(null);
          }}
        >
          <div className="glass-popup w-full max-w-md my-auto p-5 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <h3 className="text-base font-black text-foreground">
                Pay Tax to Govt (ERCA)
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setActiveModal(null)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div
              className={`mt-4 rounded border p-3 space-y-1 ${
                modalSelectedDue > 0
                  ? "border-rose-300 bg-rose-50 text-rose-900"
                  : "border-emerald-300 bg-emerald-50 text-emerald-900"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wide">
                  {getDueBannerLabel(settlementForm.tax_type)}
                </span>
                <span className="font-mono text-base font-black tabular-nums">
                  {formatCurrency(modalSelectedDue)}
                </span>
              </div>
              <p className="text-[11px] opacity-85 tabular-nums">
                {modalPeriodRange.labelEn} · VAT Due {formatCurrency(modalSummary.vatPayableDue)} · WHT Due{" "}
                {formatCurrency(modalSummary.whtPayableDue)} · Payroll Due{" "}
                {formatCurrency(modalSummary.payrollPayableDue)}
              </p>
            </div>

            {!isModalPeriodClosed && (
              <div className="mt-3 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900">
                {modalPeriodRange.endISO
                  ? `${modalPeriodRange.labelEn} has not passed yet (ends ${formatDate(
                      modalPeriodRange.endISO
                    )}). Select a completed past month to pay tax to government.`
                  : "Select a completed Ethiopian month and year to record a government tax payment."}
              </div>
            )}

            <form onSubmit={handleSaveSettlement} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Ethiopian Tax Month *</label>
                  <select
                    value={payEcMonth === "all" ? "all" : String(payEcMonth)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "all") {
                        handleSettlementEcPeriodChange(payEcYear, "all");
                      } else {
                        const yr = payEcYear === "all" ? currentEc.year : payEcYear;
                        handleSettlementEcPeriodChange(yr, parseInt(val, 10));
                      }
                    }}
                    className="app-input text-xs font-bold"
                  >
                    {payEcYear !== "all" &&
                      isTaxPeriodClosed(getEthiopianTaxPeriodRange(payEcYear, "all")) && (
                        <option value="all">Full Year ({payEcYear} E.C.)</option>
                      )}
                    {ETHIOPIAN_MONTHS.map((m) => {
                      const targetYear = payEcYear === "all" ? currentEc.year : payEcYear;
                      const closed = isTaxPeriodClosed(
                        getEthiopianTaxPeriodRange(targetYear, m.index)
                      );
                      return (
                        <option key={m.index} value={m.index} disabled={!closed}>
                          {m.index}. {m.nameEn} ({m.nameAm}){!closed ? " — Not ended" : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="app-label">Ethiopian Tax Year *</label>
                  <select
                    value={payEcYear === "all" ? "all" : String(payEcYear)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "all") {
                        handleSettlementEcPeriodChange("all", "all");
                      } else {
                        const yr = parseInt(val, 10);
                        const fallbackMo =
                          payEcMonth === "all"
                            ? getLatestClosedEthiopianMonth().month
                            : payEcMonth;
                        handleSettlementEcPeriodChange(yr, fallbackMo);
                      }
                    }}
                    className="app-input text-xs font-bold"
                  >
                    {availableEcYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr} E.C.
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <EthiopianDateInput
                  label="Payment Date"
                  required
                  value={settlementForm.date}
                  onChange={(d) =>
                    setSettlementForm({ ...settlementForm, date: d })
                  }
                />
                <div>
                  <label className="app-label">Tax Type *</label>
                  <select
                    value={settlementForm.tax_type}
                    onChange={(e) => handleSettlementTaxTypeChange(e.target.value)}
                    className="app-input font-semibold text-xs"
                  >
                    {SETTLEMENT_TAX_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Tax Period *</label>
                  <input
                    type="text"
                    required
                    value={settlementForm.tax_period}
                    onChange={(e) =>
                      setSettlementForm({
                        ...settlementForm,
                        tax_period: e.target.value,
                      })
                    }
                    className="app-input text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="app-label">Amount Paid (Br) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    value={settlementForm.amount_paid}
                    onChange={(e) =>
                      setSettlementForm({
                        ...settlementForm,
                        amount_paid: e.target.value,
                      })
                    }
                    className="app-input font-black tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Bank / Payment Method *</label>
                  <PaymentMethodSelect
                    required
                    value={settlementForm.payment_method}
                    paymentAmount={Number(settlementForm.amount_paid) || 0}
                    onChange={(method) =>
                      setSettlementForm({
                        ...settlementForm,
                        payment_method: method,
                      })
                    }
                    className="app-input font-semibold text-xs"
                  />
                </div>
                <div>
                  <label className="app-label">Reference / Receipt No *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ERCA-001"
                    value={settlementForm.reference_no}
                    onChange={(e) =>
                      setSettlementForm({
                        ...settlementForm,
                        reference_no: e.target.value,
                      })
                    }
                    className="app-input font-mono text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Tax Office / Remarks</label>
                <input
                  type="text"
                  placeholder="e.g. ERCA Branch Office / Receipt details"
                  value={settlementForm.tax_office}
                  onChange={(e) =>
                    setSettlementForm({
                      ...settlementForm,
                      tax_office: e.target.value,
                    })
                  }
                  className="app-input text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveModal(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={!isModalPeriodClosed}>
                  Record Tax Payment
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Tax Record?"
        description={
          deleteTarget
            ? `Are you sure you want to delete ${deleteTarget.label}? Tax totals will recalculate immediately.`
            : ""
        }
        onConfirm={confirmDelete}
      />

      {/* Convert Single / Bulk Delivery Invoices Modal */}
      <ConvertToTaxSaleModal
        open={convertModalOpen}
        onClose={() => setConvertModalOpen(false)}
      />

      {/* EDIT TAX RECORD MODAL (Comprehensive Full Record Edit) */}
      {editTaxRecord && (
        <div
          className="fixed inset-0 z-[70] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTaxRecord(null);
          }}
        >
          <div className="glass-popup w-full max-w-lg my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 border border-slate-400 bg-white dark:bg-slate-900 text-foreground">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <span className="text-[10px] font-black uppercase text-primary">
                  {editTaxRecord.recordType === "output-vat" && "Edit Output VAT (Sales Tax)"}
                  {editTaxRecord.recordType === "vat-purchase" && "Edit VAT Purchase (Input VAT)"}
                  {editTaxRecord.recordType === "wht-receivable" && "Edit WHT Receivable (3% Credit)"}
                  {editTaxRecord.recordType === "wht-payable" && "Edit WHT Payable (3% Withholding)"}
                </span>
                <h3 className="text-base font-black text-foreground">
                  Edit Tax Transaction
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditTaxRecord(null)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveEditTaxRecord} className="mt-4 space-y-3.5 text-xs">
              {/* Date & References */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <EthiopianDateInput
                  label="Transaction Date"
                  required
                  value={editTaxRecord.date}
                  onChange={(d) => setEditTaxRecord({ ...editTaxRecord, date: d })}
                />
                <div>
                  <label className="app-label">Invoice / Order / Ref # *</label>
                  <input
                    type="text"
                    required
                    value={editTaxRecord.referenceNo}
                    onChange={(e) =>
                      setEditTaxRecord({ ...editTaxRecord, referenceNo: e.target.value })
                    }
                    className="app-input font-mono font-bold"
                  />
                </div>
              </div>

              {/* FS No & Receipt No */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">FS No #</label>
                  <input
                    type="text"
                    placeholder={DEFAULT_VAT_FS_NO}
                    value={editTaxRecord.fsNo}
                    onChange={(e) =>
                      setEditTaxRecord({ ...editTaxRecord, fsNo: e.target.value })
                    }
                    className="app-input font-mono font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="app-label">Receipt No # (WHT / ERCA)</label>
                  <input
                    type="text"
                    placeholder="e.g. REC-00123"
                    value={editTaxRecord.receiptNo}
                    onChange={(e) =>
                      setEditTaxRecord({ ...editTaxRecord, receiptNo: e.target.value })
                    }
                    className="app-input font-mono font-bold uppercase"
                  />
                </div>
              </div>

              {/* Name & TIN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">
                    {editTaxRecord.recordType === "vat-purchase" || editTaxRecord.recordType === "wht-payable"
                      ? "Supplier Name *"
                      : "Customer Name *"}
                  </label>
                  <input
                    type="text"
                    required
                    value={editTaxRecord.entityName}
                    onChange={(e) =>
                      setEditTaxRecord({ ...editTaxRecord, entityName: e.target.value })
                    }
                    className="app-input font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">
                    {editTaxRecord.recordType === "vat-purchase" || editTaxRecord.recordType === "wht-payable"
                      ? "Supplier TIN (Optional)"
                      : "Customer TIN (Optional)"}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 0019283746"
                    value={editTaxRecord.entityTin}
                    onChange={(e) =>
                      setEditTaxRecord({ ...editTaxRecord, entityTin: e.target.value })
                    }
                    className="app-input font-mono"
                  />
                </div>
              </div>

              {/* Material / Service / Description */}
              <div>
                <label className="app-label">Item / Material / Service Description</label>
                <input
                  type="text"
                  placeholder="e.g. Concrete Blocks (HCB), Cement, Spare parts, Transport..."
                  value={editTaxRecord.itemOrService}
                  onChange={(e) =>
                    setEditTaxRecord({ ...editTaxRecord, itemOrService: e.target.value })
                  }
                  className="app-input"
                />
              </div>

              {/* Amount Before VAT & Payment Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Amount Before VAT (ETB) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={editTaxRecord.beforeVat}
                    onChange={(e) => handleBeforeVatChange(e.target.value)}
                    className="app-input font-bold text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="app-label">Payment Method / Account *</label>
                  <PaymentMethodSelect
                    required
                    value={editTaxRecord.paymentMethod}
                    onChange={(val) =>
                      setEditTaxRecord({ ...editTaxRecord, paymentMethod: val })
                    }
                    className="app-input text-xs font-bold"
                  />
                </div>
              </div>

              {/* VAT & Withholding Controls */}
              <div className="space-y-2.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3 text-xs">
                {/* VAT 15% */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editTaxRecord.withVat}
                      onChange={(e) => handleToggleWithVat(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-400"
                    />
                    <span>Includes 15% VAT</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">VAT Amount:</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      disabled={!editTaxRecord.withVat}
                      value={editTaxRecord.vatAmount}
                      onChange={(e) =>
                        setEditTaxRecord({
                          ...editTaxRecord,
                          vatAmount: e.target.value,
                          grossTotal: round2(
                            (Number(editTaxRecord.beforeVat) || 0) +
                              (Number(e.target.value) || 0)
                          ),
                        })
                      }
                      className="w-28 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-xs font-bold text-right tabular-nums disabled:opacity-50"
                    />
                  </div>
                </div>

                {/* WHT 3% */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editTaxRecord.withWht}
                      onChange={(e) => handleToggleWithWht(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-400"
                    />
                    <span>Withholding Tax (WHT 3%)</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">WHT Amount:</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      disabled={!editTaxRecord.withWht}
                      value={editTaxRecord.whtAmount}
                      onChange={(e) =>
                        setEditTaxRecord({
                          ...editTaxRecord,
                          whtAmount: e.target.value,
                        })
                      }
                      className="w-28 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-xs font-bold text-right tabular-nums disabled:opacity-50 text-rose-600 dark:text-rose-400"
                    />
                  </div>
                </div>

                {/* Gross Total */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <span className="font-bold text-foreground">Gross Invoice Total (ETB)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editTaxRecord.grossTotal}
                    onChange={(e) =>
                      setEditTaxRecord({ ...editTaxRecord, grossTotal: e.target.value })
                    }
                    className="w-32 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-xs font-black text-right tabular-nums text-foreground"
                  />
                </div>
              </div>

              {/* VAT Purchase Expense & Return Options */}
              {editTaxRecord.targetKind === "vat-purchase" && (
                <div className="space-y-2.5">
                  <div className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2">
                    <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editTaxRecord.isExpense)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setEditTaxRecord((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  isExpense: checked,
                                  expenseType: prev.expenseType || "Other",
                                  expenseDescription:
                                    checked && !(prev.expenseDescription || "").trim()
                                      ? prev.itemOrService
                                      : prev.expenseDescription,
                                }
                              : null
                          );
                        }}
                        className="h-4 w-4 rounded border-slate-400"
                      />
                      <span>This purchase is an Expense (Sync to Expenses)</span>
                    </label>
                    {editTaxRecord.isExpense && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                        <div>
                          <label className="app-label">Expense Category *</label>
                          <select
                            value={editTaxRecord.expenseType || "Other"}
                            onChange={(e) =>
                              setEditTaxRecord({
                                ...editTaxRecord,
                                expenseType: e.target.value as ExpenseRecord["expense_type"],
                              })
                            }
                            className="app-input text-xs font-bold"
                          >
                            {PURCHASE_EXPENSE_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {type}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="app-label">Expense Description *</label>
                          <input
                            type="text"
                            required
                            placeholder={
                              editTaxRecord.itemOrService || "Describe this expense..."
                            }
                            value={editTaxRecord.expenseDescription || ""}
                            onChange={(e) =>
                              setEditTaxRecord({
                                ...editTaxRecord,
                                expenseDescription: e.target.value,
                              })
                            }
                            className="app-input text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2">
                    <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editTaxRecord.returnEnabled)}
                        onChange={(e) =>
                          setEditTaxRecord({
                            ...editTaxRecord,
                            returnEnabled: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-slate-400"
                      />
                      <span>Return Money to Another Bank (Deduct % of VAT)</span>
                    </label>
                    {editTaxRecord.returnEnabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                        <div>
                          <label className="app-label">Return To Bank / Account *</label>
                          <PaymentMethodSelect
                            required
                            value={editTaxRecord.returnAccount || defaultReturnBankOrCash}
                            onChange={(val) =>
                              setEditTaxRecord({ ...editTaxRecord, returnAccount: val })
                            }
                            className="app-input text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="app-label">% of VAT Deducted *</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max="100"
                            value={editTaxRecord.vatDeductionPct}
                            onChange={(e) =>
                              setEditTaxRecord({
                                ...editTaxRecord,
                                vatDeductionPct: e.target.value,
                              })
                            }
                            className="app-input font-bold tabular-nums"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="app-label">Transaction Notes / Memo (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Official ERCA receipt details or tax invoice notes..."
                  value={editTaxRecord.notes}
                  onChange={(e) =>
                    setEditTaxRecord({ ...editTaxRecord, notes: e.target.value })
                  }
                  className="app-input"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditTaxRecord(null)}
                >
                  Cancel
                </Button>
                <Button type="submit">
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
