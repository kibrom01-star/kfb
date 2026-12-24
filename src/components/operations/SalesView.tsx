import React, { useState, useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useData } from "../../context/DataContext";
import type { Customer, SaleRecord, SaleItem, CustomerOrder, PaymentMethod, ProformaInvoice } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { Badge } from "../common/Badge";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { Pagination } from "../common/Pagination";
import {
  formatCurrency,
  formatNumber,
  formatDateWithDay,
  formatShortDateWithDay,
  formatTime,
  todayISO,
  getNextCustomerInvoiceNumber,
  getNextFsNumber,
  getCustomerInvoicePrefix,
  toGdnDocumentNumber,
  normalizeEntityKey,
  getSundayToSaturdayWeek,
  calculateSaleTaxBreakdown,
  getSaleVatAmount,
  getSaleWhtAmount,
} from "../../lib/format";
import { isBankPaymentMethod, isCashPaymentMethod } from "../../lib/bankAccounts";
import { DeliveryInvoiceModal, type DeliveryInvoiceData } from "./DeliveryInvoiceModal";
import { ConvertToTaxSaleModal, type DeliveryConversionTarget } from "./ConvertToTaxSaleModal";
import { QuickPaymentModal } from "./QuickPaymentModal";
import {
  SaleFormModal,
  type EditingDispatchTarget,
  type SaleFormData,
  type SaleFormLineItem,
} from "./SaleFormModal";
import { useShortcutNew } from "../../lib/shortcuts";
import { buildOrderProgressByType, normalizeDispatchLineItems } from "../../lib/invoiceProgress";
import {
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
} from "../../lib/draftStorage";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";

export interface UnifiedSaleItem {
  id: string;
  sourceType: "direct" | "order_dispatch";
  referenceNo: string;
  fsNo?: string;
  orderNumber?: string;
  tripNumber?: number;
  date: string;
  createdAt?: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  customerTin?: string;
  hcbTypeId: string;
  items?: SaleItem[];
  machineId?: string;
  quantity: number;
  orderTotalQty?: number;
  remainingQty?: number;
  unitPrice: number;
  totalPrice: number;
  paidAmount: number;
  balance: number;
  paymentStatus: "paid" | "partial" | "unpaid";
  paymentMethods: PaymentMethod[];
  paymentMethodLabel?: string;
  loadingStatus?: "Loaded by Labour" | "Not Loaded by Labour";
  deliveryLocation?: string;
  truckPlate?: string;
  driverName?: string;
  dispatcherName?: string;
  notes?: string;
  withVat: boolean;
  hasTaxAttachment: boolean;
  withWht: boolean;
  whtAmount: number;
  grossTotal: number;
  taxInvoiceDate?: string;
  taxBatchId?: string;
  rawSale?: SaleRecord;
  rawOrder?: CustomerOrder;
  rawDispatchId?: string;
}

export function SalesView() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    sales = [],
    orders = [],
    payments = [],
    manualVatSales = [],
    customers,
    machines,
    hcbTypes,
    getHcbStock,
    deleteOrderDispatch,
    deleteSale,
    deleteSalesBulk,
    getSalePaymentSummary,
  } = useData();

  const initialSaleDraft = useMemo(() => loadDraft<any>("sale_form"), []);
  const [addModalOpen, setAddModalOpen] = useState<boolean>(() => Boolean(initialSaleDraft?.isOpen));
  const [editingSaleId, setEditingSaleId] = useState<string | null>(
    () => initialSaleDraft?.data?.editingSaleId ?? null
  );
  const [editingOldStockMap, setEditingOldStockMap] = useState<Record<string, number> | null>(
    () => initialSaleDraft?.data?.editingOldStockMap ?? null
  );
  const [editingDispatchTarget, setEditingDispatchTarget] = useState<EditingDispatchTarget | null>(
    () => initialSaleDraft?.data?.editingDispatchTarget ?? null
  );
  const [modalInitialFormData, setModalInitialFormData] = useState<SaleFormData | null>(
    () => (initialSaleDraft?.isOpen ? initialSaleDraft?.data?.formData ?? null : null)
  );
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialSaleDraft?.isOpen));
  const [receiveMoneyOpen, setReceiveMoneyOpen] = useState(false);
  const [receiveCustTarget, setReceiveCustTarget] = useState<Customer | null>(null);
  const [receiveSaleTarget, setReceiveSaleTarget] = useState<SaleRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    saleId?: string;
    orderId?: string;
    dispatchId?: string;
    referenceNo: string;
    isDispatch: boolean;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [machineFilter, setMachineFilter] = useState<string>("all");
  const [hcbTypeFilter, setHcbTypeFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "direct" | "order_dispatch">("all");
  const [vatFilter, setVatFilter] = useState<"all" | "with_vat" | "without_vat">("all");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");
  const [activeInvoice, setActiveInvoice] = useState<DeliveryInvoiceData | null>(null);
  const [hoveredSaleKey, setHoveredSaleKey] = useState<string | null>(null);
  const [selectedSaleKeys, setSelectedSaleKeys] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertTargets, setConvertTargets] = useState<DeliveryConversionTarget[]>([]);

  const [invoiceManuallyEdited, setInvoiceManuallyEdited] = useState(false);

  React.useEffect(() => {
    const handleHydrated = () => {
      if (!addModalOpen) {
        const d = loadDraft<any>("sale_form");
        if (d?.isOpen && d.data?.formData) {
          setEditingSaleId(d.data.editingSaleId ?? null);
          setEditingOldStockMap(d.data.editingOldStockMap ?? null);
          setEditingDispatchTarget(d.data.editingDispatchTarget ?? null);
          setModalInitialFormData(d.data.formData);
          setInvoiceManuallyEdited(Boolean(d.data.editingSaleId || d.data.editingDispatchTarget));
          setDraftRecovered(true);
          setAddModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [addModalOpen]);

  const closeSaleModal = () => {
    setAddModalOpen(false);
    setEditingSaleId(null);
    setEditingOldStockMap(null);
    setEditingDispatchTarget(null);
    setModalInitialFormData(null);
    setInvoiceManuallyEdited(false);
    setDraftRecovered(false);
  };

  const suggestedFsNo = useMemo(
    () => getNextFsNumber(sales, orders, manualVatSales),
    [sales, orders, manualVatSales]
  );

  const handleOpenAdd = () => {
    setEditingSaleId(null);
    setEditingOldStockMap(null);
    setEditingDispatchTarget(null);
    setModalInitialFormData(null);
    setInvoiceManuallyEdited(false);
    setDraftRecovered(false);
    setAddModalOpen(true);
  };

  useShortcutNew(handleOpenAdd);

  React.useEffect(() => {
    const proforma = (location.state as { fromProforma?: ProformaInvoice } | null)?.fromProforma;
    if (!proforma) return;

    const matchedCust = customers.find(
      (c) =>
        (proforma.customer_id && c.id === proforma.customer_id) ||
        normalizeEntityKey(c.name) === normalizeEntityKey(proforma.customer_name)
    );
    const defaultMach = machines[0]?.id || "";
    const mappedItems: SaleFormLineItem[] = (proforma.items || []).slice(0, 4).map((it) => {
      let resolvedTypeId = it.hcb_type_id || "";
      if (!resolvedTypeId && it.description) {
        const descLower = it.description.toLowerCase();
        const byCode = hcbTypes.find((h) => descLower.includes(h.code.toLowerCase()));
        if (byCode) resolvedTypeId = byCode.id;
      }
      const typeId = resolvedTypeId || hcbTypes[0]?.id || "";
      const bestMach =
        machines.find((m) => getHcbStock(m.id, typeId) > 0)?.id || defaultMach;
      return {
        hcb_type_id: typeId,
        machine_id: bestMach,
        quantity: Number(it.quantity) || "",
        unit_price: Number(it.unit_price) || "",
      };
    });

    const knownCodes = [
      ...sales.map((s) => s.invoice_no),
      ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
    ];

    setEditingSaleId(null);
    setEditingOldStockMap(null);
    setEditingDispatchTarget(null);
    setInvoiceManuallyEdited(false);
    setDraftRecovered(false);
    setModalInitialFormData({
      invoice_no: getNextCustomerInvoiceNumber(
        knownCodes,
        matchedCust?.name || proforma.customer_name,
        3,
        customers
      ),
      date: todayISO(),
      customer_id: matchedCust?.id || proforma.customer_id || "",
      customer_name: matchedCust?.name || proforma.customer_name || "",
      customer_phone: matchedCust?.phone || proforma.customer_phone || "",
      customer_tin: matchedCust?.tin || proforma.customer_tin || "",
      machine_id: mappedItems[0]?.machine_id || defaultMach,
      items:
        mappedItems.length > 0
          ? mappedItems
          : [
              {
                hcb_type_id: hcbTypes[0]?.id || "",
                machine_id: defaultMach,
                quantity: "",
                unit_price: "",
              },
            ],
      with_vat: Boolean((proforma.total_vat_15 || 0) > 0),
      has_tax_attachment: Boolean((proforma.total_vat_15 || 0) > 0),
      fs_no: (proforma.total_vat_15 || 0) > 0 ? suggestedFsNo : "",
      with_wht: false,
      payment_status: "full",
      paid_amount: "",
      payment_method: "Cash",
      loading_status: "Not Loaded by Labour",
      loaded_by: "",
      driver_name: matchedCust?.driver_name || "",
      truck_plate: matchedCust?.truck_plate || "",
      dispatcher_name: "Rozi",
      delivery_location: proforma.delivery_location || matchedCust?.address || "",
      notes: [`Converted from Proforma ${proforma.proforma_no}`, proforma.notes || ""]
        .filter(Boolean)
        .join(" — "),
    });
    setAddModalOpen(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, customers, hcbTypes, machines, sales, orders, getHcbStock, suggestedFsNo, navigate]);

  const handleOpenEdit = (item: UnifiedSaleItem) => {
    const linkedOrder = item.rawOrder;
    const linkedDispatch = linkedOrder?.dispatches?.find(
      (d) =>
        d.id === item.id ||
        (item.rawSale && d.created_sale_id === item.rawSale.id) ||
        Boolean(d.sale_invoice_no && d.sale_invoice_no === item.referenceNo)
    );

    const existingPayment = item.rawSale
      ? payments.find((p) => p.sale_id === item.rawSale!.id)
      : undefined;

    const matchedCustomer = customers.find(
      (c) =>
        c.id === item.customerId ||
        normalizeEntityKey(c.name) === normalizeEntityKey(item.customerName)
    );

    const defaultMach = item.machineId || machines[0]?.id || "";
    const initialItems: SaleFormLineItem[] =
      item.rawSale?.items && item.rawSale.items.length > 0
        ? item.rawSale.items.slice(0, 4).map((it) => ({
            hcb_type_id: it.hcb_type_id,
            machine_id: it.machine_id || defaultMach,
            quantity: it.quantity,
            unit_price: it.unit_price,
          }))
        : linkedDispatch?.items && linkedDispatch.items.length > 0
        ? linkedDispatch.items.slice(0, 4).map((it) => ({
            hcb_type_id: it.hcb_type_id,
            machine_id: it.machine_id || defaultMach,
            quantity: it.quantity,
            unit_price: it.unit_price ?? item.unitPrice,
          }))
        : [
            {
              hcb_type_id: item.hcbTypeId || hcbTypes[0]?.id || "",
              machine_id: defaultMach,
              quantity: item.quantity,
              unit_price: item.unitPrice,
            },
          ];

    const oldMap: Record<string, number> = {};
    if (item.rawSale?.items && item.rawSale.items.length > 0) {
      item.rawSale.items.forEach((it) => {
        const mId = it.machine_id || defaultMach;
        const key = `${mId}|${it.hcb_type_id}`;
        oldMap[key] = (oldMap[key] || 0) + (Number(it.quantity) || 0);
      });
    } else if (linkedDispatch?.items && linkedDispatch.items.length > 0) {
      linkedDispatch.items.forEach((it) => {
        const mId = it.machine_id || defaultMach;
        const key = `${mId}|${it.hcb_type_id}`;
        oldMap[key] = (oldMap[key] || 0) + (Number(it.quantity) || 0);
      });
    } else {
      const key = `${defaultMach}|${item.hcbTypeId}`;
      oldMap[key] = (oldMap[key] || 0) + (Number(item.quantity) || 0);
    }

    setEditingSaleId(item.rawSale?.id || null);
    setEditingOldStockMap(oldMap);
    setEditingDispatchTarget(
      linkedOrder && linkedDispatch
        ? {
            orderId: linkedOrder.id,
            dispatchId: linkedDispatch.id,
            orderNumber: linkedOrder.order_number,
            tripNumber: linkedDispatch.trip_number || 1,
          }
        : null
    );

    const mappedPayStatus: "full" | "partial" | "unpaid" =
      item.paymentStatus === "paid"
        ? "full"
        : item.paymentStatus === "partial"
        ? "partial"
        : "unpaid";

    setModalInitialFormData({
      invoice_no: item.referenceNo,
      fs_no: item.fsNo || item.rawSale?.fs_no || linkedDispatch?.fs_no || "",
      date: item.date || todayISO(),
      customer_id: matchedCustomer?.id || "new",
      customer_name: item.customerName || "",
      customer_phone: item.customerPhone || matchedCustomer?.phone || "",
      customer_tin: item.rawSale?.customer_tin || item.rawOrder?.customer_tin || matchedCustomer?.tin || "",
      machine_id: defaultMach,
      items: initialItems,
      with_vat: Boolean(item.withVat),
      has_tax_attachment: Boolean(item.withVat && item.hasTaxAttachment),
      with_wht: Boolean(item.withVat && item.withWht),
      payment_status: mappedPayStatus,
      paid_amount: item.paidAmount,
      payment_method:
        (existingPayment?.method as PaymentMethod) ||
        linkedDispatch?.payment_method ||
        "Cash",
      loading_status: item.loadingStatus || "Not Loaded by Labour",
      loaded_by: item.rawSale?.loaded_by || linkedDispatch?.loaded_by || "",
      driver_name: item.driverName || "",
      truck_plate: item.truckPlate || "",
      dispatcher_name: item.dispatcherName || "Rozi",
      delivery_location: item.deliveryLocation || "",
      notes: item.notes || "",
    });
    setInvoiceManuallyEdited(true);
    setDraftRecovered(false);
    setAddModalOpen(true);
  };

  const handleOpenReceiveMoney = () => {
    setReceiveCustTarget(null);
    setReceiveSaleTarget(null);
    setReceiveMoneyOpen(true);
  };

  const handleOpenCollectForItem = (item: UnifiedSaleItem) => {
    const matchedCust =
      customers.find(
        (c) =>
          (item.customerId && c.id === item.customerId) ||
          (item.customerName && normalizeEntityKey(c.name) === normalizeEntityKey(item.customerName))
      ) || null;
    setReceiveCustTarget(matchedCust);
    setReceiveSaleTarget(item.rawSale || null);
    setReceiveMoneyOpen(true);
  };

  // Unified Sales and Order Dispatches List (Orders themselves are NOT included as sales items)
  const unifiedSales = useMemo<UnifiedSaleItem[]>(() => {
    const safeSales = Array.isArray(sales) ? sales.filter(Boolean) : [];
    const safeOrders = Array.isArray(orders) ? orders.filter(Boolean) : [];
    const safePayments = Array.isArray(payments) ? payments.filter(Boolean) : [];

    const paymentsBySale = new Map<string, PaymentMethod[]>();
    for (let i = 0; i < safePayments.length; i++) {
      const p = safePayments[i];
      if (!p.sale_id || (Number(p.amount) || 0) <= 0) continue;
      const m = p.method;
      if (!m || !String(m).trim()) continue;
      const list = paymentsBySale.get(p.sale_id);
      if (list) {
        if (!list.includes(m)) list.push(m);
      } else {
        paymentsBySale.set(p.sale_id, [m]);
      }
    }

    // 1. Direct Sales and Dispatches recorded in sales array
    const directItems: UnifiedSaleItem[] = safeSales.map((s) => {
      const summary = getSalePaymentSummary(s.id);

      // Find if this sale was created from an order dispatch
      const linkedOrder = safeOrders.find(
        (o) =>
          Boolean(o.sale_invoice_no && s.invoice_no && o.sale_invoice_no === s.invoice_no) ||
          o.dispatches?.some(
            (d) =>
              d.created_sale_id === s.id ||
              Boolean(d.sale_invoice_no && s.invoice_no && d.sale_invoice_no === s.invoice_no)
          ) ||
          Boolean(s.notes && o.order_number && s.notes.includes(o.order_number))
      );

      const linkedDispatch = linkedOrder?.dispatches?.find(
        (d) =>
          d.created_sale_id === s.id ||
          Boolean(d.sale_invoice_no && s.invoice_no && d.sale_invoice_no === s.invoice_no)
      );

      const matchedItem = linkedOrder?.items?.find(
        (it) => it.hcb_type_id === (linkedDispatch?.hcb_type_id || s.hcb_type_id)
      );
      const remainingQty = linkedOrder
        ? matchedItem
          ? Math.max(0, (Number(matchedItem.quantity) || 0) - (Number(matchedItem.dispatched_quantity) || 0))
          : Math.max(0, (Number(linkedOrder.quantity) || 0) - (Number(linkedOrder.dispatched_quantity) || 0))
        : undefined;

      const isOrderDispatch = Boolean(linkedOrder || linkedDispatch);

      const saleItems: SaleItem[] =
        s.items && s.items.length > 0
          ? s.items
          : [
              {
                hcb_type_id: String(s.hcb_type_id || ""),
                quantity: Number(s.quantity) || 0,
                unit_price: Number(s.unit_price) || 0,
                machine_id: s.machine_id,
              },
            ];

      const matchedCust = customers.find(
        (c) =>
          (s.customer_id && c.id === s.customer_id) ||
          (s.customer_name && normalizeEntityKey(c.name) === normalizeEntityKey(s.customer_name))
      );

      const recordedMethods = paymentsBySale.get(s.id) || [];
      const resolvedMethods: PaymentMethod[] =
        recordedMethods.length > 0
          ? recordedMethods
          : summary.paid > 0 && linkedDispatch?.payment_method
          ? [linkedDispatch.payment_method]
          : [];
      const paymentMethodLabel = resolvedMethods.length > 0 ? resolvedMethods.join(" + ") : undefined;

      return {
        id: s.id,
        sourceType: isOrderDispatch ? "order_dispatch" : "direct",
        referenceNo:
          toGdnDocumentNumber(s.invoice_no) ||
          getCustomerInvoicePrefix(matchedCust?.name || s.customer_name, customers),
        fsNo: s.fs_no || linkedDispatch?.fs_no || undefined,
        orderNumber: linkedOrder?.order_number,
        tripNumber: linkedDispatch?.trip_number,
        date: String(s.date || ""),
        createdAt: s.created_at || linkedDispatch?.created_at,
        customerId: String(matchedCust?.id || s.customer_id || ""),
        customerName: String(matchedCust?.name || s.customer_name || "Customer"),
        customerPhone: matchedCust?.phone || s.customer_phone,
        customerTin: s.customer_tin || linkedOrder?.customer_tin || matchedCust?.tin,
        hcbTypeId: String(s.hcb_type_id || ""),
        items: saleItems,
        machineId: s.machine_id,
        quantity: Number(s.quantity) || 0,
        orderTotalQty: matchedItem ? matchedItem.quantity : linkedOrder?.quantity,
        remainingQty,
        unitPrice: Number(s.unit_price) || 0,
        totalPrice: Number(s.total_price) || 0,
        paidAmount: summary.paid,
        balance: summary.balance,
        paymentStatus: summary.status.toLowerCase() as "paid" | "partial" | "unpaid",
        paymentMethods: resolvedMethods,
        paymentMethodLabel,
        loadingStatus: s.loading_status,
        deliveryLocation: s.delivery_location || linkedOrder?.delivery_location,
        truckPlate: s.truck_plate || linkedDispatch?.truck_plate,
        driverName: s.driver_name || linkedDispatch?.driver_name,
        dispatcherName: s.dispatcher_name || linkedDispatch?.dispatcher_name || "Rozi",
        notes: s.notes,
        withVat: Boolean(s.with_vat ?? linkedDispatch?.with_vat ?? linkedOrder?.with_vat),
        hasTaxAttachment: Boolean(
          (s.with_vat ?? linkedDispatch?.with_vat ?? linkedOrder?.with_vat) &&
            (s.has_tax_attachment ?? linkedDispatch?.has_tax_attachment ?? linkedOrder?.has_tax_attachment) !== false
        ),
        withWht: Boolean(
          (s.with_vat ?? linkedDispatch?.with_vat ?? linkedOrder?.with_vat) &&
            (s.with_wht ?? linkedDispatch?.with_wht ?? linkedOrder?.with_wht)
        ),
        whtAmount: getSaleWhtAmount({
          total_price: s.total_price,
          with_vat: Boolean(s.with_vat ?? linkedDispatch?.with_vat ?? linkedOrder?.with_vat),
          with_wht: Boolean(s.with_wht ?? linkedDispatch?.with_wht ?? linkedOrder?.with_wht),
          wht_amount: s.wht_amount,
        }),
        grossTotal:
          (Number(s.total_price) || 0) +
          getSaleWhtAmount({
            total_price: s.total_price,
            with_vat: Boolean(s.with_vat ?? linkedDispatch?.with_vat ?? linkedOrder?.with_vat),
            with_wht: Boolean(s.with_wht ?? linkedDispatch?.with_wht ?? linkedOrder?.with_wht),
            wht_amount: s.wht_amount,
            tax_batch_id: s.tax_batch_id,
          }),
        taxInvoiceDate: s.tax_invoice_date,
        taxBatchId: s.tax_batch_id,
        rawSale: s,
        rawOrder: linkedOrder,
        rawDispatchId: linkedDispatch?.id,
      };
    });

    // 2. Any additional standalone order dispatches not in sales
    const standaloneDispatches: UnifiedSaleItem[] = [];
    safeOrders.forEach((o) => {
      const matchedCust = customers.find(
        (c) =>
          (o.customer_id && c.id === o.customer_id) ||
          (o.customer_name && normalizeEntityKey(c.name) === normalizeEntityKey(o.customer_name))
      );
      (o.dispatches || []).forEach((d) => {
        if (!d) return;
        const alreadyInSales = safeSales.some(
          (s) =>
            (d.created_sale_id && s.id === d.created_sale_id) ||
            (d.sale_invoice_no && s.invoice_no === d.sale_invoice_no)
        );
        if (!alreadyInSales) {
          const dispLines = normalizeDispatchLineItems(d, o);
          const tripQty = dispLines.reduce((sum, li) => sum + li.quantity, 0) || Number(d.quantity) || 0;
          const tripGrossTotal = dispLines.reduce((sum, li) => sum + li.quantity * li.unit_price, 0);
          const dispWithVat = Boolean(d.with_vat ?? o.with_vat);
          const dispWithWht = Boolean(dispWithVat && (d.with_wht ?? o.with_wht));
          const tripBreakdown = calculateSaleTaxBreakdown(tripGrossTotal, dispWithVat, dispWithWht);
          const tripTotal = tripBreakdown.netTotal;
          const unitPrice =
            dispLines.length === 1
              ? dispLines[0].unit_price
              : tripQty > 0
              ? Math.round((tripGrossTotal / tripQty) * 100) / 100
              : Number(d.unit_price || o.unit_price) || 34;
          const paid = Number(d.paid_amount) || 0;
          const bal = Math.max(0, tripTotal - paid);
          const itemHcbId = dispLines[0]?.hcb_type_id || d.hcb_type_id || o.hcb_type_id;
          const matchedItem = o.items?.find((it) => it.hcb_type_id === itemHcbId);
          const remainingQty = matchedItem
            ? Math.max(0, (Number(matchedItem.quantity) || 0) - (Number(matchedItem.dispatched_quantity) || 0))
            : Math.max(0, (Number(o.quantity) || 0) - (Number(o.dispatched_quantity) || 0));

          standaloneDispatches.push({
            id: d.id,
            sourceType: "order_dispatch",
            referenceNo:
              toGdnDocumentNumber(d.sale_invoice_no) ||
              `${getCustomerInvoicePrefix(matchedCust?.name || o.customer_name, customers)}-${String(d.trip_number || 1).padStart(3, "0")}`,
            fsNo: d.fs_no || undefined,
            orderNumber: o.order_number,
            tripNumber: d.trip_number,
            date: String(d.date || ""),
            createdAt: d.created_at,
            customerId: String(matchedCust?.id || o.customer_id || ""),
            customerName: String(matchedCust?.name || o.customer_name || "Customer"),
            customerPhone: matchedCust?.phone || o.customer_phone,
            customerTin: o.customer_tin || matchedCust?.tin,
            hcbTypeId: String(itemHcbId || ""),
            items: dispLines.map((li) => ({
              hcb_type_id: li.hcb_type_id,
              quantity: li.quantity,
              unit_price: li.unit_price,
              machine_id: li.machine_id,
            })),
            machineId: d.machine_id,
            quantity: tripQty,
            orderTotalQty: matchedItem ? matchedItem.quantity : o.quantity,
            remainingQty,
            unitPrice,
            totalPrice: tripTotal,
            paidAmount: paid,
            balance: bal,
            paymentStatus: bal <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid",
            paymentMethods: paid > 0 && d.payment_method ? [d.payment_method] : [],
            paymentMethodLabel: paid > 0 && d.payment_method ? d.payment_method : undefined,
            loadingStatus: d.loading_status,
            deliveryLocation: d.delivery_location || o.delivery_location,
            truckPlate: d.truck_plate,
            driverName: d.driver_name,
            dispatcherName: d.dispatcher_name || "Rozi",
            notes: d.notes,
            withVat: dispWithVat,
            hasTaxAttachment: Boolean(dispWithVat && (d.has_tax_attachment ?? o.has_tax_attachment) !== false),
            withWht: dispWithWht,
            whtAmount: tripBreakdown.whtAmount,
            grossTotal: tripBreakdown.grossTotal,
            taxInvoiceDate: d.tax_invoice_date,
            taxBatchId: d.tax_batch_id,
            rawOrder: o,
            rawDispatchId: d.id,
          });
        }
      });
    });

    // NOTICE: We do NOT include raw orders (e.g. 10,000 blocks). Only the dispatched part is shown!
    return [...directItems, ...standaloneDispatches].sort((a, b) =>
      compareByDate(a.date, b.date, "desc", a.createdAt, b.createdAt)
    );
  }, [sales, orders, payments, customers, getSalePaymentSummary]);

  const itemMatchesMachine = (item: UnifiedSaleItem, mId: string) => {
    const rows =
      item.items && item.items.length > 0 ? item.items : [{ machine_id: item.machineId }];
    return rows.some((r) => (r.machine_id || item.machineId) === mId);
  };

  const itemMatchesHcbType = (item: UnifiedSaleItem, hcbId: string) => {
    const rows =
      item.items && item.items.length > 0 ? item.items : [{ hcb_type_id: item.hcbTypeId }];
    return rows.some((r) => (r.hcb_type_id || item.hcbTypeId) === hcbId);
  };

  // Filtered List
  const filtered = useMemo(() => {
    return unifiedSales
      .filter((item) => {
        if (typeFilter !== "all" && item.sourceType !== typeFilter) return false;
        if (machineFilter !== "all" && !itemMatchesMachine(item, machineFilter)) return false;
        if (hcbTypeFilter !== "all" && !itemMatchesHcbType(item, hcbTypeFilter)) return false;
        if (statusFilter === "cash") {
          if (!item.paymentMethods.some((m) => isCashPaymentMethod(m))) return false;
        } else if (statusFilter === "transfer") {
          if (!item.paymentMethods.some((m) => isBankPaymentMethod(m))) return false;
        } else if (statusFilter !== "all" && item.paymentStatus !== statusFilter) {
          return false;
        }
        if (vatFilter === "with_vat" && !item.withVat) return false;
        if (vatFilter === "without_vat" && item.withVat) return false;

        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const matchRef = String(item.referenceNo || "").toLowerCase().includes(q);
          const matchFs = String(item.fsNo || "").toLowerCase().includes(q);
          const matchOrder = String(item.orderNumber || "").toLowerCase().includes(q);
          const matchCust = String(item.customerName || "").toLowerCase().includes(q);
          const matchPhone = String(item.customerPhone || "").toLowerCase().includes(q);
          const matchDate = String(item.date || "").toLowerCase().includes(q);
          const matchDriver = String(item.driverName || "").toLowerCase().includes(q);
          const matchPlate = String(item.truckPlate || "").toLowerCase().includes(q);
          const matchMethod = String(item.paymentMethodLabel || "").toLowerCase().includes(q);
          const matchBlockType =
            (item.items && item.items.length > 0
              ? item.items
              : [{ hcb_type_id: item.hcbTypeId }]
            ).some((it) => {
              const t = hcbTypes.find((x) => x.id === it.hcb_type_id);
              return (
                String(t?.code || "").toLowerCase().includes(q) ||
                String(t?.name || "").toLowerCase().includes(q)
              );
            });
          if (!matchRef && !matchFs && !matchOrder && !matchCust && !matchPhone && !matchDate && !matchDriver && !matchPlate && !matchMethod && !matchBlockType) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => compareByDate(a.date, b.date, dateSortOrder, a.createdAt, b.createdAt));
  }, [unifiedSales, typeFilter, machineFilter, hcbTypeFilter, statusFilter, vatFilter, search, hcbTypes, dateSortOrder]);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;
  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage]);

  const toSelectionTarget = (item: UnifiedSaleItem): DeliveryConversionTarget | null => {
    if (item.rawSale) {
      return {
        key: `sale:${item.rawSale.id}`,
        saleId: item.rawSale.id,
        orderId: item.rawOrder?.id,
        dispatchId: item.rawDispatchId,
      };
    }
    if (item.rawOrder && item.rawDispatchId) {
      return {
        key: `disp:${item.rawOrder.id}:${item.rawDispatchId}`,
        orderId: item.rawOrder.id,
        dispatchId: item.rawDispatchId,
      };
    }
    return null;
  };

  const toTaxConversionTarget = (item: UnifiedSaleItem): DeliveryConversionTarget | null => {
    if (!item.withVat) return null;
    if (item.quantity <= 0 && item.totalPrice <= 0) return null;
    return toSelectionTarget(item);
  };

  const selectedKeySet = useMemo(() => new Set(selectedSaleKeys), [selectedSaleKeys]);

  const pageSelectableKeys = useMemo(
    () =>
      paginatedItems
        .map((it) => toSelectionTarget(it)?.key)
        .filter((k): k is string => Boolean(k)),
    [paginatedItems]
  );

  const allPageSelected =
    pageSelectableKeys.length > 0 && pageSelectableKeys.every((k) => selectedKeySet.has(k));

  const selectedDeleteTargets = useMemo(
    () =>
      unifiedSales
        .map((it) => toSelectionTarget(it))
        .filter((t): t is DeliveryConversionTarget => Boolean(t && selectedKeySet.has(t.key))),
    [unifiedSales, selectedKeySet]
  );

  const selectedTaxTargets = useMemo(
    () =>
      unifiedSales
        .map((it) => toTaxConversionTarget(it))
        .filter((t): t is DeliveryConversionTarget => Boolean(t && selectedKeySet.has(t.key))),
    [unifiedSales, selectedKeySet]
  );

  const toggleSelectSaleKey = (key: string) => {
    setSelectedSaleKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSelectPageAll = () => {
    if (allPageSelected) {
      const pageSet = new Set(pageSelectableKeys);
      setSelectedSaleKeys((prev) => prev.filter((k) => !pageSet.has(k)));
    } else {
      setSelectedSaleKeys((prev) => Array.from(new Set([...prev, ...pageSelectableKeys])));
    }
  };

  const openBulkConvertModal = (overrideTargets?: DeliveryConversionTarget[]) => {
    if (overrideTargets && overrideTargets.length > 0) {
      setConvertTargets(overrideTargets);
    } else {
      setConvertTargets(selectedTaxTargets);
    }
    setConvertModalOpen(true);
  };

  // Weekly totals map keyed by Sunday ISO date (Sunday – Saturday)
  const weeklyStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { weekLabel: string; count: number; blocks: number; total: number; paid: number; balance: number }
    >();
    filtered.forEach((item) => {
      const week = getSundayToSaturdayWeek(item.date);
      const existing = map.get(week.sundayISO);
      if (existing) {
        existing.count += 1;
        existing.blocks += Number(item.quantity) || 0;
        existing.total += Number(item.totalPrice) || 0;
        existing.paid += Number(item.paidAmount) || 0;
        existing.balance += Number(item.balance) || 0;
      } else {
        map.set(week.sundayISO, {
          weekLabel: week.weekLabel,
          count: 1,
          blocks: Number(item.quantity) || 0,
          total: Number(item.totalPrice) || 0,
          paid: Number(item.paidAmount) || 0,
          balance: Number(item.balance) || 0,
        });
      }
    });
    return map;
  }, [filtered]);

  // Per-Filter Sums (always show total sum of every filter category)
  const filterTotals = useMemo(() => {
    const sumItems = (items: UnifiedSaleItem[]) =>
      items.reduce(
        (acc, i) => ({
          count: acc.count + 1,
          total: acc.total + i.totalPrice,
        }),
        { count: 0, total: 0 }
      );

    const byMachine: Record<string, { count: number; total: number }> = {};
    machines.forEach((m) => {
      byMachine[m.id] = sumItems(unifiedSales.filter((i) => itemMatchesMachine(i, m.id)));
    });

    const byHcbType: Record<string, { count: number; blocks: number; total: number }> = {};
    hcbTypes.forEach((t) => {
      const matching = unifiedSales.filter((i) => itemMatchesHcbType(i, t.id));
      const blocks = matching.reduce((sum, item) => {
        const rows =
          item.items && item.items.length > 0
            ? item.items
            : [{ hcb_type_id: item.hcbTypeId, quantity: item.quantity }];
        return (
          sum +
          rows
            .filter((r) => (r.hcb_type_id || item.hcbTypeId) === t.id)
            .reduce((s, r) => s + (Number(r.quantity) || 0), 0)
        );
      }, 0);
      byHcbType[t.id] = {
        ...sumItems(matching),
        blocks,
      };
    });

    return {
      all: sumItems(unifiedSales),
      direct: sumItems(unifiedSales.filter((i) => i.sourceType === "direct")),
      orderDispatch: sumItems(unifiedSales.filter((i) => i.sourceType === "order_dispatch")),
      withVat: sumItems(unifiedSales.filter((i) => i.withVat)),
      withoutVat: sumItems(unifiedSales.filter((i) => !i.withVat)),
      paid: sumItems(unifiedSales.filter((i) => i.paymentStatus === "paid")),
      partial: sumItems(unifiedSales.filter((i) => i.paymentStatus === "partial")),
      unpaid: sumItems(unifiedSales.filter((i) => i.paymentStatus === "unpaid")),
      cash: sumItems(unifiedSales.filter((i) => i.paymentMethods.some((m) => isCashPaymentMethod(m)))),
      transfer: sumItems(unifiedSales.filter((i) => i.paymentMethods.some((m) => isBankPaymentMethod(m)))),
      byMachine,
      byHcbType,
    };
  }, [unifiedSales, machines, hcbTypes]);

  const isFiltered =
    typeFilter !== "all" ||
    machineFilter !== "all" ||
    hcbTypeFilter !== "all" ||
    statusFilter !== "all" ||
    vatFilter !== "all" ||
    Boolean(search.trim());

  // Dynamic Summary Metrics (reflects the currently active filters)
  const summaryMetrics = useMemo(() => {
    const totalRev = filtered.reduce((acc, i) => acc + i.totalPrice, 0);
    const totalCollected = filtered.reduce((acc, i) => acc + i.paidAmount, 0);
    const totalOutstanding = filtered.reduce((acc, i) => acc + i.balance, 0);
    const withVatTotal = filtered.reduce((acc, i) => acc + (i.withVat ? i.totalPrice : 0), 0);
    const vatAmount = filtered.reduce(
      (acc, i) =>
        acc +
        getSaleVatAmount({
          total_price: i.totalPrice,
          with_vat: i.withVat,
          with_wht: i.withWht,
          wht_amount: i.whtAmount,
        }),
      0
    );
    const whtTotal = filtered.reduce((acc, i) => acc + (i.whtAmount || 0), 0);

    const typeMap: Record<string, { hcbTypeId: string; code: string; name: string; quantity: number; revenue: number }> = {};
    filtered.forEach((item) => {
      const rows =
        item.items && item.items.length > 0
          ? item.items
          : [{ hcb_type_id: item.hcbTypeId, quantity: item.quantity, unit_price: item.unitPrice }];
      const matchingRows =
        hcbTypeFilter !== "all"
          ? rows.filter((r) => (r.hcb_type_id || item.hcbTypeId) === hcbTypeFilter)
          : rows;
      matchingRows.forEach((r) => {
        const id = r.hcb_type_id || "unknown";
        const t = hcbTypes.find((x) => x.id === id);
        const code = t?.code || id || "HCB";
        const name = t?.name || code;
        const q = Number(r.quantity) || 0;
        const rev = q * (Number(r.unit_price) || 0);
        if (!typeMap[id]) {
          typeMap[id] = { hcbTypeId: id, code, name, quantity: 0, revenue: 0 };
        }
        typeMap[id].quantity += q;
        typeMap[id].revenue += rev;
      });
    });
    const blocksByType = Object.values(typeMap).sort((a, b) => b.quantity - a.quantity);
    const totalBlocksSold =
      hcbTypeFilter !== "all"
        ? blocksByType.reduce((acc, bt) => acc + bt.quantity, 0)
        : filtered.reduce((acc, i) => acc + i.quantity, 0);

    return {
      totalRev,
      totalCollected,
      totalOutstanding,
      totalBlocksSold,
      withVatTotal,
      vatAmount,
      whtTotal,
      blocksByType,
    };
  }, [filtered, hcbTypes, hcbTypeFilter]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales & Revenue Register"
        subtitle="Manage direct block sales and customer order invoices"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {vatFilter === "with_vat" && (
              <Button
                variant="outline"
                onClick={() => openBulkConvertModal()}
                className="whitespace-nowrap border-emerald-600/40 text-emerald-800 hover:bg-emerald-50"
              >
                Bulk Tax Changer (Inc-VAT)
              </Button>
            )}
            <Link
              to="/proforma"
              className="inline-flex items-center px-3 py-1.5 rounded border border-border bg-white hover:bg-slate-100 text-xs font-bold text-foreground transition"
            >
              Proforma Invoice
            </Link>
            <Button onClick={handleOpenAdd}>
              New Direct Sale
            </Button>
          </div>
        }
      />

      {/* KPI Summary Cards - High Contrast Grayscale (Updates for every active filter) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            {isFiltered ? "Filtered Sales Value" : "Total Sales Value"}
          </span>
          <p className="text-lg sm:text-xl font-black text-foreground tabular-nums">
            {formatCurrency(summaryMetrics.totalRev)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold block">
            Across {filtered.length} {isFiltered ? "matching" : "total"} transaction records
          </span>
          {summaryMetrics.withVatTotal > 0 && (
            <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold block">
              VAT Incl.: {formatCurrency(summaryMetrics.withVatTotal)}
            </span>
          )}
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Cash &amp; Transfers Collected
          </span>
          <p className="text-lg sm:text-xl font-black text-foreground tabular-nums">
            {formatCurrency(summaryMetrics.totalCollected)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            {summaryMetrics.totalRev > 0
              ? `${Math.round((summaryMetrics.totalCollected / summaryMetrics.totalRev) * 100)}% collection rate`
              : "0%"}
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Customer Credit Receivables
          </span>
          <p className="text-lg sm:text-xl font-black text-foreground tabular-nums">
            {formatCurrency(summaryMetrics.totalOutstanding)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Unpaid sales &amp; order balances
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Blocks Dispatched / Sold by Type
          </span>
          {summaryMetrics.blocksByType.length > 1 ? (
            <div className="space-y-1 pt-0.5">
              {summaryMetrics.blocksByType.map((bt) => (
                <div key={bt.hcbTypeId} className="flex items-center justify-between text-xs">
                  <span className="font-bold text-foreground">{bt.code}</span>
                  <span className="font-black text-foreground tabular-nums">
                    {formatNumber(bt.quantity)} <span className="text-[10px] font-semibold text-muted-foreground">blks</span>
                  </span>
                </div>
              ))}
              <span className="text-[10px] text-muted-foreground font-semibold block pt-0.5 border-t border-border/50">
                All Types Total: {formatNumber(summaryMetrics.totalBlocksSold)} blocks
              </span>
            </div>
          ) : (
            <>
              <p className="text-lg sm:text-xl font-black text-foreground tabular-nums">
                {formatNumber(summaryMetrics.totalBlocksSold)}{" "}
                <span className="text-xs font-semibold text-muted-foreground">blocks</span>
              </p>
              <span className="text-[10px] text-muted-foreground font-semibold">
                {summaryMetrics.blocksByType[0]
                  ? `${summaryMetrics.blocksByType[0].code} · Direct sales & order shipments`
                  : "Direct sales & order shipments"}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Customer Account Collections Strip */}
      <div className="app-card p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xs sm:text-sm font-black text-foreground">Customer Account Collections</h3>
          <p className="text-[11px] text-muted-foreground">
            Record payments against outstanding customer balances
          </p>
        </div>
        <Button
          onClick={handleOpenReceiveMoney}
          className="bg-slate-900 hover:bg-black text-white dark:bg-slate-100 dark:text-slate-900 font-bold shadow-xs shrink-0"
        >
          Receive Payment
        </Button>
      </div>

      {/* Search and Filters */}
      <div className="app-card p-3.5 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Type Filter Tabs with Total Sum */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded w-full xl:w-fit">
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded text-xs font-bold transition cursor-pointer ${
                typeFilter === "all"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              All ({filterTotals.all.count} · {formatCurrency(filterTotals.all.total)})
            </button>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("direct");
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded text-xs font-bold transition cursor-pointer ${
                typeFilter === "direct"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Direct Sales ({filterTotals.direct.count} · {formatCurrency(filterTotals.direct.total)})
            </button>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("order_dispatch");
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded text-xs font-bold transition cursor-pointer ${
                typeFilter === "order_dispatch"
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              Order Dispatches ({filterTotals.orderDispatch.count} · {formatCurrency(filterTotals.orderDispatch.total)})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">VAT:</span>
              <select
                value={vatFilter}
                onChange={(e) => {
                  setVatFilter(e.target.value as "all" | "with_vat" | "without_vat");
                  setCurrentPage(1);
                }}
                className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-52"
              >
                <option value="all">
                  All VAT ({filterTotals.all.count} · {formatCurrency(filterTotals.all.total)})
                </option>
                <option value="with_vat">
                  Sold With VAT Included ({filterTotals.withVat.count} · {formatCurrency(filterTotals.withVat.total)})
                </option>
                <option value="without_vat">
                  Without VAT ({filterTotals.withoutVat.count} · {formatCurrency(filterTotals.withoutVat.total)})
                </option>
              </select>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Machine:</span>
              <select
                value={machineFilter}
                onChange={(e) => {
                  setMachineFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-44"
              >
                <option value="all">
                  All Machines ({filterTotals.all.count})
                </option>
                {machines.map((m) => {
                  const mStat = filterTotals.byMachine[m.id] || { count: 0, total: 0 };
                  return (
                    <option key={m.id} value={m.id}>
                      {m.code} - {m.name} ({mStat.count} · {formatCurrency(mStat.total)})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Type:</span>
              <select
                value={hcbTypeFilter}
                onChange={(e) => {
                  setHcbTypeFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-44"
              >
                <option value="all">
                  All HCB Types ({filterTotals.all.count})
                </option>
                {hcbTypes.map((t) => {
                  const tStat = filterTotals.byHcbType[t.id] || { count: 0, blocks: 0, total: 0 };
                  return (
                    <option key={t.id} value={t.id}>
                      {t.code} ({tStat.count} · {formatNumber(tStat.blocks)} blks)
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Payment:</span>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-44"
              >
                <option value="all">
                  All Statuses ({filterTotals.all.count})
                </option>
                <option value="paid">
                  Paid ({filterTotals.paid.count} · {formatCurrency(filterTotals.paid.total)})
                </option>
                <option value="partial">
                  Partial ({filterTotals.partial.count} · {formatCurrency(filterTotals.partial.total)})
                </option>
                <option value="unpaid">
                  Unpaid ({filterTotals.unpaid.count} · {formatCurrency(filterTotals.unpaid.total)})
                </option>
                <option value="cash">
                  Cash ({filterTotals.cash.count} · {formatCurrency(filterTotals.cash.total)})
                </option>
                <option value="transfer">
                  Transfer ({filterTotals.transfer.count} · {formatCurrency(filterTotals.transfer.total)})
                </option>
              </select>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Date:</span>
              <select
                value={dateSortOrder}
                onChange={(e) => {
                  setDateSortOrder(e.target.value as DateSortOrder);
                  setCurrentPage(1);
                }}
                className="app-input h-10 sm:h-9 text-sm sm:text-xs w-full sm:w-36"
              >
                <option value="desc">Newest First</option>
                <option value="asc">Oldest First</option>
              </select>
            </div>
          </div>
        </div>

        <div className="w-full">
          <input
            type="text"
            placeholder="Search invoice #, FS #, order #, customer name, date..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCurrentPage(1);
            }}
            className="app-input h-9 text-xs"
          />
        </div>

        {/* Active Filter Total Sum Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-black text-foreground">
              {isFiltered ? `Active Filter Total (${filtered.length} records):` : `All Sales Total (${filtered.length} records):`}
            </span>
            <span className="text-muted-foreground">
              {summaryMetrics.blocksByType.length > 1 ? (
                <>
                  By Type:{" "}
                  <strong className="font-mono text-foreground">
                    {summaryMetrics.blocksByType
                      .map((bt) => `${bt.code}: ${formatNumber(bt.quantity)}`)
                      .join(" · ")}
                  </strong>
                </>
              ) : (
                <>
                  Qty: <strong className="font-mono text-foreground">{formatNumber(summaryMetrics.totalBlocksSold)} blks</strong>
                </>
              )}
            </span>
            <span className="text-muted-foreground">
              Total Sum: <strong className="font-mono text-foreground">{formatCurrency(summaryMetrics.totalRev)}</strong>
            </span>
            <span className="text-muted-foreground">
              Paid: <strong className="font-mono text-foreground">{formatCurrency(summaryMetrics.totalCollected)}</strong>
            </span>
            <span className="text-muted-foreground">
              Balance: <strong className="font-mono text-foreground">{formatCurrency(summaryMetrics.totalOutstanding)}</strong>
            </span>
            {summaryMetrics.withVatTotal > 0 && (
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                VAT Included Sum: <strong className="font-mono">{formatCurrency(summaryMetrics.withVatTotal)}</strong>
              </span>
            )}
            {summaryMetrics.whtTotal > 0 && (
              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                3% WHT Deducted: <strong className="font-mono">-{formatCurrency(summaryMetrics.whtTotal)}</strong>
              </span>
            )}
          </div>
          {isFiltered && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setVatFilter("all");
                setMachineFilter("all");
                setHcbTypeFilter("all");
                setStatusFilter("all");
                setSearch("");
                setCurrentPage(1);
              }}
              className="px-2.5 py-1 rounded border border-border text-[11px] font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Bulk Selection Action Bar (Bulk Delete & VAT-only Bulk Tax Changer) */}
      {selectedSaleKeys.length > 0 && (
        <div className="app-card p-3 border-slate-900 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2 py-0.5 rounded bg-white text-slate-950 font-black tabular-nums">
              {selectedDeleteTargets.length} selected
            </span>
            <span className="font-semibold">
              {vatFilter === "with_vat" && selectedTaxTargets.length > 0
                ? "Bulk delete selected invoices or attach Inc-VAT invoices to the Tax Ledger."
                : "Bulk delete selected sales invoices & restore stock."}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedSaleKeys([])}
              className="px-2.5 py-1 rounded border border-white/30 text-xs font-bold text-white hover:bg-white/10 cursor-pointer"
            >
              Clear
            </button>
            {selectedDeleteTargets.length > 0 && (
              <button
                type="button"
                onClick={() => setBulkDeleteOpen(true)}
                className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
              >
                Bulk Delete Selected ({selectedDeleteTargets.length})
              </button>
            )}
            {vatFilter === "with_vat" && selectedTaxTargets.length > 0 && (
              <button
                type="button"
                onClick={() => openBulkConvertModal(selectedTaxTargets)}
                className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer"
              >
                Bulk Tax Changer ({selectedTaxTargets.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Sales & Orders List */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No Sales or Orders Found"
          description="Create sales invoices or customer orders."
          action={
            <Button onClick={handleOpenAdd}>
              Create Sale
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
                    <th className="px-2 py-2.5 text-center w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all sales on page"
                        checked={allPageSelected}
                        onChange={toggleSelectPageAll}
                        className="w-3.5 h-3.5 rounded accent-slate-900 cursor-pointer"
                      />
                    </th>
                    <th className="px-2 py-2.5 text-left">Invoice / Order #</th>
                    <th className="px-2 py-2.5 text-left">Date</th>
                    <th className="px-2 py-2.5 text-left">Customer</th>
                    <th className="px-2 py-2.5 text-left">Block Type</th>
                    <th className="px-2 py-2.5 text-right">Qty</th>
                    <th className="px-2 py-2.5 text-right">Unit Price</th>
                    <th className="px-2 py-2.5 text-right font-bold text-foreground">Total</th>
                    <th className="px-2 py-2.5 text-right text-foreground">Paid</th>
                    <th className="px-2 py-2.5 text-right text-foreground">Balance</th>
                    <th className="px-2 py-2.5 text-center">Status / Method</th>
                    <th className="px-2 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {paginatedItems.map((item, itemIdx) => {
                    const hcb = hcbTypes.find((t) => t.id === item.hcbTypeId);
                    const machine = item.machineId ? machines.find((m) => m.id === item.machineId) : null;
                    const week = getSundayToSaturdayWeek(item.date);
                    const prevWeek =
                      itemIdx > 0 ? getSundayToSaturdayWeek(paginatedItems[itemIdx - 1].date) : null;
                    const isNewWeek = itemIdx === 0 || prevWeek?.sundayISO !== week.sundayISO;
                    const weekStats = weeklyStatsMap.get(week.sundayISO);
                    const itemRows =
                      item.items && item.items.length > 0
                        ? item.items
                        : [
                            {
                              hcb_type_id: item.hcbTypeId,
                              quantity: item.quantity,
                              unit_price: item.unitPrice,
                            },
                          ];
                    const isMultiItem = itemRows.length > 1;
                    const rowSpanCount = itemRows.length;
                    const rowKey = `${item.sourceType}-${item.id}`;
                    const isRowHovered = hoveredSaleKey === rowKey;
                    const openDeliveryInvoice = () => {
                      const orderProgressByType = item.rawOrder
                        ? buildOrderProgressByType(
                            item.rawOrder,
                            hcbTypes,
                            itemRows.map((r) => r.hcb_type_id)
                          )
                        : undefined;
                      setActiveInvoice({
                        invoiceNo: item.referenceNo,
                        fsNo: item.fsNo,
                        orderNumber: item.orderNumber,
                        tripNumber: item.tripNumber,
                        date: item.date,
                        customerName: item.customerName,
                        customerPhone: item.customerPhone,
                        customerTin: item.customerTin,
                        deliveryLocation: item.deliveryLocation,
                        hcbTypeCode: hcb?.code,
                        hcbTypeName: hcb?.name,
                        hcbDescription: hcb?.description,
                        quantity: item.quantity,
                        unitPrice: item.unitPrice,
                        totalPrice: item.totalPrice,
                        grossTotal: item.grossTotal,
                        withVat: item.withVat,
                        withWht: item.withWht,
                        whtAmount: item.whtAmount,
                        items: itemRows.map((r) => {
                          const rHcb = hcbTypes.find((t) => t.id === r.hcb_type_id);
                          const rMach = machines.find((m) => m.id === (r.machine_id || item.machineId));
                          const q = Number(r.quantity) || 0;
                          const p = Number(r.unit_price) || 0;
                          return {
                            hcbTypeCode: rHcb?.code || "HCB",
                            hcbTypeName: rHcb?.name,
                            hcbDescription: rHcb?.description,
                            machineCode: rMach?.code || (r.machine_id || item.machineId)?.toUpperCase(),
                            quantity: q,
                            unitPrice: p,
                            totalPrice: q * p,
                          };
                        }),
                        remainingQty: item.remainingQty,
                        orderTotalQty: item.orderTotalQty,
                        orderProgressByType,
                        truckPlate: item.truckPlate,
                        driverName: item.driverName,
                        dispatcherName: item.dispatcherName,
                        notes: item.notes,
                      });
                    };

                    return (
                      <React.Fragment key={rowKey}>
                        {isNewWeek && (
                          <tr
                            className={`bg-slate-100 dark:bg-slate-800/80 ${
                              itemIdx > 0 ? "border-t-2 border-slate-900 dark:border-slate-300" : ""
                            }`}
                          >
                            <td colSpan={12} className="px-3 py-1.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-black text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                                  Week: {week.weekLabel}
                                </span>
                                {weekStats && (
                                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                                    {weekStats.count} {weekStats.count === 1 ? "sale" : "sales"} ·{" "}
                                    {formatNumber(weekStats.blocks)} blocks ·{" "}
                                    {formatCurrency(weekStats.total)}
                                    {weekStats.balance > 0 ? ` · Bal: ${formatCurrency(weekStats.balance)}` : ""}
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                        {itemRows.map((rowItem, rowIdx) => {
                          const rHcb = hcbTypes.find((t) => t.id === rowItem.hcb_type_id);
                          const rowQty = Number(rowItem.quantity) || 0;
                          const rowPrice = Number(rowItem.unit_price) || 0;
                          const rowTotal = rowQty * rowPrice;
                          const isFirstSubRow = rowIdx === 0;
                          const subRowBorderClass =
                            isMultiItem && !isFirstSubRow ? "border-t border-dashed border-border/60" : "";

                          return (
                            <tr
                              key={`${rowKey}-item-${rowIdx}`}
                              onMouseEnter={() => setHoveredSaleKey(rowKey)}
                              onMouseLeave={() => setHoveredSaleKey(null)}
                              className={`transition ${
                                isRowHovered ? "bg-slate-100/70 dark:bg-slate-800/60" : ""
                              }`}
                            >
                              {isFirstSubRow && (() => {
                                const selectTarget = toSelectionTarget(item);
                                const isChecked = Boolean(selectTarget && selectedKeySet.has(selectTarget.key));
                                return (
                                <>
                                  <td
                                    rowSpan={rowSpanCount}
                                    className={`px-2 py-2.5 text-center ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    {selectTarget && (
                                      <input
                                        type="checkbox"
                                        aria-label={`Select ${item.referenceNo}`}
                                        checked={isChecked}
                                        onChange={() => toggleSelectSaleKey(selectTarget.key)}
                                        className="w-3.5 h-3.5 rounded accent-slate-900 cursor-pointer"
                                      />
                                    )}
                                  </td>
                                  <td
                                    rowSpan={rowSpanCount}
                                    className={`px-2 py-2.5 font-black text-slate-950 dark:text-slate-100 max-w-[140px] ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center gap-1">
                                      <span className="text-xs sm:text-sm font-black font-mono tracking-tight">
                                        {item.referenceNo}
                                      </span>
                                      {item.sourceType === "order_dispatch" ? (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
                                          {item.orderNumber ? `Dispatch (${item.orderNumber})` : "Dispatch"}
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                          Direct
                                        </span>
                                      )}
                                    </div>
                                    {(item.withVat || (item.withWht && item.whtAmount > 0)) && (
                                      <div className="flex items-center gap-1.5 mt-1">
                                        {item.withVat && (
                                          <span
                                            className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 border border-emerald-700/40 shrink-0"
                                            title="VAT Incl."
                                            aria-label="VAT Incl."
                                          />
                                        )}
                                        {item.withVat && !item.hasTaxAttachment && (
                                          <span
                                            className="inline-block w-2.5 h-2.5 rounded-full bg-white border border-slate-500 shrink-0"
                                            title="No Attachment"
                                            aria-label="No Attachment"
                                          />
                                        )}
                                        {item.withWht && item.whtAmount > 0 && (
                                          <span
                                            className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500 border border-rose-700/40 shrink-0"
                                            title="-3% WHT"
                                            aria-label="-3% WHT"
                                          />
                                        )}
                                      </div>
                                    )}
                                    {item.fsNo?.trim() && (
                                      <span className="block mt-1 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300">
                                        FS #: {item.fsNo.trim()}
                                      </span>
                                    )}
                                    {item.taxInvoiceDate && item.taxInvoiceDate !== item.date && (
                                      <span className="block mt-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        Tax: {formatShortDateWithDay(item.taxInvoiceDate)}
                                      </span>
                                    )}
                                    {isMultiItem && (
                                      <span className="block mt-1 text-[10px] font-bold text-muted-foreground">
                                        {itemRows.length} Block Types
                                      </span>
                                    )}
                                  </td>
                                  <td
                                    rowSpan={rowSpanCount}
                                    title={formatDateWithDay(item.date)}
                                    className={`px-2 py-2.5 whitespace-nowrap text-xs text-muted-foreground ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    <div className="font-medium text-foreground">{formatShortDateWithDay(item.date)}</div>
                                    {formatTime(item.createdAt) && (
                                      <span className="block text-[10px] font-mono text-muted-foreground/80">
                                        {formatTime(item.createdAt)}
                                      </span>
                                    )}
                                  </td>
                                  <td
                                    rowSpan={rowSpanCount}
                                    className={`px-2 py-2.5 font-semibold text-foreground max-w-[140px] whitespace-normal break-words leading-snug ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    <div>{item.customerName}</div>
                                    {item.customerPhone && (
                                      <span className="block text-[10px] font-normal text-muted-foreground whitespace-nowrap">{item.customerPhone}</span>
                                    )}
                                  </td>
                                </>
                                );
                              })()}

                              {/* Per-Type Block Type */}
                              <td className={`px-2 py-2.5 max-w-[135px] whitespace-normal leading-snug ${subRowBorderClass}`}>
                                {(() => {
                                  const rowMach =
                                    machines.find((m) => m.id === (rowItem.machine_id || item.machineId)) || machine;
                                  return (
                                    <>
                                      <span className="font-bold text-foreground">
                                        {rHcb?.code || "HCB"}
                                      </span>
                                      {rowMach && (
                                        <span className="block text-[10px] text-muted-foreground">
                                          Machine {rowMach.code}
                                        </span>
                                      )}
                                    </>
                                  );
                                })()}
                                {isFirstSubRow && (
                                  <>
                                    {item.loadingStatus && (
                                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                        {item.loadingStatus}
                                      </span>
                                    )}
                                    {(item.driverName || item.truckPlate) && (
                                      <span className="block text-[10px] text-muted-foreground mt-0.5 break-words">
                                        {[item.driverName, item.truckPlate].filter(Boolean).join(" · ")}
                                      </span>
                                    )}
                                  </>
                                )}
                              </td>

                              {/* Per-Type Qty */}
                              <td className={`px-2 py-2.5 text-right tabular-nums whitespace-nowrap ${subRowBorderClass}`}>
                                <div className="font-bold text-foreground">{formatNumber(rowQty)}</div>
                                {(() => {
                                  const orderItemForRow = item.rawOrder?.items?.find(
                                    (it) => it.hcb_type_id === rowItem.hcb_type_id
                                  );
                                  const rowRem = orderItemForRow
                                    ? Math.max(
                                        0,
                                        (Number(orderItemForRow.quantity) || 0) -
                                          (Number(orderItemForRow.dispatched_quantity) || 0)
                                      )
                                    : isFirstSubRow
                                    ? item.remainingQty
                                    : undefined;
                                  if (rowRem !== undefined && rowRem > 0) {
                                    return (
                                      <span className="block text-[10px] text-muted-foreground font-normal">
                                        {formatNumber(rowRem)} rem.
                                      </span>
                                    );
                                  }
                                  if (rowRem === 0) {
                                    return (
                                      <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                        0 rem. (done)
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </td>

                              {/* Per-Type Unit Price */}
                              <td className={`px-2 py-2.5 text-right tabular-nums whitespace-nowrap text-muted-foreground ${subRowBorderClass}`}>
                                {formatCurrency(rowPrice)}
                              </td>

                              {/* Per-Type Line Total */}
                              <td className={`px-2 py-2.5 text-right tabular-nums whitespace-nowrap font-black text-foreground ${subRowBorderClass}`}>
                                {!isMultiItem ? (
                                  <>
                                    <div>{formatCurrency(item.totalPrice)}</div>
                                    {item.withWht && item.whtAmount > 0 && (
                                      <span className="block text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                        Gross {formatCurrency(item.grossTotal)} − {formatCurrency(item.whtAmount)}
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <div>{formatCurrency(rowTotal)}</div>
                                    {isFirstSubRow && item.withWht && item.whtAmount > 0 && (
                                      <span className="block text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                        Net {formatCurrency(item.totalPrice)} (−{formatCurrency(item.whtAmount)})
                                      </span>
                                    )}
                                  </>
                                )}
                              </td>

                              {isFirstSubRow && (
                                <>
                                  <td
                                    rowSpan={rowSpanCount}
                                    className={`px-2 py-2.5 text-right tabular-nums whitespace-nowrap font-bold text-foreground ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    {formatCurrency(item.paidAmount)}
                                  </td>
                                  <td
                                    rowSpan={rowSpanCount}
                                    className={`px-2 py-2.5 text-right tabular-nums whitespace-nowrap font-bold text-foreground ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    {formatCurrency(item.balance)}
                                  </td>
                                  <td
                                    rowSpan={rowSpanCount}
                                    className={`px-2 py-2.5 text-center ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    <div className="inline-flex flex-col items-center gap-1">
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                          item.paymentStatus === "paid"
                                            ? "bg-slate-100 text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-slate-100"
                                            : item.paymentStatus === "partial"
                                            ? "bg-slate-200 text-slate-900 border-slate-400 dark:bg-slate-800 dark:text-slate-300"
                                            : "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                                        }`}
                                      >
                                        {item.paymentStatus === "paid"
                                          ? "Paid"
                                          : item.paymentStatus === "partial"
                                          ? "Partial"
                                          : "Unpaid"}
                                      </span>
                                      {item.paymentMethodLabel && (
                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-slate-300 bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 max-w-[110px] whitespace-normal leading-tight text-center">
                                          {item.paymentMethodLabel}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td
                                    rowSpan={rowSpanCount}
                                    className={`px-2 py-2.5 text-right whitespace-nowrap ${
                                      isMultiItem ? "align-top" : ""
                                    }`}
                                  >
                                    <div className="flex items-center justify-end gap-1">
                                      {item.rawSale && item.balance > 0.01 && (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenCollectForItem(item)}
                                          className="px-1.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer"
                                          title="Collect payment against this invoice"
                                        >
                                          Collect
                                        </button>
                                      )}
                                      {vatFilter === "with_vat" && item.withVat && toTaxConversionTarget(item) && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const t = toTaxConversionTarget(item);
                                            if (t) openBulkConvertModal([t]);
                                          }}
                                          className="px-1.5 py-1 rounded border border-emerald-600/40 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-[11px] font-bold transition cursor-pointer"
                                          title="Attach Official FS # & Post Inc-VAT Sale to Tax Ledger"
                                        >
                                          To Tax
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEdit(item)}
                                        className="px-1.5 py-1 rounded border border-border text-[11px] font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                                        title="Edit Sale / Dispatch Record"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={openDeliveryInvoice}
                                        className="px-1.5 py-1 rounded bg-slate-900 hover:bg-black text-white text-[11px] font-bold transition cursor-pointer"
                                        title="Print Goods Delivery Note"
                                      >
                                        GDN
                                      </button>
                                      {(item.rawSale || (item.rawOrder && item.rawDispatchId)) && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setDeleteTarget({
                                              saleId: item.rawSale?.id,
                                              orderId: item.rawOrder?.id,
                                              dispatchId: item.rawDispatchId,
                                              referenceNo: item.referenceNo,
                                              isDispatch: item.sourceType === "order_dispatch",
                                            })
                                          }
                                          className="px-1.5 py-1 rounded border border-border text-[11px] font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                                          title={
                                            item.sourceType === "order_dispatch"
                                              ? "Delete Dispatched Sale, Restore Stock & Update Order"
                                              : "Delete Invoice & Restore Stock"
                                          }
                                        >
                                          Delete
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 text-xs font-black text-foreground">
                    <td colSpan={5} className="px-2 py-2.5 uppercase tracking-wider">
                      <div>{isFiltered ? `Filtered Total (${filtered.length} records)` : `Total All Sales (${filtered.length} records)`}</div>
                      {summaryMetrics.blocksByType.length > 1 && (
                        <div className="text-[11px] font-bold normal-case tracking-normal text-muted-foreground mt-0.5">
                          {summaryMetrics.blocksByType
                            .map((bt) => `${bt.code}: ${formatNumber(bt.quantity)}`)
                            .join(" · ")}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      {formatNumber(summaryMetrics.totalBlocksSold)}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground font-semibold">
                      —
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      {formatCurrency(summaryMetrics.totalRev)}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      {formatCurrency(summaryMetrics.totalCollected)}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      {formatCurrency(summaryMetrics.totalOutstanding)}
                    </td>
                    <td colSpan={2} className="px-2 py-2.5 text-right text-[11px] font-semibold text-muted-foreground">
                      {summaryMetrics.withVatTotal > 0 ? `VAT Incl.: ${formatCurrency(summaryMetrics.withVatTotal)}` : ""}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Card List */}
          <div className="space-y-3 lg:hidden">
            {paginatedItems.map((item, itemIdx) => {
              const hcb = hcbTypes.find((t) => t.id === item.hcbTypeId);
              const machine = item.machineId ? machines.find((m) => m.id === item.machineId) : null;
              const week = getSundayToSaturdayWeek(item.date);
              const prevWeek =
                itemIdx > 0 ? getSundayToSaturdayWeek(paginatedItems[itemIdx - 1].date) : null;
              const isNewWeek = itemIdx === 0 || prevWeek?.sundayISO !== week.sundayISO;
              const weekStats = weeklyStatsMap.get(week.sundayISO);
              const itemRows =
                item.items && item.items.length > 0
                  ? item.items
                  : [
                      {
                        hcb_type_id: item.hcbTypeId,
                        quantity: item.quantity,
                        unit_price: item.unitPrice,
                      },
                    ];
              const isMultiItem = itemRows.length > 1;
              return (
                <React.Fragment key={`mobile-${item.sourceType}-${item.id}`}>
                  {isNewWeek && (
                    <div
                      className={`px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 flex flex-wrap items-center justify-between gap-1.5 text-xs ${
                        itemIdx > 0 ? "mt-3 border-t-2 border-t-slate-900 dark:border-t-slate-300" : ""
                      }`}
                    >
                      <span className="font-black text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                        Week: {week.weekLabel}
                      </span>
                      {weekStats && (
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                          {formatNumber(weekStats.blocks)} blocks · {formatCurrency(weekStats.total)}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="app-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {toSelectionTarget(item) && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.referenceNo}`}
                            checked={selectedKeySet.has(toSelectionTarget(item)!.key)}
                            onChange={() => toggleSelectSaleKey(toSelectionTarget(item)!.key)}
                            className="w-4 h-4 rounded accent-slate-900 cursor-pointer"
                          />
                        )}
                        <span className="font-mono font-black text-base text-slate-950 dark:text-slate-100">{item.referenceNo}</span>
                        {item.sourceType === "order_dispatch" ? (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-900 text-white">
                            {item.orderNumber ? `Dispatch (${item.orderNumber})` : "Dispatch"}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            Direct
                          </span>
                        )}
                        {item.withVat && (
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 border border-emerald-700/40 shrink-0"
                            title="VAT Incl."
                            aria-label="VAT Incl."
                          />
                        )}
                        {item.withVat && !item.hasTaxAttachment && (
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full bg-white border border-slate-500 shrink-0"
                            title="No Attachment"
                            aria-label="No Attachment"
                          />
                        )}
                        {item.withWht && item.whtAmount > 0 && (
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500 border border-rose-700/40 shrink-0"
                            title="-3% WHT"
                            aria-label="-3% WHT"
                          />
                        )}
                        {item.fsNo?.trim() && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                            FS #{item.fsNo.trim()}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-foreground mt-1">{item.customerName}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatDateWithDay(item.date)}
                        {formatTime(item.createdAt) ? ` · ${formatTime(item.createdAt)}` : ""}
                        {item.customerPhone ? ` · ${item.customerPhone}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          item.paymentStatus === "paid"
                            ? "bg-slate-100 text-slate-900 border-slate-300"
                            : item.paymentStatus === "partial"
                            ? "bg-slate-200 text-slate-900 border-slate-400"
                            : "bg-slate-900 text-white border-slate-900"
                        }`}
                      >
                        {item.paymentStatus === "paid" ? "Paid" : item.paymentStatus === "partial" ? "Partial" : "Unpaid"}
                      </span>
                      {item.paymentMethodLabel && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold border border-slate-300 bg-slate-50 text-slate-700">
                          {item.paymentMethodLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    {!isMultiItem && (
                      <span className="font-bold text-foreground">{hcb?.code || "HCB"}</span>
                    )}
                    {machine && <span>{isMultiItem ? "" : "· "}Machine {machine.code}</span>}
                    {item.loadingStatus && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-700">
                        {item.loadingStatus}
                      </span>
                    )}
                    {(item.driverName || item.truckPlate) && (
                      <span>· {[item.driverName, item.truckPlate].filter(Boolean).join(" / ")}</span>
                    )}
                  </div>

                  {isMultiItem ? (
                    <div className="space-y-2 pt-2 border-t border-border/60">
                      <div className="rounded-lg border border-border/70 overflow-hidden text-xs">
                        <table className="w-full">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase text-muted-foreground font-bold">
                            <tr>
                              <th className="px-2.5 py-1.5 text-left">Type</th>
                              <th className="px-2.5 py-1.5 text-right">Qty</th>
                              <th className="px-2.5 py-1.5 text-right">Price</th>
                              <th className="px-2.5 py-1.5 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {itemRows.map((rowItem, idx) => {
                              const rHcb = hcbTypes.find((t) => t.id === rowItem.hcb_type_id);
                              const rMach = machines.find((m) => m.id === (rowItem.machine_id || item.machineId));
                              const rowQty = Number(rowItem.quantity) || 0;
                              const rowPrice = Number(rowItem.unit_price) || 0;
                              return (
                                <tr key={idx}>
                                  <td className="px-2.5 py-1.5 font-bold text-foreground">
                                    <span>{rHcb?.code || "HCB"}</span>
                                    {rMach && (
                                      <span className="block text-[10px] font-normal text-muted-foreground">
                                        Machine {rMach.code}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">
                                    {formatNumber(rowQty)}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right text-muted-foreground tabular-nums">
                                    {formatCurrency(rowPrice)}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-black tabular-nums text-foreground">
                                    {formatCurrency(rowQty * rowPrice)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-center pt-1">
                        <div>
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Paid</p>
                          <p className="text-xs font-bold text-emerald-700 tabular-nums">
                            {formatCurrency(item.paidAmount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">Balance</p>
                          <p className="text-xs font-bold text-rose-700 tabular-nums">
                            {formatCurrency(item.balance)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 gap-2 text-center pt-2 border-t border-border/60">
                      <div>
                        <p className="text-[10px] uppercase font-bold text-muted-foreground">Qty</p>
                        <p className="text-xs font-black text-foreground tabular-nums">{formatNumber(item.quantity)}</p>
                        {item.remainingQty !== undefined && item.remainingQty > 0 ? (
                          <span className="block text-[9px] text-muted-foreground">
                            {formatNumber(item.remainingQty)} rem.
                          </span>
                        ) : item.remainingQty === 0 ? (
                          <span className="block text-[9px] text-emerald-700 font-semibold">0 rem.</span>
                        ) : null}
                      </div>
                      <div>
                        <p className="text-[10px] uppercase font-bold text-muted-foreground">Total</p>
                        <p className="text-xs font-black text-foreground tabular-nums">{formatCurrency(item.totalPrice)}</p>
                        {item.withWht && item.whtAmount > 0 && (
                          <span className="block text-[9px] font-semibold text-amber-700">
                            −{formatCurrency(item.whtAmount)} WHT
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-[10px] uppercase font-bold text-muted-foreground">Paid</p>
                        <p className="text-xs font-bold text-emerald-700 tabular-nums">{formatCurrency(item.paidAmount)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase font-bold text-muted-foreground">Balance</p>
                        <p className="text-xs font-bold text-rose-700 tabular-nums">{formatCurrency(item.balance)}</p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border/60">
                    {item.rawSale && item.balance > 0.01 && (
                      <button
                        type="button"
                        onClick={() => handleOpenCollectForItem(item)}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                      >
                        Collect
                      </button>
                    )}
                    {vatFilter === "with_vat" && item.withVat && toTaxConversionTarget(item) && (
                      <button
                        type="button"
                        onClick={() => {
                          const t = toTaxConversionTarget(item);
                          if (t) openBulkConvertModal([t]);
                        }}
                        className="px-2.5 py-1 rounded border border-emerald-600/40 bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100 transition cursor-pointer"
                      >
                        To Tax
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(item)}
                      className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 transition cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const orderProgressByType = item.rawOrder
                          ? buildOrderProgressByType(
                              item.rawOrder,
                              hcbTypes,
                              itemRows.map((r) => r.hcb_type_id)
                            )
                          : undefined;
                        setActiveInvoice({
                          invoiceNo: item.referenceNo,
                          fsNo: item.fsNo,
                          orderNumber: item.orderNumber,
                          tripNumber: item.tripNumber,
                          date: item.date,
                          customerName: item.customerName,
                          customerPhone: item.customerPhone,
                          customerTin: item.customerTin,
                          deliveryLocation: item.deliveryLocation,
                          hcbTypeCode: hcb?.code,
                          hcbTypeName: hcb?.name,
                          hcbDescription: hcb?.description,
                          quantity: item.quantity,
                          unitPrice: item.unitPrice,
                          totalPrice: item.totalPrice,
                          grossTotal: item.grossTotal,
                          withVat: item.withVat,
                          withWht: item.withWht,
                          whtAmount: item.whtAmount,
                          items: itemRows.map((r) => {
                            const rHcb = hcbTypes.find((t) => t.id === r.hcb_type_id);
                            const rMach = machines.find((m) => m.id === (r.machine_id || item.machineId));
                            const q = Number(r.quantity) || 0;
                            const p = Number(r.unit_price) || 0;
                            return {
                              hcbTypeCode: rHcb?.code || "HCB",
                              hcbTypeName: rHcb?.name,
                              hcbDescription: rHcb?.description,
                              machineCode: rMach?.code || (r.machine_id || item.machineId)?.toUpperCase(),
                              quantity: q,
                              unitPrice: p,
                              totalPrice: q * p,
                            };
                          }),
                          remainingQty: item.remainingQty,
                          orderTotalQty: item.orderTotalQty,
                          orderProgressByType,
                          truckPlate: item.truckPlate,
                          driverName: item.driverName,
                          dispatcherName: item.dispatcherName,
                          notes: item.notes,
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold transition cursor-pointer"
                    >
                      Goods Delivery Note
                    </button>
                    {(item.rawSale || (item.rawOrder && item.rawDispatchId)) && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            saleId: item.rawSale?.id,
                            orderId: item.rawOrder?.id,
                            dispatchId: item.rawDispatchId,
                            referenceNo: item.referenceNo,
                            isDispatch: item.sourceType === "order_dispatch",
                          })
                        }
                        className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 transition cursor-pointer"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
                </React.Fragment>
              );
            })}

            {/* Mobile Filtered Total Card */}
            <div className="app-card p-3.5 bg-slate-100/80 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between text-xs font-black text-foreground">
                <span>{isFiltered ? `Filtered Total (${filtered.length} records)` : `Total (${filtered.length} records)`}</span>
                {summaryMetrics.withVatTotal > 0 && (
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                    VAT Incl.: {formatCurrency(summaryMetrics.withVatTotal)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 text-center pt-1.5 border-t border-border/60">
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Qty</p>
                  <p className="text-xs font-black text-foreground tabular-nums">{formatNumber(summaryMetrics.totalBlocksSold)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Total</p>
                  <p className="text-xs font-black text-foreground tabular-nums">{formatCurrency(summaryMetrics.totalRev)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Paid</p>
                  <p className="text-xs font-black text-foreground tabular-nums">{formatCurrency(summaryMetrics.totalCollected)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Balance</p>
                  <p className="text-xs font-black text-foreground tabular-nums">{formatCurrency(summaryMetrics.totalOutstanding)}</p>
                </div>
              </div>
            </div>
          </div>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
            totalItems={filtered.length}
            pageSize={pageSize}
          />
        </>
      )}

      {/* New Direct Sale Modal */}
      <SaleFormModal
        open={addModalOpen}
        onClose={closeSaleModal}
        onGeneratedInvoice={(inv) => setActiveInvoice(inv)}
        editingSaleId={editingSaleId}
        editingOldStockMap={editingOldStockMap}
        editingDispatchTarget={editingDispatchTarget}
        initialFormData={modalInitialFormData}
        draftRestored={draftRecovered}
        invoiceManuallyEditedInitial={invoiceManuallyEdited}
      />

      {/* Receive Money Modal (Unified Quick Payment) */}
      <QuickPaymentModal
        open={receiveMoneyOpen}
        onClose={() => {
          setReceiveMoneyOpen(false);
          setReceiveCustTarget(null);
          setReceiveSaleTarget(null);
        }}
        initialCustomer={receiveCustTarget}
        initialSale={receiveSaleTarget}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={deleteTarget?.isDispatch ? "Delete Dispatched Sale?" : "Delete Sales Invoice?"}
        description={
          deleteTarget?.isDispatch
            ? `Deleting dispatched invoice ${deleteTarget.referenceNo} will restore the blocks back to your yard stock, remove its payment receipts, and return the quantity to the parent order's remaining balance.`
            : "Deleting this invoice will restore the sold blocks back to your yard stock and remove all associated payment receipts."
        }
        confirmLabel="Delete & Restore Stock"
        onConfirm={() => {
          if (deleteTarget) {
            if (deleteTarget.saleId) {
              deleteSale(deleteTarget.saleId);
            } else if (deleteTarget.orderId && deleteTarget.dispatchId) {
              deleteOrderDispatch(deleteTarget.orderId, deleteTarget.dispatchId);
            }
            setDeleteTarget(null);
          }
        }}
      />

      {/* Bulk Delete Confirmation Dialog */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={`Delete ${selectedDeleteTargets.length} Selected Sales?`}
        description={`Deleting ${selectedDeleteTargets.length} selected sales/dispatch invoices will restore their blocks back to yard stock, remove their payment receipts, and update any parent customer orders. This action cannot be undone.`}
        confirmLabel={`Delete ${selectedDeleteTargets.length} Invoices`}
        onConfirm={() => {
          if (selectedDeleteTargets.length > 0) {
            const ok = deleteSalesBulk(selectedDeleteTargets);
            if (ok) {
              setSelectedSaleKeys([]);
              setBulkDeleteOpen(false);
            }
          }
        }}
      />

      {/* Printable Delivery Invoice Modal */}
      {activeInvoice && (
        <DeliveryInvoiceModal
          data={activeInvoice}
          onClose={() => setActiveInvoice(null)}
        />
      )}

      {/* Bulk / Single Delivery-to-Tax-Sale Conversion Modal */}
      <ConvertToTaxSaleModal
        open={convertModalOpen}
        onClose={() => setConvertModalOpen(false)}
        initialTargets={convertTargets}
        onSuccess={() => setSelectedSaleKeys([])}
      />
    </div>
  );
}
