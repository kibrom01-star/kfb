import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import { Button } from "../common/Button";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import {
  WHT_BEFORE_VAT_THRESHOLD,
  formatCurrency,
  formatDateWithDay,
  formatNumber,
  getNextFsNumber,
  getSaleWhtAmount,
  normalizeEntityKey,
  toGdnDocumentNumber,
  todayISO,
} from "../../lib/format";
import { normalizeDispatchLineItems } from "../../lib/invoiceProgress";
import {
  computeBulkDeliveryTaxPlan,
  type VatPricingConversionMode,
} from "../../lib/taxLedger";
import type { SaleRecord } from "../../types";

export interface DeliveryConversionTarget {
  key: string;
  saleId?: string;
  orderId?: string;
  dispatchId?: string;
}

interface ConvertToTaxSaleModalProps {
  open: boolean;
  onClose: () => void;
  initialTargets?: DeliveryConversionTarget[];
  initialCustomerKey?: string;
  onSuccess?: () => void;
}

interface DeliveryCandidate {
  key: string;
  target: { saleId?: string; orderId?: string; dispatchId?: string };
  referenceNo: string;
  fsNo?: string;
  orderNumber?: string;
  date: string;
  taxInvoiceDate?: string;
  taxBatchId?: string;
  customerKey: string;
  customerName: string;
  customerTin?: string;
  quantity: number;
  totalPrice: number;
  grossTotal: number;
  withVat: boolean;
  hasTaxAttachment: boolean;
  withWht: boolean;
  paidAmount: number;
  pseudoSale: SaleRecord;
}

export function ConvertToTaxSaleModal({
  open,
  onClose,
  initialTargets,
  initialCustomerKey,
  onSuccess,
}: ConvertToTaxSaleModalProps) {
  const {
    sales = [],
    orders = [],
    manualVatSales = [],
    customers = [],
    hcbTypes = [],
    getSalePaymentSummary,
    convertDeliveryInvoicesToTaxSales,
  } = useData();

  const [customerFilter, setCustomerFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [includeAlreadyAttached, setIncludeAlreadyAttached] = useState<boolean>(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const [fsNo, setFsNo] = useState<string>("");
  const [taxInvoiceDate, setTaxInvoiceDate] = useState<string>(todayISO());
  const [customerTin, setCustomerTin] = useState<string>("");
  const pricingMode: VatPricingConversionMode = "included";
  const [withWht, setWithWht] = useState<boolean>(false);

  // Build normalized candidate list across Inc-VAT direct sales & order dispatches only
  const candidates = useMemo<DeliveryCandidate[]>(() => {
    const list: DeliveryCandidate[] = [];

    for (const s of sales) {
      if ((Number(s.quantity) || 0) <= 0 && (Number(s.total_price) || 0) <= 0) {
        continue; // Skip advance-deposit placeholder records
      }
      if (!s.with_vat) {
        continue; // Bulk Tax Changer only applies to sales sold with Inc. VAT
      }
      const linkedOrder = orders.find(
        (o) =>
          Boolean(o.sale_invoice_no && s.invoice_no && o.sale_invoice_no === s.invoice_no) ||
          o.dispatches?.some(
            (d) =>
              d.created_sale_id === s.id ||
              Boolean(d.sale_invoice_no && s.invoice_no && d.sale_invoice_no === s.invoice_no)
          )
      );
      const matchedCust = customers.find(
        (c) =>
          (s.customer_id && c.id === s.customer_id) ||
          normalizeEntityKey(c.name) === normalizeEntityKey(s.customer_name)
      );
      const whtAmt = getSaleWhtAmount(s);
      const gross = (Number(s.total_price) || 0) + whtAmt;
      const payment = getSalePaymentSummary(s.id);
      const refNo = toGdnDocumentNumber(s.invoice_no) || s.invoice_no;

      list.push({
        key: `sale:${s.id}`,
        target: { saleId: s.id },
        referenceNo: refNo,
        fsNo: s.fs_no,
        orderNumber: linkedOrder?.order_number,
        date: s.date,
        taxInvoiceDate: s.tax_invoice_date,
        taxBatchId: s.tax_batch_id,
        customerKey: normalizeEntityKey(matchedCust?.name || s.customer_name) || "walkin",
        customerName: matchedCust?.name || s.customer_name || "Customer",
        customerTin: s.customer_tin || linkedOrder?.customer_tin || matchedCust?.tin,
        quantity: Number(s.quantity) || 0,
        totalPrice: Number(s.total_price) || 0,
        grossTotal: gross,
        withVat: Boolean(s.with_vat),
        hasTaxAttachment: s.has_tax_attachment !== false,
        withWht: Boolean(s.with_wht && whtAmt > 0),
        paidAmount: payment.paid,
        pseudoSale: s,
      });
    }

    // Legacy standalone dispatches not yet backed by a SaleRecord
    for (const o of orders) {
      const matchedCust = customers.find(
        (c) =>
          (o.customer_id && c.id === o.customer_id) ||
          normalizeEntityKey(c.name) === normalizeEntityKey(o.customer_name)
      );
      for (const d of o.dispatches || []) {
        const alreadyInSales = sales.some(
          (s) =>
            (d.created_sale_id && s.id === d.created_sale_id) ||
            Boolean(d.sale_invoice_no && s.invoice_no === d.sale_invoice_no)
        );
        if (alreadyInSales) continue;
        const lines = normalizeDispatchLineItems(d, o);
        const qty = lines.reduce((sum, li) => sum + li.quantity, 0) || Number(d.quantity) || 0;
        const gross = lines.reduce((sum, li) => sum + li.quantity * li.unit_price, 0);
        const avgPrice = qty > 0 ? Math.round((gross / qty) * 100) / 100 : Number(d.unit_price || o.unit_price) || 34;
        const refNo =
          toGdnDocumentNumber(d.sale_invoice_no) ||
          `${o.order_number}-T${d.trip_number || 1}`;
        const dispVat = Boolean(d.with_vat ?? o.with_vat);
        if (!dispVat) continue; // Bulk Tax Changer only applies to dispatches sold with Inc. VAT
        const dispHasAttachment = (d.has_tax_attachment ?? o.has_tax_attachment) !== false;
        const dispWht = Boolean(dispVat && (d.with_wht ?? o.with_wht));

        const pseudoSale: SaleRecord = {
          id: `disp:${o.id}:${d.id}`,
          invoice_no: refNo,
          fs_no: d.fs_no,
          date: d.date,
          customer_id: o.customer_id,
          customer_name: matchedCust?.name || o.customer_name,
          customer_tin: o.customer_tin || matchedCust?.tin,
          machine_id: d.machine_id,
          hcb_type_id: d.hcb_type_id || o.hcb_type_id,
          quantity: qty,
          unit_price: avgPrice,
          items: lines.map((li) => ({
            hcb_type_id: li.hcb_type_id,
            quantity: li.quantity,
            unit_price: li.unit_price,
            machine_id: li.machine_id,
          })),
          total_price: gross,
          with_vat: dispVat,
          with_wht: dispWht,
          wht_amount: Number(d.wht_amount) || 0,
          loading_status: d.loading_status || "Not Loaded by Labour",
          site_delivery: Boolean(d.site_delivery),
          created_at: d.created_at || o.created_at,
        };

        list.push({
          key: `disp:${o.id}:${d.id}`,
          target: { orderId: o.id, dispatchId: d.id },
          referenceNo: refNo,
          fsNo: d.fs_no,
          orderNumber: o.order_number,
          date: d.date,
          taxInvoiceDate: d.tax_invoice_date,
          taxBatchId: d.tax_batch_id,
          customerKey: normalizeEntityKey(matchedCust?.name || o.customer_name) || "walkin",
          customerName: matchedCust?.name || o.customer_name || "Customer",
          customerTin: o.customer_tin || matchedCust?.tin,
          quantity: qty,
          totalPrice: gross,
          grossTotal: gross,
          withVat: dispVat,
          hasTaxAttachment: dispHasAttachment,
          withWht: dispWht,
          paidAmount: Number(d.paid_amount) || 0,
          pseudoSale,
        });
      }
    }

    return list.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [sales, orders, customers, getSalePaymentSummary]);

  const suggestedFsNo = useMemo(
    () => getNextFsNumber(sales, orders, manualVatSales),
    [sales, orders, manualVatSales]
  );

  // Initialize form state each time the modal opens
  useEffect(() => {
    if (!open) return;

    const initialTargetIds = new Set(
      (initialTargets || []).flatMap((t) => [
        t.key,
        t.saleId ? `sale:${t.saleId}` : "",
        t.orderId && t.dispatchId ? `disp:${t.orderId}:${t.dispatchId}` : "",
      ]).filter(Boolean)
    );

    const matched = candidates.filter((c) => initialTargetIds.has(c.key));
    const initialKeys = matched.map((c) => c.key);

    setSelectedKeys(initialKeys);
    setSearchQuery("");

    const uniqueCustKeys = Array.from(new Set(matched.map((c) => c.customerKey)));
    if (uniqueCustKeys.length === 1) {
      setCustomerFilter(uniqueCustKeys[0]);
    } else if (initialCustomerKey) {
      setCustomerFilter(initialCustomerKey);
    } else {
      setCustomerFilter("all");
    }

    const anyAlreadyAttached = matched.some((c) => c.hasTaxAttachment);
    setIncludeAlreadyAttached(anyAlreadyAttached);

    const preFs = matched.find((c) => c.fsNo?.trim())?.fsNo?.trim();
    setFsNo(preFs || suggestedFsNo);

    const preTaxDate = matched.find((c) => c.taxInvoiceDate?.trim())?.taxInvoiceDate?.trim();
    setTaxInvoiceDate(preTaxDate || todayISO());

    const preTin = matched.find((c) => c.customerTin?.trim())?.customerTin?.trim() || "";
    setCustomerTin(preTin);

    const preWht = matched.some((c) => c.withWht);
    setWithWht(preWht);
  }, [open, initialTargets, initialCustomerKey, candidates, suggestedFsNo]);

  // Escape key handler
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const customerOptions = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; tin?: string; pendingTaxCount: number; totalCount: number }
    >();
    for (const c of candidates) {
      const existing = map.get(c.customerKey);
      if (existing) {
        existing.totalCount += 1;
        if (!c.hasTaxAttachment) existing.pendingTaxCount += 1;
        if (!existing.tin && c.customerTin) existing.tin = c.customerTin;
      } else {
        map.set(c.customerKey, {
          key: c.customerKey,
          name: c.customerName,
          tin: c.customerTin,
          pendingTaxCount: c.hasTaxAttachment ? 0 : 1,
          totalCount: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [candidates]);

  const selectedKeySet = useMemo(() => new Set(selectedKeys), [selectedKeys]);

  const visibleCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((c) => {
      const isSelected = selectedKeySet.has(c.key);
      if (customerFilter !== "all" && c.customerKey !== customerFilter && !isSelected) {
        return false;
      }
      if (!includeAlreadyAttached && c.hasTaxAttachment && !isSelected) {
        return false;
      }
      if (q) {
        const hit =
          c.referenceNo.toLowerCase().includes(q) ||
          c.customerName.toLowerCase().includes(q) ||
          (c.orderNumber && c.orderNumber.toLowerCase().includes(q)) ||
          (c.fsNo && c.fsNo.toLowerCase().includes(q)) ||
          c.date.toLowerCase().includes(q);
        if (!hit && !isSelected) return false;
      }
      return true;
    });
  }, [candidates, customerFilter, includeAlreadyAttached, searchQuery, selectedKeySet]);

  const selectedCandidates = useMemo(
    () => candidates.filter((c) => selectedKeySet.has(c.key)),
    [candidates, selectedKeySet]
  );

  const effectivePricingMode: VatPricingConversionMode = pricingMode;

  const livePlan = useMemo(
    () =>
      computeBulkDeliveryTaxPlan({
        sales: selectedCandidates.map((c) => c.pseudoSale),
        withVat: true,
        withWht,
        pricingMode: effectivePricingMode,
      }),
    [selectedCandidates, withWht, effectivePricingMode]
  );

  // Sync TIN automatically when filtering/selecting a customer if TIN box is empty
  const handleCustomerFilterChange = (nextKey: string) => {
    setCustomerFilter(nextKey);
    if (nextKey !== "all") {
      const match = customerOptions.find((o) => o.key === nextKey);
      if (match?.tin && !customerTin.trim()) {
        setCustomerTin(match.tin);
      }
    }
  };

  const toggleSelection = (cand: DeliveryCandidate) => {
    setSelectedKeys((prev) => {
      const exists = prev.includes(cand.key);
      if (exists) {
        return prev.filter((k) => k !== cand.key);
      }
      if (!customerTin.trim() && cand.customerTin) {
        setCustomerTin(cand.customerTin);
      }
      return [...prev, cand.key];
    });
  };

  const handleSelectAllVisible = () => {
    const visibleKeys = visibleCandidates.map((c) => c.key);
    setSelectedKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    if (!customerTin.trim()) {
      const firstTin = visibleCandidates.find((c) => c.customerTin?.trim())?.customerTin;
      if (firstTin) setCustomerTin(firstTin);
    }
  };

  const handleClearSelection = () => {
    setSelectedKeys([]);
  };

  const totalAlreadyPaid = useMemo(
    () => selectedCandidates.reduce((sum, c) => sum + c.paidAmount, 0),
    [selectedCandidates]
  );

  const distinctSelectedCustomers = useMemo(
    () => Array.from(new Set(selectedCandidates.map((c) => c.customerName))),
    [selectedCandidates]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCandidates.length === 0) return;

    const ok = convertDeliveryInvoicesToTaxSales({
      targets: selectedCandidates.map((c) => c.target),
      fs_no: fsNo.trim() || undefined,
      tax_invoice_date: taxInvoiceDate || todayISO(),
      with_vat: true,
      with_wht: livePlan.isWhtEligible && withWht,
      vat_pricing_mode: effectivePricingMode,
      customer_tin: customerTin.trim() || undefined,
    });
    if (ok) {
      onSuccess?.();
      onClose();
    }
  };

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-popup w-full max-w-4xl my-auto max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded border border-slate-400 text-foreground overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-border bg-slate-50 dark:bg-slate-800/60 shrink-0">
          <div>
            <h3 className="text-base font-black text-foreground">
              Bulk Tax Changer (Inc-VAT Sales → Tax Ledger)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Select one or multiple sales sold with Inc. VAT, assign official FS No # &amp; attachment status, and post directly to the Tax Ledger without duplicating stock or revenue.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            Close
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left Column: Select Delivery Trips */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black uppercase tracking-wide text-foreground">
                  1. Select Inc-VAT Sales ({selectedCandidates.length} selected)
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={includeAlreadyAttached}
                    onChange={(e) => setIncludeAlreadyAttached(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-slate-900"
                  />
                  Include VAT sales already in Tax Ledger
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={customerFilter}
                  onChange={(e) => handleCustomerFilterChange(e.target.value)}
                  className="app-input h-9 text-xs font-bold"
                >
                  <option value="all">All Inc-VAT Customers ({candidates.length})</option>
                  {customerOptions.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name} ({c.pendingTaxCount} unattached / {c.totalCount} Inc-VAT)
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter GDN #, Order #, date..."
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-muted-foreground">
                  Showing {visibleCandidates.length} deliver{visibleCandidates.length === 1 ? "y" : "ies"}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSelectAllVisible}
                    disabled={visibleCandidates.length === 0}
                    className="px-2 py-0.5 rounded border border-border font-bold text-foreground hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    Select All Visible
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    disabled={selectedCandidates.length === 0}
                    className="px-2 py-0.5 rounded border border-border font-bold text-muted-foreground hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="border border-border rounded-lg overflow-hidden max-h-[340px] overflow-y-auto divide-y divide-border/60">
                {visibleCandidates.length === 0 ? (
                  <div className="p-6 text-center text-muted-foreground">
                    {includeAlreadyAttached
                      ? "No Inc-VAT delivery invoices match your filter."
                      : "No unattached Inc-VAT sales match your filter. Enable 'Include VAT sales already in Tax Ledger' to re-group or update FS #."}
                  </div>
                ) : (
                  visibleCandidates.map((cand) => {
                    const checked = selectedKeySet.has(cand.key);
                    const hcbCode =
                      hcbTypes.find((t) => t.id === cand.pseudoSale.hcb_type_id)?.code || "HCB";
                    return (
                      <label
                        key={cand.key}
                        className={`flex items-start justify-between gap-3 p-2.5 cursor-pointer transition ${
                          checked
                            ? "bg-emerald-50/70 dark:bg-emerald-950/30"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelection(cand)}
                            className="mt-0.5 w-4 h-4 rounded accent-slate-900 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-black text-foreground">
                                {cand.referenceNo}
                              </span>
                              {cand.orderNumber && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-900 text-white">
                                  {cand.orderNumber}
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                VAT Incl.{cand.fsNo ? ` · ${cand.fsNo}` : ""}
                              </span>
                              {cand.hasTaxAttachment ? (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                                  In Tax Ledger
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                  No Attachment
                                </span>
                              )}
                            </div>
                            <p className="font-bold text-foreground truncate mt-0.5">
                              {cand.customerName}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {formatDateWithDay(cand.date)} · {formatNumber(cand.quantity)} pcs ({hcbCode})
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-black tabular-nums text-foreground">
                            {formatCurrency(cand.grossTotal)}
                          </p>
                          <p className="text-[10px] text-muted-foreground tabular-nums">
                            Paid {formatCurrency(cand.paidAmount)}
                          </p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Column: Official Invoice Details & Live Calculation */}
            <div className="lg:col-span-5 space-y-3">
              <span className="text-xs font-black uppercase tracking-wide text-foreground block">
                2. Bulk VAT Invoice &amp; Tax Details
              </span>

              {distinctSelectedCustomers.length > 1 && (
                <div className="p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-semibold">
                  Note: You selected deliveries from {distinctSelectedCustomers.length} different customers ({distinctSelectedCustomers.join(", ")}). Check if they should be on separate FS invoices.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="app-label">Commercial Inv (FS No #)</label>
                  <input
                    type="text"
                    value={fsNo}
                    onChange={(e) => setFsNo(e.target.value)}
                    placeholder="e.g. FS-000001"
                    className="app-input font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Customer TIN</label>
                  <input
                    type="text"
                    value={customerTin}
                    onChange={(e) => setCustomerTin(e.target.value)}
                    placeholder="10-digit TIN (Optional)"
                    className="app-input font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <EthiopianDateInput
                  label="Tax / VAT Invoice Date (Tax Ledger Period) *"
                  required
                  value={taxInvoiceDate}
                  onChange={setTaxInvoiceDate}
                />
                <p className="text-[10px] text-muted-foreground mt-1">
                  Original physical delivery &amp; yard stock dates stay unchanged; Tax Ledger posts this invoice under this Ethiopian tax month.
                </p>
              </div>

              {/* VAT Pricing Mode (Locked to VAT Included for Inc-VAT sales) */}
              <div className="space-y-1 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-border">
                <span className="text-[11px] font-black uppercase text-foreground block">
                  VAT Pricing Basis (Inc. VAT Sales)
                </span>
                <p className="text-[11px] font-bold text-foreground">
                  Price Already Includes 15% VAT
                </p>
                <p className="text-[10px] text-muted-foreground">
                  Keeps agreed gross price unchanged, extracts 15/115 Output VAT, and attaches the official FS invoice to the Tax Ledger.
                </p>
              </div>

              {/* WHT Option */}
              <div
                className={`p-2.5 rounded-lg border ${
                  livePlan.isWhtEligible
                    ? "border-amber-300 bg-amber-50/70 dark:bg-amber-950/20"
                    : "border-border bg-slate-50/70"
                }`}
              >
                <label
                  className={`flex items-start gap-2 ${
                    livePlan.isWhtEligible ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!livePlan.isWhtEligible}
                    checked={livePlan.isWhtEligible && withWht}
                    onChange={(e) => setWithWht(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-slate-900"
                  />
                  <div>
                    <span className="font-bold text-foreground block">
                      Deduct 3% Withholding Tax (WHT Receivable)
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {livePlan.isWhtEligible
                        ? `Combined Before-VAT (${formatCurrency(livePlan.beforeVat)}) meets the ${formatCurrency(WHT_BEFORE_VAT_THRESHOLD)} threshold.`
                        : `Requires ${formatCurrency(WHT_BEFORE_VAT_THRESHOLD)}+ combined Before-VAT${selectedCandidates.length > 0 ? ` (currently ${formatCurrency(livePlan.beforeVat)})` : ""}.`}
                    </span>
                  </div>
                </label>
              </div>

              {/* Live Calculation Summary */}
              <div className="p-3.5 rounded-lg bg-slate-900 text-white space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Selected Deliveries</span>
                  <span className="font-mono font-bold text-white">
                    {livePlan.saleCount} GDN{livePlan.saleCount === 1 ? "" : "s"} ·{" "}
                    {formatNumber(livePlan.totalBlocks)} blks
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Original Delivery Total</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(livePlan.originalTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Before VAT (Tax Base)</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(livePlan.beforeVat)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
                  <span>(+) Output VAT (15% → Tax Ledger)</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(livePlan.vatAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200 border-t border-white/15 pt-1.5">
                  <span>Gross Official Total (Incl. VAT)</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(livePlan.grossTotal)}
                  </span>
                </div>
                {livePlan.whtAmount > 0 && (
                  <div className="flex items-center justify-between text-xs font-bold text-amber-300">
                    <span>(−) 3% WHT Receivable Credit</span>
                    <span className="font-mono tabular-nums">
                      −{formatCurrency(livePlan.whtAmount)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-sm font-black border-t border-white/25 pt-1.5">
                  <span>Net Customer Payable</span>
                  <span className="font-mono tabular-nums text-white">
                    {formatCurrency(livePlan.netTotal)}
                  </span>
                </div>
                {selectedCandidates.length > 0 && totalAlreadyPaid > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-slate-300 pt-0.5">
                    <span>Already Paid ({formatCurrency(totalAlreadyPaid)})</span>
                    <span className="font-mono font-bold text-emerald-300">
                      {livePlan.netTotal - totalAlreadyPaid >= 0
                        ? `Bal: ${formatCurrency(livePlan.netTotal - totalAlreadyPaid)}`
                        : `Overpaid/Credit: ${formatCurrency(totalAlreadyPaid - livePlan.netTotal)}`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={selectedCandidates.length === 0}
              className="bg-slate-900 hover:bg-black text-white font-bold"
            >
              {selectedCandidates.length > 1
                ? `Issue Bulk Tax Invoice (${selectedCandidates.length} GDNs)`
                : "Attach & Post to Tax Ledger"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
