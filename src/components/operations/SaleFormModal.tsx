import React, { useEffect, useMemo, useState } from "react";
import { useData } from "../../context/DataContext";
import type { CustomerOrder, PaymentMethod, SaleItem } from "../../types";
import { Button } from "../common/Button";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import { AutocompleteInput } from "../common/AutocompleteInput";
import { LoadedByField } from "../common/LoadedByField";
import {
  calculateSaleTaxBreakdown,
  formatCurrency,
  formatNumber,
  getCustomerInvoicePrefix,
  getNextCustomerInvoiceNumber,
  getNextFsNumber,
  isBeforeVatWhtEligible,
  normalizeEntityKey,
  todayISO,
  WHT_BEFORE_VAT_THRESHOLD,
} from "../../lib/format";
import { buildSavedCustomerSuggestions, type SavedCustomerSuggestion } from "../../lib/entitySuggestions";
import { buildOrderProgressByType, projectOrderAfterDispatch } from "../../lib/invoiceProgress";
import { clearDraft, saveDraft } from "../../lib/draftStorage";
import type { DeliveryInvoiceData } from "./DeliveryInvoiceModal";

export type SaleFormLineItem = {
  hcb_type_id: string;
  machine_id: string;
  quantity: number | "";
  unit_price: number | "";
};

export interface SaleFormData {
  invoice_no: string;
  fs_no: string;
  date: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_tin: string;
  machine_id: string;
  items: SaleFormLineItem[];
  with_vat: boolean;
  has_tax_attachment: boolean;
  with_wht: boolean;
  payment_status: "full" | "partial" | "unpaid" | "";
  paid_amount: number | "";
  payment_method: PaymentMethod | "";
  loading_status: "Loaded by Labour" | "Not Loaded by Labour";
  loaded_by: string;
  driver_name: string;
  truck_plate: string;
  dispatcher_name: string;
  delivery_location: string;
  notes: string;
}

export interface EditingDispatchTarget {
  orderId: string;
  dispatchId: string;
  orderNumber: string;
  tripNumber: number;
}

export function createEmptySaleFormData(): SaleFormData {
  return {
    invoice_no: "",
    fs_no: "",
    date: todayISO(),
    customer_id: "",
    customer_name: "",
    customer_phone: "",
    customer_tin: "",
    machine_id: "",
    items: [
      {
        hcb_type_id: "",
        machine_id: "",
        quantity: "",
        unit_price: "",
      },
    ],
    with_vat: false,
    has_tax_attachment: false,
    with_wht: false,
    payment_status: "",
    paid_amount: "",
    payment_method: "",
    loading_status: "Not Loaded by Labour",
    loaded_by: "",
    driver_name: "",
    truck_plate: "",
    dispatcher_name: "Rozi",
    delivery_location: "",
    notes: "",
  };
}

interface SaleFormModalProps {
  open: boolean;
  onClose: () => void;
  onGeneratedInvoice?: (invoice: DeliveryInvoiceData) => void;
  editingSaleId?: string | null;
  editingOldStockMap?: Record<string, number> | null;
  editingDispatchTarget?: EditingDispatchTarget | null;
  initialFormData?: SaleFormData | null;
  draftRestored?: boolean;
  invoiceManuallyEditedInitial?: boolean;
}

export function SaleFormModal({
  open,
  onClose,
  onGeneratedInvoice,
  editingSaleId = null,
  editingOldStockMap = null,
  editingDispatchTarget = null,
  initialFormData = null,
  draftRestored = false,
  invoiceManuallyEditedInitial = false,
}: SaleFormModalProps) {
  const {
    sales = [],
    orders = [],
    manualVatSales = [],
    customers,
    machines,
    hcbTypes,
    getHcbStock,
    createSale,
    updateSale,
    updateOrderDispatch,
  } = useData();

  const [formData, setFormData] = useState<SaleFormData>(() =>
    initialFormData || createEmptySaleFormData()
  );
  const [invoiceManuallyEdited, setInvoiceManuallyEdited] = useState<boolean>(
    invoiceManuallyEditedInitial
  );
  const [draftRecovered, setDraftRecovered] = useState<boolean>(draftRestored);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormData(initialFormData || createEmptySaleFormData());
    setInvoiceManuallyEdited(Boolean(invoiceManuallyEditedInitial));
    setDraftRecovered(Boolean(draftRestored));
    setFormError(null);
  }, [open, initialFormData, invoiceManuallyEditedInitial, draftRestored]);

  useEffect(() => {
    if (!open) return;
    saveDraft(
      "sale_form",
      {
        editingSaleId,
        editingOldStockMap,
        editingDispatchTarget,
        formData,
      },
      {
        isOpen: true,
        summary: formData.customer_name.trim() || formData.invoice_no || "Draft",
      }
    );
  }, [open, editingSaleId, editingOldStockMap, editingDispatchTarget, formData]);

  const handleClose = () => {
    clearDraft("sale_form");
    setFormError(null);
    setDraftRecovered(false);
    onClose();
  };

  // Available stock for a specific machine & HCB type (restoring previous qty when editing same machine+type)
  const getAvailableStockForType = (machineId: string, hcbTypeId: string) => {
    if (!hcbTypeId) return 0;
    const base = getHcbStock(machineId, hcbTypeId);
    const restored = editingOldStockMap?.[`${machineId}|${hcbTypeId}`] || 0;
    return base + restored;
  };

  const liveTotalQty = useMemo(() => {
    return formData.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
  }, [formData.items]);

  const liveGrossTotal = useMemo(() => {
    return formData.items.reduce(
      (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0),
      0
    );
  }, [formData.items]);

  const liveTaxBreakdown = useMemo(() => {
    return calculateSaleTaxBreakdown(liveGrossTotal, formData.with_vat, formData.with_wht);
  }, [liveGrossTotal, formData.with_vat, formData.with_wht]);

  const liveTotalPrice = liveTaxBreakdown.netTotal;

  const suggestedFsNo = useMemo(
    () => getNextFsNumber(sales, orders, manualVatSales),
    [sales, orders, manualVatSales]
  );

  const savedCustomerSuggestions = useMemo(
    () => buildSavedCustomerSuggestions({ customers, sales, orders }),
    [customers, sales, orders]
  );

  const allKnownSaleCodes = useMemo(
    () => [
      ...sales.map((s) => s.invoice_no),
      ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
    ],
    [sales, orders]
  );

  const applyCustomerSuggestion = (suggestion: SavedCustomerSuggestion) => {
    setFormData((prev) => ({
      ...prev,
      invoice_no:
        !editingSaleId && !editingDispatchTarget && !invoiceManuallyEdited
          ? getNextCustomerInvoiceNumber(allKnownSaleCodes, suggestion.name, 3, customers)
          : prev.invoice_no,
      customer_id: suggestion.customerId || "new",
      customer_name: suggestion.name,
      customer_phone: suggestion.phone || prev.customer_phone,
      customer_tin: suggestion.tin || prev.customer_tin,
      delivery_location: suggestion.address || prev.delivery_location,
      truck_plate: suggestion.truck_plate || prev.truck_plate,
      driver_name: suggestion.driver_name || prev.driver_name,
    }));
  };

  const handleCustomerChange = (custId: string) => {
    if (!custId || custId === "new") {
      setFormData((prev) => ({
        ...prev,
        invoice_no:
          !editingSaleId && !editingDispatchTarget && !invoiceManuallyEdited
            ? ""
            : prev.invoice_no,
        customer_id: custId,
        customer_name: "",
        customer_phone: "",
        customer_tin: "",
      }));
      return;
    }
    const found = customers.find((c) => c.id === custId);
    if (found) {
      const enriched = savedCustomerSuggestions.find(
        (s) =>
          s.customerId === found.id ||
          normalizeEntityKey(s.name) === normalizeEntityKey(found.name)
      );
      setFormData((prev) => ({
        ...prev,
        invoice_no:
          !editingSaleId && !editingDispatchTarget && !invoiceManuallyEdited
            ? getNextCustomerInvoiceNumber(allKnownSaleCodes, found.name, 3, customers)
            : prev.invoice_no,
        customer_id: found.id,
        customer_name: found.name,
        customer_phone: enriched?.phone || found.phone || "",
        customer_tin: enriched?.tin || found.tin || "",
        delivery_location: enriched?.address || found.address || prev.delivery_location,
        truck_plate: enriched?.truck_plate || found.truck_plate || prev.truck_plate,
        driver_name: enriched?.driver_name || found.driver_name || prev.driver_name,
      }));
    }
  };

  const handleAddSaleItem = () => {
    setFormData((prev) => {
      if (prev.items.length >= 4) return prev;
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            hcb_type_id: "",
            machine_id: "",
            quantity: "",
            unit_price: "",
          },
        ],
      };
    });
  };

  const handleRemoveSaleItem = (index: number) => {
    setFormData((prev) => {
      if (prev.items.length <= 1) return prev;
      return {
        ...prev,
        items: prev.items.filter((_, idx) => idx !== index),
      };
    });
  };

  const handleUpdateSaleItem = (index: number, patch: Partial<SaleFormLineItem>) => {
    setFormData((prev) => {
      const nextItems = prev.items.map((it, idx) => {
        if (idx !== index) return it;
        const updated = { ...it, ...patch };
        if (patch.hcb_type_id !== undefined && patch.unit_price === undefined) {
          if (patch.hcb_type_id === "") {
            updated.unit_price = "";
          } else {
            const found = hcbTypes.find((t) => t.id === patch.hcb_type_id);
            if (found) updated.unit_price = found.default_price;
          }
        }
        return updated;
      });
      return { ...prev, items: nextItems };
    });
  };

  const handleCreateSaleSubmit = (e?: React.FormEvent, shouldPrint = true) => {
    e?.preventDefault();
    setFormError(null);

    if (!formData.customer_name.trim()) {
      setFormError("Customer Name is required.");
      return;
    }

    if (formData.items.length === 0 || formData.items.length > 4) {
      setFormError("Please add between 1 and 4 block types to this invoice.");
      return;
    }

    for (let i = 0; i < formData.items.length; i++) {
      const row = formData.items[i];
      if (!row.hcb_type_id) {
        setFormError(`Please select a block type for Item #${i + 1}.`);
        return;
      }
      if (!(row.machine_id || formData.machine_id)) {
        setFormError(`Please select a source machine line for Item #${i + 1}.`);
        return;
      }
      const q = Number(row.quantity);
      if (!q || q <= 0) {
        setFormError(`Please enter a valid quantity greater than 0 for Item #${i + 1}.`);
        return;
      }
    }

    if (!formData.payment_status) {
      setFormError("Please select Payment Terms.");
      return;
    }
    if (formData.payment_status !== "unpaid" && !formData.payment_method) {
      setFormError("Please select a Payment Method.");
      return;
    }

    const fallbackMachineId = formData.machine_id || "";
    const resolvedItems: SaleItem[] = formData.items.map((it) => ({
      hcb_type_id: it.hcb_type_id,
      quantity: Number(it.quantity) || 0,
      unit_price: Number(it.unit_price) || 0,
      machine_id: it.machine_id || fallbackMachineId,
    }));
    const primaryMachineId = resolvedItems[0]?.machine_id || fallbackMachineId;
    const resolvedPaymentStatus = formData.payment_status;
    const resolvedPaymentMethod = (formData.payment_method || "Cash") as PaymentMethod;
    const effectiveWithWht = Boolean(
      formData.with_vat && formData.with_wht && liveTaxBreakdown.whtAmount > 0
    );

    const qty = liveTotalQty;
    const totalAmount = liveTotalPrice;
    const avgUnitPrice =
      resolvedItems.length === 1
        ? resolvedItems[0].unit_price
        : qty > 0
        ? Math.round((liveGrossTotal / qty) * 100) / 100
        : resolvedItems[0].unit_price;

    const actualPaid =
      resolvedPaymentStatus === "full"
        ? totalAmount
        : resolvedPaymentStatus === "partial"
        ? Math.min(totalAmount, Math.max(0, Number(formData.paid_amount) || 0))
        : 0;

    const buildSavedInvoiceData = (
      orderMeta?: {
        orderNumber?: string;
        tripNumber?: number;
        order?: CustomerOrder;
        dispatchId?: string;
      }
    ): DeliveryInvoiceData => {
      const primaryHcb = hcbTypes.find((t) => t.id === resolvedItems[0].hcb_type_id);
      const projectedOrder = orderMeta?.order
        ? projectOrderAfterDispatch(orderMeta.order, resolvedItems, orderMeta.dispatchId)
        : undefined;
      const orderProgressByType = projectedOrder
        ? buildOrderProgressByType(
            projectedOrder,
            hcbTypes,
            resolvedItems.map((it) => it.hcb_type_id)
          )
        : undefined;
      const matchedCust = customers.find(
        (c) =>
          c.id === formData.customer_id ||
          normalizeEntityKey(c.name) === normalizeEntityKey(formData.customer_name)
      );
      const orderRemainingQty = projectedOrder
        ? Math.max(
            0,
            (Number(projectedOrder.quantity) || 0) -
              (Number(projectedOrder.dispatched_quantity) || 0)
          )
        : undefined;

      const resolvedInvoiceNo =
        formData.invoice_no.trim() ||
        getNextCustomerInvoiceNumber(
          sales.map((s) => s.invoice_no),
          formData.customer_name,
          3,
          customers
        );

      return {
        invoiceNo: resolvedInvoiceNo || getCustomerInvoicePrefix(formData.customer_name, customers),
        fsNo: formData.fs_no.trim() || undefined,
        orderNumber: orderMeta?.orderNumber,
        tripNumber: orderMeta?.tripNumber,
        date: formData.date,
        customerName: formData.customer_name.trim(),
        customerPhone: formData.customer_phone.trim() || matchedCust?.phone || undefined,
        customerTin: formData.customer_tin.trim() || matchedCust?.tin || undefined,
        deliveryLocation: formData.delivery_location.trim() || undefined,
        hcbTypeCode: primaryHcb?.code,
        hcbTypeName: primaryHcb?.name,
        hcbDescription: primaryHcb?.description,
        quantity: qty,
        unitPrice: avgUnitPrice,
        totalPrice: totalAmount,
        grossTotal: liveTaxBreakdown.grossTotal,
        withVat: Boolean(formData.with_vat),
        withWht: effectiveWithWht,
        whtAmount: liveTaxBreakdown.whtAmount,
        items: resolvedItems.map((r) => {
          const rHcb = hcbTypes.find((t) => t.id === r.hcb_type_id);
          const rMach = machines.find((m) => m.id === (r.machine_id || formData.machine_id));
          return {
            hcbTypeCode: rHcb?.code || "HCB",
            hcbTypeName: rHcb?.name,
            hcbDescription: rHcb?.description,
            machineCode: rMach?.code || (r.machine_id || formData.machine_id)?.toUpperCase(),
            quantity: r.quantity,
            unitPrice: r.unit_price,
            totalPrice: r.quantity * r.unit_price,
          };
        }),
        remainingQty: orderRemainingQty,
        orderTotalQty: projectedOrder?.quantity,
        orderProgressByType,
        truckPlate: formData.truck_plate.trim() || undefined,
        driverName: formData.driver_name.trim() || undefined,
        dispatcherName: formData.dispatcher_name.trim() || "Rozi",
        notes: formData.notes,
      };
    };

    const submitInvoiceNo =
      formData.invoice_no.trim() ||
      getNextCustomerInvoiceNumber(
        sales.map((s) => s.invoice_no),
        formData.customer_name,
        3,
        customers
      );

    if (editingDispatchTarget) {
      const dispatchItem = resolvedItems[0];
      const linkedOrder = orders.find((o) => o.id === editingDispatchTarget.orderId);
      const ok = updateOrderDispatch(
        editingDispatchTarget.orderId,
        editingDispatchTarget.dispatchId,
        {
          date: formData.date,
          machine_id: primaryMachineId,
          hcb_type_id: dispatchItem.hcb_type_id,
          quantity: qty,
          items: resolvedItems.map((it) => ({
            hcb_type_id: it.hcb_type_id,
            quantity: it.quantity,
            machine_id: it.machine_id || primaryMachineId,
            unit_price: it.unit_price,
          })),
          unit_price: avgUnitPrice,
          with_vat: Boolean(formData.with_vat),
          has_tax_attachment: formData.with_vat ? Boolean(formData.has_tax_attachment) : undefined,
          with_wht: effectiveWithWht,
          sale_invoice_no: submitInvoiceNo,
          fs_no: formData.fs_no.trim(),
          loading_status: formData.loading_status,
          loaded_by:
            formData.loading_status === "Loaded by Labour"
              ? formData.loaded_by.trim() || undefined
              : undefined,
          driver_name: formData.driver_name.trim() || undefined,
          truck_plate: formData.truck_plate.trim() || undefined,
          dispatcher_name: formData.dispatcher_name.trim() || "Rozi",
          delivery_location: formData.delivery_location.trim(),
          notes: formData.notes,
          paymentConfig: {
            payment_status: resolvedPaymentStatus,
            paid_amount: actualPaid,
            payment_method: resolvedPaymentMethod,
          },
        }
      );
      if (ok) {
        if (shouldPrint) {
          onGeneratedInvoice?.(
            buildSavedInvoiceData({
              orderNumber: editingDispatchTarget.orderNumber,
              tripNumber: editingDispatchTarget.tripNumber,
              order: linkedOrder,
              dispatchId: editingDispatchTarget.dispatchId,
            })
          );
        }
        handleClose();
      }
      return;
    }

    if (editingSaleId) {
      const ok = updateSale(
        editingSaleId,
        {
          invoice_no: submitInvoiceNo,
          fs_no: formData.fs_no.trim(),
          date: formData.date,
          customer_id: formData.customer_id === "new" ? "" : formData.customer_id,
          customer_name: formData.customer_name,
          customer_phone: formData.customer_phone,
          customer_tin: formData.customer_tin.trim() || undefined,
          machine_id: primaryMachineId,
          hcb_type_id: resolvedItems[0].hcb_type_id,
          quantity: qty,
          unit_price: avgUnitPrice,
          items: resolvedItems,
          with_vat: Boolean(formData.with_vat),
          has_tax_attachment: formData.with_vat ? Boolean(formData.has_tax_attachment) : undefined,
          with_wht: effectiveWithWht,
          wht_amount: liveTaxBreakdown.whtAmount,
          loading_status: formData.loading_status,
          loaded_by:
            formData.loading_status === "Loaded by Labour"
              ? formData.loaded_by.trim() || undefined
              : undefined,
          driver_name: formData.driver_name.trim() || undefined,
          truck_plate: formData.truck_plate.trim() || undefined,
          dispatcher_name: formData.dispatcher_name.trim() || "Rozi",
          site_delivery: Boolean(formData.delivery_location.trim()),
          delivery_location: formData.delivery_location.trim(),
          notes: formData.notes,
        },
        {
          payment_status: resolvedPaymentStatus,
          paid_amount: actualPaid,
          payment_method: resolvedPaymentMethod,
        }
      );
      if (ok) {
        if (shouldPrint) {
          onGeneratedInvoice?.(buildSavedInvoiceData());
        }
        handleClose();
      }
      return;
    }

    const ok = createSale(
      {
        invoice_no: submitInvoiceNo,
        fs_no: formData.fs_no.trim() || undefined,
        date: formData.date,
        customer_id: formData.customer_id === "new" ? "" : formData.customer_id,
        customer_name: formData.customer_name,
        customer_phone: formData.customer_phone,
        customer_tin: formData.customer_tin.trim() || undefined,
        machine_id: primaryMachineId,
        hcb_type_id: resolvedItems[0].hcb_type_id,
        quantity: qty,
        unit_price: avgUnitPrice,
        items: resolvedItems,
        with_vat: Boolean(formData.with_vat),
        has_tax_attachment: formData.with_vat ? Boolean(formData.has_tax_attachment) : undefined,
        with_wht: effectiveWithWht,
        wht_amount: liveTaxBreakdown.whtAmount,
        loading_status: formData.loading_status,
        loaded_by:
          formData.loading_status === "Loaded by Labour"
            ? formData.loaded_by.trim() || undefined
            : undefined,
        driver_name: formData.driver_name.trim() || undefined,
        truck_plate: formData.truck_plate.trim() || undefined,
        dispatcher_name: formData.dispatcher_name.trim() || "Rozi",
        site_delivery: Boolean(formData.delivery_location.trim()),
        delivery_location: formData.delivery_location.trim(),
        notes: formData.notes,
      },
      actualPaid,
      resolvedPaymentMethod
    );

    if (ok) {
      if (shouldPrint) {
        onGeneratedInvoice?.(buildSavedInvoiceData());
      }
      handleClose();
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
      <div className="glass-popup w-full max-w-xl my-auto max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded border border-slate-400 text-foreground overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-border bg-slate-50 dark:bg-slate-800/50">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-black">
                {editingDispatchTarget
                  ? `Edit Dispatch Sale (${editingDispatchTarget.orderNumber} Trip #${editingDispatchTarget.tripNumber})`
                  : editingSaleId
                  ? "Edit Sale Invoice"
                  : "Record Direct Counter Sale"}
              </h3>
              <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                {draftRecovered ? "Draft Restored" : "Auto-Saved"}
              </span>
            </div>
            {editingDispatchTarget && (
              <p className="text-[11px] text-muted-foreground">
                Changes sync automatically with Order {editingDispatchTarget.orderNumber}, yard stock, and customer payments.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
        </div>

        <form
          onSubmit={handleCreateSaleSubmit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              handleCreateSaleSubmit(undefined, true);
            } else if (e.key === "Enter" && e.altKey) {
              e.preventDefault();
              handleCreateSaleSubmit(undefined, false);
            }
          }}
          className="p-4 overflow-y-auto space-y-3.5 text-xs"
        >
          {formError && (
            <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-900 font-bold">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="app-label">Invoice Code *</label>
              <input
                type="text"
                required
                placeholder="Auto (GDN-001, or exception e.g. SAN-001)"
                value={formData.invoice_no}
                onChange={(e) => {
                  setInvoiceManuallyEdited(Boolean(e.target.value.trim()));
                  setFormData({ ...formData, invoice_no: e.target.value });
                }}
                className="app-input font-mono font-bold"
              />
            </div>
            <div>
              <label className="app-label">FS No # (Commercial Inv)</label>
              <input
                type="text"
                placeholder="Optional e.g. FS-000001"
                value={formData.fs_no}
                onChange={(e) => {
                  const val = e.target.value;
                  setFormData({
                    ...formData,
                    fs_no: val,
                    has_tax_attachment: formData.with_vat ? Boolean(val.trim()) : formData.has_tax_attachment,
                  });
                }}
                className="app-input font-mono font-bold"
              />
            </div>
          </div>

          <div>
            <label className="app-label">Sale Date *</label>
            <EthiopianDateInput
              value={formData.date}
              onChange={(d) => setFormData({ ...formData, date: d })}
            />
          </div>

          {editingDispatchTarget ? (
            <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-border flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                  Order Customer
                </span>
                <span className="font-bold text-foreground">{formData.customer_name}</span>
              </div>
              <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold font-mono">
                {editingDispatchTarget.orderNumber}
              </span>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="app-label">Customer Profile (Quick Select)</label>
                <select
                  value={formData.customer_id}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                  className="app-input font-bold"
                >
                  <option value="">-- Select Customer Profile --</option>
                  <option value="new">+ Walk-in / Type Customer Name Below</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="app-label">Customer / Company Name *</label>
                  <AutocompleteInput<SavedCustomerSuggestion>
                    required
                    placeholder="Type 1-2 letters..."
                    value={formData.customer_name}
                    items={savedCustomerSuggestions}
                    getPrimaryLabel={(s) => s.name}
                    getSearchText={(s) =>
                      `${s.name} ${s.phone} ${s.tin} ${s.truck_plate} ${s.address} ${s.driver_name}`
                    }
                    getMetaChips={(s) => [
                      { label: "Tel", value: s.phone },
                      { label: "TIN", value: s.tin },
                      { label: "Plate", value: s.truck_plate },
                      { label: "Site", value: s.address },
                    ]}
                    onChange={(val) =>
                      setFormData((prev) => ({
                        ...prev,
                        invoice_no:
                          !editingSaleId && !editingDispatchTarget && !invoiceManuallyEdited
                            ? val.trim()
                              ? getNextCustomerInvoiceNumber(allKnownSaleCodes, val, 3, customers)
                              : ""
                            : prev.invoice_no,
                        customer_id: "new",
                        customer_name: val,
                      }))
                    }
                    onSelect={applyCustomerSuggestion}
                    className="app-input font-semibold"
                  />
                </div>
                <div>
                  <label className="app-label">Phone Number</label>
                  <input
                    type="text"
                    placeholder="0911..."
                    value={formData.customer_phone}
                    onChange={(e) => setFormData({ ...formData, customer_phone: e.target.value })}
                    className="app-input font-mono"
                  />
                </div>
                <div>
                  <label className="app-label">Customer TIN</label>
                  <input
                    type="text"
                    placeholder="TIN No. (Optional)"
                    value={formData.customer_tin}
                    onChange={(e) => setFormData({ ...formData, customer_tin: e.target.value })}
                    className="app-input font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Multi-Item HCB Block Rows (1 to 4 types per invoice, each with Source Machine Line) */}
          <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-border/60">
            <div className="flex items-center justify-between gap-2">
              <div>
                <label className="app-label mb-0">Block Types Sold (1–4 Items) *</label>
                <span className="text-[10px] text-muted-foreground">
                  {formData.items.length} of 4 items added
                </span>
              </div>
              <button
                type="button"
                onClick={handleAddSaleItem}
                disabled={formData.items.length >= 4}
                title={
                  formData.items.length >= 4
                    ? "Maximum 4 items allowed per sales invoice"
                    : "Add another HCB block item"
                }
                className="px-2.5 py-1 rounded bg-slate-900 hover:bg-black disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-bold transition cursor-pointer"
              >
                {formData.items.length >= 4 ? "Max 4 Items" : "+ Add Type"}
              </button>
            </div>

            <div className="space-y-2">
              {(() => {
                const fallbackMach = formData.machine_id || "";
                const requestedByKey = new Map<string, number>();
                formData.items.forEach((it) => {
                  const mId = it.machine_id || fallbackMach;
                  const key = `${mId}|${it.hcb_type_id}`;
                  requestedByKey.set(key, (requestedByKey.get(key) || 0) + (Number(it.quantity) || 0));
                });

                return formData.items.map((item, idx) => {
                  const itemMachineId = item.machine_id || fallbackMach;
                  const itemMachineObj = machines.find((m) => m.id === itemMachineId);
                  const avail = itemMachineId
                    ? getAvailableStockForType(itemMachineId, item.hcb_type_id)
                    : 0;
                  const qtyNum = Number(item.quantity) || 0;
                  const totalForKey = requestedByKey.get(`${itemMachineId}|${item.hcb_type_id}`) || 0;
                  const priceNum = Number(item.unit_price) || 0;
                  const lineTotal = qtyNum * priceNum;
                  const exceedsStock =
                    Boolean(item.hcb_type_id && itemMachineId) && totalForKey > avail;

                  return (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase text-muted-foreground">
                          Item #{idx + 1}
                        </span>
                        {formData.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSaleItem(idx)}
                            title="Remove block item"
                            className="px-2 py-0.5 rounded border border-red-300 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 text-[10px] font-bold cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-4">
                          <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                            #{idx + 1} HCB Type *
                          </label>
                          <select
                            required
                            value={item.hcb_type_id}
                            onChange={(e) => handleUpdateSaleItem(idx, { hcb_type_id: e.target.value })}
                            className="app-input font-bold"
                          >
                            <option value="">-- Select HCB Type --</option>
                            {hcbTypes.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.code} ({t.name})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                            Source Machine Line *
                          </label>
                          <select
                            required
                            value={itemMachineId}
                            onChange={(e) => handleUpdateSaleItem(idx, { machine_id: e.target.value })}
                            className="app-input font-bold"
                          >
                            <option value="">-- Select Machine --</option>
                            {machines.map((m) => {
                              const mAvail = getAvailableStockForType(m.id, item.hcb_type_id);
                              return (
                                <option key={m.id} value={m.id}>
                                  {item.hcb_type_id
                                    ? `${m.code} (${mAvail.toLocaleString()})`
                                    : m.code}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                            Qty Sold *
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="1"
                            required
                            placeholder="e.g. 500"
                            value={item.quantity}
                            onChange={(e) =>
                              handleUpdateSaleItem(idx, {
                                quantity: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            className="app-input font-mono font-bold"
                          />
                          <div className="flex flex-wrap gap-1 mt-1">
                            {[100, 250, 500, 1000].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => handleUpdateSaleItem(idx, { quantity: preset })}
                                className="px-1.5 py-0.5 rounded border border-border text-[9px] font-mono font-bold text-muted-foreground hover:text-foreground hover:bg-slate-100 cursor-pointer"
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                            Unit Price *
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            required
                            value={item.unit_price}
                            onChange={(e) =>
                              handleUpdateSaleItem(idx, {
                                unit_price: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            className="app-input font-mono font-bold"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] pt-1 border-t border-border/50">
                        <span
                          className={`font-semibold ${
                            exceedsStock
                              ? "text-red-600 dark:text-red-400 font-bold"
                              : "text-muted-foreground"
                          }`}
                        >
                          {item.hcb_type_id ? (
                            <>
                              Yard Stock ({itemMachineObj?.code || itemMachineId}):{" "}
                              <strong className="font-mono">{avail.toLocaleString()}</strong> available
                              {exceedsStock ? " (Insufficient!)" : ""}
                            </>
                          ) : (
                            "Select an HCB type to check yard stock"
                          )}
                        </span>
                        <span className="text-muted-foreground font-mono">
                          Line Subtotal:{" "}
                          <strong className="text-foreground">{formatCurrency(lineTotal)}</strong>
                        </span>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Includes VAT, Tax Attachment & Optional 3% WHT Deduction */}
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-slate-50 dark:bg-slate-800/40 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.with_vat}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setFormData({
                    ...formData,
                    with_vat: checked,
                    has_tax_attachment: checked ? formData.has_tax_attachment : false,
                    with_wht: checked ? formData.with_wht : false,
                  });
                }}
                className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
              />
              <span className="font-bold text-foreground">Includes VAT (15%)</span>
              <span className="text-[11px] text-muted-foreground ml-auto">
                Sale price includes 15% VAT
              </span>
            </label>

            {formData.with_vat && (
              <div className="space-y-2">
                <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-slate-50 dark:bg-slate-800/40 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formData.has_tax_attachment}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormData({
                        ...formData,
                        has_tax_attachment: checked,
                        fs_no: checked ? formData.fs_no.trim() || suggestedFsNo : "",
                      });
                    }}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
                  />
                  <span className="font-bold text-foreground">FS No (Tax Ledger Attachment)</span>
                  <span className="text-[11px] text-muted-foreground ml-auto">
                    {formData.has_tax_attachment ? "Posts to Tax Ledger" : "No attachment"}
                  </span>
                </label>

                {formData.has_tax_attachment && (
                  <div className="space-y-1 pl-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="app-label mb-0">FS No #</label>
                      <button
                        type="button"
                        onClick={() =>
                          setFormData({
                            ...formData,
                            fs_no: suggestedFsNo,
                            has_tax_attachment: true,
                          })
                        }
                        className="text-[10px] font-bold text-slate-700 underline hover:text-slate-950 cursor-pointer"
                      >
                        Use Next ({suggestedFsNo})
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="e.g. FS-000001"
                      value={formData.fs_no}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormData({
                          ...formData,
                          fs_no: val,
                          has_tax_attachment: Boolean(val.trim()),
                        });
                      }}
                      className="app-input font-mono font-bold"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {formData.fs_no.trim()
                        ? `Posts to Tax Ledger with FS No ${formData.fs_no.trim()}`
                        : "Enter an FS No to post to the Tax Ledger"}
                    </p>
                  </div>
                )}
              </div>
            )}

            {formData.with_vat &&
              (() => {
                const isWhtEligible = isBeforeVatWhtEligible(liveGrossTotal, formData.with_vat);
                return (
                  <label
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border select-none ${
                      isWhtEligible
                        ? "border-amber-500/30 bg-amber-500/5 dark:bg-amber-950/20 cursor-pointer"
                        : "border-border bg-slate-100/70 dark:bg-slate-800/30 opacity-75 cursor-not-allowed"
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!isWhtEligible}
                      checked={isWhtEligible && formData.with_wht}
                      onChange={(e) => setFormData({ ...formData, with_wht: e.target.checked })}
                      className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:cursor-not-allowed"
                    />
                    <span className="font-bold text-foreground">
                      Deduct 3% WHT (Before VAT ≥ Br 20,000)
                    </span>
                    <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400 ml-auto">
                      {!isWhtEligible
                        ? `Requires Before VAT ≥ ${formatCurrency(WHT_BEFORE_VAT_THRESHOLD)}`
                        : liveGrossTotal > 0
                        ? `-${formatCurrency(calculateSaleTaxBreakdown(liveGrossTotal, true, true).whtAmount)}`
                        : "3% of (Total ÷ 1.15)"}
                    </span>
                  </label>
                );
              })()}
          </div>

          <div className="p-3 rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-bold flex items-center justify-between">
            <div>
              <span>
                {formData.with_vat && formData.with_wht && liveTaxBreakdown.whtAmount > 0
                  ? "Net Payable Total:"
                  : "Total Invoice Value:"}
              </span>
              <span className="block text-[10px] font-normal opacity-85 mt-0.5">
                {formData.items.length} type{formData.items.length > 1 ? "s" : ""} ·{" "}
                {formatNumber(liveTotalQty)} blocks
                {formData.with_vat && liveGrossTotal > 0
                  ? ` · Before VAT: ${formatCurrency(liveTaxBreakdown.beforeVat)} · VAT: ${formatCurrency(liveTaxBreakdown.vatAmount)}`
                  : ""}
                {formData.with_vat && formData.with_wht && liveTaxBreakdown.whtAmount > 0
                  ? ` · Gross: ${formatCurrency(liveTaxBreakdown.grossTotal)} − 3% WHT: ${formatCurrency(liveTaxBreakdown.whtAmount)}`
                  : ""}
              </span>
            </div>
            <span className="text-base font-mono font-black">{formatCurrency(liveTotalPrice)}</span>
          </div>

          <div>
            <label className="app-label">Payment Terms *</label>
            <select
              required
              value={formData.payment_status}
              onChange={(e) => setFormData({ ...formData, payment_status: e.target.value as any })}
              className="app-input font-bold"
            >
              <option value="">-- Select Payment Terms --</option>
              <option value="full">Paid in Full</option>
              <option value="partial">Partial Payment</option>
              <option value="unpaid">Unpaid / On Credit Account</option>
            </select>
          </div>

          {formData.payment_status === "partial" && (
            <div>
              <label className="app-label">Amount Paid Today (ETB) *</label>
              <input
                type="number"
                step="any"
                min="1"
                max={liveTotalPrice}
                required
                value={formData.paid_amount}
                onChange={(e) => setFormData({ ...formData, paid_amount: e.target.value as any })}
                className="app-input font-mono font-bold"
              />
            </div>
          )}

          {formData.payment_status !== "unpaid" && (
            <div>
              <label className="app-label">Payment Method *</label>
              <PaymentMethodSelect
                required
                value={formData.payment_method}
                onChange={(method) => setFormData({ ...formData, payment_method: method })}
                className="app-input font-bold"
              />
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                id="loaded_by_labour_checkbox"
                checked={formData.loading_status === "Loaded by Labour"}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    loading_status: e.target.checked
                      ? "Loaded by Labour"
                      : "Not Loaded by Labour",
                  })
                }
                className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
              />
              <label
                htmlFor="loaded_by_labour_checkbox"
                className="text-xs font-bold text-foreground cursor-pointer"
              >
                Loaded by Labour
              </label>
            </div>

            {/* Dispatcher, Delivery Site, Loader, Driver, and Truck Plate */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div>
                <label className="app-label">Dispatcher Name</label>
                <input
                  type="text"
                  placeholder="e.g. Rozi"
                  value={formData.dispatcher_name}
                  onChange={(e) => setFormData({ ...formData, dispatcher_name: e.target.value })}
                  className="app-input"
                />
              </div>
              <div>
                <label className="app-label">Delivery Site (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Bole Site or Factory Gate"
                  value={formData.delivery_location}
                  onChange={(e) => setFormData({ ...formData, delivery_location: e.target.value })}
                  className="app-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div>
                <LoadedByField
                  label="Loaded By (Optional)"
                  placeholder="e.g. Abebe Crew"
                  value={formData.loaded_by}
                  onChange={(val) => setFormData({ ...formData, loaded_by: val })}
                  disabled={formData.loading_status !== "Loaded by Labour"}
                  inputClassName="app-input disabled:opacity-50"
                />
              </div>
              <div>
                <label className="app-label">Driver Name (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Tadesse M."
                  value={formData.driver_name}
                  onChange={(e) => setFormData({ ...formData, driver_name: e.target.value })}
                  className="app-input"
                />
              </div>
              <div>
                <label className="app-label">Truck Plate (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. 3-AA-84920"
                  value={formData.truck_plate}
                  onChange={(e) => setFormData({ ...formData, truck_plate: e.target.value })}
                  className="app-input font-mono"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border">
            <span className="hidden sm:inline text-[10px] font-mono text-muted-foreground">
              Ctrl+Enter: Save &amp; Print · Alt+Enter: Save Only
            </span>
            <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
              <Button variant="outline" type="button" onClick={handleClose}>
                Cancel
              </Button>
              <Button
                variant="outline"
                type="button"
                onClick={() => handleCreateSaleSubmit(undefined, false)}
              >
                Save Only
              </Button>
              <Button type="submit" className="glass-btn-primary bg-slate-900 text-white font-bold">
                Save &amp; Print
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
