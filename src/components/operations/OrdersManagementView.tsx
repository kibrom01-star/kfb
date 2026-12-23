import React, { useState, useMemo, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  formatCurrency,
  formatDateWithDay,
  getNextCustomerInvoiceNumber,
  getNextFsNumber,
  getCustomerInvoicePrefix,
  toGdnDocumentNumber,
  getNextSequentialCode,
  isoDate,
  todayISO,
  calculateSaleTaxBreakdown,
  isBeforeVatWhtEligible,
  WHT_BEFORE_VAT_THRESHOLD,
  normalizeEntityKey,
} from "../../lib/format";
import { notifyError } from "../../lib/notify";
import { useData } from "../../context/DataContext";
import type { CustomerOrder, OrderDispatch, OrderStatus, PaymentMethod, ProformaInvoice } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { AutocompleteInput } from "../common/AutocompleteInput";
import { LoadedByField } from "../common/LoadedByField";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import { getLastLoadedBy } from "../../lib/loadedByHistory";
import { buildSavedCustomerSuggestions, type SavedCustomerSuggestion } from "../../lib/entitySuggestions";
import { DeliveryInvoiceModal, type DeliveryInvoiceData } from "./DeliveryInvoiceModal";
import { useShortcutNew } from "../../lib/shortcuts";
import { buildOrderProgressByType, normalizeDispatchLineItems, projectOrderAfterDispatch } from "../../lib/invoiceProgress";
import { getNextTripNumber, sortDispatchesAsc } from "../../lib/tripOrder";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
} from "../../lib/draftStorage";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";

export function OrdersManagementView() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    company,
    orders = [],
    sales = [],
    manualVatSales = [],
    customers = [],
    hcbTypes = [],
    machines = [],
    setOrderPrice,
    dispatchOrderLoad,
    updateOrderDispatch,
    getHcbStock,
    createCustomerOrder,
    updateCustomerOrder,
    deleteCustomerOrder,
  } = useData();

  const [activeInvoice, setActiveInvoice] = useState<DeliveryInvoiceData | null>(null);

  const suggestedFsNo = useMemo(
    () => getNextFsNumber(sales, orders, manualVatSales),
    [sales, orders, manualVatSales]
  );

  // Active filter tab
  const [statusFilter, setStatusFilter] = useState<string>("outstanding");
  const [search, setSearch] = useState("");
  const [selectedHcbType, setSelectedHcbType] = useState<string>("all");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  const [pricingOrder, setPricingOrder] = useState<CustomerOrder | null>(null);
  const [unitPriceInput, setUnitPriceInput] = useState<number | "">("");
  const [itemPriceInputs, setItemPriceInputs] = useState<Record<string, number | "">>({});
  const [ownerNotesInput, setOwnerNotesInput] = useState<string>("");
  const [priceWithVat, setPriceWithVat] = useState<boolean>(false);
  const [priceWithWht, setPriceWithWht] = useState<boolean>(false);

  // Dispatch Truck Modal State (supports 1 or multiple block types in 1 trip)
  interface DispatchLineDraft {
    hcb_type_id: string;
    machine_id: string;
    quantity: number | "";
  }
  const initialDispatchDraft = useMemo(() => loadDraft<any>("order_dispatch"), []);
  const [dispatchOrder, setDispatchOrder] = useState<CustomerOrder | null>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchOrder ?? null : null)
  );
  const [editingDispatch, setEditingDispatch] = useState<OrderDispatch | null>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.editingDispatch ?? null : null)
  );
  const [dispatchDraftRecovered, setDispatchDraftRecovered] = useState<boolean>(
    () => Boolean(initialDispatchDraft?.isOpen && initialDispatchDraft?.data?.dispatchOrder)
  );
  const [dispatchLines, setDispatchLines] = useState<DispatchLineDraft[]>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchLines || [] : [])
  );
  const [dispatchDate, setDispatchDate] = useState<string>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchDate || todayISO() : todayISO())
  );
  const [dispatchFsNo, setDispatchFsNo] = useState<string>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchFsNo || "" : "")
  );
  const [dispatchTruckPlate, setDispatchTruckPlate] = useState<string>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchTruckPlate || "" : "")
  );
  const [dispatchDriverName, setDispatchDriverName] = useState<string>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchDriverName || "" : "")
  );
  const [dispatchDispatcherName, setDispatchDispatcherName] = useState<string>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchDispatcherName || "Rozi" : "Rozi")
  );
  const [dispatchDeliveryLocation, setDispatchDeliveryLocation] = useState<string>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchDeliveryLocation || "" : "")
  );
  const [dispatchLoadingStatus, setDispatchLoadingStatus] = useState<"Loaded by Labour" | "Not Loaded by Labour">(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchLoadingStatus || "Not Loaded by Labour" : "Not Loaded by Labour")
  );
  const [dispatchLoadedBy, setDispatchLoadedBy] = useState<string>(
    () =>
      initialDispatchDraft?.isOpen
        ? initialDispatchDraft?.data?.dispatchLoadedBy || getLastLoadedBy()
        : getLastLoadedBy()
  );
  const [dispatchNotes, setDispatchNotes] = useState<string>(
    () => (initialDispatchDraft?.isOpen ? initialDispatchDraft?.data?.dispatchNotes || "" : "")
  );
  const [dispatchWithWht, setDispatchWithWht] = useState<boolean>(
    () => Boolean(initialDispatchDraft?.isOpen && initialDispatchDraft?.data?.dispatchWithWht)
  );
  const [dispatchHasTaxAttachment, setDispatchHasTaxAttachment] = useState<boolean>(
    () => Boolean(initialDispatchDraft?.isOpen && initialDispatchDraft?.data?.dispatchHasTaxAttachment)
  );

  useEffect(() => {
    const handleHydrated = () => {
      if (!dispatchOrder) {
        const d = loadDraft<any>("order_dispatch");
        if (d?.isOpen && d.data?.dispatchOrder) {
          setDispatchOrder(d.data.dispatchOrder);
          setEditingDispatch(d.data.editingDispatch ?? null);
          setDispatchLines(d.data.dispatchLines || []);
          setDispatchDate(d.data.dispatchDate || todayISO());
          setDispatchFsNo(d.data.dispatchFsNo || "");
          setDispatchTruckPlate(d.data.dispatchTruckPlate || "");
          setDispatchDriverName(d.data.dispatchDriverName || "");
          setDispatchDispatcherName(d.data.dispatchDispatcherName || "Rozi");
          setDispatchDeliveryLocation(d.data.dispatchDeliveryLocation || "");
          setDispatchLoadingStatus(d.data.dispatchLoadingStatus || "Not Loaded by Labour");
          setDispatchLoadedBy(d.data.dispatchLoadedBy || "Abebe & Team (Labour Loading Crew)");
          setDispatchNotes(d.data.dispatchNotes || "");
          setDispatchDraftRecovered(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [dispatchOrder]);

  useEffect(() => {
    if (!dispatchOrder) return;
    saveDraft(
      "order_dispatch",
      {
        dispatchOrder,
        editingDispatch,
        dispatchLines,
        dispatchDate,
        dispatchFsNo,
        dispatchTruckPlate,
        dispatchDriverName,
        dispatchDispatcherName,
        dispatchDeliveryLocation,
        dispatchLoadingStatus,
        dispatchLoadedBy,
        dispatchNotes,
        dispatchWithWht,
        dispatchHasTaxAttachment,
      },
      {
        isOpen: true,
        summary: `${dispatchOrder.order_number} · ${dispatchOrder.customer_name}`,
      }
    );
  }, [
    dispatchOrder,
    editingDispatch,
    dispatchLines,
    dispatchDate,
    dispatchFsNo,
    dispatchTruckPlate,
    dispatchDriverName,
    dispatchDispatcherName,
    dispatchDeliveryLocation,
    dispatchLoadingStatus,
    dispatchLoadedBy,
    dispatchNotes,
    dispatchWithWht,
    dispatchHasTaxAttachment,
  ]);

  const closeDispatchModal = () => {
    setDispatchOrder(null);
    setEditingDispatch(null);
    setDispatchDraftRecovered(false);
    clearDraft("order_dispatch");
  };

  // Trip History Modal State
  const [viewTripsOrder, setViewTripsOrder] = useState<CustomerOrder | null>(null);

  // Delete Order State
  const [deleteOrderId, setDeleteOrderId] = useState<string | null>(null);

  const getBestMachineForType = (hcbTypeId: string): string => {
    const machineWithStock = machines.find((m: { id: string }) => getHcbStock(m.id, hcbTypeId) > 0) || machines[0];
    return machineWithStock?.id || "m-1";
  };

  const getTypeRemainingForDispatchModal = (order: CustomerOrder, hcbTypeId: string): number => {
    const matchedItem = order.items?.find((it) => it.hcb_type_id === hcbTypeId);
    const contractQty = matchedItem ? Number(matchedItem.quantity) || 0 : Number(order.quantity) || 0;
    const otherDispatched = (order.dispatches || [])
      .filter((d) => !editingDispatch || d.id !== editingDispatch.id)
      .reduce((sum, d) => {
        const lines = normalizeDispatchLineItems(d, order);
        return (
          sum +
          lines
            .filter((li) => li.hcb_type_id === hcbTypeId)
            .reduce((s, li) => s + li.quantity, 0)
        );
      }, 0);
    return Math.max(0, contractQty - otherDispatched);
  };

  const handleOpenDispatch = (order: CustomerOrder) => {
    setEditingDispatch(null);
    setDispatchDraftRecovered(false);
    setDispatchOrder(order);
    const orderItems = order.items && order.items.length > 0 ? order.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const targetHcbId = isMultiOrder ? "" : (orderItems?.[0]?.hcb_type_id || order.hcb_type_id);
    const rem = isMultiOrder
      ? 0
      : orderItems?.[0]
      ? Math.max(0, orderItems[0].quantity - (orderItems[0].dispatched_quantity || 0))
      : Math.max(0, order.quantity - (order.dispatched_quantity || 0));

    setDispatchLines([
      {
        hcb_type_id: targetHcbId,
        machine_id: "",
        quantity: rem > 0 ? rem : "",
      },
    ]);
    setDispatchDate(todayISO());
    const initialHasAttachment = Boolean(order.with_vat && order.has_tax_attachment !== false);
    setDispatchFsNo(initialHasAttachment ? (order.fs_no?.trim() || suggestedFsNo) : "");
    setDispatchTruckPlate("");
    setDispatchDriverName("");
    setDispatchDispatcherName("Rozi");
    setDispatchDeliveryLocation(order.delivery_location || "");
    setDispatchLoadingStatus("Not Loaded by Labour");
    setDispatchLoadedBy(getLastLoadedBy({ sales, orders }));
    setDispatchNotes("");
    setDispatchWithWht(Boolean(order.with_vat && order.with_wht));
    setDispatchHasTaxAttachment(initialHasAttachment);
  };

  const handleOpenEditDispatch = (order: CustomerOrder, dispatch: OrderDispatch) => {
    setViewTripsOrder(null);
    setEditingDispatch(dispatch);
    setDispatchDraftRecovered(false);
    setDispatchOrder(order);
    const lines = normalizeDispatchLineItems(dispatch, order);
    setDispatchLines(
      lines.map((li) => ({
        hcb_type_id: li.hcb_type_id || order.hcb_type_id,
        machine_id: li.machine_id || dispatch.machine_id || machines[0]?.id || "m-1",
        quantity: li.quantity,
      }))
    );
    setDispatchDate(dispatch.date || todayISO());
    setDispatchFsNo(dispatch.fs_no || "");
    setDispatchTruckPlate(dispatch.truck_plate || "");
    setDispatchDriverName(dispatch.driver_name || "");
    setDispatchDispatcherName(dispatch.dispatcher_name || "Rozi");
    setDispatchDeliveryLocation(dispatch.delivery_location || order.delivery_location || "");
    setDispatchLoadingStatus(dispatch.loading_status || "Not Loaded by Labour");
    setDispatchLoadedBy(dispatch.loaded_by || "Abebe & Team (Labour Loading Crew)");
    setDispatchNotes(dispatch.notes || "");
    setDispatchWithWht(Boolean((dispatch.with_vat ?? order.with_vat) && (dispatch.with_wht ?? order.with_wht)));
    setDispatchHasTaxAttachment(
      Boolean((dispatch.with_vat ?? order.with_vat) && (dispatch.has_tax_attachment ?? order.has_tax_attachment) !== false)
    );
  };

  const handleAddDispatchLine = () => {
    if (!dispatchOrder) return;
    const orderItems = dispatchOrder.items && dispatchOrder.items.length > 0 ? dispatchOrder.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const nextHcbId = isMultiOrder ? "" : (orderItems?.[0]?.hcb_type_id || dispatchOrder.hcb_type_id);
    const rem = nextHcbId ? getTypeRemainingForDispatchModal(dispatchOrder, nextHcbId) : 0;
    setDispatchLines((prev) => [
      ...prev,
      {
        hcb_type_id: nextHcbId,
        machine_id: "",
        quantity: rem > 0 ? rem : "",
      },
    ]);
  };

  const handleRemoveDispatchLine = (idx: number) => {
    setDispatchLines((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleUpdateDispatchLine = (idx: number, patch: Partial<DispatchLineDraft>) => {
    setDispatchLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const updated = { ...line, ...patch };
        if (patch.hcb_type_id && patch.hcb_type_id !== line.hcb_type_id && dispatchOrder) {
          if (!editingDispatch && patch.quantity === undefined) {
            const rem = getTypeRemainingForDispatchModal(dispatchOrder, patch.hcb_type_id);
            updated.quantity = rem > 0 ? rem : "";
          }
        }
        return updated;
      })
    );
  };

  const handleSaveDispatch = (e?: React.FormEvent, shouldPrint = true) => {
    e?.preventDefault();
    if (!dispatchOrder) return;
    const isMultiOrder = Boolean(dispatchOrder.items && dispatchOrder.items.length > 1);
    if (isMultiOrder && dispatchLines.some((l) => Number(l.quantity) > 0 && !l.hcb_type_id)) {
      notifyError("Please select a block type for each trip load item.");
      return;
    }
    if (dispatchLines.some((l) => Number(l.quantity) > 0 && !l.machine_id)) {
      notifyError("Please select a Source Machine Line for each trip load item.");
      return;
    }
    const validLines = dispatchLines
      .map((l) => ({
        hcb_type_id: isMultiOrder ? l.hcb_type_id : (l.hcb_type_id || dispatchOrder.hcb_type_id),
        machine_id: l.machine_id,
        quantity: Number(l.quantity) || 0,
      }))
      .filter((l) => l.hcb_type_id && l.machine_id && l.quantity > 0);

    if (validLines.length === 0) {
      notifyError("Please select a block type and enter a valid trip quantity.");
      return;
    }

    const totalQty = validLines.reduce((sum, l) => sum + l.quantity, 0);
    const primaryLine = validLines[0];

    const resolvedItems = validLines.map((l) => {
      const existingUnit = editingDispatch?.items?.find((it) => it.hcb_type_id === l.hcb_type_id)?.unit_price;
      const orderUnit = dispatchOrder.items?.find((it) => it.hcb_type_id === l.hcb_type_id)?.unit_price;
      return {
        hcb_type_id: l.hcb_type_id,
        machine_id: l.machine_id,
        quantity: l.quantity,
        unit_price: existingUnit ?? orderUnit ?? dispatchOrder.unit_price,
      };
    });

    const dispatchWithVat = Boolean(editingDispatch?.with_vat ?? dispatchOrder.with_vat);
    const tripGrossTotal = resolvedItems.reduce(
      (sum, it) => sum + it.quantity * (Number(it.unit_price) || 0),
      0
    );
    const dispatchTaxBreakdown = calculateSaleTaxBreakdown(
      tripGrossTotal,
      dispatchWithVat,
      Boolean(dispatchWithVat && dispatchWithWht)
    );
    const effectiveDispatchWithWht = dispatchTaxBreakdown.whtAmount > 0;

    const openSavedDispatchInvoice = (invoiceNo: string, tripNumber: number, excludeDispatchId?: string) => {
      const projectedOrder = projectOrderAfterDispatch(dispatchOrder, resolvedItems, excludeDispatchId);
      const orderProgressByType = projectedOrder
        ? buildOrderProgressByType(
            projectedOrder,
            hcbTypes,
            resolvedItems.map((it) => it.hcb_type_id)
          )
        : undefined;
      const primaryHcb = hcbTypes.find((h) => h.id === primaryLine.hcb_type_id);
      const remainingQty = projectedOrder
        ? Math.max(0, (Number(projectedOrder.quantity) || 0) - (Number(projectedOrder.dispatched_quantity) || 0))
        : undefined;

      setActiveInvoice({
        invoiceNo,
        fsNo: dispatchFsNo.trim() || undefined,
        orderNumber: dispatchOrder.order_number,
        tripNumber,
        date: dispatchDate,
        customerName: dispatchOrder.customer_name,
        customerPhone: dispatchOrder.customer_phone,
        customerTin:
          dispatchOrder.customer_tin ||
          customers.find(
            (c) =>
              c.id === dispatchOrder.customer_id ||
              c.name.trim().toLowerCase() === dispatchOrder.customer_name.trim().toLowerCase()
          )?.tin,
        deliveryLocation: dispatchDeliveryLocation.trim() || dispatchOrder.delivery_location,
        hcbTypeCode: primaryHcb?.code,
        hcbTypeName: primaryHcb?.name,
        hcbDescription: primaryHcb?.description,
        quantity: totalQty,
        unitPrice: resolvedItems[0]?.unit_price || dispatchOrder.unit_price || 34,
        totalPrice: dispatchTaxBreakdown.netTotal,
        grossTotal: dispatchTaxBreakdown.grossTotal,
        withVat: dispatchWithVat,
        withWht: effectiveDispatchWithWht,
        whtAmount: dispatchTaxBreakdown.whtAmount,
        items: resolvedItems.map((li) => {
          const t = hcbTypes.find((h) => h.id === li.hcb_type_id);
          const m = machines.find((x: { id: string; code: string }) => x.id === li.machine_id);
          const up = Number(li.unit_price) || 0;
          return {
            hcbTypeCode: t?.code || li.hcb_type_id,
            hcbTypeName: t?.name,
            hcbDescription: t?.description,
            machineCode: m?.code || li.machine_id?.toUpperCase(),
            quantity: li.quantity,
            unitPrice: up,
            totalPrice: li.quantity * up,
          };
        }),
        remainingQty,
        orderTotalQty: dispatchOrder.quantity,
        orderProgressByType,
        truckPlate: dispatchTruckPlate.trim() || undefined,
        driverName: dispatchDriverName.trim() || undefined,
        dispatcherName: dispatchDispatcherName.trim() || "Rozi",
        notes: dispatchNotes.trim() || undefined,
      });
    };

    if (editingDispatch) {
      const ok = updateOrderDispatch(dispatchOrder.id, editingDispatch.id, {
        date: dispatchDate,
        machine_id: primaryLine.machine_id,
        hcb_type_id: primaryLine.hcb_type_id,
        quantity: totalQty,
        items: resolvedItems,
        with_vat: dispatchWithVat,
        has_tax_attachment: dispatchWithVat ? dispatchHasTaxAttachment : undefined,
        with_wht: effectiveDispatchWithWht,
        fs_no: dispatchFsNo.trim(),
        truck_plate: dispatchTruckPlate.trim(),
        driver_name: dispatchDriverName.trim(),
        dispatcher_name: dispatchDispatcherName.trim() || "Rozi",
        delivery_location: dispatchDeliveryLocation.trim(),
        loading_status: dispatchLoadingStatus,
        loaded_by: dispatchLoadingStatus === "Loaded by Labour" ? dispatchLoadedBy.trim() : "",
        notes: dispatchNotes.trim(),
      });
      if (ok) {
        if (shouldPrint) {
          const tripNo = editingDispatch.trip_number || 1;
          const invNo =
            toGdnDocumentNumber(editingDispatch.sale_invoice_no) ||
            `${getCustomerInvoicePrefix(dispatchOrder.customer_name, customers)}-${String(tripNo).padStart(3, "0")}`;
          openSavedDispatchInvoice(invNo, tripNo, editingDispatch.id);
        }
        closeDispatchModal();
      }
      return;
    }

    const nextTripNumber = getNextTripNumber(dispatchOrder.dispatches);
    const nextInvoiceNo = getNextCustomerInvoiceNumber(
      [
        ...sales.map((s) => s.invoice_no),
        ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
      ],
      dispatchOrder.customer_name,
      3,
      customers
    );

    const ok = dispatchOrderLoad(dispatchOrder.id, {
      date: dispatchDate,
      machine_id: primaryLine.machine_id,
      hcb_type_id: primaryLine.hcb_type_id,
      quantity: totalQty,
      items: resolvedItems,
      with_vat: dispatchWithVat,
      has_tax_attachment: dispatchWithVat ? dispatchHasTaxAttachment : undefined,
      with_wht: effectiveDispatchWithWht,
      fs_no: dispatchFsNo.trim() || undefined,
      truck_plate: dispatchTruckPlate.trim(),
      driver_name: dispatchDriverName.trim(),
      dispatcher_name: dispatchDispatcherName.trim() || "Rozi",
      delivery_location: dispatchDeliveryLocation.trim(),
      loading_status: dispatchLoadingStatus,
      loaded_by: dispatchLoadingStatus === "Loaded by Labour" ? dispatchLoadedBy.trim() : "",
      notes: dispatchNotes.trim(),
    });
    if (ok) {
      if (shouldPrint) {
        openSavedDispatchInvoice(nextInvoiceNo, nextTripNumber);
      }
      closeDispatchModal();
    }
  };

  const handleViewTrips = (order: CustomerOrder) => {
    setViewTripsOrder(order);
  };

  // Create / Edit Order Modal State (supports 1 or multiple block types in one order)
  const makeDefaultOrderItem = () => ({
    hcb_type_id: "",
    quantity: "" as number | "",
    unit_price: "" as number | "",
    dispatched_quantity: 0,
  });

  const makeEmptyOrderForm = () => ({
    order_number: "",
    order_date: todayISO(),
    status: "confirmed" as OrderStatus,
    customer_id: "",
    customer_name: "",
    customer_phone: "",
    customer_tin: "",
    customer_account_type: "" as "Corporate" | "Individual" | "",
    items: [makeDefaultOrderItem()],
    delivery_location: "",
    loading_status: "Not Loaded by Labour" as "Loaded by Labour" | "Not Loaded by Labour",
    customer_notes: "",
    paid_amount: "" as number | "",
    payment_method: "" as PaymentMethod | "",
    owner_notes: "",
    with_vat: false,
    has_tax_attachment: false,
    with_wht: false,
    fs_no: "",
  });

  const initialOrderDraft = useMemo(() => loadDraft<any>("order_form"), []);
  const [createModalOpen, setCreateModalOpen] = useState<boolean>(() => Boolean(initialOrderDraft?.isOpen));
  const [editingOrderId, setEditingOrderId] = useState<string | null>(
    () => initialOrderDraft?.data?.editingOrderId ?? null
  );
  const [orderDraftRecovered, setOrderDraftRecovered] = useState<boolean>(() => Boolean(initialOrderDraft?.isOpen));
  const [newOrderPaymentType, setNewOrderPaymentType] = useState<"full" | "partial" | "unpaid">(
    () => initialOrderDraft?.data?.newOrderPaymentType || "full"
  );
  const [newOrderForm, setNewOrderForm] = useState<{
    order_number: string;
    order_date: string;
    status: OrderStatus;
    customer_id: string;
    customer_name: string;
    customer_phone: string;
    customer_tin: string;
    customer_account_type: "Corporate" | "Individual" | "";
    items: Array<{ hcb_type_id: string; quantity: number | ""; unit_price: number | ""; dispatched_quantity?: number }>;
    delivery_location: string;
    loading_status: "Loaded by Labour" | "Not Loaded by Labour";
    customer_notes: string;
    paid_amount: number | "";
    payment_method: PaymentMethod | "";
    owner_notes: string;
    with_vat: boolean;
    has_tax_attachment: boolean;
    with_wht: boolean;
    fs_no: string;
  }>(() => initialOrderDraft?.data?.newOrderForm || makeEmptyOrderForm());

  useEffect(() => {
    const handleHydrated = () => {
      if (!createModalOpen) {
        const d = loadDraft<any>("order_form");
        if (d?.isOpen && d.data?.newOrderForm) {
          setEditingOrderId(d.data.editingOrderId ?? null);
          setNewOrderPaymentType(d.data.newOrderPaymentType || "full");
          setNewOrderForm({ ...makeEmptyOrderForm(), ...d.data.newOrderForm });
          setOrderDraftRecovered(true);
          setCreateModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [createModalOpen]);

  useEffect(() => {
    if (!createModalOpen) return;
    saveDraft(
      "order_form",
      { editingOrderId, newOrderPaymentType, newOrderForm },
      {
        isOpen: true,
        summary: editingOrderId
          ? `Edit ${newOrderForm.order_number || "Order"}`
          : newOrderForm.customer_name?.trim() || "New Order Draft",
      }
    );
  }, [createModalOpen, editingOrderId, newOrderPaymentType, newOrderForm]);

  const closeCreateOrderModal = () => {
    setCreateModalOpen(false);
    setEditingOrderId(null);
    setOrderDraftRecovered(false);
    setNewOrderPaymentType("full");
    setNewOrderForm(makeEmptyOrderForm());
    clearDraft("order_form");
  };

  const handleOpenCreateOrder = () => {
    setEditingOrderId(null);
    setOrderDraftRecovered(false);
    setNewOrderPaymentType("full");
    setNewOrderForm(makeEmptyOrderForm());
    setCreateModalOpen(true);
  };

  useEffect(() => {
    const proforma = (location.state as { fromProforma?: ProformaInvoice } | null)?.fromProforma;
    if (!proforma) return;

    const matchedCust = customers.find(
      (c) =>
        (proforma.customer_id && c.id === proforma.customer_id) ||
        normalizeEntityKey(c.name) === normalizeEntityKey(proforma.customer_name)
    );

    const mappedItems = (proforma.items || []).map((it) => {
      let resolvedTypeId = it.hcb_type_id || "";
      if (!resolvedTypeId && it.description) {
        const descLower = it.description.toLowerCase();
        const byCode = hcbTypes.find((h) => descLower.includes(h.code.toLowerCase()));
        if (byCode) resolvedTypeId = byCode.id;
      }
      return {
        hcb_type_id: resolvedTypeId || hcbTypes[0]?.id || "",
        quantity: it.quantity ? Number(it.quantity) : ("" as const),
        unit_price: it.unit_price ? Number(it.unit_price) : ("" as const),
        dispatched_quantity: 0,
      };
    });

    setEditingOrderId(null);
    setOrderDraftRecovered(false);
    setNewOrderPaymentType("unpaid");
    setNewOrderForm({
      ...makeEmptyOrderForm(),
      customer_id: matchedCust?.id || proforma.customer_id || "",
      customer_name: matchedCust?.name || proforma.customer_name || "",
      customer_phone: proforma.customer_phone || matchedCust?.phone || "",
      customer_tin: proforma.customer_tin || matchedCust?.tin || "",
      customer_account_type: matchedCust?.account_type || "Corporate",
      delivery_location: proforma.delivery_location || matchedCust?.address || "",
      items: mappedItems.length > 0 ? mappedItems : [makeDefaultOrderItem()],
      with_vat: Boolean((proforma.total_vat_15 || 0) > 0),
      with_wht: false,
      customer_notes: [
        `Converted from Proforma ${proforma.proforma_no}`,
        proforma.notes || "",
      ]
        .filter(Boolean)
        .join(" — "),
    });
    setCreateModalOpen(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, customers, hcbTypes, navigate]);

  const handleOpenEditOrder = (order: CustomerOrder) => {
    setEditingOrderId(order.id);
    setOrderDraftRecovered(false);
    const itemsList =
      order.items && order.items.length > 0
        ? order.items.map((it) => ({
            hcb_type_id: it.hcb_type_id,
            quantity: it.quantity,
            unit_price: it.unit_price,
            dispatched_quantity: it.dispatched_quantity || 0,
          }))
        : [
            {
              hcb_type_id: order.hcb_type_id,
              quantity: order.quantity,
              unit_price: order.unit_price ?? (hcbTypes.find((t) => t.id === order.hcb_type_id)?.default_price || 34),
              dispatched_quantity: order.dispatched_quantity || 0,
            },
          ];

    const totalVal = Number(order.total_price) || itemsList.reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), 0);
    const paidVal = Number(order.paid_amount) || 0;
    const payMode: "full" | "partial" | "unpaid" =
      paidVal >= totalVal && totalVal > 0 ? "full" : paidVal > 0 ? "partial" : "unpaid";

    setNewOrderPaymentType(payMode);
    setNewOrderForm({
      order_number: order.order_number || "",
      order_date: order.created_at
        ? (/^\d{4}-\d{2}-\d{2}/.test(order.created_at)
            ? order.created_at.slice(0, 10)
            : isoDate(new Date(order.created_at)))
        : todayISO(),
      status: order.status || "confirmed",
      customer_id: order.customer_id || "",
      customer_name: order.customer_name || "",
      customer_phone: order.customer_phone || "",
      customer_tin: order.customer_tin || "",
      customer_account_type: order.customer_account_type || "Corporate",
      items: itemsList,
      delivery_location: order.delivery_location || "",
      loading_status: order.loading_status || "Not Loaded by Labour",
      customer_notes: order.customer_notes || "",
      paid_amount: paidVal > 0 ? paidVal : "",
      payment_method: order.payment_method || "Cash",
      owner_notes: order.owner_notes || "",
      with_vat: Boolean(order.with_vat),
      has_tax_attachment: Boolean(order.with_vat && order.has_tax_attachment !== false),
      with_wht: Boolean(order.with_vat && order.with_wht),
      fs_no: order.fs_no || "",
    });
    setCreateModalOpen(true);
  };

  useShortcutNew(() => {
    handleOpenCreateOrder();
  });

  const savedCustomerSuggestions = useMemo(
    () => buildSavedCustomerSuggestions({ customers, sales, orders }),
    [customers, sales, orders]
  );

  const applyOrderCustomerSuggestion = (item: SavedCustomerSuggestion) => {
    setNewOrderForm((prev) => ({
      ...prev,
      customer_id: item.customerId || "",
      customer_name: item.name,
      customer_phone: item.phone || prev.customer_phone,
      customer_tin: item.tin || prev.customer_tin,
      customer_account_type: item.account_type || prev.customer_account_type,
      delivery_location: item.address || prev.delivery_location,
    }));
  };

  const createOrderTotalQty = useMemo(
    () => newOrderForm.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0),
    [newOrderForm.items]
  );

  const createOrderGrossVal = useMemo(
    () =>
      newOrderForm.items.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0),
        0
      ),
    [newOrderForm.items]
  );

  const createOrderTaxBreakdown = useMemo(
    () =>
      calculateSaleTaxBreakdown(
        createOrderGrossVal,
        newOrderForm.with_vat,
        newOrderForm.with_wht
      ),
    [createOrderGrossVal, newOrderForm.with_vat, newOrderForm.with_wht]
  );
  const createOrderTotalVal = createOrderTaxBreakdown.netTotal;

  const handleAddNewOrderItem = () => {
    setNewOrderForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          hcb_type_id: "",
          quantity: "",
          unit_price: "",
        },
      ],
    }));
  };

  const handleRemoveNewOrderItem = (index: number) => {
    setNewOrderForm((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((_, idx) => idx !== index) : prev.items,
    }));
  };

  const handleUpdateNewOrderItem = (
    index: number,
    patch: Partial<{ hcb_type_id: string; quantity: number | ""; unit_price: number | "" }>
  ) => {
    setNewOrderForm((prev) => ({
      ...prev,
      items: prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const updated = { ...item, ...patch };
        if (patch.hcb_type_id !== undefined && patch.unit_price === undefined) {
          if (patch.hcb_type_id === "") {
            updated.unit_price = "";
          } else {
            const matchedType = hcbTypes.find((t: { id: string; default_price?: number }) => t.id === patch.hcb_type_id);
            if (matchedType?.default_price !== undefined) {
              updated.unit_price = matchedType.default_price;
            }
          }
        }
        return updated;
      }),
    }));
  };

  // Open Pricing / Adjust Price Modal
  const handleOpenPricing = (order: CustomerOrder) => {
    setPricingOrder(order);
    setUnitPriceInput(order.unit_price || "");
    if (order.items && order.items.length > 0) {
      const map: Record<string, number | ""> = {};
      order.items.forEach((it) => {
        map[it.hcb_type_id] = it.unit_price;
      });
      setItemPriceInputs(map);
    } else {
      setItemPriceInputs({});
    }
    setOwnerNotesInput(order.owner_notes || "");
    setPriceWithVat(Boolean(order.with_vat));
    setPriceWithWht(Boolean(order.with_vat && order.with_wht));
  };

  // Submit Price Adjustment
  const handleSavePrice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pricingOrder) return;
    if (pricingOrder.items && pricingOrder.items.length > 0) {
      const numericMap: Record<string, number> = {};
      for (const it of pricingOrder.items) {
        const val = Number(itemPriceInputs[it.hcb_type_id]);
        if (!val || val <= 0) {
          notifyError("Please enter a valid unit price greater than 0 for all block types.");
          return;
        }
        numericMap[it.hcb_type_id] = val;
      }
      const firstPrice = numericMap[pricingOrder.items[0].hcb_type_id] || Number(unitPriceInput) || 34;
      const ok = setOrderPrice(
        pricingOrder.id,
        firstPrice,
        0,
        ownerNotesInput,
        priceWithVat,
        Boolean(priceWithVat && priceWithWht),
        numericMap
      );
      if (ok) {
        setPricingOrder(null);
      }
      return;
    }

    const ok = setOrderPrice(
      pricingOrder.id,
      Number(unitPriceInput),
      0,
      ownerNotesInput,
      priceWithVat,
      Boolean(priceWithVat && priceWithWht)
    );
    if (ok) {
      setPricingOrder(null);
    }
  };

  // Handle Customer Selection in New Order Form
  const handleSelectCustomer = (customerId: string) => {
    const foundSuggestion = savedCustomerSuggestions.find((c) => c.customerId === customerId);
    if (foundSuggestion) {
      applyOrderCustomerSuggestion(foundSuggestion);
      return;
    }
    const cust = customers.find((c: { id: string }) => c.id === customerId);
    if (cust) {
      setNewOrderForm((prev) => ({
        ...prev,
        customer_id: cust.id,
        customer_name: cust.name,
        customer_phone: cust.phone || "",
        customer_tin: cust.tin || "",
        customer_account_type: (cust as any).account_type || "Corporate",
        delivery_location: (cust as any).address || prev.delivery_location,
      }));
    }
  };

  // Handle Create / Edit Order Submit
  const handleCreateOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrderForm.customer_name.trim()) {
      notifyError("Customer Name is required.");
      return;
    }

    const cleanItems: Array<{ hcb_type_id: string; quantity: number; unit_price: number; dispatched_quantity?: number }> = [];
    for (let i = 0; i < newOrderForm.items.length; i++) {
      const it = newOrderForm.items[i];
      const q = Number(it.quantity);
      const p = Number(it.unit_price);
      const minDisp = Number(it.dispatched_quantity) || 0;
      if (!it.hcb_type_id) {
        notifyError(`Please select an HCB Type on item #${i + 1}.`);
        return;
      }
      if (!q || q <= 0) {
        notifyError(`Please enter a valid quantity greater than 0 on item #${i + 1}.`);
        return;
      }
      if (q < minDisp) {
        notifyError(`Item #${i + 1} quantity cannot be less than already dispatched (${minDisp.toLocaleString()}).`);
        return;
      }
      if (!p || p <= 0) {
        notifyError(`Please enter a valid unit price greater than 0 on item #${i + 1}.`);
        return;
      }
      cleanItems.push({
        hcb_type_id: it.hcb_type_id,
        quantity: q,
        unit_price: p,
        dispatched_quantity: minDisp,
      });
    }

    if (!newOrderForm.customer_account_type) {
      notifyError("Please select a Customer Type.");
      return;
    }
    if (newOrderPaymentType !== "unpaid" && !newOrderForm.payment_method) {
      notifyError("Please select a Payment Method.");
      return;
    }

    const totalQty = cleanItems.reduce((sum, it) => sum + it.quantity, 0);
    const totalOrderGross = cleanItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
    const orderTaxBreakdown = calculateSaleTaxBreakdown(
      totalOrderGross,
      Boolean(newOrderForm.with_vat),
      Boolean(newOrderForm.with_vat && newOrderForm.with_wht)
    );
    const effectiveOrderWithWht = orderTaxBreakdown.whtAmount > 0;
    const totalOrderVal = orderTaxBreakdown.netTotal;
    const finalPaidAmount =
      newOrderPaymentType === "full"
        ? totalOrderVal
        : newOrderPaymentType === "partial"
        ? Number(newOrderForm.paid_amount) || 0
        : 0;
    const resolvedAccountType = newOrderForm.customer_account_type;
    const resolvedPayMethod = (newOrderForm.payment_method || "Cash") as PaymentMethod;

    if (editingOrderId) {
      const existing = orders.find((o) => o.id === editingOrderId);
      const origDate = existing?.created_at
        ? (/^\d{4}-\d{2}-\d{2}/.test(existing.created_at)
            ? existing.created_at.slice(0, 10)
            : isoDate(new Date(existing.created_at)))
        : "";
      const nextCreatedAt =
        newOrderForm.order_date && newOrderForm.order_date !== origDate
          ? `${newOrderForm.order_date}T12:00:00.000Z`
          : existing?.created_at || new Date().toISOString();

      const ok = updateCustomerOrder(editingOrderId, {
        order_number: newOrderForm.order_number.trim() || existing?.order_number,
        created_at: nextCreatedAt,
        customer_id: newOrderForm.customer_id,
        customer_name: newOrderForm.customer_name.trim(),
        customer_phone: newOrderForm.customer_phone.trim(),
        customer_tin: newOrderForm.customer_tin.trim() || undefined,
        customer_account_type: resolvedAccountType,
        items: cleanItems.map((it) => ({
          hcb_type_id: it.hcb_type_id,
          quantity: it.quantity,
          unit_price: it.unit_price,
          dispatched_quantity: it.dispatched_quantity || 0,
        })),
        delivery_location: newOrderForm.delivery_location.trim(),
        loading_status: newOrderForm.loading_status,
        customer_notes: newOrderForm.customer_notes.trim() || undefined,
        owner_notes: newOrderForm.owner_notes.trim() || undefined,
        paid_amount: finalPaidAmount,
        payment_method: resolvedPayMethod,
        with_vat: Boolean(newOrderForm.with_vat),
        has_tax_attachment: newOrderForm.with_vat ? Boolean(newOrderForm.has_tax_attachment) : undefined,
        fs_no: newOrderForm.fs_no.trim() || undefined,
        with_wht: effectiveOrderWithWht,
        wht_amount: orderTaxBreakdown.whtAmount,
        gross_total: orderTaxBreakdown.grossTotal,
        status: newOrderForm.status,
      });
      if (ok) {
        closeCreateOrderModal();
      }
      return;
    }

    createCustomerOrder({
      customer_id: newOrderForm.customer_id,
      customer_name: newOrderForm.customer_name.trim(),
      customer_phone: newOrderForm.customer_phone.trim(),
      customer_tin: newOrderForm.customer_tin.trim() || undefined,
      customer_account_type: resolvedAccountType,
      hcb_type_id: cleanItems[0].hcb_type_id,
      quantity: totalQty,
      unit_price: cleanItems[0].unit_price,
      items: cleanItems.map(({ hcb_type_id, quantity, unit_price }) => ({ hcb_type_id, quantity, unit_price })),
      delivery_location: newOrderForm.delivery_location.trim(),
      loading_status: newOrderForm.loading_status,
      customer_notes: newOrderForm.customer_notes.trim() || undefined,
      owner_notes: newOrderForm.owner_notes.trim() || undefined,
      paid_amount: finalPaidAmount,
      payment_method: resolvedPayMethod,
      with_vat: Boolean(newOrderForm.with_vat),
      has_tax_attachment: newOrderForm.with_vat ? Boolean(newOrderForm.has_tax_attachment) : undefined,
      fs_no: newOrderForm.fs_no.trim() || undefined,
      with_wht: effectiveOrderWithWht,
    });
    closeCreateOrderModal();
  };

  // Filter orders with complete defensive null/undefined guards
  const filteredOrders = useMemo(() => {
    const list = Array.isArray(orders) ? orders : [];
    return list.filter((o) => {
      if (!o) return false;
      const orderQty = Number(o.quantity) || 0;
      const dispatchedQty = Number(o.dispatched_quantity) || 0;
      const rem = Math.max(0, orderQty - dispatchedQty);

      // Status Filter
      if (statusFilter === "outstanding") {
        if (o.status === "delivered" || o.status === "cancelled" || rem <= 0) return false;
      } else if (statusFilter !== "all" && o.status !== statusFilter) {
        return false;
      }

      // HCB Type Filter (matches either primary hcb_type_id or any line item in multi-type order)
      if (selectedHcbType !== "all") {
        const matchesPrimary = o.hcb_type_id === selectedHcbType;
        const matchesItem = o.items?.some((it) => it.hcb_type_id === selectedHcbType);
        if (!matchesPrimary && !matchesItem) return false;
      }

      // Search Filter
      if (search.trim()) {
        const q = search.toLowerCase();
        const num = String(o.order_number || "").toLowerCase();
        const name = String(o.customer_name || "").toLowerCase();
        const phone = String(o.customer_phone || "").toLowerCase();
        const loc = String(o.delivery_location || "").toLowerCase();
        const inv = toGdnDocumentNumber(o.sale_invoice_no).toLowerCase();
        return (
          num.includes(q) ||
          name.includes(q) ||
          phone.includes(q) ||
          loc.includes(q) ||
          inv.includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => compareByDate(a.created_at, b.created_at, dateSortOrder, a.created_at, b.created_at));
  }, [orders, statusFilter, selectedHcbType, search, dateSortOrder]);

  // Outstanding Orders & Production Shortage Breakdown
  const outstandingMetrics = useMemo(() => {
    const list = Array.isArray(orders) ? orders : [];
    const activeOrders = list.filter((o) => {
      if (!o) return false;
      const q = Number(o.quantity) || 0;
      const d = Number(o.dispatched_quantity) || 0;
      return o.status !== "delivered" && o.status !== "cancelled" && q > d;
    });

    const totalRemainingBlocks = activeOrders.reduce((sum, o) => {
      const q = Number(o.quantity) || 0;
      const d = Number(o.dispatched_quantity) || 0;
      return sum + Math.max(0, q - d);
    }, 0);

    const totalDispatchedBlocks = activeOrders.reduce(
      (sum, o) => sum + (Number(o.dispatched_quantity) || 0),
      0
    );

    const totalActiveContractValue = activeOrders.reduce((sum, o) => {
      const val = Number(o.total_price);
      if (!isNaN(val) && val > 0) return sum + val;
      const q = Number(o.quantity) || 0;
      const up = Number(o.unit_price) || 0;
      return sum + q * up;
    }, 0);

    const typesList = Array.isArray(hcbTypes) ? hcbTypes : [];
    const byHcb = typesList.map((h) => {
      const committed = activeOrders.reduce((sum, o) => {
        if (o.items && o.items.length > 0) {
          const itemSum = o.items
            .filter((it) => it.hcb_type_id === h.id)
            .reduce((acc, it) => acc + Math.max(0, (Number(it.quantity) || 0) - (Number(it.dispatched_quantity) || 0)), 0);
          return sum + itemSum;
        }
        if (o.hcb_type_id === h.id) {
          const q = Number(o.quantity) || 0;
          const d = Number(o.dispatched_quantity) || 0;
          return sum + Math.max(0, q - d);
        }
        return sum;
      }, 0);
      const yardStock = typeof getHcbStock === "function" ? getHcbStock(undefined, h.id) : 0;
      const shortage = Math.max(0, committed - yardStock);
      const surplus = Math.max(0, yardStock - committed);
      return {
        id: h.id,
        code: h.code,
        name: h.name,
        committed,
        yardStock,
        shortage,
        surplus,
      };
    });

    const totalShortage = byHcb.reduce((sum, b) => sum + b.shortage, 0);

    return {
      activeCount: activeOrders.length,
      totalRemainingBlocks,
      totalDispatchedBlocks,
      totalActiveContractValue,
      byHcb,
      totalShortage,
    };
  }, [orders, hcbTypes, getHcbStock]);

  // Safe Summary Metrics
  const ordersList = Array.isArray(orders) ? orders : [];
  const partiallyDispatchedCount = ordersList.filter((o) => o?.status === "partially_dispatched").length;
  const confirmedCount = ordersList.filter((o) => o?.status === "confirmed").length;
  const deliveredCount = ordersList.filter((o) => o?.status === "delivered").length;

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <PageHeader
        title="Orders & Dispatch Commitments"
        subtitle="Track outstanding customer orders, multi-trip truck dispatches, yard stock coverage, and gate passes"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => navigate("/proforma")}>
              Proforma Invoice
            </Button>
            <Button variant="outline" onClick={() => navigate("/customers")}>
              Customer Ledger
            </Button>
            <Button onClick={handleOpenCreateOrder}>
              New Order
            </Button>
          </div>
        }
      />

      {/* Outstanding Order Commitments & Stock Coverage Planner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Summary KPIs */}
        <div className="lg:col-span-5 grid grid-cols-2 gap-3">
          <div className="app-card p-4 space-y-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Outstanding Orders
            </span>
            <p className="text-2xl font-black text-foreground tabular-nums">
              {outstandingMetrics.activeCount}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Active unfulfilled contracts
            </p>
          </div>

          <div className="app-card p-4 space-y-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Blocks Left to Deliver
            </span>
            <p className="text-2xl font-black text-foreground tabular-nums">
              {outstandingMetrics.totalRemainingBlocks.toLocaleString()}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {outstandingMetrics.totalDispatchedBlocks.toLocaleString()} dispatched so far
            </p>
          </div>

          <div className="app-card p-4 space-y-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Active Contract Value
            </span>
            <p className="text-lg font-black text-foreground tabular-nums">
              {formatCurrency(outstandingMetrics.totalActiveContractValue)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Booked order pipeline
            </p>
          </div>

          <div className="app-card p-4 space-y-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Production Shortage
            </span>
            <p className="text-xl font-black tabular-nums text-foreground">
              {outstandingMetrics.totalShortage > 0
                ? `${outstandingMetrics.totalShortage.toLocaleString()} blks`
                : "Fully Covered"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {outstandingMetrics.totalShortage > 0 ? (
                <button
                  type="button"
                  onClick={() => navigate("/production")}
                  className="text-foreground font-bold underline cursor-pointer"
                >
                  Schedule Production
                </button>
              ) : (
                "Yard stock covers all orders"
              )}
            </p>
          </div>
        </div>

        {/* Right: Per-HCB Block Commitment vs Yard Stock Matrix */}
        <div className="lg:col-span-7 app-card p-4 flex flex-col justify-between space-y-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
          <div className="flex items-center justify-between border-b border-border/50 pb-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
              Outstanding Order Demand vs. Live Yard Stock
            </h3>
            <span className="text-[11px] text-muted-foreground">Real-time dispatch readiness</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {outstandingMetrics.byHcb.map((item) => {
              const hasShortage = item.shortage > 0;
              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedHcbType(selectedHcbType === item.id ? "all" : item.id)}
                  className={`p-3 rounded-lg border transition cursor-pointer ${
                    selectedHcbType === item.id
                      ? "border-slate-900 dark:border-slate-100 bg-slate-100 dark:bg-slate-800"
                      : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-850"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-foreground">{item.code}</span>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-foreground">
                      {hasShortage ? "Shortage" : "Ready"}
                    </span>
                  </div>

                  <div className="mt-2 space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Order Due:</span>
                      <span className="font-mono font-bold text-foreground">
                        {item.committed.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Yard Stock:</span>
                      <span className="font-mono font-bold text-foreground">
                        {item.yardStock.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-border/40">
                      <span className="font-semibold text-muted-foreground">
                        {hasShortage ? "To Produce:" : "Free Stock:"}
                      </span>
                      <span className="font-mono font-black text-foreground">
                        {hasShortage
                          ? `-${item.shortage.toLocaleString()}`
                          : `+${item.surplus.toLocaleString()}`}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="app-card p-4 space-y-3">
        {/* Status Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
          <button
            onClick={() => setStatusFilter("outstanding")}
            className={`px-3 py-1.5 rounded font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "outstanding"
                ? "bg-amber-600 text-white"
                : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
            }`}
          >
            Outstanding To Deliver ({outstandingMetrics.activeCount})
          </button>
          <button
            onClick={() => setStatusFilter("all")}
            className={`px-3 py-1.5 rounded font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "all"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
            }`}
          >
            All Orders ({orders.length})
          </button>
          <button
            onClick={() => setStatusFilter("confirmed")}
            className={`px-3 py-1.5 rounded font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "confirmed"
                ? "bg-emerald-600 text-white"
                : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
            }`}
          >
            Ready for Dispatch ({confirmedCount})
          </button>
          <button
            onClick={() => setStatusFilter("partially_dispatched")}
            className={`px-3 py-1.5 rounded font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "partially_dispatched"
                ? "bg-blue-600 text-white"
                : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
            }`}
          >
            Partially Dispatched ({partiallyDispatchedCount})
          </button>
          <button
            onClick={() => setStatusFilter("delivered")}
            className={`px-3 py-1.5 rounded font-bold transition whitespace-nowrap cursor-pointer ${
              statusFilter === "delivered"
                ? "bg-slate-700 text-white"
                : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
            }`}
          >
            Fulfilled ({deliveredCount})
          </button>
        </div>

        {/* Search, HCB Type & Date Order Filter */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
          <div className="sm:col-span-6">
            <input
              type="text"
              placeholder="Search by order number, customer name, phone, site address or invoice..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="app-input text-xs"
            />
          </div>
          <div className="sm:col-span-3">
            <select
              value={selectedHcbType}
              onChange={(e) => setSelectedHcbType(e.target.value)}
              className="app-input text-xs"
            >
              <option value="all">All HCB Block Types</option>
              {hcbTypes.map((t: { id: string; code: string }) => (
                <option key={t.id} value={t.id}>
                  {t.code}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <select
              value={dateSortOrder}
              onChange={(e) => setDateSortOrder(e.target.value as DateSortOrder)}
              className="app-input text-xs"
            >
              <option value="desc">Date: Newest First</option>
              <option value="asc">Date: Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <div className="app-card p-12 text-center space-y-3">
          <h3 className="text-base font-bold text-foreground">No Orders Found</h3>
          <Button onClick={handleOpenCreateOrder}>
            Create First Order
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((o) => {
            const hcb = hcbTypes.find((t: { id: string }) => t.id === o.hcb_type_id);
            const isPendingQuote = o.status === "pending_quote";
            const isPriceSet = o.status === "price_set";
            const isConfirmed = o.status === "confirmed";
            const isPartiallyDispatched = o.status === "partially_dispatched";
            const isDelivered = o.status === "delivered";

            const dispatchedQty = o.dispatched_quantity || 0;
            const remainingQty = Math.max(0, o.quantity - dispatchedQty);
            const percentDispatched = Math.min(100, Math.round((dispatchedQty / o.quantity) * 100));

            return (
              <div
                key={o.id}
                className="app-card p-5 space-y-4 transition-all hover:border-primary/40 relative overflow-hidden"
              >
                {/* Status colored top accent */}
                <div
                  className={`h-1 w-full absolute top-0 left-0 ${
                    isPendingQuote
                      ? "bg-amber-500"
                      : isPriceSet
                      ? "bg-blue-500"
                      : isPartiallyDispatched
                      ? "bg-blue-600"
                      : isConfirmed
                      ? "bg-emerald-500"
                      : isDelivered
                      ? "bg-slate-700"
                      : "bg-slate-400"
                  }`}
                />

                {/* Top Row: Order Number, Customer, Date, Status */}
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-black text-foreground">
                        {o.order_number}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                          isPendingQuote
                            ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30"
                            : isPriceSet
                            ? "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30"
                            : isPartiallyDispatched
                            ? "bg-blue-600/10 text-blue-700 dark:text-blue-400 border-blue-600/30"
                            : isConfirmed
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                            : isDelivered
                            ? "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-400/30"
                            : "bg-slate-500/10 text-slate-700 border-slate-400/30"
                        }`}
                      >
                        {isPendingQuote ? (
                          <span>Pending Price Quote</span>
                        ) : isPriceSet ? (
                          <span>Price Quoted • Awaiting Customer</span>
                        ) : isPartiallyDispatched ? (
                          <span>Partially Dispatched ({dispatchedQty.toLocaleString()} / {o.quantity.toLocaleString()})</span>
                        ) : isConfirmed ? (
                          <span>Confirmed (Ready for Dispatch)</span>
                        ) : isDelivered ? (
                          <span>Completed &amp; Delivered</span>
                        ) : (
                          o.status
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatDateWithDay(o.created_at)}
                      </span>
                      {o.with_vat && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                          VAT Incl. (15%)
                        </span>
                      )}
                      {o.with_vat && o.with_wht && (Number(o.wht_amount) || 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                          -3% WHT
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground mt-1">
                      <span className="font-bold text-foreground">
                        {o.customer_name}
                      </span>
                      <span>•</span>
                      <span>
                        Tel: {o.customer_phone || "No phone"}
                      </span>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenEditOrder(o)}
                      title="Edit all order information"
                      className="px-3 py-1.5 rounded border border-slate-400 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-foreground text-xs font-bold transition cursor-pointer"
                    >
                      Edit
                    </button>

                    {remainingQty > 0 && (
                      <button
                        type="button"
                        onClick={() => handleOpenPricing(o)}
                        className="px-3 py-1.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-foreground text-xs font-bold transition border border-border cursor-pointer"
                        title="Adjust price for remaining undispatched blocks without affecting previous dispatches"
                      >
                        Adjust Price
                      </button>
                    )}

                    {o.dispatches && o.dispatches.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleViewTrips(o)}
                        className="px-3 py-1.5 rounded border border-border text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-foreground"
                      >
                        Trips ({o.dispatches.length})
                      </button>
                    )}

                    {remainingQty > 0 && (
                      <Button
                        onClick={() => handleOpenDispatch(o)}
                        className="bg-slate-900 hover:bg-black text-white font-bold py-1.5 text-xs"
                      >
                        Dispatch Load
                      </Button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeleteOrderId(o.id)}
                      title="Delete Order"
                      className="px-2.5 py-1.5 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {/* Multi-Day Partial Dispatch Fulfillment Bar */}
                {(isConfirmed || isPartiallyDispatched || isDelivered) && (
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex flex-wrap items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">Multi-Day Truckload Fulfillment:</span>
                        <span className="font-mono tabular-nums font-extrabold text-foreground">
                          {dispatchedQty.toLocaleString()} / {(o.quantity || 0).toLocaleString()} blocks
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
                        <span className="text-muted-foreground font-medium">
                          Remaining:{" "}
                          <strong className="text-foreground font-bold">
                            {remainingQty.toLocaleString()} blocks
                          </strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-foreground font-bold">
                          {percentDispatched}% Complete
                        </span>
                        {o.dispatches && o.dispatches.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleViewTrips(o)}
                            className="text-xs font-bold text-foreground underline cursor-pointer"
                          >
                            {o.dispatches.length} trip{o.dispatches.length > 1 ? "s" : ""}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar Track */}
                    <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                      <div
                        className="h-full bg-slate-900 dark:bg-slate-100 rounded-full transition-all"
                        style={{ width: `${percentDispatched}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Order Details Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-border/40 text-xs">
                  {/* Block specs */}
                  <div>
                    {o.items && o.items.length > 0 ? (
                      <div className="space-y-1">
                        {o.items.length > 1 && (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 font-bold text-[10px]">
                            {o.items.length} Block Types ({(Number(o.quantity) || 0).toLocaleString()} total)
                          </span>
                        )}
                        {o.items.map((it) => {
                          const itemHcb = hcbTypes.find((t: { id: string }) => t.id === it.hcb_type_id);
                          const itemRem = Math.max(0, (Number(it.quantity) || 0) - (Number(it.dispatched_quantity) || 0));
                          return (
                            <div key={it.hcb_type_id} className="flex flex-wrap items-baseline justify-between gap-1.5">
                              <p className="text-xs sm:text-sm font-black text-foreground">
                                {Number(it.quantity).toLocaleString()} × {itemHcb?.code || it.hcb_type_id}
                              </p>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                @{formatCurrency(it.unit_price)} · {itemRem.toLocaleString()} left
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <p className="text-sm font-black text-foreground">
                          {(Number(o.quantity) || 0).toLocaleString()} × {hcb?.name || o.hcb_type_id}
                        </p>
                      </div>
                    )}
                    <span className="text-[11px] text-muted-foreground block mt-1">{o.loading_status}</span>
                  </div>

                  {/* Destination */}
                  <div>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Destination</p>
                    <p className="text-xs font-bold text-foreground mt-0.5 truncate">
                      {o.delivery_location || "Factory Gate Yard"}
                    </p>
                  </div>

                  {/* Financial quote & pricing */}
                  <div>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Order Pricing &amp; Total</p>
                    {o.unit_price || (o.items && o.items.length > 0) ? (
                      <div>
                        <p className="text-base font-black text-foreground tabular-nums mt-0.5">
                          {formatCurrency(o.total_price)}
                        </p>
                        {o.with_vat && o.with_wht && (Number(o.wht_amount) || 0) > 0 && (
                          <p className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold tabular-nums">
                            Gross {formatCurrency(o.gross_total || (Number(o.total_price) + Number(o.wht_amount || 0)))} − {formatCurrency(o.wht_amount)} WHT
                          </p>
                        )}
                        <p className="text-[10px] text-muted-foreground">
                          {o.items && o.items.length > 1
                            ? `Multi-type contract (${remainingQty.toLocaleString()} blks remaining)`
                            : `Current Rate: ${formatCurrency(o.items?.[0]?.unit_price || o.unit_price)}/blk ${
                                dispatchedQty > 0 ? `(applies to remaining ${remainingQty.toLocaleString()} blks)` : ""
                              }`}
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs font-bold text-amber-600 dark:text-amber-400 mt-1">
                        Price not set
                      </p>
                    )}
                  </div>
                </div>

                {/* Notes & Linked Invoice */}
                {(o.owner_notes || o.customer_notes || o.sale_invoice_no) && (
                  <div className="pt-2 border-t border-border/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                    <div className="space-y-1">
                      {o.owner_notes && (
                        <p className="text-[11px] text-blue-600 dark:text-blue-400">
                          <span className="font-bold">Factory Note to Customer:</span> "{o.owner_notes}"
                        </p>
                      )}
                      {o.customer_notes && (
                        <p className="text-[11px] text-muted-foreground">
                          <span className="font-semibold">Client Instructions:</span> "{o.customer_notes}"
                        </p>
                      )}
                    </div>

                    {o.sale_invoice_no && (
                      <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                        <span className="px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-mono font-bold text-xs border border-emerald-500/20">
                          Generated Note: {toGdnDocumentNumber(o.sale_invoice_no)}
                        </span>
                        <Link
                          to="/sales"
                          className="text-xs font-bold text-primary hover:underline"
                        >
                          View in Sales
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL 1: ADJUST ORDER PRICE (Does NOT affect previous dispatches) */}
      {pricingOrder && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-lg my-auto rounded p-5 sm:p-6 space-y-4 border border-slate-400 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between pb-3 border-b border-border/40">
              <div>
                <span className="text-[10px] font-black uppercase text-primary">Adjust Remaining Order Price</span>
                <h3 className="text-base font-black text-foreground">
                  Adjust Price for {pricingOrder.order_number}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Client: {pricingOrder.customer_name} • Previous dispatches stay locked at their original price
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPricingOrder(null)}
                className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            {(() => {
              const prevDispatches = pricingOrder.dispatches || [];
              const prevUnitPrice = pricingOrder.unit_price || 34;
              const dispatchedQty = pricingOrder.dispatched_quantity || 0;
              const lockedDispatchedVal = prevDispatches.reduce((sum: number, d: any) => {
                const matchedItem = pricingOrder.items?.find((it) => it.hcb_type_id === (d.hcb_type_id || pricingOrder.hcb_type_id));
                return sum + d.quantity * (d.unit_price ?? matchedItem?.unit_price ?? prevUnitPrice);
              }, 0);
              const remainingQty = Math.max(0, pricingOrder.quantity - dispatchedQty);

              const hasItems = Boolean(pricingOrder.items && pricingOrder.items.length > 0);
              const remainingNewVal = hasItems
                ? pricingOrder.items!.reduce((sum, it) => {
                    const itemRem = Math.max(0, it.quantity - (it.dispatched_quantity || 0));
                    const priceVal = Number(itemPriceInputs[it.hcb_type_id] ?? it.unit_price) || 0;
                    return sum + itemRem * priceVal;
                  }, 0)
                : remainingQty * (Number(unitPriceInput) || 0);
              const updatedTotalContract = lockedDispatchedVal + remainingNewVal;

              return (
                <form onSubmit={handleSavePrice} className="space-y-4 text-xs">
                  {/* Protection Notice for Previous Dispatches */}
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 space-y-1.5">
                    <div className="flex items-center justify-between font-bold text-emerald-700 dark:text-emerald-300">
                      <span>Previous Dispatches (Protected &amp; Locked)</span>
                      <span className="font-mono">{dispatchedQty.toLocaleString()} blocks</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Locked Historical Dispatch Value:</span>
                      <span className="font-mono font-bold text-foreground">{formatCurrency(lockedDispatchedVal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-emerald-500/20">
                      <span className="font-bold text-primary">Remaining Blocks to Use New Price:</span>
                      <span className="font-mono font-black text-primary">{remainingQty.toLocaleString()} blocks</span>
                    </div>
                  </div>

                  {hasItems ? (
                    <div className="space-y-2.5">
                      <label className="app-label mb-1">Unit Price per Block by Type (Br)</label>
                      {pricingOrder.items!.map((it) => {
                        const t = hcbTypes.find((x: { id: string }) => x.id === it.hcb_type_id);
                        const itemRem = Math.max(0, it.quantity - (it.dispatched_quantity || 0));
                        return (
                          <div
                            key={it.hcb_type_id}
                            className="p-2.5 rounded-lg border border-border bg-slate-50 dark:bg-slate-800/40 flex items-center justify-between gap-3"
                          >
                            <div>
                              <p className="font-bold text-foreground">{t?.code || it.hcb_type_id}</p>
                              <p className="text-[10px] text-muted-foreground">
                                Remaining: {itemRem.toLocaleString()} / {it.quantity.toLocaleString()} blks
                              </p>
                            </div>
                            <input
                              type="number"
                              step="any"
                              min="1"
                              required
                              value={itemPriceInputs[it.hcb_type_id] ?? it.unit_price}
                              onChange={(e) =>
                                setItemPriceInputs((prev) => ({
                                  ...prev,
                                  [it.hcb_type_id]: e.target.value === "" ? "" : Number(e.target.value),
                                }))
                              }
                              className="app-input font-bold text-sm w-32 text-right"
                            />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div>
                      <label className="app-label mb-1">New Unit Price per Block (Br)</label>
                      <input
                        type="number"
                        step="any"
                        min="1"
                        required
                        value={unitPriceInput}
                        onChange={(e) => setUnitPriceInput(e.target.value as any)}
                        className="app-input font-bold text-sm"
                      />
                    </div>
                  )}

                  {/* Includes VAT & Optional 3% WHT */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-border bg-slate-50 dark:bg-slate-800/40 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={priceWithVat}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setPriceWithVat(checked);
                          if (!checked) setPriceWithWht(false);
                        }}
                        className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
                      />
                      <span className="font-bold text-foreground">Includes VAT (15%)</span>
                      <span className="text-[11px] text-muted-foreground ml-auto">
                        Price includes 15% VAT
                      </span>
                    </label>

                    {priceWithVat && (() => {
                      const isPriceWhtEligible = isBeforeVatWhtEligible(updatedTotalContract, priceWithVat);
                      return (
                        <label
                          className={`flex items-center gap-2.5 p-2.5 rounded-lg border select-none ${
                            isPriceWhtEligible
                              ? "border-amber-500/30 bg-amber-500/5 dark:bg-amber-950/20 cursor-pointer"
                              : "border-border bg-slate-100/70 dark:bg-slate-800/30 opacity-75 cursor-not-allowed"
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!isPriceWhtEligible}
                            checked={isPriceWhtEligible && priceWithWht}
                            onChange={(e) => setPriceWithWht(e.target.checked)}
                            className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:cursor-not-allowed"
                          />
                          <span className="font-bold text-foreground">Deduct 3% WHT (Before VAT ≥ Br 20,000)</span>
                          <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400 ml-auto">
                            {!isPriceWhtEligible
                              ? `Requires Before VAT ≥ ${formatCurrency(WHT_BEFORE_VAT_THRESHOLD)}`
                              : `-${formatCurrency(calculateSaleTaxBreakdown(updatedTotalContract, true, true).whtAmount)}`}
                          </span>
                        </label>
                      );
                    })()}
                  </div>

                  {/* Total Calculation Preview */}
                  {(() => {
                    const priceBreakdown = calculateSaleTaxBreakdown(updatedTotalContract, priceWithVat, priceWithWht);
                    return (
                      <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/20 flex items-center justify-between">
                        <div>
                          <p className="text-[10px] uppercase font-bold text-muted-foreground">
                            {priceBreakdown.whtAmount > 0 ? "Updated Net Contract Total" : "Updated Contract Total"}
                          </p>
                          <p className="text-lg font-black text-primary tabular-nums">
                            {formatCurrency(priceBreakdown.netTotal)}
                          </p>
                          {priceWithVat && updatedTotalContract > 0 && (
                            <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                              Includes 15% VAT ({formatCurrency(priceBreakdown.vatAmount)})
                              {priceBreakdown.whtAmount > 0
                                ? ` · −3% WHT (${formatCurrency(priceBreakdown.whtAmount)})`
                                : ""}
                            </p>
                          )}
                        </div>
                        <div className="text-right text-[11px] text-muted-foreground">
                          <p>Locked Trips: {formatCurrency(lockedDispatchedVal)}</p>
                          <p>+ Remaining ({remainingQty.toLocaleString()} blks): {formatCurrency(remainingNewVal)}</p>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
                    <Button type="button" variant="outline" onClick={() => setPricingOrder(null)}>
                      Cancel
                    </Button>
                    <Button type="submit">
                      Save Adjusted Price
                    </Button>
                  </div>
                </form>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL 2: CREATE / EDIT CUSTOMER ORDER (Factory Staff / Owner) */}
      {createModalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-2xl my-auto rounded p-5 sm:p-6 space-y-4 border border-slate-400 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/40">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase text-primary">
                    {editingOrderId ? "Edit Order Details" : "New Customer Booking"}
                  </span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                    {orderDraftRecovered ? "Draft Restored" : "Auto-Saved"}
                  </span>
                </div>
                <h3 className="text-base font-black text-foreground">
                  {editingOrderId
                    ? `Edit Customer Order (${newOrderForm.order_number || "Order"})`
                    : "Register Customer Order"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {editingOrderId
                    ? "Update customer details, block items, pricing, payment, delivery, and notes"
                    : "Take order for walk-in client, phone call, or contractor"}
                </p>
              </div>
              <button
                type="button"
                onClick={closeCreateOrderModal}
                className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form
              onSubmit={handleCreateOrderSubmit}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  e.currentTarget.requestSubmit();
                }
              }}
              className="space-y-3.5 text-xs"
            >
              {editingOrderId && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-border/60 items-end">
                  <div>
                    <label className="app-label">Order Number *</label>
                    <input
                      type="text"
                      required
                      value={newOrderForm.order_number}
                      onChange={(e) => setNewOrderForm({ ...newOrderForm, order_number: e.target.value })}
                      className="app-input font-mono font-bold"
                    />
                  </div>
                  <EthiopianDateInput
                    label="Order Date"
                    required
                    value={newOrderForm.order_date}
                    onChange={(d: string) => setNewOrderForm({ ...newOrderForm, order_date: d })}
                  />
                  <div>
                    <label className="app-label">Order Status</label>
                    <select
                      value={newOrderForm.status}
                      onChange={(e) => setNewOrderForm({ ...newOrderForm, status: e.target.value as OrderStatus })}
                      className="app-input font-bold"
                    >
                      <option value="confirmed">Confirmed (Ready for Dispatch)</option>
                      <option value="partially_dispatched">Partially Dispatched</option>
                      <option value="delivered">Completed &amp; Delivered</option>
                      <option value="pending_quote">Pending Price Quote</option>
                      <option value="price_set">Price Quoted</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Select Existing Customer or New */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8">
                  <label className="app-label">Link Existing Registered Customer (Optional)</label>
                  <select
                    value={newOrderForm.customer_id}
                    onChange={(e) => handleSelectCustomer(e.target.value)}
                    className="app-input"
                  >
                    <option value="">-- Choose existing client or type below --</option>
                    {customers.map((c: { id: string; name: string; phone: string }) => (
                      <option key={c.id} value={c.id}>
                        {c.name}{c.phone ? ` (${c.phone})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-4">
                  <label className="app-label">Customer Type *</label>
                  <select
                    required
                    value={newOrderForm.customer_account_type}
                    onChange={(e) =>
                      setNewOrderForm({
                        ...newOrderForm,
                        customer_account_type: e.target.value as "Corporate" | "Individual" | "",
                      })
                    }
                    className="app-input font-bold"
                  >
                    <option value="">-- Select Customer Type --</option>
                    <option value="Corporate">Corporate / Contractor</option>
                    <option value="Individual">Individual</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="app-label">Customer / Company Name *</label>
                  <AutocompleteInput<SavedCustomerSuggestion>
                    required
                    placeholder="Type customer name..."
                    value={newOrderForm.customer_name}
                    onChange={(val) =>
                      setNewOrderForm({ ...newOrderForm, customer_name: val, customer_id: "" })
                    }
                    items={savedCustomerSuggestions}
                    getPrimaryLabel={(c) => c.name}
                    getSearchText={(c) => `${c.name} ${c.phone} ${c.tin} ${c.truck_plate} ${c.address}`}
                    getMetaChips={(c) => [
                      { label: "Phone", value: c.phone },
                      { label: "TIN", value: c.tin },
                      { label: "Plate", value: c.truck_plate },
                      { label: "Site", value: c.address },
                    ]}
                    onSelect={applyOrderCustomerSuggestion}
                    className="app-input font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Phone Number</label>
                  <input
                    type="text"
                    placeholder="0911..."
                    value={newOrderForm.customer_phone}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, customer_phone: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Customer TIN (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 0012345678"
                    value={newOrderForm.customer_tin}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, customer_tin: e.target.value })}
                    className="app-input font-mono"
                  />
                </div>
              </div>

              {/* Multi-Type Block Items */}
              <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-border/60">
                <div className="flex items-center justify-between">
                  <label className="app-label mb-0">Ordered Block Types *</label>
                  <button
                    type="button"
                    onClick={handleAddNewOrderItem}
                    className="px-2.5 py-1 rounded bg-slate-900 hover:bg-black text-white text-[11px] font-bold transition cursor-pointer"
                  >
                    + Add Another Type
                  </button>
                </div>

                <div className="space-y-2">
                  {newOrderForm.items.map((item, idx) => {
                    const lineTotal = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
                    const dispQty = Number(item.dispatched_quantity) || 0;
                    return (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border space-y-2"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                          <div className="sm:col-span-5">
                            <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                              HCB Type
                            </label>
                            <select
                              required
                              value={item.hcb_type_id}
                              disabled={dispQty > 0}
                              onChange={(e) => handleUpdateNewOrderItem(idx, { hcb_type_id: e.target.value })}
                              className="app-input disabled:opacity-70"
                            >
                              <option value="">-- Select HCB Type --</option>
                              {hcbTypes.map((t: { id: string; code: string }) => (
                                <option key={t.id} value={t.id}>
                                  {t.code}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-3">
                            <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                              Qty {dispQty > 0 ? `(Min ${dispQty})` : "(Blocks)"}
                            </label>
                            <input
                              type="number"
                              step="any"
                              min={dispQty > 0 ? dispQty : 1}
                              required
                              placeholder="e.g. 500"
                              value={item.quantity}
                              onChange={(e) =>
                                handleUpdateNewOrderItem(idx, {
                                  quantity: e.target.value === "" ? "" : Number(e.target.value),
                                })
                              }
                              className="app-input font-bold"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                              Unit Price (Br)
                            </label>
                            <input
                              type="number"
                              step="any"
                              min="1"
                              required
                              value={item.unit_price}
                              onChange={(e) =>
                                handleUpdateNewOrderItem(idx, {
                                  unit_price: e.target.value === "" ? "" : Number(e.target.value),
                                })
                              }
                              className="app-input font-bold"
                            />
                          </div>

                          <div className="sm:col-span-1 flex justify-end">
                            {newOrderForm.items.length > 1 && dispQty <= 0 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveNewOrderItem(idx)}
                                title="Remove block type"
                                className="px-2 py-1.5 rounded border border-red-300 text-red-600 hover:bg-red-50 text-[11px] font-bold cursor-pointer"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono">
                          <span>
                            {dispQty > 0 ? `Dispatched so far: ${dispQty.toLocaleString()} blks` : ""}
                          </span>
                          {lineTotal > 0 && (
                            <span>
                              Line Subtotal: <strong className="text-foreground">{formatCurrency(lineTotal)}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Includes VAT, Tax Attachment & Optional 3% WHT */}
              <div className="space-y-2">
                <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-slate-50 dark:bg-slate-800/40 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newOrderForm.with_vat}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setNewOrderForm({
                        ...newOrderForm,
                        with_vat: checked,
                        fs_no: checked ? (newOrderForm.fs_no?.trim() || suggestedFsNo) : newOrderForm.fs_no,
                        has_tax_attachment: checked ? true : false,
                        with_wht: checked ? newOrderForm.with_wht : false,
                      });
                    }}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
                  />
                  <span className="font-bold text-foreground">Includes VAT (15%)</span>
                  <span className="text-[11px] text-muted-foreground ml-auto">
                    Order price includes 15% VAT
                  </span>
                </label>

                {newOrderForm.with_vat && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="app-label mb-0">FS No (Tax Ledger Attachment)</label>
                      <button
                        type="button"
                        onClick={() =>
                          setNewOrderForm({
                            ...newOrderForm,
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
                      value={newOrderForm.fs_no || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewOrderForm({
                          ...newOrderForm,
                          fs_no: val,
                          has_tax_attachment: Boolean(val.trim()),
                        });
                      }}
                      className="app-input font-mono font-bold"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {newOrderForm.fs_no?.trim() ? `Posts to Tax Ledger with FS No ${newOrderForm.fs_no.trim()}` : "Leave empty for orders & sales only"}
                    </p>
                  </div>
                )}

                {newOrderForm.with_vat && (() => {
                  const isOrderWhtEligible = isBeforeVatWhtEligible(createOrderGrossVal, newOrderForm.with_vat);
                  return (
                    <label
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border select-none ${
                        isOrderWhtEligible
                          ? "border-amber-500/30 bg-amber-500/5 dark:bg-amber-950/20 cursor-pointer"
                          : "border-border bg-slate-100/70 dark:bg-slate-800/30 opacity-75 cursor-not-allowed"
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!isOrderWhtEligible}
                        checked={isOrderWhtEligible && newOrderForm.with_wht}
                        onChange={(e) => setNewOrderForm({ ...newOrderForm, with_wht: e.target.checked })}
                        className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span className="font-bold text-foreground">Deduct 3% WHT (Before VAT ≥ Br 20,000)</span>
                      <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400 ml-auto">
                        {!isOrderWhtEligible
                          ? `Requires Before VAT ≥ ${formatCurrency(WHT_BEFORE_VAT_THRESHOLD)}`
                          : `-${formatCurrency(calculateSaleTaxBreakdown(createOrderGrossVal, true, true).whtAmount)}`}
                      </span>
                    </label>
                  );
                })()}
              </div>

              {/* Total Calculation Preview */}
              <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">
                    {createOrderTaxBreakdown.whtAmount > 0 ? "Net Payable Order Value" : "Total Order Value"}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {newOrderForm.items.length} type{newOrderForm.items.length > 1 ? "s" : ""} • {createOrderTotalQty.toLocaleString()} blocks
                  </p>
                  {newOrderForm.with_vat && createOrderGrossVal > 0 && (
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                      Before VAT: {formatCurrency(createOrderTaxBreakdown.beforeVat)} · VAT 15%: {formatCurrency(createOrderTaxBreakdown.vatAmount)}
                      {createOrderTaxBreakdown.whtAmount > 0
                        ? ` · Gross ${formatCurrency(createOrderTaxBreakdown.grossTotal)} − 3% WHT (${formatCurrency(createOrderTaxBreakdown.whtAmount)})`
                        : ""}
                    </p>
                  )}
                </div>
                <p className="text-base font-black text-primary tabular-nums">
                  {formatCurrency(createOrderTotalVal)}
                </p>
              </div>

              {/* Payment Status: Paid in Full / Partial / Unpaid */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-border/60 space-y-3">
                <label className="app-label mb-1">Order Payment Option</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewOrderPaymentType("full");
                      setNewOrderForm({
                        ...newOrderForm,
                        paid_amount: createOrderTotalVal,
                      });
                    }}
                    className={`py-2 px-2 rounded-xl font-bold text-xs border transition cursor-pointer ${
                      newOrderPaymentType === "full"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                        : "bg-white dark:bg-slate-800 text-foreground border-border"
                    }`}
                  >
                    Paid in Full
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewOrderPaymentType("partial")}
                    className={`py-2 px-2 rounded-xl font-bold text-xs border transition cursor-pointer ${
                      newOrderPaymentType === "partial"
                        ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                        : "bg-white dark:bg-slate-800 text-foreground border-border"
                    }`}
                  >
                    Partial Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewOrderPaymentType("unpaid");
                      setNewOrderForm({ ...newOrderForm, paid_amount: 0 });
                    }}
                    className={`py-2 px-2 rounded-xl font-bold text-xs border transition cursor-pointer ${
                      newOrderPaymentType === "unpaid"
                        ? "bg-slate-700 text-white border-slate-700 shadow-xs"
                        : "bg-white dark:bg-slate-800 text-foreground border-border"
                    }`}
                  >
                    Pay Later
                  </button>
                </div>

                {newOrderPaymentType !== "unpaid" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="app-label">Amount Paid Now (Br)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        readOnly={newOrderPaymentType === "full"}
                        value={
                          newOrderPaymentType === "full"
                            ? createOrderTotalVal || ""
                            : newOrderForm.paid_amount
                        }
                        onChange={(e) =>
                          setNewOrderForm({
                            ...newOrderForm,
                            paid_amount: e.target.value === "" ? "" : Number(e.target.value),
                          })
                        }
                        className="app-input font-bold"
                      />
                    </div>
                    <div>
                      <label className="app-label">Payment Method *</label>
                      <PaymentMethodSelect
                        required
                        value={newOrderForm.payment_method}
                        onChange={(method) =>
                          setNewOrderForm({
                            ...newOrderForm,
                            payment_method: method,
                          })
                        }
                        className="app-input font-bold"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Delivery Site Address</label>
                  <input
                    type="text"
                    placeholder="e.g. Lemikura Subcity, Ring Road Site 2"
                    value={newOrderForm.delivery_location}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, delivery_location: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Loading Status</label>
                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-slate-50 dark:bg-slate-800/40 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={newOrderForm.loading_status === "Loaded by Labour"}
                      onChange={(e) =>
                        setNewOrderForm({
                          ...newOrderForm,
                          loading_status: e.target.checked ? "Loaded by Labour" : "Not Loaded by Labour",
                        })
                      }
                      className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
                    />
                    <span className="text-xs font-bold text-foreground">Loaded by Labour</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Client Instructions (Optional)</label>
                  <input
                    type="text"
                    placeholder="Customer notes or delivery schedule..."
                    value={newOrderForm.customer_notes}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, customer_notes: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Factory / Owner Notes (Optional)</label>
                  <input
                    type="text"
                    placeholder="Internal factory note or price terms..."
                    value={newOrderForm.owner_notes}
                    onChange={(e) => setNewOrderForm({ ...newOrderForm, owner_notes: e.target.value })}
                    className="app-input"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/40">
                <Button type="button" variant="outline" onClick={closeCreateOrderModal}>
                  Cancel
                </Button>
                <Button type="submit">
                  {editingOrderId ? "Save Order Changes" : "Create Order Booking"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: DISPATCH TRUCK / LOAD */}
      {dispatchOrder && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-lg my-auto rounded p-5 sm:p-6 space-y-4 border border-slate-400 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/40">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase text-primary">
                    {editingDispatch ? `Edit Dispatch Trip #${editingDispatch.trip_number || 1}` : "Truckload Dispatch"}
                  </span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                    {dispatchDraftRecovered ? "Draft Restored" : "Auto-Saved"}
                  </span>
                </div>
                <h3 className="text-base font-black text-foreground">
                  {editingDispatch
                    ? `Edit Trip for ${dispatchOrder.order_number}`
                    : `Dispatch Trip for ${dispatchOrder.order_number}`}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Client: {dispatchOrder.customer_name} • Order: {dispatchOrder.quantity.toLocaleString()} blocks
                </p>
              </div>
              <button
                type="button"
                onClick={closeDispatchModal}
                className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            {(() => {
              const orderItems = dispatchOrder.items && dispatchOrder.items.length > 0 ? dispatchOrder.items : null;
              const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
              const existingOldByMachineType = new Map<string, number>();
              if (editingDispatch) {
                normalizeDispatchLineItems(editingDispatch, dispatchOrder).forEach((li) => {
                  const k = `${li.machine_id}|${li.hcb_type_id}`;
                  existingOldByMachineType.set(k, (existingOldByMachineType.get(k) || 0) + li.quantity);
                });
              }

              const totalTripQty = dispatchLines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
              const totalTripValue = dispatchLines.reduce((sum, l) => {
                const oi = orderItems?.find((it) => it.hcb_type_id === l.hcb_type_id);
                const price = (editingDispatch?.items?.find((it) => it.hcb_type_id === l.hcb_type_id)?.unit_price ??
                  oi?.unit_price ??
                  dispatchOrder.unit_price) || 0;
                return sum + (Number(l.quantity) || 0) * price;
              }, 0);

              let hasAnyLineError = false;
              const requestedByType = new Map<string, number>();
              dispatchLines.forEach((l) => {
                requestedByType.set(l.hcb_type_id, (requestedByType.get(l.hcb_type_id) || 0) + (Number(l.quantity) || 0));
              });

              const orderProgressItems = orderItems
                ? orderItems.map((it) => {
                    const t = hcbTypes.find((x: { id: string; code: string }) => x.id === it.hcb_type_id);
                    const allowed = getTypeRemainingForDispatchModal(dispatchOrder, it.hcb_type_id);
                    const dispSoFar = Math.max(0, it.quantity - allowed);
                    return {
                      hcb_type_id: it.hcb_type_id,
                      code: t?.code || it.hcb_type_id,
                      contractQty: it.quantity,
                      dispSoFar,
                      remaining: allowed,
                      unit_price: it.unit_price,
                    };
                  })
                : [
                    {
                      hcb_type_id: dispatchOrder.hcb_type_id,
                      code:
                        hcbTypes.find((x: { id: string; code: string }) => x.id === dispatchOrder.hcb_type_id)?.code ||
                        dispatchOrder.hcb_type_id,
                      contractQty: dispatchOrder.quantity,
                      dispSoFar: Math.max(
                        0,
                        dispatchOrder.quantity - getTypeRemainingForDispatchModal(dispatchOrder, dispatchOrder.hcb_type_id)
                      ),
                      remaining: getTypeRemainingForDispatchModal(dispatchOrder, dispatchOrder.hcb_type_id),
                      unit_price: dispatchOrder.unit_price || 34,
                    },
                  ];

              return (
                <form
                  onSubmit={handleSaveDispatch}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      e.currentTarget.requestSubmit();
                    }
                  }}
                  className="space-y-4 text-xs"
                >
                  {/* Order Contract Progress by Block Type */}
                  <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground uppercase text-[11px]">
                        Contract Progress by Block Type
                      </span>
                      {editingDispatch && (
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          Excludes this trip
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {orderProgressItems.map((pi) => (
                        <div
                          key={pi.hcb_type_id}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-blue-200/50 dark:border-blue-800/50 first:border-t-0 first:pt-0"
                        >
                          <span className="font-bold text-primary font-mono">{pi.code}</span>
                          <span className="font-mono text-foreground">
                            <strong>{pi.dispSoFar.toLocaleString()}</strong> / {pi.contractQty.toLocaleString()} blks{" "}
                            <span className="text-blue-700 dark:text-blue-300 font-bold">
                              ({pi.remaining.toLocaleString()} left)
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Dispatch Date & FS No # */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <EthiopianDateInput
                      label="Dispatch Date"
                      required
                      value={dispatchDate}
                      onChange={(d: string) => setDispatchDate(d)}
                    />
                    <div>
                      <label className="app-label">FS No # (Commercial Inv)</label>
                      <input
                        type="text"
                        placeholder="Optional e.g. FS-000001"
                        value={dispatchFsNo}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDispatchFsNo(val);
                          setDispatchHasTaxAttachment(Boolean(val.trim()));
                        }}
                        className="app-input font-mono font-bold"
                      />
                    </div>
                  </div>

                  {/* Load Items on This Trip (1 or more HCB types in 1 trip) */}
                  <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-border/60">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="app-label mb-0">
                          Block Types in This Trip ({dispatchLines.length}) *
                        </span>
                        <span className="text-[10px] text-muted-foreground block">
                          Load 1 or multiple block types onto this truckload trip
                        </span>
                      </div>
                      {dispatchLines.length < 4 && (
                        <button
                          type="button"
                          onClick={handleAddDispatchLine}
                          className="px-2.5 py-1 rounded bg-slate-900 hover:bg-black text-white text-[11px] font-bold transition cursor-pointer"
                        >
                          + Add Item to Trip
                        </button>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {dispatchLines.map((line, idx) => {
                        const typeInfo = line.hcb_type_id
                          ? orderProgressItems.find((p) => p.hcb_type_id === line.hcb_type_id)
                          : undefined;
                        const maxForType = typeInfo?.remaining ?? 0;
                        const totalReqForThisType = line.hcb_type_id ? (requestedByType.get(line.hcb_type_id) || 0) : 0;
                        const qNum = Number(line.quantity) || 0;
                        const restoredOnMachine = line.hcb_type_id
                          ? (existingOldByMachineType.get(`${line.machine_id}|${line.hcb_type_id}`) || 0)
                          : 0;
                        const availStock = line.hcb_type_id
                          ? getHcbStock(line.machine_id, line.hcb_type_id) + restoredOnMachine
                          : 0;
                        const exceedsOrder = Boolean(line.hcb_type_id) && totalReqForThisType > maxForType;
                        const exceedsStock = Boolean(line.hcb_type_id) && qNum > availStock;
                        if (!line.hcb_type_id || qNum <= 0 || exceedsOrder || exceedsStock) {
                          hasAnyLineError = true;
                        }

                        return (
                          <div
                            key={idx}
                            className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase text-muted-foreground">
                                Load Item #{idx + 1}
                              </span>
                              {dispatchLines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDispatchLine(idx)}
                                  className="px-2 py-0.5 rounded border border-rose-300 text-rose-600 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                                >
                                  Remove
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div>
                                <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                                  Block Type *
                                </label>
                                {isMultiOrder && orderItems ? (
                                  <select
                                    required
                                    value={line.hcb_type_id}
                                    onChange={(e) => handleUpdateDispatchLine(idx, { hcb_type_id: e.target.value })}
                                    className="app-input font-bold"
                                  >
                                    <option value="">-- Select HCB Type --</option>
                                    {orderItems.map((it) => {
                                      const t = hcbTypes.find((x: { id: string; code: string }) => x.id === it.hcb_type_id);
                                      const rem = getTypeRemainingForDispatchModal(dispatchOrder, it.hcb_type_id);
                                      return (
                                        <option key={it.hcb_type_id} value={it.hcb_type_id} disabled={rem <= 0 && it.hcb_type_id !== line.hcb_type_id}>
                                          {t?.code || it.hcb_type_id} ({rem.toLocaleString()} left)
                                        </option>
                                      );
                                    })}
                                  </select>
                                ) : (
                                  <div className="app-input font-bold bg-slate-50 flex items-center">
                                    {typeInfo?.code || line.hcb_type_id}
                                  </div>
                                )}
                              </div>

                              <div>
                                <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                                  Source Machine Line *
                                </label>
                                <select
                                  required
                                  value={line.machine_id}
                                  onChange={(e) => handleUpdateDispatchLine(idx, { machine_id: e.target.value })}
                                  className="app-input font-bold"
                                >
                                  <option value="">-- Select Machine --</option>
                                  {machines.map((m: { id: string; code: string }) => {
                                    const extra = line.hcb_type_id ? (existingOldByMachineType.get(`${m.id}|${line.hcb_type_id}`) || 0) : 0;
                                    const stock = line.hcb_type_id ? getHcbStock(m.id, line.hcb_type_id) + extra : 0;
                                    return (
                                      <option key={m.id} value={m.id}>
                                        {line.hcb_type_id
                                          ? `${m.code} (${stock.toLocaleString()} avail.)`
                                          : m.code}
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-0.5">
                                  <label className="text-[10px] font-bold uppercase text-muted-foreground">
                                    Trip Qty *
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateDispatchLine(idx, { quantity: maxForType })}
                                    className="text-[10px] text-primary underline font-bold cursor-pointer"
                                  >
                                    Max ({maxForType.toLocaleString()})
                                  </button>
                                </div>
                                <input
                                  type="number"
                                  step="any"
                                  min="1"
                                  max={maxForType > 0 ? maxForType : undefined}
                                  required
                                  value={line.quantity}
                                  onChange={(e) =>
                                    handleUpdateDispatchLine(idx, {
                                      quantity: e.target.value === "" ? "" : Number(e.target.value),
                                    })
                                  }
                                  className="app-input font-mono font-bold"
                                />
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {[100, 250, 500].map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() =>
                                        handleUpdateDispatchLine(idx, {
                                          quantity: maxForType > 0 ? Math.min(preset, maxForType) : preset,
                                        })
                                      }
                                      className="px-1.5 py-0.5 rounded border border-border text-[9px] font-mono font-bold text-muted-foreground hover:text-foreground hover:bg-slate-100 cursor-pointer"
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] pt-1 border-t border-border/50">
                              <span className={exceedsStock ? "text-rose-600 font-bold" : "text-muted-foreground"}>
                                Yard Stock: <strong>{availStock.toLocaleString()}</strong> blks
                                {exceedsStock ? " (Insufficient!)" : ""}
                              </span>
                              <span className={exceedsOrder ? "text-rose-600 font-bold" : "text-muted-foreground"}>
                                Remaining on Order: <strong>{Math.max(0, maxForType - totalReqForThisType).toLocaleString()}</strong> blks
                                {exceedsOrder ? ` (Max ${maxForType.toLocaleString()}!)` : ""}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="app-label">Truck Plate Number</label>
                      <input
                        type="text"
                        placeholder="e.g. AA 3-84729"
                        value={dispatchTruckPlate}
                        onChange={(e) => setDispatchTruckPlate(e.target.value)}
                        className="app-input font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label htmlFor="dispatch_dispatcher_name" className="app-label">Dispatcher Name</label>
                      <input
                        type="text"
                        id="dispatch_dispatcher_name"
                        name="dispatcher_name"
                        placeholder="e.g. Rozi"
                        value={dispatchDispatcherName}
                        onChange={(e) => setDispatchDispatcherName(e.target.value)}
                        className="app-input"
                      />
                    </div>
                    <div>
                      <label className="app-label">Driver Name / Transporter</label>
                      <input
                        type="text"
                        placeholder="e.g. Tadesse M."
                        value={dispatchDriverName}
                        onChange={(e) => setDispatchDriverName(e.target.value)}
                        className="app-input"
                      />
                    </div>
                  </div>

                  {/* Loaded by Labour Checkbox */}
                  <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        id="order-dispatch-loaded-by-labour"
                        checked={dispatchLoadingStatus === "Loaded by Labour"}
                        onChange={(e) =>
                          setDispatchLoadingStatus(e.target.checked ? "Loaded by Labour" : "Not Loaded by Labour")
                        }
                        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                      <label
                        htmlFor="order-dispatch-loaded-by-labour"
                        className="text-xs text-foreground cursor-pointer select-none flex-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold">Loaded by Factory Labour</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              dispatchLoadingStatus === "Loaded by Labour"
                                ? "bg-blue-600 text-white"
                                : "bg-slate-200 dark:bg-slate-800 text-muted-foreground"
                            }`}
                          >
                            {dispatchLoadingStatus}
                          </span>
                        </div>
                      </label>
                    </div>

                    {dispatchLoadingStatus === "Loaded by Labour" && (
                      <div className="pt-2 border-t border-blue-200/60 dark:border-blue-800/60">
                        <LoadedByField
                          required
                          label="Loaded By (Crew Name) *"
                          labelClassName="app-label text-[10px] text-blue-900 dark:text-blue-200"
                          placeholder="e.g. Abebe, Bekele & Team"
                          value={dispatchLoadedBy}
                          onChange={(val) => setDispatchLoadedBy(val)}
                          inputClassName="app-input text-xs bg-white dark:bg-slate-900 mt-0.5"
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="app-label">Delivery Site</label>
                      <input
                        type="text"
                        placeholder="e.g. Bole Site / Factory Gate"
                        value={dispatchDeliveryLocation}
                        onChange={(e) => setDispatchDeliveryLocation(e.target.value)}
                        className="app-input"
                      />
                    </div>
                    <div>
                      <label className="app-label">Trip Notes</label>
                      <input
                        type="text"
                        placeholder={`e.g. Haul to ${dispatchDeliveryLocation || dispatchOrder.delivery_location || "client site"}`}
                        value={dispatchNotes}
                        onChange={(e) => setDispatchNotes(e.target.value)}
                        className="app-input"
                      />
                    </div>
                  </div>

                  {/* Trip WHT Option (when order includes VAT) & Trip Summary Card */}
                  {(() => {
                    const tripWithVat = Boolean(editingDispatch?.with_vat ?? dispatchOrder.with_vat);
                    const isTripWhtEligible = isBeforeVatWhtEligible(totalTripValue, tripWithVat);
                    const tripTaxBreakdown = calculateSaleTaxBreakdown(
                      totalTripValue,
                      tripWithVat,
                      Boolean(tripWithVat && dispatchWithWht)
                    );
                    return (
                      <div className="space-y-3">
                        {tripWithVat && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="app-label mb-0">FS No (Tax Ledger Attachment)</label>
                              <button
                                type="button"
                                onClick={() => {
                                  setDispatchFsNo(suggestedFsNo);
                                  setDispatchHasTaxAttachment(true);
                                }}
                                className="text-[10px] font-bold text-slate-700 underline hover:text-slate-950 cursor-pointer"
                              >
                                Use Next ({suggestedFsNo})
                              </button>
                            </div>
                            <input
                              type="text"
                              placeholder="e.g. FS-000001"
                              value={dispatchFsNo}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDispatchFsNo(val);
                                setDispatchHasTaxAttachment(Boolean(val.trim()));
                              }}
                              className="app-input font-mono font-bold"
                            />
                            <p className="text-[11px] text-muted-foreground">
                              {dispatchFsNo.trim() ? `Posts to Tax Ledger with FS No ${dispatchFsNo.trim()}` : "Leave empty for dispatches & sales only"}
                            </p>
                          </div>
                        )}
                        {tripWithVat && (
                          <label
                            className={`flex items-center gap-2.5 p-2.5 rounded-xl border select-none ${
                              isTripWhtEligible
                                ? "border-amber-500/30 bg-amber-500/5 dark:bg-amber-950/20 cursor-pointer"
                                : "border-border bg-slate-100/70 dark:bg-slate-800/30 opacity-75 cursor-not-allowed"
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!isTripWhtEligible}
                              checked={isTripWhtEligible && dispatchWithWht}
                              onChange={(e) => setDispatchWithWht(e.target.checked)}
                              className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:cursor-not-allowed"
                            />
                            <span className="font-bold text-foreground">Deduct 3% WHT (Before VAT ≥ Br 20,000)</span>
                            <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400 ml-auto">
                              {!isTripWhtEligible
                                ? `Requires Before VAT ≥ ${formatCurrency(WHT_BEFORE_VAT_THRESHOLD)}`
                                : `-${formatCurrency(calculateSaleTaxBreakdown(totalTripValue, true, true).whtAmount)}`}
                            </span>
                          </label>
                        )}

                        <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-border/60 flex items-center justify-between">
                          <div>
                            <span className="text-[10px] uppercase font-bold text-muted-foreground">
                              {tripTaxBreakdown.whtAmount > 0 ? "Net Trip Value" : "This Trip Value"}
                            </span>
                            <p className="text-base font-black text-foreground tabular-nums">
                              {formatCurrency(tripTaxBreakdown.netTotal)}
                            </p>
                            <span className="text-[10px] text-muted-foreground">
                              {dispatchLines.length} type{dispatchLines.length > 1 ? "s" : ""} · {totalTripQty.toLocaleString()} blocks
                              {tripTaxBreakdown.whtAmount > 0
                                ? ` · Gross ${formatCurrency(tripTaxBreakdown.grossTotal)} − ${formatCurrency(tripTaxBreakdown.whtAmount)} WHT`
                                : ""}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] uppercase font-bold text-muted-foreground">Trip Summary</span>
                            <p className="text-xs font-black text-primary tabular-nums">
                              {dispatchLines
                                .map((l) => {
                                  const code = hcbTypes.find((h) => h.id === l.hcb_type_id)?.code || l.hcb_type_id;
                                  return `${code}: ${(Number(l.quantity) || 0).toLocaleString()}`;
                                })
                                .join(" · ")}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border/40">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={closeDispatchModal}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={totalTripQty <= 0 || hasAnyLineError}
                      onClick={() => handleSaveDispatch(undefined, false)}
                    >
                      Save Only
                    </Button>
                    <Button
                      type="submit"
                      disabled={totalTripQty <= 0 || hasAnyLineError}
                      className="bg-slate-900 hover:bg-black text-white font-bold"
                    >
                      Save &amp; Print
                    </Button>
                  </div>
                </form>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL 4: TRIP HISTORY LEDGER */}
      {viewTripsOrder && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-xl my-auto rounded p-5 sm:p-6 space-y-4 border border-slate-400 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between pb-3 border-b border-border/40">
              <div>
                <span className="text-[10px] font-black uppercase text-primary">Multi-Trip History</span>
                <h3 className="text-base font-black text-foreground">
                  Dispatches for {viewTripsOrder.order_number}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {viewTripsOrder.customer_name} • Total Order: {viewTripsOrder.quantity.toLocaleString()} blocks
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewTripsOrder(null)}
                className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            {(() => {
              const totalDispatched = viewTripsOrder.dispatched_quantity || 0;
              const remaining = Math.max(0, viewTripsOrder.quantity - totalDispatched);
              const percent = Math.min(100, Math.round((totalDispatched / viewTripsOrder.quantity) * 100));
              const dispatches = sortDispatchesAsc(viewTripsOrder.dispatches);

              return (
                <div className="space-y-4 text-xs">
                  {/* Progress Summary Card */}
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-border/50 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-foreground">Fulfillment Status</span>
                      <span className="font-mono font-bold text-primary">{percent}% Dispatched</span>
                    </div>
                    <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full transition-all"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center pt-1">
                      <div>
                        <span className="text-[10px] text-muted-foreground uppercase font-bold block">Contract Total</span>
                        <span className="font-mono font-bold text-foreground">{viewTripsOrder.quantity.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground uppercase font-bold block">Total Dispatched</span>
                        <span className="font-mono font-bold text-emerald-600">{totalDispatched.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground uppercase font-bold block">Remaining</span>
                        <span className="font-mono font-bold text-primary">{remaining.toLocaleString()}</span>
                      </div>
                    </div>
                    {viewTripsOrder.items && viewTripsOrder.items.length > 0 && (
                      <div className="pt-2 mt-2 border-t border-border/50 space-y-1">
                        {viewTripsOrder.items.map((it) => {
                          const t = hcbTypes.find((h) => h.id === it.hcb_type_id);
                          const dispQty = Number(it.dispatched_quantity) || 0;
                          const remQty = Math.max(0, (Number(it.quantity) || 0) - dispQty);
                          return (
                            <div key={it.hcb_type_id} className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-foreground">{t?.code || it.hcb_type_id}</span>
                              <span className="font-mono text-foreground">
                                <strong>{dispQty.toLocaleString()}</strong> of {it.quantity.toLocaleString()} blocks ({remQty.toLocaleString()} remaining)
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Trips List */}
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase text-muted-foreground tracking-wider">
                      Logged Truckload Dispatches ({dispatches.length})
                    </h4>
                    {dispatches.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-6">
                        No trips dispatched yet for this order.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {dispatches.map((d: any, index: number) => {
                          const dispLines = normalizeDispatchLineItems(d, viewTripsOrder);
                          const machine = machines.find((m: { id: string }) => m.id === d.machine_id);
                          const dispHcb = hcbTypes.find((h) => h.id === (dispLines[0]?.hcb_type_id || d.hcb_type_id || viewTripsOrder.hcb_type_id));
                          const tripGrossAmount = dispLines.reduce((sum, li) => sum + li.quantity * li.unit_price, 0);
                          const tripWithVat = Boolean(d.with_vat ?? viewTripsOrder.with_vat);
                          const tripWithWhtReq = Boolean(tripWithVat && (d.with_wht ?? viewTripsOrder.with_wht));
                          const tripTaxBreakdown = calculateSaleTaxBreakdown(tripGrossAmount, tripWithVat, tripWithWhtReq);
                          const tripTotalAmount = tripTaxBreakdown.netTotal;
                          return (
                            <div
                              key={d.id || index}
                              className="p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-border/40 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-400 font-bold font-mono text-[11px] border border-blue-500/20">
                                    Trip #{d.trip_number || index + 1}
                                  </span>
                                  {dispLines.map((li, liIdx) => {
                                    const t = hcbTypes.find((h) => h.id === li.hcb_type_id);
                                    return (
                                      <span key={`${li.hcb_type_id}-${liIdx}`} className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-foreground font-bold text-[10px]">
                                        {t?.code || li.hcb_type_id}: {li.quantity.toLocaleString()}
                                      </span>
                                    );
                                  })}
                                  <span className="font-bold text-foreground">{formatDateWithDay(d.date)}</span>
                                  {d.sale_invoice_no && (
                                    <span className="text-[10px] font-mono text-muted-foreground">
                                      • {toGdnDocumentNumber(d.sale_invoice_no)}
                                    </span>
                                  )}
                                  {d.fs_no?.trim() && (
                                    <span className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300">
                                      • FS #{d.fs_no.trim()}
                                    </span>
                                  )}
                                </div>
                                <span className="font-mono font-black text-sm text-foreground">
                                  {d.quantity.toLocaleString()} blocks · {formatCurrency(tripTotalAmount)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                <div className="flex flex-wrap items-center gap-3">
                                  <span>
                                    Machine:{" "}
                                    <strong className="text-foreground">
                                      {Array.from(
                                        new Set(
                                          dispLines.map(
                                            (li) =>
                                              machines.find((m: { id: string; code: string }) => m.id === li.machine_id)?.code ||
                                              li.machine_id ||
                                              machine?.code ||
                                              d.machine_id
                                          )
                                        )
                                      ).join(", ")}
                                    </strong>
                                  </span>
                                  {d.truck_plate && (
                                    <span>Truck: <strong className="text-foreground font-mono">{d.truck_plate}</strong></span>
                                  )}
                                  {d.driver_name && (
                                    <span>Driver: <strong className="text-foreground">{d.driver_name}</strong></span>
                                  )}
                                  <span
                                    className={`px-1.5 py-0.2 rounded font-semibold ${
                                      d.loading_status === "Loaded by Labour"
                                        ? "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                        : "bg-slate-200 dark:bg-slate-800 text-muted-foreground"
                                    }`}
                                  >
                                    {d.loading_status}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditDispatch(viewTripsOrder, d)}
                                    className="px-2 py-0.5 rounded border border-border text-[11px] font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const orderProgressByType = buildOrderProgressByType(
                                        viewTripsOrder,
                                        hcbTypes,
                                        dispLines.map((li) => li.hcb_type_id)
                                      );
                                      setActiveInvoice({
                                        invoiceNo:
                                          toGdnDocumentNumber(d.sale_invoice_no) ||
                                          `${getCustomerInvoicePrefix(viewTripsOrder.customer_name, customers)}-${String(d.trip_number || index + 1).padStart(3, "0")}`,
                                        fsNo: d.fs_no,
                                        orderNumber: viewTripsOrder.order_number,
                                        tripNumber: d.trip_number || index + 1,
                                        date: d.date,
                                        customerName: viewTripsOrder.customer_name,
                                        customerPhone: viewTripsOrder.customer_phone,
                                        customerTin:
                                          viewTripsOrder.customer_tin ||
                                          customers.find(
                                            (c) =>
                                              c.id === viewTripsOrder.customer_id ||
                                              c.name.trim().toLowerCase() === viewTripsOrder.customer_name.trim().toLowerCase()
                                          )?.tin,
                                        deliveryLocation: d.delivery_location || viewTripsOrder.delivery_location,
                                        hcbTypeCode: dispHcb?.code,
                                        hcbTypeName: dispHcb?.name,
                                        hcbDescription: dispHcb?.description,
                                        quantity: d.quantity,
                                        unitPrice: dispLines[0]?.unit_price || d.unit_price || viewTripsOrder.unit_price || 34,
                                        totalPrice: tripTotalAmount,
                                        grossTotal: tripTaxBreakdown.grossTotal,
                                        withVat: tripWithVat,
                                        withWht: tripTaxBreakdown.whtAmount > 0,
                                        whtAmount: tripTaxBreakdown.whtAmount,
                                        items: dispLines.map((li) => {
                                          const t = hcbTypes.find((h) => h.id === li.hcb_type_id);
                                          const m = machines.find((x: { id: string; code: string }) => x.id === (li.machine_id || d.machine_id));
                                          return {
                                            hcbTypeCode: t?.code || li.hcb_type_id,
                                            hcbTypeName: t?.name,
                                            hcbDescription: t?.description,
                                            machineCode: m?.code || (li.machine_id || d.machine_id)?.toUpperCase(),
                                            quantity: li.quantity,
                                            unitPrice: li.unit_price,
                                            totalPrice: li.quantity * li.unit_price,
                                          };
                                        }),
                                        remainingQty: remaining,
                                        orderTotalQty: viewTripsOrder.quantity,
                                        orderProgressByType,
                                        truckPlate: d.truck_plate,
                                        driverName: d.driver_name,
                                        dispatcherName: d.dispatcher_name,
                                        notes: d.notes,
                                      });
                                    }}
                                    className="px-2 py-0.5 rounded bg-slate-900 hover:bg-black text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Goods Delivery Note
                                  </button>
                                </div>
                              </div>

                              {d.notes && (
                                <p className="text-[11px] text-muted-foreground italic border-t border-border/20 pt-1">
                                  "{d.notes}"
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/40">
                    <div className="flex items-center gap-2">

                      {remaining > 0 ? (
                        <Button
                          onClick={() => {
                            const orderToDispatch = viewTripsOrder;
                            setViewTripsOrder(null);
                            handleOpenDispatch(orderToDispatch);
                          }}
                          className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
                        >
                          Dispatch Next Trip ({remaining.toLocaleString()} left)
                        </Button>
                      ) : (
                        <span className="text-xs font-bold text-foreground">
                          Order Fully Dispatched
                        </span>
                      )}
                    </div>
                    <Button variant="outline" onClick={() => setViewTripsOrder(null)}>
                      Close
                    </Button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteOrderId)}
        onOpenChange={(open) => !open && setDeleteOrderId(null)}
        title="Delete Order & Dispatched Sales?"
        description="Deleting this order will also remove all dispatched sales invoices and payment receipts created from it, and restore those dispatched blocks back to yard stock. This action cannot be undone."
        confirmLabel="Delete Order & Clean Up"
        onConfirm={() => {
          if (deleteOrderId) {
            deleteCustomerOrder(deleteOrderId);
            setDeleteOrderId(null);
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
    </div>
  );
}
