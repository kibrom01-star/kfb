import React, { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import type { MaterialPurchase, PaymentMethod } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import { Pagination } from "../common/Pagination";
import { getDefaultBankPaymentMethod } from "../../lib/bankAccounts";
import { MATERIALS, quintalToBags, getCompanyPrintDetails } from "../../lib/constants";
import {
  formatCurrency,
  formatExactCurrency,
  formatNumber,
  formatDateWithDay,
  formatShortDateWithDay,
  formatTime,
  formatGregorianDateWithDay,
  todayISO,
  copyReceiptText,
  normalizeEntityKey,
  normalizeEntityName,
  chooseBetterDisplayCase,
  canonicalizeEntityName,
} from "../../lib/format";
import { AutocompleteInput } from "../common/AutocompleteInput";
import { buildSavedMaterialVendorSuggestions, type SavedMaterialVendorSuggestion } from "../../lib/entitySuggestions";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
} from "../../lib/draftStorage";
import { compareByDate, sortByDateOrder, type DateSortOrder } from "../../lib/dateSort";
import { notifyError } from "../../lib/notify";
import {
  computeMaterialPurchasePriceChanges,
  getMaterialPurchaseLivePriceComparison,
} from "../../lib/priceChange";
import { groupSupplierPayments } from "../../lib/supplierPaymentGrouping";

interface SupplierSummary {
  supplier_name: string;
  purchasesCount: number;
  materials: string[];
  totalQty: number;
  qtyByUnit: Record<string, number>;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  lastDate: string;
}

export function MaterialPurchaseView() {
  const {
    company,
    materialPurchases,
    supplierPayments,
    addMaterialPurchase,
    updateMaterialPurchase,
    updateMaterialSupplier,
    payMaterialPurchase,
    paySupplierBalance,
    deleteMaterialPurchase,
    deleteMaterialPurchasesBulk,
    machines,
    getCementStock,
  } = useData();

  const {
    name: companyName,
    phone: companyPhone,
    address: companyAddress,
    tin: companyTin,
  } = getCompanyPrintDetails(company);

  // Two Separate Pages in the Purchase Page:
  // "page1" = Purchase List & Supplier Balances/Qty
  // "page2" = Supplier List (Balances & Qty) & Credit/Partial Purchases
  const [activePurchasePage, setActivePurchasePage] = useState<"page1" | "page2">("page1");
  const [listPageNumber, setListPageNumber] = useState<number>(1);
  const ITEMS_PER_PAGE = 50;

  const initialPurchaseDraft = useMemo(() => loadDraft<any>("material_purchase"), []);
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialPurchaseDraft?.isOpen));
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(
    () => initialPurchaseDraft?.data?.editingPurchaseId ?? null
  );
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialPurchaseDraft?.isOpen));
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filterMat, setFilterMat] = useState<string>("all");
  const [filterMachine, setFilterMachine] = useState<string>("all");
  const [filterPaymentStatus, setFilterPaymentStatus] = useState<string>("all");
  const [filterSupplier, setFilterSupplier] = useState<string>("all");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  // Pay Single Purchase Balance Modal State
  const [payingPurchase, setPayingPurchase] = useState<MaterialPurchase | null>(null);
  // Pay Supplier Account Balance Modal State
  const [payingSupplier, setPayingSupplier] = useState<SupplierSummary | null>(null);
  // Edit Supplier / Vendor Name Modal State
  const [editSupplierModalOpen, setEditSupplierModalOpen] = useState(false);
  const [editingSupplierOldName, setEditingSupplierOldName] = useState("");
  const [editingSupplierNewName, setEditingSupplierNewName] = useState("");
  // Supplier Ledger & Printable Payment History Receipt Modal State
  const [ledgerSupplierName, setLedgerSupplierName] = useState<string | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<"unpaid" | "all">("unpaid");

  // Manage print isolation so the rest of the web app is completely hidden during supplier statement print
  useEffect(() => {
    if (ledgerSupplierName) {
      setLedgerFilter("unpaid");
      document.body.classList.add("modal-print-active");
    } else {
      document.body.classList.remove("modal-print-active");
    }
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, [ledgerSupplierName]);

  const [payAmountInput, setPayAmountInput] = useState<number | "">("");
  const [payMethodInput, setPayMethodInput] = useState<PaymentMethod | "">("");
  const [payRefInput, setPayRefInput] = useState<string>("");

  const [formData, setFormData] = useState<{
    date: string;
    material_name: string;
    cement_type: "OPC" | "PPC" | "";
    machine_id: string;
    supplier_name: string;
    quantity: number;
    unit: "Quintals" | "Bags" | "m³" | "Truck" | "Liters" | "";
    unit_price: number;
    payment_status: "Paid" | "Partial" | "Credit";
    paid_amount: number;
    payment_method: PaymentMethod | "";
    unloaded_by_labour: boolean;
    reference_no: string;
    notes: string;
  }>(() =>
    initialPurchaseDraft?.data?.formData || {
      date: todayISO(),
      material_name: "",
      cement_type: "OPC",
      machine_id: "",
      supplier_name: "",
      quantity: "" as unknown as number,
      unit: "",
      unit_price: "" as unknown as number,
      payment_status: "Paid",
      paid_amount: "" as unknown as number,
      payment_method: "",
      unloaded_by_labour: true,
      reference_no: "",
      notes: "",
    }
  );

  useEffect(() => {
    const handleHydrated = () => {
      if (!modalOpen) {
        const d = loadDraft<any>("material_purchase");
        if (d?.isOpen && d.data?.formData) {
          setEditingPurchaseId(d.data.editingPurchaseId ?? null);
          setFormData(d.data.formData);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [modalOpen]);

  useEffect(() => {
    if (!modalOpen) return;
    saveDraft(
      "material_purchase",
      { editingPurchaseId, formData },
      {
        isOpen: true,
        summary: formData.supplier_name?.trim() || formData.material_name || "Draft",
      }
    );
  }, [modalOpen, editingPurchaseId, formData]);

  const closePurchaseModal = () => {
    setModalOpen(false);
    setEditingPurchaseId(null);
    setDraftRecovered(false);
    clearDraft("material_purchase");
  };

  const getMachineLabel = (machineId?: string) => {
    if (!machineId) return machines[0]?.code || "M1";
    const found = machines.find((m) => m.id === machineId);
    if (found) return found.code;
    if (machineId === "m-1") return "M1";
    if (machineId === "m-2") return "M2";
    if (machineId === "m-3") return "M3";
    return machines[0]?.code || "M1";
  };

  const liveTotal = useMemo(() => {
    return (Number(formData.quantity) || 0) * (Number(formData.unit_price) || 0);
  }, [formData.quantity, formData.unit_price]);

  const livePaidAmount = useMemo(() => {
    if (formData.payment_status === "Paid") return liveTotal;
    if (formData.payment_status === "Credit") return 0;
    return Math.min(liveTotal, Math.max(0, Number(formData.paid_amount) || 0));
  }, [formData.payment_status, formData.paid_amount, liveTotal]);

  const liveRemainingCredit = useMemo(() => {
    return Math.max(0, liveTotal - livePaidAmount);
  }, [liveTotal, livePaidAmount]);

  const getPurchasePaymentInfo = (mp: MaterialPurchase) => {
    const status: "Paid" | "Partial" | "Credit" = mp.payment_status || "Paid";
    const paid =
      mp.paid_amount !== undefined
        ? Number(mp.paid_amount)
        : status === "Credit"
        ? 0
        : mp.total_price;
    const balance = Math.max(0, mp.total_price - paid);
    return { status, paid, balance };
  };

  // Aggregate List of Suppliers with their Balance and Qty (case-insensitive & space-normalized)
  const supplierList = useMemo<SupplierSummary[]>(() => {
    const map = new Map<string, SupplierSummary>();
    materialPurchases.forEach((mp) => {
      const rawName = normalizeEntityName(mp.supplier_name) || "Unknown Supplier";
      const key = rawName.toLowerCase();
      const payInfo = getPurchasePaymentInfo(mp);
      const qty = Number(mp.quantity) || 0;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          supplier_name: rawName,
          purchasesCount: 1,
          materials: [mp.material_name],
          totalQty: qty,
          qtyByUnit: { [mp.unit]: qty },
          totalAmount: mp.total_price,
          paidAmount: payInfo.paid,
          balance: payInfo.balance,
          lastDate: mp.date,
        });
      } else {
        existing.supplier_name = chooseBetterDisplayCase(existing.supplier_name, rawName);
        existing.purchasesCount += 1;
        if (!existing.materials.includes(mp.material_name)) {
          existing.materials.push(mp.material_name);
        }
        existing.totalQty += qty;
        existing.qtyByUnit[mp.unit] = (existing.qtyByUnit[mp.unit] || 0) + qty;
        existing.totalAmount += mp.total_price;
        existing.paidAmount += payInfo.paid;
        existing.balance += payInfo.balance;
        if (mp.date > existing.lastDate) {
          existing.lastDate = mp.date;
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => b.balance - a.balance || b.totalAmount - a.totalAmount);
  }, [materialPurchases]);

  const vendorSuggestions = useMemo(
    () => buildSavedMaterialVendorSuggestions(materialPurchases),
    [materialPurchases]
  );

  const priceChangeMap = useMemo(
    () => computeMaterialPurchasePriceChanges(materialPurchases),
    [materialPurchases]
  );

  const livePriceComparison = useMemo(
    () =>
      getMaterialPurchaseLivePriceComparison(
        {
          editingId: editingPurchaseId,
          supplier_name: formData.supplier_name,
          material_name: formData.material_name,
          unit: formData.unit,
          unit_price: formData.unit_price,
          date: formData.date,
        },
        materialPurchases
      ),
    [
      editingPurchaseId,
      formData.supplier_name,
      formData.material_name,
      formData.unit,
      formData.unit_price,
      formData.date,
      materialPurchases,
    ]
  );

  const formatSupplierQty = (sup: SupplierSummary) => {
    const entries = Object.entries(sup.qtyByUnit);
    if (entries.length === 0) return "0";
    return entries.map(([unit, q]) => `${formatNumber(q)} ${unit}`).join(" • ");
  };

  const activeLedgerSupplier = useMemo(() => {
    if (!ledgerSupplierName) return null;
    const cleanKey = normalizeEntityKey(ledgerSupplierName);
    const summary = supplierList.find((s) => normalizeEntityKey(s.supplier_name) === cleanKey);
    const purchases = sortByDateOrder(
      materialPurchases.filter((p) => normalizeEntityKey(p.supplier_name) === cleanKey),
      (p) => p.date,
      "desc",
      (p) => p.created_at
    );
    const unpaidPurchases = purchases.filter((p) => getPurchasePaymentInfo(p).balance > 0);
    const recordedPayments = sortByDateOrder(
      supplierPayments.filter((sp) => normalizeEntityKey(sp.supplier_name) === cleanKey),
      (sp) => sp.date,
      "desc",
      (sp) => sp.created_at
    );
    const groupedPayments = sortByDateOrder(
      groupSupplierPayments(recordedPayments, purchases, []),
      (g) => g.date,
      "desc",
      (g) => g.createdAt
    );
    return {
      summary,
      purchases,
      unpaidPurchases,
      recordedPayments,
      groupedPayments,
    };
  }, [ledgerSupplierName, supplierList, materialPurchases, supplierPayments, getPurchasePaymentInfo]);

  const buildSupplierReceiptMessage = (sup: SupplierSummary) => {
    return [
      `${companyName.toUpperCase()} — Supplier Statement & Receipt`,
      `Tel: ${companyPhone} · ${companyAddress}`,
      companyTin ? `TIN: ${companyTin}` : null,
      `Supplier: ${sup.supplier_name}`,
      `Materials: ${sup.materials.join(", ")}`,
      `Total Qty Supplied: ${formatSupplierQty(sup)}`,
      `Total Purchase Value: ${formatExactCurrency(sup.totalAmount)}`,
      `Total Amount Paid: ${formatExactCurrency(sup.paidAmount)}`,
      `Remaining Balance Due: ${formatExactCurrency(sup.balance)}`,
      `Date: ${formatDateWithDay(todayISO())}`,
      `Tel: ${companyPhone}`,
    ]
      .filter(Boolean)
      .join("\n");
  };

  const handleMaterialChange = (name: string) => {
    setFormData((prev) => ({
      ...prev,
      material_name: name,
      unloaded_by_labour: name === "Cement" ? true : prev.unloaded_by_labour,
    }));
  };

  const handleOpenAdd = () => {
    setEditingPurchaseId(null);
    setDraftRecovered(false);
    setFormData({
      date: todayISO(),
      material_name: "",
      cement_type: "OPC",
      machine_id: "",
      supplier_name: "",
      quantity: "" as unknown as number,
      unit: "",
      unit_price: "" as unknown as number,
      payment_status: "Paid",
      paid_amount: "" as unknown as number,
      payment_method: "",
      unloaded_by_labour: true,
      reference_no: "",
      notes: "",
    });
    setModalOpen(true);
  };

  useShortcutNew(handleOpenAdd);

  const handleOpenEdit = (mp: MaterialPurchase) => {
    const payInfo = getPurchasePaymentInfo(mp);
    setEditingPurchaseId(mp.id);
    setDraftRecovered(false);
    setFormData({
      date: mp.date,
      material_name: mp.material_name,
      cement_type: (mp.cement_type as "OPC" | "PPC") || "OPC",
      machine_id: mp.machine_id && mp.machine_id !== "other" ? mp.machine_id : (machines[0]?.id || "m-1"),
      supplier_name: mp.supplier_name || "",
      quantity: mp.quantity,
      unit: mp.unit,
      unit_price: mp.unit_price,
      payment_status: payInfo.status,
      paid_amount: payInfo.status === "Partial" ? payInfo.paid : ("" as unknown as number),
      payment_method: mp.payment_method || getDefaultBankPaymentMethod(company),
      unloaded_by_labour: mp.unloaded_by_labour !== false,
      reference_no: mp.reference_no || "",
      notes: mp.notes || "",
    });
    setModalOpen(true);
  };

  const handleOpenEditSupplier = (supplierName: string) => {
    setEditingSupplierOldName(supplierName);
    setEditingSupplierNewName(supplierName);
    setEditSupplierModalOpen(true);
  };

  const handleSaveSupplierEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNew = normalizeEntityName(editingSupplierNewName);
    if (!cleanNew) return;
    const oldKey = normalizeEntityKey(editingSupplierOldName);
    const ok = updateMaterialSupplier(editingSupplierOldName, { supplier_name: cleanNew });
    if (ok) {
      if (filterSupplier !== "all" && normalizeEntityKey(filterSupplier) === oldKey) {
        setFilterSupplier(cleanNew);
      }
      if (ledgerSupplierName && normalizeEntityKey(ledgerSupplierName) === oldKey) {
        setLedgerSupplierName(cleanNew);
      }
      setEditSupplierModalOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.material_name) {
      notifyError("Please select a Material Type.");
      return;
    }
    if (!formData.machine_id) {
      notifyError("Please select a Target Machine Stock.");
      return;
    }
    if (!formData.unit) {
      notifyError("Please select a Unit.");
      return;
    }
    if (formData.payment_status !== "Credit" && !formData.payment_method) {
      notifyError("Please select a Payment Method.");
      return;
    }
    const canonicalSupplier = canonicalizeEntityName(
      formData.supplier_name,
      supplierList.map((s) => s.supplier_name)
    );
    if (!canonicalSupplier || Number(formData.quantity) <= 0 || Number(formData.unit_price) <= 0) return;

    const payload = {
      date: formData.date,
      material_name: formData.material_name,
      cement_type: formData.material_name === "Cement" ? (formData.cement_type || "OPC") : undefined,
      machine_id: formData.machine_id,
      supplier_name: canonicalSupplier,
      quantity: Number(formData.quantity),
      unit: formData.unit,
      unit_price: Number(formData.unit_price),
      total_price: liveTotal,
      payment_status: formData.payment_status,
      paid_amount: livePaidAmount,
      payment_method: (formData.payment_method || getDefaultBankPaymentMethod(company)) as PaymentMethod,
      unloaded_by_labour: formData.material_name === "Cement" ? formData.unloaded_by_labour : false,
      reference_no: formData.reference_no,
      notes: formData.notes,
    };

    const ok = editingPurchaseId
      ? updateMaterialPurchase(editingPurchaseId, payload)
      : addMaterialPurchase(payload);
    if (ok) {
      closePurchaseModal();
    }
  };

  const handleOpenPayModal = (mp: MaterialPurchase) => {
    setPayingSupplier(null);
    setPayingPurchase(mp);
    setPayAmountInput("");
    setPayMethodInput("");
    setPayRefInput("");
  };

  const handleOpenPaySupplierModal = (sup: SupplierSummary) => {
    setPayingPurchase(null);
    setPayingSupplier(sup);
    setPayAmountInput("");
    setPayMethodInput("");
    setPayRefInput("");
  };

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payAmountInput || Number(payAmountInput) <= 0) return;
    if (!payMethodInput) {
      notifyError("Please select a Payment Method.");
      return;
    }
    if (payingPurchase) {
      const ok = payMaterialPurchase(
        payingPurchase.id,
        Number(payAmountInput),
        payMethodInput,
        payRefInput.trim() || undefined
      );
      if (ok) {
        setPayingPurchase(null);
      }
    } else if (payingSupplier) {
      const ok = paySupplierBalance(
        payingSupplier.supplier_name,
        Number(payAmountInput),
        payMethodInput,
        payRefInput.trim() || undefined
      );
      if (ok) {
        setPayingSupplier(null);
      }
    }
  };

  const filtered = useMemo(() => {
    return materialPurchases
      .filter((mp) => {
        const payInfo = getPurchasePaymentInfo(mp);

        // Page 2 filters to Credit & Partial purchases (unless user filtered a specific supplier)
        if (activePurchasePage === "page2" && filterSupplier === "all") {
          if (payInfo.status === "Paid" && payInfo.balance <= 0) return false;
        }

        if (filterSupplier !== "all" && normalizeEntityKey(mp.supplier_name) !== normalizeEntityKey(filterSupplier)) {
          return false;
        }

        if (filterPaymentStatus !== "all" && payInfo.status !== filterPaymentStatus) {
          return false;
        }

        if (filterMat !== "all" && mp.material_name !== filterMat) return false;
        if (filterMachine !== "all") {
          const validMachineIds = machines.map((m) => m.id);
          const mpLoc = mp.machine_id && validMachineIds.includes(mp.machine_id) ? mp.machine_id : (machines[0]?.id || "m-1");
          if (mpLoc !== filterMachine) return false;
        }
        if (search.trim()) {
          const q = search.toLowerCase();
          const mMat = mp.material_name.toLowerCase().includes(q);
          const mSup = mp.supplier_name.toLowerCase().includes(q);
          const mDate = mp.date.includes(q);
          if (!mMat && !mSup && !mDate) return false;
        }
        return true;
      })
      .sort((a, b) => compareByDate(a.date, b.date, dateSortOrder, a.created_at, b.created_at));
  }, [materialPurchases, activePurchasePage, filterSupplier, filterPaymentStatus, filterMat, filterMachine, search, machines, dateSortOrder]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const currentPage = Math.min(listPageNumber, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filtered.slice(start, start + ITEMS_PER_PAGE);
  }, [filtered, currentPage]);

  useEffect(() => {
    const validIds = new Set(materialPurchases.map((mp) => mp.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [materialPurchases]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleIds = useMemo(() => paginatedItems.map((mp) => mp.id), [paginatedItems]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        const visibleSet = new Set(visibleIds);
        return prev.filter((id) => !visibleSet.has(id));
      }
      const next = new Set(prev);
      visibleIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  };

  const totalExpenditure = filtered.reduce((acc, mp) => acc + mp.total_price, 0);
  const totalPaidAmount = filtered.reduce((acc, mp) => acc + getPurchasePaymentInfo(mp).paid, 0);
  const totalCreditBalance = filtered.reduce((acc, mp) => acc + getPurchasePaymentInfo(mp).balance, 0);

  const creditAndPartialCount = useMemo(() => {
    return materialPurchases.filter((mp) => {
      const info = getPurchasePaymentInfo(mp);
      return info.status !== "Paid" || info.balance > 0;
    }).length;
  }, [materialPurchases]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Raw Material Purchases"
        subtitle="Record cement, pumice, aggregate, water, and chemical purchases with Supplier Balances, Quantities, Receipts, and Machine Stock"
        actions={
          <Button onClick={handleOpenAdd}>
            + New Purchase
          </Button>
        }
      />

      {/* Summary Cards: Total Cost, Paid, Credit Balance, Machine Cement Stock (M1, M2, M3 if added - no Other) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <div className="app-card p-2.5 sm:p-3.5">
          <p className="text-[9px] sm:text-[10px] uppercase font-bold text-muted-foreground">Total Purchases</p>
          <p className="text-xs sm:text-base font-black text-foreground tabular-nums mt-0.5">
            {formatCurrency(totalExpenditure)}
          </p>
        </div>
        <div className="app-card p-2.5 sm:p-3.5">
          <p className="text-[9px] sm:text-[10px] uppercase font-bold text-muted-foreground">Total Paid</p>
          <p className="text-xs sm:text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
            {formatCurrency(totalPaidAmount)}
          </p>
        </div>
        <div className="app-card p-2.5 sm:p-3.5">
          <p className="text-[9px] sm:text-[10px] uppercase font-bold text-muted-foreground">Supplier Balance Due</p>
          <p className="text-xs sm:text-base font-black text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
            {formatCurrency(totalCreditBalance)}
          </p>
        </div>
        <div className="app-card p-2.5 sm:p-3.5">
          <p className="text-[9px] sm:text-[10px] uppercase font-bold text-muted-foreground">
            Cement Stock ({machines.map((m) => m.code).join(" / ")})
          </p>
          <p className="text-xs sm:text-sm font-black text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
            {machines.map((m) => `${m.code}: ${getCementStock(m.id)}`).join(" • ")}
          </p>
        </div>
      </div>

      {/* Two Separate Pages Switcher in Purchase Page */}
      <div className="app-card p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setActivePurchasePage("page1");
              setListPageNumber(1);
            }}
            className={`inline-flex items-center justify-center px-4 py-2 rounded text-xs font-black cursor-pointer ${
              activePurchasePage === "page1"
                ? "bg-white text-primary border border-slate-300"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>Page 1: Purchase List ({materialPurchases.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActivePurchasePage("page2");
              setListPageNumber(1);
            }}
            className={`inline-flex items-center justify-center px-4 py-2 rounded text-xs font-black cursor-pointer ${
              activePurchasePage === "page2"
                ? "bg-white text-rose-600 border border-slate-300"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>Page 2: Suppliers Balance &amp; Credit ({supplierList.length})</span>
          </button>
        </div>

        {/* Direct Page 1 / Page 2 Pagination Switcher for the List */}
        <div className="flex items-center justify-end gap-1.5 px-1">
          <span className="text-[11px] font-bold text-muted-foreground mr-1">List Page:</span>
          <button
            type="button"
            onClick={() => setListPageNumber(1)}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
              currentPage === 1
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "bg-black/5 dark:bg-white/5 text-muted-foreground hover:text-foreground"
            }`}
          >
            Page 1
          </button>
          <button
            type="button"
            onClick={() => setListPageNumber(2)}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
              currentPage === 2
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "bg-black/5 dark:bg-white/5 text-muted-foreground hover:text-foreground"
            }`}
          >
            Page 2
          </button>
        </div>
      </div>

      {/* Suppliers List with Their Balance, Quantity (Qty), and Printable Ledger / Receipt */}
      <div className="app-card overflow-hidden">
        <div className="p-3.5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/50">
          <div>
            <h3 className="text-xs sm:text-sm font-black text-foreground">
              Supplier List — Total Quantity &amp; Balance Summary
            </h3>
          </div>
          {filterSupplier !== "all" && (
            <button
              type="button"
              onClick={() => setFilterSupplier("all")}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-primary/30 bg-primary/10 text-primary text-xs font-bold cursor-pointer"
            >
              <span>Filtered: {filterSupplier} (Clear)</span>
            </button>
          )}
        </div>

        {supplierList.length === 0 ? (
          <div className="p-5 text-center text-xs text-muted-foreground">
            No suppliers recorded yet. Add a purchase to see suppliers with their total quantity and balance.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-border bg-slate-50/30 dark:bg-white/[0.02] text-[10px] sm:text-xs uppercase text-muted-foreground font-semibold">
                  <th className="px-3 py-2.5 text-left">Supplier Name</th>
                  <th className="px-3 py-2.5 text-left">Materials</th>
                  <th className="px-3 py-2.5 text-right">Total Qty Supplied</th>
                  <th className="px-3 py-2.5 text-right">Total Purchase</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Balance Due</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {supplierList.map((sup) => {
                  const isSelected = filterSupplier.toLowerCase() === sup.supplier_name.toLowerCase();
                  return (
                    <tr
                      key={sup.supplier_name}
                      className={`transition ${
                        isSelected
                          ? "bg-primary/10"
                          : "hover:bg-white/40 dark:hover:bg-white/5"
                      }`}
                    >
                      <td className="px-3 py-2.5 font-black text-foreground whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setFilterSupplier(isSelected ? "all" : sup.supplier_name)
                          }
                          className="text-left hover:text-primary transition cursor-pointer flex items-center gap-1.5"
                        >
                          <span>{sup.supplier_name}</span>
                          <span className="rounded-full bg-black/5 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                            {sup.purchasesCount}
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground whitespace-nowrap">
                        {sup.materials.join(", ")}
                      </td>
                      <td className="px-3 py-2.5 text-right font-black text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap">
                        {formatSupplierQty(sup)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-foreground tabular-nums whitespace-nowrap">
                        {formatCurrency(sup.totalAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                        {formatCurrency(sup.paidAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {sup.balance > 0 ? (
                          <span className="inline-flex items-center rounded bg-rose-100 text-rose-700 px-2.5 py-0.5 text-xs font-black">
                            {formatCurrency(sup.balance)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded bg-emerald-100 text-emerald-700 px-2.5 py-0.5 text-[11px] font-bold">
                            0 Br (Paid)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEditSupplier(sup.supplier_name)}
                            className="inline-flex items-center px-2.5 py-1 rounded border border-border bg-white hover:bg-slate-100 text-foreground text-[11px] font-bold cursor-pointer"
                            title="Edit Supplier / Vendor Name across Purchases"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerSupplierName(sup.supplier_name)}
                            className="inline-flex items-center px-2.5 py-1 rounded border border-border bg-white hover:bg-slate-100 text-foreground text-[11px] font-bold cursor-pointer"
                            title="View Supplier Ledger & Print/Share Receipt"
                          >
                            Ledger / Receipt
                          </button>
                          {sup.balance > 0 && (
                            <button
                              type="button"
                              onClick={() => handleOpenPaySupplierModal(sup)}
                              className="inline-flex items-center px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Pay Balance
                            </button>
                          )}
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

      {/* Filter and Search Bar */}
      <div className="app-card p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="w-full sm:w-72">
          <input
            type="text"
            placeholder="Search material, supplier, reference..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setListPageNumber(1);
            }}
            className="app-input h-9 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="text-xs font-semibold text-muted-foreground shrink-0">Machine:</span>
            <select
              value={filterMachine}
              onChange={(e) => {
                setFilterMachine(e.target.value);
                setListPageNumber(1);
              }}
              className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-32"
            >
              <option value="all">All Machines</option>
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} Stock
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="text-xs font-semibold text-muted-foreground shrink-0">Payment:</span>
            <select
              value={filterPaymentStatus}
              onChange={(e) => {
                setFilterPaymentStatus(e.target.value);
                setListPageNumber(1);
              }}
              className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-36"
            >
              <option value="all">All Statuses</option>
              <option value="Paid">Paid in Full</option>
              <option value="Partial">Partial</option>
              <option value="Credit">Credit</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="text-xs font-semibold text-muted-foreground shrink-0">Material:</span>
            <select
              value={filterMat}
              onChange={(e) => {
                setFilterMat(e.target.value);
                setListPageNumber(1);
              }}
              className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-36"
            >
              <option value="all">All Materials</option>
              {MATERIALS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="text-xs font-semibold text-muted-foreground shrink-0">Date:</span>
            <select
              value={dateSortOrder}
              onChange={(e) => {
                setDateSortOrder(e.target.value as DateSortOrder);
                setListPageNumber(1);
              }}
              className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-36"
            >
              <option value="desc">Newest First</option>
              <option value="asc">Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="sticky top-2 z-20 rounded border border-slate-900 bg-slate-900 px-3.5 py-2.5 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black">
              {selectedIds.length} purchase {selectedIds.length === 1 ? "record" : "records"} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded border border-white/30 px-2 py-0.5 text-[11px] font-bold hover:bg-white/10 cursor-pointer"
            >
              Clear
            </button>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setBulkDeleteOpen(true)}
            className="bg-rose-600 text-white hover:bg-rose-700"
          >
            Bulk Delete Selected ({selectedIds.length})
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title={
            activePurchasePage === "page2"
              ? "No Credit or Partial Purchases"
              : "No Material Purchases Found"
          }
          description={
            activePurchasePage === "page2"
              ? `All recorded material purchases are Paid in Full (${creditAndPartialCount} unpaid records).`
              : `Record deliveries of cement, pumice, and sand to restock ${machines.map((m) => m.code).join(", ")} inventory and track supplier balances.`
          }
          action={
            <Button onClick={handleOpenAdd}>
              + Record Purchase
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="app-card hidden overflow-hidden lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-slate-50/50 dark:bg-white/5 text-[11px] uppercase text-muted-foreground font-semibold">
                    <th className="w-8 px-1.5 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label="Select all material purchases on page"
                        className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                      />
                    </th>
                    <th className="w-px whitespace-nowrap px-2 py-2.5 text-left">Date</th>
                    <th className="w-px whitespace-nowrap px-1.5 py-2.5 text-left">Mach</th>
                    <th className="px-2 py-2.5 text-left">Material</th>
                    <th className="px-2 py-2.5 text-left">Supplier</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Qty</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Unit Price</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap font-bold text-foreground">Total Cost</th>
                    <th className="px-2 py-2.5 text-center whitespace-nowrap">Status / Method</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Paid / Due</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {paginatedItems.map((mp) => {
                    const locLabel = getMachineLabel(mp.machine_id);
                    const payInfo = getPurchasePaymentInfo(mp);
                    const isSelected = selectedSet.has(mp.id);
                    return (
                      <tr key={mp.id} className={`transition ${isSelected ? "bg-amber-50/70" : "hover:bg-white/40 dark:hover:bg-white/5"}`}>
                        <td className="px-1.5 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectOne(mp.id)}
                            aria-label={`Select purchase ${mp.material_name} ${mp.supplier_name}`}
                            className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                          />
                        </td>
                        <td
                          className="w-px whitespace-nowrap px-2 py-2.5 text-muted-foreground"
                          title={formatDateWithDay(mp.date)}
                        >
                          <div className="font-medium text-foreground">
                            {formatShortDateWithDay(mp.date)}
                          </div>
                          {formatTime(mp.created_at) && (
                            <span className="block text-[10px] font-mono text-muted-foreground/80">
                              {formatTime(mp.created_at)}
                            </span>
                          )}
                        </td>
                        <td className="w-px whitespace-nowrap px-1.5 py-2.5">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              locLabel === "M1"
                                ? "bg-blue-100 text-blue-700"
                                : locLabel === "M2"
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {locLabel}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 font-bold text-foreground max-w-[130px] whitespace-normal break-words leading-snug">
                          <span className="inline-flex flex-wrap items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-primary/70 shrink-0" />
                            <span>{mp.material_name}</span>
                            {mp.material_name === "Cement" && mp.cement_type && (
                              <span className="text-[10px] font-bold px-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200">
                                {mp.cement_type}
                              </span>
                            )}
                          </span>
                          {mp.material_name === "Cement" && mp.unit === "Quintals" && (
                            <span className="block text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                              +{quintalToBags(mp.quantity)} bags ({locLabel})
                            </span>
                          )}
                          {mp.material_name === "Cement" && mp.unloaded_by_labour !== false && (
                            <span className="inline-block mt-0.5 px-1 py-0.2 rounded text-[9px] font-bold bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                              Labour Unloaded
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 font-medium text-foreground max-w-[125px] whitespace-normal break-words leading-snug">
                          <button
                            type="button"
                            onClick={() => setLedgerSupplierName(mp.supplier_name)}
                            className="hover:text-primary hover:underline cursor-pointer text-left"
                          >
                            {mp.supplier_name}
                          </button>
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums font-bold">
                          {formatNumber(mp.quantity)} {mp.unit}
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums text-muted-foreground">
                          <div>{formatCurrency(mp.unit_price)}</div>
                          {priceChangeMap[mp.id] && (
                            <span
                              title={`Previous price from ${mp.supplier_name} (${formatDateWithDay(
                                priceChangeMap[mp.id].previousDate
                              )}): ${formatCurrency(priceChangeMap[mp.id].previousRawPrice)} / ${
                                priceChangeMap[mp.id].previousRawUnit
                              }`}
                              className={`inline-flex items-center gap-0.5 mt-0.5 rounded px-1 py-0.2 text-[10px] font-bold tabular-nums border ${
                                priceChangeMap[mp.id].direction === "up"
                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
                              }`}
                            >
                              {priceChangeMap[mp.id].direction === "up" ? "↑" : "↓"}{" "}
                              {priceChangeMap[mp.id].direction === "up" ? "+" : "-"}
                              {formatCurrency(priceChangeMap[mp.id].absDelta)} (
                              {priceChangeMap[mp.id].pctChange > 0 ? "+" : ""}
                              {priceChangeMap[mp.id].pctChange}%)
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums font-black text-foreground">
                          {formatCurrency(mp.total_price)}
                        </td>
                        <td className="px-2 py-2.5 text-center max-w-[125px] whitespace-normal break-words leading-snug">
                          <span
                            className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold ${
                              payInfo.status === "Paid"
                                ? "bg-emerald-100 text-emerald-700"
                                : payInfo.status === "Partial"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-rose-100 text-rose-700"
                            }`}
                          >
                            {payInfo.status === "Paid" ? "Paid" : payInfo.status}
                          </span>
                          <span className="block text-[10px] text-muted-foreground mt-0.5">
                            {mp.payment_method}
                            {mp.reference_no ? ` • ${mp.reference_no}` : ""}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">
                          <div className="font-bold text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(payInfo.paid)}
                          </div>
                          {payInfo.balance > 0 && (
                            <div className="font-bold text-rose-600 dark:text-rose-400">
                              Due: {formatCurrency(payInfo.balance)}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(mp)}
                              title="Edit Material Purchase"
                              className="px-1.5 py-0.5 rounded border border-slate-300 text-foreground hover:bg-slate-100 text-[10px] font-bold cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setLedgerSupplierName(mp.supplier_name)}
                              title="Supplier Ledger & Receipt"
                              className="px-1.5 py-0.5 rounded border border-slate-300 text-foreground hover:bg-slate-100 text-[10px] font-bold cursor-pointer"
                            >
                              Ledger
                            </button>
                            {payInfo.balance > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenPayModal(mp)}
                                className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Pay
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDeleteId(mp.id)}
                              className="px-1.5 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-primary/20 bg-primary/5 font-bold">
                    <td className="px-2 py-2.5" colSpan={7}>
                      Total Purchases ({filtered.length} entries)
                    </td>
                    <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums text-foreground text-sm">
                      {formatCurrency(totalExpenditure)}
                    </td>
                    <td className="px-2 py-2.5"></td>
                    <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums text-xs">
                      <span className="text-emerald-600 dark:text-emerald-400 block">
                        Paid: {formatCurrency(totalPaidAmount)}
                      </span>
                      {totalCreditBalance > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 block">
                          Credit: {formatCurrency(totalCreditBalance)}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2.5"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 lg:hidden">
            {paginatedItems.map((mp) => {
              const locLabel = getMachineLabel(mp.machine_id);
              const payInfo = getPurchasePaymentInfo(mp);
              return (
                <div key={mp.id} className={`app-card p-4 space-y-2.5 ${selectedSet.has(mp.id) ? "ring-2 ring-slate-900 bg-amber-50/40" : ""}`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedSet.has(mp.id)}
                        onChange={() => toggleSelectOne(mp.id)}
                        aria-label={`Select purchase ${mp.material_name} ${mp.supplier_name}`}
                        className="mt-1 h-4 w-4 rounded border-slate-300 cursor-pointer shrink-0"
                      />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-foreground text-base">
                            {mp.material_name}
                            {mp.material_name === "Cement" && mp.cement_type && (
                              <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200">
                                {mp.cement_type}
                              </span>
                            )}
                          </h3>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            locLabel === "M1"
                              ? "bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300"
                              : locLabel === "M2"
                              ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300"
                              : "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300"
                          }`}
                        >
                          {locLabel} Stock
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            payInfo.status === "Paid"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                              : payInfo.status === "Partial"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                              : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                          }`}
                        >
                          {payInfo.status === "Paid" ? "Paid in Full" : payInfo.status}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {mp.supplier_name} • {formatDateWithDay(mp.date)}
                        {formatTime(mp.created_at) ? ` · ${formatTime(mp.created_at)}` : ""}
                      </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(mp)}
                        className="px-2 py-0.5 rounded border border-slate-300 text-foreground text-[10px] font-bold cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setLedgerSupplierName(mp.supplier_name)}
                        className="px-2 py-0.5 rounded border border-slate-300 text-foreground text-[10px] font-bold cursor-pointer"
                      >
                        Ledger
                      </button>
                      {payInfo.balance > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenPayModal(mp)}
                          className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Pay
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteId(mp.id)}
                        className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 text-[10px] font-bold cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-white/20 dark:border-white/10">
                    <div className="app-card p-2">
                      <p className="text-[9px] uppercase font-bold text-muted-foreground">Volume</p>
                      <p className="text-xs font-bold text-foreground tabular-nums">{mp.quantity} {mp.unit}</p>
                      <p className="text-[10px] text-muted-foreground tabular-nums">
                        @{formatCurrency(mp.unit_price)}
                      </p>
                      {priceChangeMap[mp.id] && (
                        <span
                          className={`inline-block mt-0.5 rounded px-1 py-0.5 text-[9px] font-bold tabular-nums border ${
                            priceChangeMap[mp.id].direction === "up"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }`}
                        >
                          {priceChangeMap[mp.id].direction === "up" ? "↑" : "↓"}{" "}
                          {priceChangeMap[mp.id].pctChange > 0 ? "+" : ""}
                          {priceChangeMap[mp.id].pctChange}%
                        </span>
                      )}
                    </div>
                    <div className="app-card p-2">
                      <p className="text-[9px] uppercase font-bold text-muted-foreground">Total Cost</p>
                      <p className="text-xs font-black text-foreground tabular-nums">{formatCurrency(mp.total_price)}</p>
                    </div>
                    <div className="app-card p-2">
                      <p className="text-[9px] uppercase font-bold text-muted-foreground">
                        {payInfo.balance > 0 ? "Balance Due" : "Paid"}
                      </p>
                      <p
                        className={`text-xs font-black tabular-nums ${
                          payInfo.balance > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {formatCurrency(payInfo.balance > 0 ? payInfo.balance : payInfo.paid)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={ITEMS_PER_PAGE}
            onPageChange={setListPageNumber}
          />
        </>
      )}

      {/* Supplier Ledger & Payment History Receipt Modal */}
      {activeLedgerSupplier && activeLedgerSupplier.summary && typeof document !== "undefined" && createPortal(
        <div
          id="app-print-portal"
          className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60"
        >
          <div className="print-modal-content glass-popup w-full max-w-3xl my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400 space-y-4 bg-white text-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-300 print:hidden no-print">
              <div>
                <h3 className="text-base font-black text-foreground">
                  Supplier Ledger &amp; Payment Receipt
                </h3>
                <p className="text-xs text-muted-foreground">
                  {activeLedgerSupplier.summary.supplier_name} · {formatSupplierQty(activeLedgerSupplier.summary)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded border border-slate-300 overflow-hidden text-xs font-bold mr-1">
                  <button
                    type="button"
                    onClick={() => setLedgerFilter("unpaid")}
                    className={`px-2.5 py-1 cursor-pointer ${
                      ledgerFilter === "unpaid"
                        ? "bg-slate-900 text-white"
                        : "bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    Unpaid ({activeLedgerSupplier.unpaidPurchases.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerFilter("all")}
                    className={`px-2.5 py-1 cursor-pointer border-l border-slate-300 ${
                      ledgerFilter === "all"
                        ? "bg-slate-900 text-white"
                        : "bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    All ({activeLedgerSupplier.purchases.length})
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyReceiptText(buildSupplierReceiptMessage(activeLedgerSupplier.summary!))
                  }
                  className="inline-flex items-center px-2.5 py-1 rounded border border-slate-300 bg-white text-foreground text-xs font-bold cursor-pointer hover:bg-slate-100"
                >
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center px-2.5 py-1 rounded bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-black"
                >
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerSupplierName(null)}
                  className="px-2.5 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Printable Supplier Statement Sheet */}
            <div
              id="printable-document-sheet"
              className="printable-document p-5 sm:p-6 bg-white text-slate-900 rounded border-2 border-slate-900 space-y-4 print:m-0 print:p-4 print:border-2 print:border-slate-900 shadow-none"
            >
              <div className="border-b-2 border-slate-900 pb-3 space-y-3">
                <div className="text-center space-y-1">
                  {companyName && (
                    <h2 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight font-serif">
                      {companyName}
                    </h2>
                  )}
                  {(companyPhone || companyAddress) && (
                    <p className="text-sm sm:text-base text-slate-900 font-sans font-bold">
                      {[companyPhone ? `Tel / ስልክ: ${companyPhone}` : "", companyAddress]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {companyTin && (
                    <p className="text-sm sm:text-base text-slate-950 font-mono font-black">
                      TIN / የግ.ከ.መ.ቁ: {companyTin}
                    </p>
                  )}
                </div>

                <div className="flex items-baseline justify-between gap-4 pt-2 border-t border-slate-300">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 font-sans block">
                      SUPPLIER STATEMENT / የአቅራቢ ሂሳብ መግለጫ
                    </span>
                    <p className="text-base font-black text-slate-950 font-sans">
                      {activeLedgerSupplier.summary.supplier_name}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-800 font-bold">Date / ቀን: {formatGregorianDateWithDay(todayISO())}</p>
                    <p className="text-xs text-slate-700 font-medium">E.C.: {formatDateWithDay(todayISO())}</p>
                  </div>
                </div>
              </div>

              {/* Summary Totals */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="p-2.5 rounded bg-white border border-slate-400">
                  <p className="text-[10px] font-bold text-slate-600">Total Qty</p>
                  <p className="text-xs font-black text-blue-700 tabular-nums mt-0.5">
                    {formatSupplierQty(activeLedgerSupplier.summary)}
                  </p>
                </div>
                <div className="p-2.5 rounded bg-white border border-slate-400">
                  <p className="text-[10px] font-bold text-slate-600">Total Purchase</p>
                  <p className="text-xs font-black text-slate-950 tabular-nums mt-0.5">
                    {formatExactCurrency(activeLedgerSupplier.summary.totalAmount)}
                  </p>
                </div>
                <div className="p-2.5 rounded bg-white border border-slate-400">
                  <p className="text-[10px] font-bold text-slate-600">Total Paid</p>
                  <p className="text-xs font-black text-emerald-700 tabular-nums mt-0.5">
                    {formatExactCurrency(activeLedgerSupplier.summary.paidAmount)}
                  </p>
                </div>
                <div className="p-2.5 rounded bg-white border border-slate-400">
                  <p className="text-[10px] font-bold text-slate-600">Balance Due</p>
                  <p className="text-xs font-black text-rose-700 tabular-nums mt-0.5">
                    {formatExactCurrency(activeLedgerSupplier.summary.balance)}
                  </p>
                </div>
              </div>

              {/* Purchases Delivered Table (Printable lists Unpaid only) */}
              <div>
                <h4 className="text-xs font-black text-foreground mb-2">
                  {ledgerFilter === "unpaid" ? (
                    <>1. Unpaid Material Deliveries ({activeLedgerSupplier.unpaidPurchases.length})</>
                  ) : (
                    <>
                      <span className="print:hidden">
                        1. Material Deliveries ({activeLedgerSupplier.purchases.length})
                      </span>
                      <span className="hidden print:inline">
                        1. Unpaid Material Deliveries ({activeLedgerSupplier.unpaidPurchases.length})
                      </span>
                    </>
                  )}
                </h4>
                {(ledgerFilter === "unpaid"
                  ? activeLedgerSupplier.unpaidPurchases
                  : activeLedgerSupplier.purchases
                ).length === 0 ? (
                  <p className="text-xs text-muted-foreground italic p-3 border border-border rounded-lg">
                    All deliveries are paid in full (0 unpaid records).
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-900 rounded">
                    <table className="w-full text-xs">
                      <thead className="bg-white font-bold border-b-2 border-slate-900 text-slate-950">
                        <tr>
                          <th className="p-2 text-left">Date</th>
                          <th className="p-2 text-left">Material</th>
                          <th className="p-2 text-right">Qty</th>
                          <th className="p-2 text-right">Total</th>
                          <th className="p-2 text-right">Paid</th>
                          <th className="p-2 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {(ledgerFilter === "unpaid"
                          ? activeLedgerSupplier.unpaidPurchases
                          : activeLedgerSupplier.purchases
                        ).map((p) => {
                          const info = getPurchasePaymentInfo(p);
                          return (
                            <tr key={p.id} className={info.balance <= 0 ? "print:hidden" : ""}>
                              <td className="p-2 whitespace-nowrap">
                                <span className="font-semibold text-slate-900">
                                  {formatGregorianDateWithDay(p.date)}
                                  {formatTime(p.created_at) ? ` · ${formatTime(p.created_at)}` : ""}
                                </span>
                                <span className="block text-[10px] text-slate-500 font-normal">
                                  EC: {formatDateWithDay(p.date)}
                                </span>
                              </td>
                              <td className="p-2 font-bold">
                                {p.material_name}
                                {p.material_name === "Cement" && p.cement_type && (
                                  <span className="ml-1.5 text-[10px] font-bold px-1 py-0.5 rounded bg-white border border-slate-400 text-slate-800">
                                    {p.cement_type}
                                  </span>
                                )}
                              </td>
                              <td className="p-2 text-right tabular-nums">
                                {formatNumber(p.quantity)} {p.unit}
                              </td>
                              <td className="p-2 text-right font-bold tabular-nums">
                                {formatExactCurrency(p.total_price)}
                              </td>
                              <td className="p-2 text-right text-emerald-600 font-bold tabular-nums">
                                {formatExactCurrency(info.paid)}
                              </td>
                              <td className="p-2 text-right text-rose-600 font-bold tabular-nums">
                                {formatExactCurrency(info.balance)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      {activeLedgerSupplier.unpaidPurchases.length > 0 && (
                        <tfoot className="bg-white border-t-2 border-slate-900 font-bold">
                          <tr>
                            <td colSpan={5} className="p-2 text-right">
                              Total Unpaid Balance:
                            </td>
                            <td className="p-2 text-right text-rose-600 font-black tabular-nums">
                              {formatExactCurrency(
                                activeLedgerSupplier.unpaidPurchases.reduce(
                                  (sum, p) => sum + getPurchasePaymentInfo(p).balance,
                                  0
                                )
                              )}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                )}
              </div>

              {/* Payment History & Installment Receipts (Hidden in Unpaid/Print view) */}
              {ledgerFilter === "all" && (
                <div className="no-print print:hidden">
                  <h4 className="text-xs font-black text-foreground mb-2">
                    2. Payment Installment Receipts ({activeLedgerSupplier.groupedPayments.length})
                  </h4>
                  {activeLedgerSupplier.groupedPayments.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic p-3 border border-border rounded-lg">
                      No separate payment receipts logged yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-border rounded-lg">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 dark:bg-white/10 font-bold border-b border-border">
                          <tr>
                            <th className="p-2 text-left">Date</th>
                            <th className="p-2 text-left">Method</th>
                            <th className="p-2 text-left">Reference #</th>
                            <th className="p-2 text-left">Notes</th>
                            <th className="p-2 text-right">Amount Paid</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {activeLedgerSupplier.groupedPayments.map((grp) => (
                            <tr key={grp.groupId}>
                              <td className="p-2 whitespace-nowrap">
                                {formatDateWithDay(grp.date)}
                                {formatTime(grp.createdAt) && (
                                  <span className="block text-[10px] font-mono text-slate-500">
                                    {formatTime(grp.createdAt)}
                                  </span>
                                )}
                              </td>
                              <td className="p-2 font-bold">{grp.method}</td>
                              <td className="p-2 font-mono">{grp.reference || "-"}</td>
                              <td className="p-2 text-muted-foreground">
                                {grp.isBulk
                                  ? `Combined payment (${grp.purchaseIds.length || grp.payments.length} purchases)${grp.notes ? ` · ${grp.notes}` : ""}`
                                  : grp.notes || "-"}
                              </td>
                              <td className="p-2 text-right font-black text-emerald-600 tabular-nums">
                                {formatCurrency(grp.totalAmount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
              {/* Printable Signature Footer */}
              <div className="pt-6 border-t-2 border-slate-900 space-y-3 text-[10px] text-slate-600 font-sans">
                <div className="flex justify-between">
                  <div>
                    <p className="font-bold text-slate-800 uppercase">Authorized Signature ({companyName})</p>
                    <div className="h-8 border-b border-dashed border-slate-400 w-40 mt-1" />
                  </div>
                  <div>
                    <p className="font-bold text-slate-800">Supplier Acknowledgment</p>
                    <div className="h-8 border-b border-dashed border-slate-400 w-40 mt-1" />
                  </div>
                </div>
                <div className="pt-2 border-t border-slate-300 flex justify-between items-center text-[10px]">
                  <span className="font-bold uppercase text-slate-800">{companyName}</span>
                  <span>Tel: {companyPhone}{companyAddress ? ` · ${companyAddress}` : ""}</span>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Add Purchase Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-md my-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400 max-h-[calc(100dvh-1.5rem)] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-300">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-black text-foreground">
                  {editingPurchaseId ? "Edit Material Purchase" : "Record Material Purchase"}
                </h3>
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                  {draftRecovered ? "Draft Restored" : "Auto-Saved"}
                </span>
              </div>
              <button
                type="button"
                onClick={closePurchaseModal}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <EthiopianDateInput
                  label="Purchase Date"
                  required
                  value={formData.date}
                  onChange={(d) => setFormData({ ...formData, date: d })}
                />
                <div>
                  <label className="app-label">Material Type *</label>
                  <select
                    required
                    value={formData.material_name}
                    onChange={(e) => handleMaterialChange(e.target.value)}
                    className="app-input font-bold"
                  >
                    <option value="">-- Select Material --</option>
                    {MATERIALS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Cement OPC / PPC Type Option */}
              {formData.material_name === "Cement" && (
                <div>
                  <label className="app-label">Cement Grade / Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(["OPC", "PPC"] as const).map((grade) => (
                      <button
                        key={grade}
                        type="button"
                        onClick={() => setFormData({ ...formData, cement_type: grade })}
                        className={`py-2 px-3 rounded text-xs font-bold border flex items-center justify-center cursor-pointer transition ${
                          formData.cement_type === grade
                            ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900"
                            : "bg-white text-foreground border-border hover:border-slate-400"
                        }`}
                      >
                        {grade === "OPC" ? "OPC (Ordinary Portland Cement)" : "PPC (Pozzolana Portland Cement)"}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Dynamic Machine Selection (M1, M2, and M3 if added in Machines - NO Other) */}
              <div>
                <label className="app-label">
                  Target Machine Stock ({machines.map((m) => m.code).join(", ")})
                </label>
                <div
                  className={`grid gap-2 ${
                    machines.length >= 3 ? "grid-cols-3" : "grid-cols-2"
                  }`}
                >
                  {machines.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFormData({ ...formData, machine_id: m.id })}
                      className={`py-2 px-2.5 rounded text-xs font-bold border flex items-center justify-center cursor-pointer ${
                        formData.machine_id === m.id
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-white text-foreground border-border hover:border-primary/40"
                      }`}
                    >
                      <span>{m.code} Stock</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="app-label">Supplier / Factory</label>
                <AutocompleteInput<SavedMaterialVendorSuggestion>
                  required
                  placeholder="Type 1-2 letters (e.g. Dangote, Mugher, Akaki)..."
                  value={formData.supplier_name}
                  items={vendorSuggestions}
                  getPrimaryLabel={(v) => v.supplier_name}
                  getSearchText={(v) =>
                    `${v.supplier_name} ${v.material_name} ${v.cement_type || ""} ${v.unit}`
                  }
                  getMetaChips={(v) => [
                    {
                      label: "Material",
                      value: v.cement_type ? `${v.material_name} (${v.cement_type})` : v.material_name,
                    },
                    { label: "Unit", value: v.unit },
                    { label: "Last Price", value: v.unit_price ? formatCurrency(v.unit_price) : "" },
                    { label: "Method", value: v.payment_method },
                  ]}
                  onChange={(val) => setFormData({ ...formData, supplier_name: val })}
                  onSelect={(v) => {
                    setFormData((prev) => ({
                      ...prev,
                      supplier_name: v.supplier_name,
                      ...(!editingPurchaseId
                        ? {
                            material_name: v.material_name || prev.material_name,
                            cement_type: (v.cement_type as "OPC" | "PPC") || prev.cement_type,
                            unit: v.unit || prev.unit,
                            unit_price: v.unit_price || prev.unit_price,
                            machine_id: v.machine_id || prev.machine_id,
                            payment_method: v.payment_method || prev.payment_method,
                            unloaded_by_labour:
                              v.unloaded_by_labour !== undefined
                                ? v.unloaded_by_labour
                                : prev.unloaded_by_labour,
                          }
                        : {}),
                    }));
                  }}
                  className="app-input font-semibold"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="app-label">Quantity</label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    placeholder="Qty"
                    value={formData.quantity ?? ""}
                    onChange={(e) => setFormData({ ...formData, quantity: e.target.value as any })}
                    className="app-input font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Unit *</label>
                  <select
                    required
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value as any })}
                    className="app-input"
                  >
                    <option value="">-- Select Unit --</option>
                    <option value="Quintals">Quintals (100kg)</option>
                    <option value="Bags">Bags (50kg)</option>
                    <option value="Truck">Truckload</option>
                    <option value="m³">m³</option>
                    <option value="Liters">Liters</option>
                  </select>
                </div>
                <div>
                  <label className="app-label">Unit Price</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    placeholder="Unit Price"
                    value={formData.unit_price ?? ""}
                    onChange={(e) => setFormData({ ...formData, unit_price: e.target.value as any })}
                    className="app-input"
                  />
                </div>
              </div>

              {livePriceComparison && (
                <div
                  className={`px-3 py-2 rounded border text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
                    livePriceComparison.direction === "up"
                      ? "bg-rose-50 border-rose-200 text-rose-800"
                      : "bg-emerald-50 border-emerald-200 text-emerald-800"
                  }`}
                >
                  <span>
                    {livePriceComparison.direction === "up" ? "↑ Price Increase:" : "↓ Price Drop:"}{" "}
                    <strong>
                      {livePriceComparison.direction === "up" ? "+" : "-"}
                      {formatCurrency(livePriceComparison.absDelta)}/{livePriceComparison.currentUnit} (
                      {livePriceComparison.pctChange > 0 ? "+" : ""}
                      {livePriceComparison.pctChange}%)
                    </strong>
                  </span>
                  <span className="text-[11px] opacity-85">
                    Last: {formatCurrency(livePriceComparison.previousRawPrice)}/{livePriceComparison.previousRawUnit} (
                    {formatDateWithDay(livePriceComparison.previousDate)})
                  </span>
                </div>
              )}

              {formData.material_name === "Cement" ? (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-emerald-700 bg-transparent border-0 px-0.5">
                    Auto-Inventory: {formData.quantity || 0} {formData.unit} adds{" "}
                    <span className="font-bold">
                      {formData.unit === "Quintals" ? quintalToBags(Number(formData.quantity) || 0) : (formData.quantity || 0)} bags
                    </span>{" "}
                    into <span className="font-bold">{getMachineLabel(formData.machine_id)}</span> stock.
                  </div>
                  <div className="p-3 rounded bg-blue-500/10 border border-blue-500/20 flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      id="unloaded_by_labour"
                      checked={formData.unloaded_by_labour}
                      onChange={(e) => setFormData({ ...formData, unloaded_by_labour: e.target.checked })}
                      className="mt-0.5 h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
                    />
                    <label htmlFor="unloaded_by_labour" className="text-xs text-foreground cursor-pointer select-none">
                      <span className="font-bold block">Unloaded by Factory Labour</span>
                      <span className="text-muted-foreground text-[11px]">
                        Automatically calculated and pulled into Weekly Labour Payroll ({formData.quantity || 0} {formData.unit}).
                      </span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-muted-foreground bg-transparent px-0.5">
                  Note: Pumice, Aggregate, Water and Chemical are purchase/cost records only — no inventory balances are maintained for them.
                </div>
              )}

              {/* Total Card */}
              <div className="app-card p-3 flex items-center justify-between bg-primary/5 border-primary/20">
                <span className="text-xs font-bold text-muted-foreground uppercase">Total Purchase Price:</span>
                <span className="text-lg font-black text-foreground tabular-nums">
                  {formatCurrency(liveTotal)}
                </span>
              </div>

              {/* Payment Status: Paid in Full, Partial, Credit */}
              <div>
                <label className="app-label">Payment Terms</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, payment_status: "Paid" })}
                    className={`py-2 px-2 rounded text-xs font-bold border flex items-center justify-center cursor-pointer ${
                      formData.payment_status === "Paid"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-white text-foreground border-border"
                    }`}
                  >
                    <span>Paid in Full</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, payment_status: "Partial" })}
                    className={`py-2 px-2 rounded text-xs font-bold border flex items-center justify-center cursor-pointer ${
                      formData.payment_status === "Partial"
                        ? "bg-amber-500 text-white border-amber-500"
                        : "bg-white text-foreground border-border"
                    }`}
                  >
                    <span>Partial</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, payment_status: "Credit", paid_amount: 0 })}
                    className={`py-2 px-2 rounded text-xs font-bold border flex items-center justify-center cursor-pointer ${
                      formData.payment_status === "Credit"
                        ? "bg-rose-600 text-white border-rose-600"
                        : "bg-white text-foreground border-border"
                    }`}
                  >
                    <span>Credit</span>
                  </button>
                </div>
              </div>

              {formData.payment_status === "Partial" && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                  <div>
                    <label className="app-label">Amount Paid Now</label>
                    <input
                      type="number"
                      min="0"
                      max={liveTotal || undefined}
                      step="any"
                      required
                      placeholder="Paid Amount"
                      value={formData.paid_amount ?? ""}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          paid_amount: e.target.value as any,
                        })
                      }
                      className="app-input font-bold"
                    />
                  </div>
                  <div className="flex flex-col justify-center">
                    <span className="text-[10px] uppercase font-bold text-amber-800 dark:text-amber-300">
                      Remaining Credit
                    </span>
                    <span className="text-base font-black text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                      {formatCurrency(liveRemainingCredit)}
                    </span>
                  </div>
                </div>
              )}

              {formData.payment_status === "Credit" && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
                    Recorded on Supplier Credit (Payable Later):
                  </span>
                  <span className="text-sm font-black text-rose-600 dark:text-rose-400 tabular-nums">
                    {formatCurrency(liveTotal)}
                  </span>
                </div>
              )}

              {formData.payment_status !== "Credit" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="app-label">Payment Method *</label>
                    <PaymentMethodSelect
                      required
                      value={formData.payment_method}
                      paymentAmount={!editingPurchaseId ? livePaidAmount : undefined}
                      onChange={(method) => setFormData({ ...formData, payment_method: method })}
                      className="app-input font-bold"
                    />
                  </div>
                  <div>
                    <label className="app-label">Reference / Bank Slip #</label>
                    <input
                      type="text"
                      placeholder="TRF-..."
                      value={formData.reference_no}
                      onChange={(e) => setFormData({ ...formData, reference_no: e.target.value })}
                      className="app-input font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closePurchaseModal}
                >
                  Cancel
                </Button>
                <Button type="submit">
                  {editingPurchaseId ? "Save Changes" : "Record & Stock Up"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Supplier Credit Balance Modal (Single Purchase OR Full Supplier Account) */}
      {(payingPurchase || payingSupplier) && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <div>
                <h3 className="text-lg font-black text-foreground">Pay Supplier Balance</h3>
                <p className="text-xs text-muted-foreground">
                  {payingPurchase
                    ? `${payingPurchase.material_name} • ${payingPurchase.supplier_name}`
                    : `${payingSupplier?.supplier_name} (${formatSupplierQty(payingSupplier!)})`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayingPurchase(null);
                  setPayingSupplier(null);
                }}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handlePaySubmit} className="mt-4 space-y-3.5">
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between">
                <span className="text-xs font-bold text-muted-foreground">Remaining Balance Due:</span>
                <span className="text-base font-black text-rose-600 dark:text-rose-400 tabular-nums">
                  {formatCurrency(
                    payingPurchase
                      ? getPurchasePaymentInfo(payingPurchase).balance
                      : payingSupplier?.balance || 0
                  )}
                </span>
              </div>

              <div>
                <label className="app-label">Payment Amount</label>
                <input
                  type="number"
                  min="1"
                  max={
                    payingPurchase
                      ? getPurchasePaymentInfo(payingPurchase).balance
                      : payingSupplier?.balance || undefined
                  }
                  step="any"
                  required
                  placeholder="Enter amount to pay"
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(e.target.value as any)}
                  className="app-input font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Payment Method *</label>
                  <PaymentMethodSelect
                    required
                    value={payMethodInput}
                    paymentAmount={Number(payAmountInput) || 0}
                    onChange={(method) => setPayMethodInput(method)}
                    className="app-input font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Reference #</label>
                  <input
                    type="text"
                    placeholder="TRF-..."
                    value={payRefInput}
                    onChange={(e) => setPayRefInput(e.target.value)}
                    className="app-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPayingPurchase(null);
                    setPayingSupplier(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit">Save Supplier Payment</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Supplier / Vendor Name Modal */}
      {editSupplierModalOpen && (
        <div className="fixed inset-0 z-[10000] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-md my-auto rounded p-5 sm:p-6 border border-slate-400 bg-white space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <h3 className="text-base font-black text-foreground">Edit Material Supplier / Vendor</h3>
              <button
                type="button"
                onClick={() => setEditSupplierModalOpen(false)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleSaveSupplierEdit} className="space-y-3 text-xs">
              <div>
                <label className="app-label">Current Name</label>
                <input
                  type="text"
                  disabled
                  value={editingSupplierOldName}
                  className="app-input bg-slate-100 text-slate-600 font-bold"
                />
              </div>
              <div>
                <label className="app-label">Updated Supplier / Vendor Name *</label>
                <input
                  type="text"
                  required
                  value={editingSupplierNewName}
                  onChange={(e) => setEditingSupplierNewName(e.target.value)}
                  placeholder="Enter updated supplier name"
                  className="app-input font-bold"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Saving will automatically update all linked material purchase records and payment history for this supplier.
              </p>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <Button type="button" variant="outline" onClick={() => setEditSupplierModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" className="bg-slate-900 text-white font-bold">
                  Save Supplier Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Purchase Record?"
        description="If this was a Cement purchase, deleting it will automatically deduct the corresponding bags from your warehouse cement inventory."
        confirmLabel="Delete & Adjust Stock"
        onConfirm={() => {
          if (deleteId) {
            deleteMaterialPurchase(deleteId);
            setDeleteId(null);
          }
        }}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => !open && setBulkDeleteOpen(false)}
        title={`Delete ${selectedIds.length} Selected Purchases?`}
        description="Deleting selected records will also reverse linked bank payments and deduct any Cement bags added by those purchases."
        confirmLabel={`Delete ${selectedIds.length} Records`}
        onConfirm={() => {
          if (selectedIds.length > 0) {
            const ok = deleteMaterialPurchasesBulk(selectedIds);
            if (ok) {
              setSelectedIds([]);
              setBulkDeleteOpen(false);
            }
          }
        }}
      />
    </div>
  );
}
