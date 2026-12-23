import React, { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "../../context/DataContext";
import type { ProformaInvoice, ProformaItem } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { EmptyState } from "../common/EmptyState";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import {
  formatCurrency,
  formatNumber,
  formatDateWithDay,
  todayISO,
  getNextSequentialCode,
  normalizeEntityKey,
  normalizeEntityName,
} from "../../lib/format";
import { normalizeLegacyHcbDescription } from "../../lib/constants";
import { notifySuccess, notifyError } from "../../lib/notify";
import { AutocompleteInput } from "../common/AutocompleteInput";
import { buildSavedCustomerSuggestions, type SavedCustomerSuggestion } from "../../lib/entitySuggestions";
import { ProformaInvoiceModal } from "./ProformaInvoiceModal";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
} from "../../lib/draftStorage";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";

const VAT_RATE = 0.15;

export const PROFORMA_TRANSPORT_TEXT: Record<"excluded" | "included", string> = {
  excluded: "Quoted prices exclude transportation costs.",
  included: "Quoted prices include transportation costs.",
};

interface DraftRow {
  id: string;
  hcb_type_id: string;
  description: string;
  unit: string;
  quantity: number | "";
  unit_price: number | "";
}

function formatProformaOfferItems(
  items: ProformaItem[],
  hcbTypes: { id: string; code: string }[]
): string {
  const hcbSizes: string[] = [];
  const otherItems: string[] = [];
  const seenSizes = new Set<string>();
  const seenOthers = new Set<string>();

  for (const item of items) {
    const linkedType = item.hcb_type_id
      ? hcbTypes.find((t) => t.id === item.hcb_type_id)
      : undefined;
    const raw = (linkedType?.code || item.description || "").trim();
    const normalized = normalizeLegacyHcbDescription(linkedType?.code, item.description);
    const sizeMatch =
      normalized.match(/^(\d+)\s*[×xX]\s*\d+\s*[×xX]\s*\d+/) ||
      normalized.match(/^HCB\s*(\d+)/i) ||
      raw.match(/^HCB\s*(\d+)/i);

    if (sizeMatch) {
      const size = sizeMatch[1];
      if (!seenSizes.has(size)) {
        seenSizes.add(size);
        hcbSizes.push(size);
      }
    } else if (raw) {
      const key = raw.toLowerCase();
      if (!seenOthers.has(key)) {
        seenOthers.add(key);
        otherItems.push(raw);
      }
    }
  }

  const parts: string[] = [];
  if (hcbSizes.length > 0) {
    parts.push(`HCB ${hcbSizes.join(", ")}`);
  }
  if (otherItems.length > 0) {
    parts.push(...otherItems);
  }
  return parts.join(", ");
}

export function ProformaInvoicesView() {
  const navigate = useNavigate();
  const {
    customers = [],
    sales = [],
    orders = [],
    hcbTypes = [],
    company,
    proformaInvoices: proformas,
    setProformaInvoices: setProformas,
  } = useData();
  const initialDraft = useMemo(() => loadDraft<any>("proforma_invoice"), []);

  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialDraft?.isOpen));
  const [editingId, setEditingId] = useState<string | null>(() => initialDraft?.data?.editingId ?? null);
  const [printingProforma, setPrintingProforma] = useState<ProformaInvoice | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialDraft?.isOpen));

  // Form state
  const [proformaNo, setProformaNo] = useState<string>(() => initialDraft?.data?.proformaNo || "");
  const [issueDate, setIssueDate] = useState<string>(() => initialDraft?.data?.issueDate || todayISO());
  const [customerId, setCustomerId] = useState<string>(() => initialDraft?.data?.customerId || "");
  const [customerName, setCustomerName] = useState<string>(() => initialDraft?.data?.customerName || "");
  const [customerPhone, setCustomerPhone] = useState<string>(() => initialDraft?.data?.customerPhone || "");
  const [customerTin, setCustomerTin] = useState<string>(() => initialDraft?.data?.customerTin || "");
  const [deliveryLocation, setDeliveryLocation] = useState<string>(
    () => initialDraft?.data?.deliveryLocation || ""
  );
  const [transportTerms, setTransportTerms] = useState<"excluded" | "included" | "">(
    () => initialDraft?.data?.transportTerms || ""
  );
  const [paymentMethod, setPaymentMethod] = useState<string>(() => initialDraft?.data?.paymentMethod || "");
  const [accountNumber, setAccountNumber] = useState<string>(() => initialDraft?.data?.accountNumber || "");
  const [paymentTerms, setPaymentTerms] = useState<string>(() => initialDraft?.data?.paymentTerms || "");
  const [notes, setNotes] = useState<string>(() => initialDraft?.data?.notes || "");
  const [draftRows, setDraftRows] = useState<DraftRow[]>(() =>
    Array.isArray(initialDraft?.data?.draftRows) ? initialDraft.data.draftRows : []
  );

  // Sync SQLite-hydrated drafts if available
  useEffect(() => {
    const handleHydrated = () => {
      if (!modalOpen) {
        const d = loadDraft<any>("proforma_invoice");
        if (d?.isOpen && d.data) {
          setEditingId(d.data.editingId ?? null);
          setProformaNo(d.data.proformaNo || "");
          setIssueDate(d.data.issueDate || todayISO());
          setCustomerId(d.data.customerId || "");
          setCustomerName(d.data.customerName || "");
          setCustomerPhone(d.data.customerPhone || "");
          setCustomerTin(d.data.customerTin || "");
          setDeliveryLocation(d.data.deliveryLocation || "");
          setTransportTerms(d.data.transportTerms || "");
          setPaymentMethod(d.data.paymentMethod || "");
          setAccountNumber(d.data.accountNumber || "");
          setPaymentTerms(d.data.paymentTerms || "");
          setNotes(d.data.notes || "");
          if (Array.isArray(d.data.draftRows)) setDraftRows(d.data.draftRows);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => {
      window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    };
  }, [modalOpen]);

  // Auto-save form draft while modal is open
  useEffect(() => {
    if (!modalOpen) return;
    saveDraft(
      "proforma_invoice",
      {
        editingId,
        proformaNo,
        issueDate,
        customerId,
        customerName,
        customerPhone,
        customerTin,
        deliveryLocation,
        transportTerms,
        paymentMethod,
        accountNumber,
        paymentTerms,
        notes,
        draftRows,
      },
      {
        isOpen: true,
        summary: customerName.trim() || proformaNo || "Draft",
      }
    );
  }, [
    modalOpen,
    editingId,
    proformaNo,
    issueDate,
    customerId,
    customerName,
    customerPhone,
    customerTin,
    deliveryLocation,
    transportTerms,
    paymentMethod,
    accountNumber,
    paymentTerms,
    notes,
    draftRows,
  ]);

  const closeProformaModal = () => {
    setModalOpen(false);
    setDraftRecovered(false);
    clearDraft("proforma_invoice");
  };

  const formatHcbOfferDescription = (hcb?: { code?: string; description?: string }) => {
    if (!hcb) return "HCB";
    const desc = normalizeLegacyHcbDescription(hcb.code, hcb.description);
    if (desc) {
      if (desc.toUpperCase().includes("HCB 24")) return desc;
      return `${hcb.code || "HCB"} (${desc})`;
    }
    return `${hcb.code || "HCB"}`;
  };

  const makeDefaultRow = (): DraftRow => {
    return {
      id: "pi-" + Math.random().toString(36).substring(2, 9),
      hcb_type_id: "",
      description: "",
      unit: "Pcs",
      quantity: 1,
      unit_price: "",
    };
  };

  const handleOpenNew = () => {
    const today = todayISO();
    setEditingId(null);
    setProformaNo(getNextSequentialCode(proformas.map((p) => p.proforma_no), "PRO", 3));
    setIssueDate(today);
    setCustomerId("");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerTin("");
    setDeliveryLocation("");
    setTransportTerms("");
    setPaymentMethod("");
    setAccountNumber(company?.bank_account?.trim() || "");
    setPaymentTerms("");
    setNotes("");
    setDraftRows([makeDefaultRow()]);
    setDraftRecovered(false);
    setModalOpen(true);
  };

  useShortcutNew(handleOpenNew);

  const handleOpenEdit = (pro: ProformaInvoice) => {
    const rawNotes = (pro.notes || "").trim();
    const isLegacyTransportNote = /^price\s*(is\s*)?(exclude|include)s?\s*transport\.?$/i.test(rawNotes);
    const inferredTransport: "excluded" | "included" =
      pro.transport_terms ||
      (rawNotes.toLowerCase().includes("include") && rawNotes.toLowerCase().includes("transport")
        ? "included"
        : "excluded");

    setEditingId(pro.id);
    setProformaNo(pro.proforma_no);
    setIssueDate(pro.date);
    setCustomerId(pro.customer_id || "new");
    setCustomerName(pro.customer_name);
    setCustomerPhone(pro.customer_phone || "");
    setCustomerTin(pro.customer_tin || "");
    setDeliveryLocation(pro.delivery_location || "");
    setTransportTerms(inferredTransport);
    setPaymentMethod(pro.payment_method || "");
    setAccountNumber(pro.account_number || "");
    setPaymentTerms(pro.payment_terms || "");
    setNotes(isLegacyTransportNote ? "" : rawNotes);
    setDraftRows(
      pro.items.map((item) => {
        const linkedType = item.hcb_type_id ? hcbTypes.find((t) => t.id === item.hcb_type_id) : undefined;
        const normalized = normalizeLegacyHcbDescription(linkedType?.code, item.description);
        const isNormalizedLegacy =
          normalized !== item.description.trim() &&
          /^(10×20×40|15×20×40|20×20×40|HCB 24 CM)$/i.test(normalized);
        const resolvedDesc = isNormalizedLegacy
          ? normalized.toUpperCase().includes("HCB 24")
            ? normalized
            : `${linkedType?.code || (normalized.startsWith("10") ? "HCB 10" : normalized.startsWith("15") ? "HCB 15" : "HCB 20")} (${normalized})`
          : item.description;
        return {
          id: item.id,
          hcb_type_id: item.hcb_type_id || "custom",
          description: resolvedDesc,
          unit: item.unit || "Pcs",
          quantity: item.quantity,
          unit_price: item.unit_price,
        };
      })
    );
    setDraftRecovered(false);
    setModalOpen(true);
  };

  const savedCustomerSuggestions = useMemo(
    () => buildSavedCustomerSuggestions({ customers, sales, orders, proformas }),
    [customers, sales, orders, proformas]
  );

  const applyCustomerSuggestion = (item: SavedCustomerSuggestion) => {
    setCustomerId(item.customerId || "new");
    setCustomerName(item.name);
    if (item.phone) setCustomerPhone(item.phone);
    if (item.tin) setCustomerTin(item.tin);
    if (item.address) setDeliveryLocation(item.address);
  };

  const handleCustomerSelect = (selectedId: string) => {
    setCustomerId(selectedId);
    if (!selectedId || selectedId === "new") {
      setCustomerName("");
      setCustomerPhone("");
      setCustomerTin("");
      setDeliveryLocation("");
      return;
    }
    const foundSuggestion = savedCustomerSuggestions.find((c) => c.customerId === selectedId);
    if (foundSuggestion) {
      applyCustomerSuggestion(foundSuggestion);
      return;
    }
    const found = customers.find((c) => c.id === selectedId);
    if (found) {
      setCustomerName(found.name);
      setCustomerPhone(found.phone || "");
      setCustomerTin(found.tin || "");
      setDeliveryLocation(found.address || "");
    }
  };

  const handleDateChange = (newDate: string) => {
    setIssueDate(newDate);
  };

  const handleRowHcbChange = (rowId: string, hcbId: string) => {
    const found = hcbTypes.find((t) => t.id === hcbId);
    setDraftRows((prev) =>
      prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              hcb_type_id: hcbId,
              description:
                hcbId === ""
                  ? ""
                  : found
                  ? formatHcbOfferDescription(found)
                  : r.description,
            }
          : r
      )
    );
  };

  const updateRowField = <K extends keyof DraftRow>(rowId: string, field: K, value: DraftRow[K]) => {
    setDraftRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [field]: value } : r)));
  };

  const handleAddRow = () => {
    setDraftRows((prev) => [...prev, makeDefaultRow()]);
  };

  const handleRemoveRow = (rowId: string) => {
    setDraftRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== rowId) : prev));
  };

  // Live totals for form
  const formSummary = useMemo(() => {
    const computedItems: ProformaItem[] = draftRows.map((r) => {
      const qty = Math.max(0, Number(r.quantity) || 0);
      const unitPrice = Math.max(0, Number(r.unit_price) || 0);
      const rowSub = qty * unitPrice;
      const vatAmt = Number((rowSub * VAT_RATE).toFixed(2));
      const totalInc = Number((rowSub + vatAmt).toFixed(2));
      return {
        id: r.id,
        hcb_type_id: r.hcb_type_id === "custom" || !r.hcb_type_id ? undefined : r.hcb_type_id,
        description: r.description.trim() || "",
        unit: r.unit.trim() || "Pcs",
        quantity: qty,
        unit_price: unitPrice,
        vat_rate: VAT_RATE,
        vat_amount: vatAmt,
        total_inc_vat: totalInc,
      };
    });

    const subtotal = computedItems.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
    const totalVat = Number((subtotal * VAT_RATE).toFixed(2));
    const grandTotal = Number((subtotal + totalVat).toFixed(2));

    return {
      computedItems,
      subtotal,
      totalVat,
      grandTotal,
    };
  }, [draftRows]);

  const saveProforma = (andPrint: boolean, asNew = false) => {
    if (!customerName.trim()) {
      notifyError("Customer Name is required.");
      return;
    }
    const filledRows = draftRows.filter(
      (r) => r.quantity !== "" && Number(r.quantity) > 0 && r.unit_price !== "" && Number(r.unit_price) >= 0
    );
    if (filledRows.some((r) => !r.hcb_type_id)) {
      notifyError("Please select an HCB Type (or Custom) for each item row.");
      return;
    }
    const filledRowIds = new Set(filledRows.map((r) => r.id));
    const validItems = formSummary.computedItems.filter((item) => filledRowIds.has(item.id));
    if (validItems.length === 0) {
      notifyError("Enter both quantity and unit price for at least one item.");
      return;
    }

    if (!transportTerms) {
      notifyError("Please select Transport Pricing.");
      return;
    }

    const subtotal = validItems.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
    const totalVat = Number((subtotal * VAT_RATE).toFixed(2));
    const grandTotal = Number((subtotal + totalVat).toFixed(2));

    const cleanCustName = normalizeEntityName(customerName);
    const matchedSuggestion = savedCustomerSuggestions.find(
      (s) => normalizeEntityKey(s.name) === normalizeEntityKey(cleanCustName)
    );
    const resolvedCustomerId =
      customerId && customerId !== "new" ? customerId : matchedSuggestion?.customerId;
    const resolvedCustomerName = matchedSuggestion?.name || cleanCustName;

    const isUpdatingExisting = Boolean(editingId && !asNew);
    const trimmedNo = proformaNo.trim();
    const isDuplicateNo = proformas.some(
      (p) => p.proforma_no.toLowerCase() === trimmedNo.toLowerCase()
    );
    const resolvedProformaNo =
      asNew && (!trimmedNo || isDuplicateNo)
        ? getNextSequentialCode(proformas.map((p) => p.proforma_no), "PRO", 3)
        : trimmedNo || getNextSequentialCode(proformas.map((p) => p.proforma_no), "PRO", 3);

    const record: ProformaInvoice = {
      id: isUpdatingExisting && editingId ? editingId : "pro-" + Math.random().toString(36).substring(2, 9),
      proforma_no: resolvedProformaNo,
      date: issueDate,
      customer_id: resolvedCustomerId,
      customer_name: resolvedCustomerName,
      customer_phone: customerPhone.trim() || undefined,
      customer_tin: customerTin.trim() || undefined,
      delivery_location: deliveryLocation.trim() || undefined,
      items: validItems,
      subtotal_excl_vat: subtotal,
      total_vat_15: totalVat,
      grand_total_inc_vat: grandTotal,
      transport_terms: transportTerms,
      payment_method: paymentMethod.trim() || undefined,
      account_number: accountNumber.trim() || undefined,
      payment_terms: paymentTerms.trim() || undefined,
      notes: notes.trim() || undefined,
      created_at:
        isUpdatingExisting && editingId
          ? proformas.find((p) => p.id === editingId)?.created_at || new Date().toISOString()
          : new Date().toISOString(),
    };

    if (isUpdatingExisting && editingId) {
      setProformas((prev) => prev.map((p) => (p.id === editingId ? record : p)));
      notifySuccess(`Proforma Invoice ${record.proforma_no} updated.`);
    } else {
      setProformas((prev) => [record, ...prev]);
      notifySuccess(
        asNew
          ? `Saved as new Proforma Invoice ${record.proforma_no}.`
          : `Proforma Invoice ${record.proforma_no} created.`
      );
    }

    clearDraft("proforma_invoice");
    setDraftRecovered(false);
    setModalOpen(false);
    if (andPrint) {
      setPrintingProforma(record);
    }
  };

  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  const filtered = useMemo(() => {
    const sorted = [...proformas].sort((a, b) =>
      compareByDate(a.date, b.date, dateSortOrder, a.created_at, b.created_at)
    );
    if (!search.trim()) return sorted;
    const q = search.toLowerCase();
    return sorted.filter(
      (p) =>
        p.proforma_no.toLowerCase().includes(q) ||
        p.customer_name.toLowerCase().includes(q) ||
        (p.customer_phone || "").toLowerCase().includes(q) ||
        p.date.includes(q)
    );
  }, [proformas, search, dateSortOrder]);

  const metrics = useMemo(() => {
    const totalOfferValue = proformas.reduce((s, p) => s + (p.grand_total_inc_vat || 0), 0);
    const totalVat = proformas.reduce((s, p) => s + (p.total_vat_15 || 0), 0);
    const totalBlocks = proformas.reduce(
      (s, p) => s + p.items.reduce((isum, item) => isum + (Number(item.quantity) || 0), 0),
      0
    );
    return { totalOfferValue, totalVat, totalBlocks };
  }, [proformas]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Proforma Invoices"
        subtitle="Create and print price offer quotations with Unit Price, 15% VAT, and Total Including VAT"
        actions={
          <Button onClick={handleOpenNew} className="bg-slate-900 hover:bg-black text-white font-bold">
            + New Proforma Invoice
          </Button>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Saved Offers
          </span>
          <p className="text-xl font-black text-foreground tabular-nums">{proformas.length}</p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            {formatNumber(metrics.totalBlocks)} total blocks quoted
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Total Offered Value (Inc. 15% VAT)
          </span>
          <p className="text-xl font-black text-foreground tabular-nums">
            {formatCurrency(metrics.totalOfferValue)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Across all customer proforma offers
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Total Quoted VAT (15%)
          </span>
          <p className="text-xl font-black text-foreground tabular-nums">
            {formatCurrency(metrics.totalVat)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Standard 15% VAT calculation
          </span>
        </div>
      </div>

      {/* Search & Date Order */}
      <div className="app-card p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="w-full sm:flex-1 min-w-0">
          <input
            type="text"
            placeholder="Search proforma #, customer name, phone, date..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="app-input h-9 text-xs w-full"
          />
        </div>
        <div className="w-full sm:w-auto shrink-0">
          <select
            value={dateSortOrder}
            onChange={(e) => setDateSortOrder(e.target.value as DateSortOrder)}
            className="app-input h-9 text-xs w-full sm:w-40"
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>
        </div>
      </div>

      {/* Proforma List */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No Proforma Invoices Yet"
          description="Create a printable proforma invoice offer with unit prices, 15% VAT, and total including VAT for any customer."
          action={<Button onClick={handleOpenNew}>Create Proforma Invoice</Button>}
        />
      ) : (
        <div className="app-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-slate-50/70 text-[11px] uppercase text-muted-foreground font-semibold">
                  <th className="px-3 py-2.5 text-left">Proforma #</th>
                  <th className="px-3 py-2.5 text-left">Date</th>
                  <th className="px-3 py-2.5 text-left">Customer</th>
                  <th className="px-3 py-2.5 text-left">Offer Items</th>
                  <th className="px-3 py-2.5 text-right">Subtotal</th>
                  <th className="px-3 py-2.5 text-right">VAT (15%)</th>
                  <th className="px-3 py-2.5 text-right font-bold text-foreground">Total (Inc. VAT)</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filtered.map((pro) => (
                  <tr key={pro.id} className="hover:bg-slate-50/70 transition">
                    <td className="px-3 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {pro.proforma_no}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-semibold text-foreground">{formatDateWithDay(pro.date)}</div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-bold text-foreground">{pro.customer_name}</div>
                      {pro.customer_phone && (
                        <span className="block text-[10px] text-muted-foreground">{pro.customer_phone}</span>
                      )}
                    </td>
                    <td
                      className="px-3 py-3 text-[11px] font-bold text-foreground whitespace-nowrap"
                      title={pro.items
                        .map((item) => `${item.description} · ${formatNumber(item.quantity)} ${item.unit}`)
                        .join("\n")}
                    >
                      {formatProformaOfferItems(pro.items, hcbTypes)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-muted-foreground font-semibold whitespace-nowrap">
                      {formatCurrency(pro.subtotal_excl_vat)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-muted-foreground font-semibold whitespace-nowrap">
                      {formatCurrency(pro.total_vat_15)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums font-black text-foreground whitespace-nowrap">
                      <div>{formatCurrency(pro.grand_total_inc_vat)}</div>
                      {(pro.payment_method || pro.account_number) && (
                        <span className="block text-[10px] font-medium text-muted-foreground">
                          {[pro.payment_method, pro.account_number ? `Acc: ${pro.account_number}` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => navigate("/orders", { state: { fromProforma: pro } })}
                          title="Convert Proforma offer into a Customer Order"
                          className="px-2 py-1 rounded border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold cursor-pointer"
                        >
                          → Order
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate("/sales", { state: { fromProforma: pro } })}
                          title="Convert Proforma offer directly into a Sale / GDN"
                          className="px-2 py-1 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
                        >
                          → Sale
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintingProforma(pro)}
                          className="px-2 py-1 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold cursor-pointer"
                        >
                          Print Proforma
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(pro)}
                          className="px-2 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteId(pro.id)}
                          className="px-2 py-1 rounded border border-border text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Proforma Invoice Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-3xl my-auto max-h-[92vh] flex flex-col bg-white rounded border border-slate-400 text-foreground overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-border bg-slate-50">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-black">
                    {editingId ? "Edit Proforma Invoice" : "New Proforma Invoice Offer"}
                  </h3>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                    {draftRecovered ? "Draft Restored" : "Auto-Saved"}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Automatic 15% VAT &amp; Total Including VAT calculation per line item
                </p>
              </div>
              <button
                type="button"
                onClick={closeProformaModal}
                className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              {/* Header Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Proforma # *</label>
                  <input
                    type="text"
                    value={proformaNo}
                    onChange={(e) => setProformaNo(e.target.value)}
                    className="app-input font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Offer Date *</label>
                  <EthiopianDateInput value={issueDate} onChange={handleDateChange} />
                </div>
              </div>

              {/* Customer Selector & Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Customer Profile</label>
                  <select
                    value={customerId}
                    onChange={(e) => handleCustomerSelect(e.target.value)}
                    className="app-input font-bold"
                  >
                    <option value="">-- Select Customer Profile --</option>
                    <option value="new">+ Walk-in / New Customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.phone ? `(${c.phone})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="app-label">Customer / Company Name *</label>
                  <AutocompleteInput<SavedCustomerSuggestion>
                    required
                    placeholder="Type customer name (auto-fills phone, TIN, site)..."
                    value={customerName}
                    onChange={(val) => {
                      setCustomerName(val);
                      if (customerId !== "new") setCustomerId("new");
                    }}
                    items={savedCustomerSuggestions}
                    getPrimaryLabel={(c) => c.name}
                    getSearchText={(c) => `${c.name} ${c.phone} ${c.tin} ${c.truck_plate} ${c.address}`}
                    getMetaChips={(c) => [
                      { label: "Phone", value: c.phone },
                      { label: "TIN", value: c.tin },
                      { label: "Plate", value: c.truck_plate },
                      { label: "Site", value: c.address },
                    ]}
                    onSelect={applyCustomerSuggestion}
                    className="app-input font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="app-label">Phone (Optional)</label>
                  <input
                    type="text"
                    placeholder="0911..."
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Customer TIN (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 0012345678"
                    value={customerTin}
                    onChange={(e) => setCustomerTin(e.target.value)}
                    className="app-input font-mono"
                  />
                </div>
                <div>
                  <label className="app-label">Delivery Site (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Bole Site"
                    value={deliveryLocation}
                    onChange={(e) => setDeliveryLocation(e.target.value)}
                    className="app-input"
                  />
                </div>
              </div>

              {/* Line Items Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="app-label m-0">Offer Items Table (Unit Price, VAT 15%, Total Inc. VAT)</label>
                  <button
                    type="button"
                    onClick={handleAddRow}
                    className="px-2.5 py-1 rounded border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 font-bold text-[11px] cursor-pointer"
                  >
                    + Add Item Row
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-300 rounded">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-300 text-[10px] uppercase">
                      <tr>
                        <th className="p-2 text-left">Block Type</th>
                        <th className="p-2 text-left">Description</th>
                        <th className="p-2 text-right">Qty</th>
                        <th className="p-2 text-right">Unit Price (Excl. VAT)</th>
                        <th className="p-2 text-right">VAT (15%)</th>
                        <th className="p-2 text-right">Total (Inc. VAT)</th>
                        <th className="p-2 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {draftRows.map((row) => {
                        const qty = Math.max(0, Number(row.quantity) || 0);
                        const uPrice = Math.max(0, Number(row.unit_price) || 0);
                        const sub = qty * uPrice;
                        const vat = sub * VAT_RATE;
                        const incVat = sub + vat;
                        return (
                          <tr key={row.id}>
                            <td className="p-1.5 min-w-[120px]">
                              <select
                                required
                                value={row.hcb_type_id}
                                onChange={(e) => handleRowHcbChange(row.id, e.target.value)}
                                className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold"
                              >
                                <option value="">-- Select HCB Type --</option>
                                {hcbTypes.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.code}
                                  </option>
                                ))}
                                <option value="custom">Custom</option>
                              </select>
                            </td>
                            <td className="p-1.5 min-w-[180px]">
                              <input
                                type="text"
                                value={row.description}
                                onChange={(e) => updateRowField(row.id, "description", e.target.value)}
                                className="app-input h-10 sm:h-8 text-base sm:text-xs"
                              />
                            </td>
                            <td className="p-1.5 min-w-[116px] w-28">
                              <input
                                type="number"
                                min="1"
                                step="any"
                                value={row.quantity}
                                onChange={(e) =>
                                  updateRowField(
                                    row.id,
                                    "quantity",
                                    e.target.value === "" ? "" : Number(e.target.value)
                                  )
                                }
                                className="app-input h-10 sm:h-8 text-base sm:text-xs text-right font-mono font-bold"
                              />
                            </td>
                            <td className="p-1.5 min-w-[132px] w-32">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={row.unit_price}
                                onChange={(e) =>
                                  updateRowField(
                                    row.id,
                                    "unit_price",
                                    e.target.value === "" ? "" : Number(e.target.value)
                                  )
                                }
                                className="app-input h-10 sm:h-8 text-base sm:text-xs text-right font-mono font-bold"
                              />
                            </td>
                            <td className="p-2 text-right tabular-nums text-slate-700 font-semibold whitespace-nowrap">
                              {formatCurrency(vat)}
                            </td>
                            <td className="p-2 text-right tabular-nums font-black text-slate-900 whitespace-nowrap">
                              {formatCurrency(incVat)}
                            </td>
                            <td className="p-1.5 text-center">
                              {draftRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRow(row.id)}
                                  className="px-1.5 py-0.5 rounded border border-slate-300 text-rose-700 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                                >
                                  ×
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Totals Strip */}
              <div className="p-3 rounded border border-slate-300 bg-slate-50 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="flex sm:block items-center justify-between">
                  <span className="text-muted-foreground font-semibold">Subtotal (Before VAT):</span>
                  <p className="font-bold text-sm tabular-nums text-foreground">
                    {formatCurrency(formSummary.subtotal)}
                  </p>
                </div>
                <div className="flex sm:block items-center justify-between">
                  <span className="text-muted-foreground font-semibold">VAT (15%):</span>
                  <p className="font-bold text-sm tabular-nums text-foreground">
                    {formatCurrency(formSummary.totalVat)}
                  </p>
                </div>
                <div className="flex sm:block items-center justify-between sm:text-right">
                  <span className="text-slate-800 font-bold">Total Amount (Inc. VAT):</span>
                  <p className="font-black text-base tabular-nums text-slate-950">
                    {formatCurrency(formSummary.grandTotal)}
                  </p>
                </div>
              </div>

              {/* Transport, Payment Method & Account Number */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="app-label">Transport Pricing *</label>
                  <select
                    required
                    value={transportTerms}
                    onChange={(e) => setTransportTerms(e.target.value as "excluded" | "included" | "")}
                    className="app-input font-bold"
                  >
                    <option value="">-- Select Transport Pricing --</option>
                    <option value="excluded">Price Excludes Transport</option>
                    <option value="included">Price Includes Transport</option>
                  </select>
                  {transportTerms && (
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Prints as: <span className="font-semibold text-foreground">{PROFORMA_TRANSPORT_TEXT[transportTerms]}</span>
                    </p>
                  )}
                </div>
                <div>
                  <label className="app-label">Payment Method (Optional)</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="app-input font-bold"
                  >
                    <option value="">Not Specified</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cash">Cash</option>
                    <option value="Cash or Bank Transfer">Cash or Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="CPO">CPO</option>
                  </select>
                </div>
                <div>
                  <label className="app-label">Account Number (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. CBE 1000123456789"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    className="app-input font-mono font-bold"
                  />
                </div>
              </div>

              {/* Payment Terms & Additional Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Payment Terms (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 50% advance, 50% upon delivery"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Additional Notes (Optional)</label>
                  <input
                    type="text"
                    placeholder="Any additional remarks..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="app-input"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-border bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" type="button" onClick={closeProformaModal}>
                Cancel
              </Button>
              {editingId && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => saveProforma(false, true)}
                  className="font-bold"
                >
                  Save as New
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => saveProforma(false)}
                className="font-bold"
              >
                {editingId ? "Update Offer" : "Save Offer"}
              </Button>
              <Button
                type="button"
                onClick={() => saveProforma(true)}
                className="bg-slate-900 hover:bg-black text-white font-bold"
              >
                {editingId ? "Update & Print" : "Save & Print Proforma"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Proforma Modal */}
      {printingProforma && (
        <ProformaInvoiceModal
          data={printingProforma}
          onClose={() => setPrintingProforma(null)}
        />
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Proforma Invoice?"
        description="Are you sure you want to delete this saved proforma quotation?"
        onConfirm={() => {
          if (deleteId) {
            setProformas((prev) => prev.filter((p) => p.id !== deleteId));
            notifySuccess("Proforma invoice removed.");
            setDeleteId(null);
          }
        }}
      />
    </div>
  );
}
