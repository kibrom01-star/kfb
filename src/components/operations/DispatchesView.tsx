import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "../../context/DataContext";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { formatNumber, formatDateWithDay, formatCurrency, getNextCustomerInvoiceNumber, getNextFsNumber, getCustomerInvoicePrefix, toGdnDocumentNumber, todayISO, calculateSaleTaxBreakdown, isBeforeVatWhtEligible, WHT_BEFORE_VAT_THRESHOLD } from "../../lib/format";
import { notifyError } from "../../lib/notify";
import type { CustomerOrder, OrderDispatch } from "../../types";
import { DeliveryInvoiceModal, type DeliveryInvoiceData } from "./DeliveryInvoiceModal";
import { ConvertToTaxSaleModal, type DeliveryConversionTarget } from "./ConvertToTaxSaleModal";
import { buildOrderProgressByType, normalizeDispatchLineItems, projectOrderAfterDispatch } from "../../lib/invoiceProgress";
import { useShortcutNew } from "../../lib/shortcuts";
import { LoadedByField } from "../common/LoadedByField";
import { getLastLoadedBy } from "../../lib/loadedByHistory";
import { getNextTripNumber } from "../../lib/tripOrder";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";

interface EditDispatchLineDraft {
  hcb_type_id: string;
  machine_id: string;
  quantity: number | "";
  unit_price: number | "";
}

interface NewDispatchLineDraft {
  hcb_type_id: string;
  machine_id: string;
  quantity: number | "";
}

export function DispatchesView() {
  const navigate = useNavigate();
  const {
    company,
    orders = [],
    sales = [],
    manualVatSales = [],
    customers = [],
    machines = [],
    hcbTypes = [],
    dispatchOrderLoad,
    updateOrderDispatch,
    deleteOrderDispatch,
    getHcbStock,
  } = useData();
  const [search, setSearch] = useState("");
  const [selectedMachineFilter, setSelectedMachineFilter] = useState("all");
  const [vatFilter, setVatFilter] = useState<"all" | "with_vat" | "without_vat">("all");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");
  const [activeInvoice, setActiveInvoice] = useState<DeliveryInvoiceData | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ orderId: string; dispatchId: string; label: string } | null>(null);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertTargets, setConvertTargets] = useState<DeliveryConversionTarget[]>([]);

  const suggestedFsNo = useMemo(
    () => getNextFsNumber(sales, orders, manualVatSales),
    [sales, orders, manualVatSales]
  );

  const [editingTarget, setEditingTarget] = useState<{
    order: CustomerOrder;
    dispatch: OrderDispatch;
  } | null>(null);
  const [editLines, setEditLines] = useState<EditDispatchLineDraft[]>([]);
  const [editForm, setEditForm] = useState({
    date: todayISO(),
    fs_no: "",
    with_vat: false,
    has_tax_attachment: false,
    with_wht: false,
    truck_plate: "",
    driver_name: "",
    dispatcher_name: "Rozi",
    loading_status: "Not Loaded by Labour" as "Loaded by Labour" | "Not Loaded by Labour",
    loaded_by: "",
    delivery_location: "",
    notes: "",
  });

  const getTypeRemainingForEdit = (order: CustomerOrder, excludeDispatchId: string, hcbTypeId: string) => {
    const matchedItem = order.items?.find((it) => it.hcb_type_id === hcbTypeId);
    const contractQty = matchedItem ? Number(matchedItem.quantity) || 0 : Number(order.quantity) || 0;
    const others = (order.dispatches || [])
      .filter((d) => d.id !== excludeDispatchId)
      .reduce((sum, d) => {
        const lines = normalizeDispatchLineItems(d, order);
        return (
          sum +
          lines
            .filter((li) => li.hcb_type_id === hcbTypeId)
            .reduce((s, li) => s + li.quantity, 0)
        );
      }, 0);
    return Math.max(0, contractQty - others);
  };

  const handleOpenEdit = (order: CustomerOrder, dispatch: OrderDispatch) => {
    const lines = normalizeDispatchLineItems(dispatch, order);
    setEditingTarget({ order, dispatch });
    setEditLines(
      lines.map((li) => ({
        hcb_type_id: li.hcb_type_id || order.hcb_type_id,
        machine_id: li.machine_id || dispatch.machine_id || machines[0]?.id || "m-1",
        quantity: li.quantity,
        unit_price: li.unit_price,
      }))
    );
    setEditForm({
      date: dispatch.date || todayISO(),
      fs_no: dispatch.fs_no || "",
      with_vat: Boolean(dispatch.with_vat ?? order.with_vat),
      has_tax_attachment: Boolean(
        (dispatch.with_vat ?? order.with_vat) &&
          (dispatch.has_tax_attachment ?? order.has_tax_attachment) !== false
      ),
      with_wht: Boolean((dispatch.with_vat ?? order.with_vat) && (dispatch.with_wht ?? order.with_wht)),
      truck_plate: dispatch.truck_plate || "",
      driver_name: dispatch.driver_name || "",
      dispatcher_name: dispatch.dispatcher_name || "Rozi",
      loading_status: dispatch.loading_status || "Not Loaded by Labour",
      loaded_by: dispatch.loaded_by || "",
      delivery_location: dispatch.delivery_location || order.delivery_location || "",
      notes: dispatch.notes || "",
    });
  };

  const handleAddEditLine = () => {
    if (!editingTarget) return;
    const { order, dispatch } = editingTarget;
    const orderItems = order.items && order.items.length > 0 ? order.items : null;
    const usedIds = new Set(editLines.map((l) => l.hcb_type_id));
    const nextItem =
      orderItems?.find((it) => !usedIds.has(it.hcb_type_id) && getTypeRemainingForEdit(order, dispatch.id, it.hcb_type_id) > 0) ||
      orderItems?.find((it) => !usedIds.has(it.hcb_type_id)) ||
      orderItems?.[0];
    const nextHcbId = nextItem?.hcb_type_id || order.hcb_type_id;
    const rem = getTypeRemainingForEdit(order, dispatch.id, nextHcbId);
    const bestMachine = machines.find((m) => getHcbStock(m.id, nextHcbId) > 0) || machines[0];
    setEditLines((prev) => [
      ...prev,
      {
        hcb_type_id: nextHcbId,
        machine_id: bestMachine?.id || "m-1",
        quantity: rem > 0 ? rem : "",
        unit_price: nextItem?.unit_price ?? order.unit_price ?? 34,
      },
    ]);
  };

  const handleRemoveEditLine = (idx: number) => {
    setEditLines((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleUpdateEditLine = (idx: number, patch: Partial<EditDispatchLineDraft>) => {
    setEditLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const updated = { ...line, ...patch };
        if (patch.hcb_type_id && patch.hcb_type_id !== line.hcb_type_id && editingTarget) {
          const matchedOrderItem = editingTarget.order.items?.find((it) => it.hcb_type_id === patch.hcb_type_id);
          if (patch.unit_price === undefined && matchedOrderItem?.unit_price !== undefined) {
            updated.unit_price = matchedOrderItem.unit_price;
          }
        }
        return updated;
      })
    );
  };

  const handleSaveEdit = (e?: React.FormEvent, shouldPrint = true) => {
    e?.preventDefault();
    if (!editingTarget) return;
    const { order, dispatch } = editingTarget;
    const validLines = editLines
      .map((l) => ({
        hcb_type_id: l.hcb_type_id || order.hcb_type_id,
        machine_id: l.machine_id || machines[0]?.id || "m-1",
        quantity: Number(l.quantity) || 0,
        unit_price: Number(l.unit_price) || 0,
      }))
      .filter((l) => l.quantity > 0);

    if (validLines.length === 0) {
      notifyError("Please enter a valid dispatch quantity greater than 0.");
      return;
    }

    const totalQty = validLines.reduce((sum, l) => sum + l.quantity, 0);
    const primaryLine = validLines[0];

    const editWithVat = Boolean(editForm.with_vat);
    const editWithWhtRequested = Boolean(editWithVat && editForm.with_wht);
    const editGrossTotal = validLines.reduce((sum, li) => sum + li.quantity * li.unit_price, 0);
    const editTaxBreakdown = calculateSaleTaxBreakdown(editGrossTotal, editWithVat, editWithWhtRequested);
    const editWithWht = editTaxBreakdown.whtAmount > 0;

    const ok = updateOrderDispatch(order.id, dispatch.id, {
      date: editForm.date,
      machine_id: primaryLine.machine_id,
      hcb_type_id: primaryLine.hcb_type_id,
      quantity: totalQty,
      items: validLines,
      unit_price: primaryLine.unit_price,
      with_vat: editWithVat,
      has_tax_attachment: editWithVat ? Boolean(editForm.has_tax_attachment) : undefined,
      with_wht: editWithWht,
      fs_no: editForm.fs_no.trim(),
      truck_plate: editForm.truck_plate.trim(),
      driver_name: editForm.driver_name.trim(),
      dispatcher_name: editForm.dispatcher_name.trim() || "Rozi",
      loading_status: editForm.loading_status,
      loaded_by: editForm.loading_status === "Loaded by Labour" ? editForm.loaded_by.trim() : undefined,
      delivery_location: editForm.delivery_location.trim(),
      notes: editForm.notes.trim(),
    });
    if (ok) {
      if (shouldPrint) {
        const projectedOrder = projectOrderAfterDispatch(order, validLines, dispatch.id);
        const orderProgressByType = buildOrderProgressByType(
          projectedOrder,
          hcbTypes,
          validLines.map((li) => li.hcb_type_id)
        );
        const primaryHcb = hcbTypes.find((h) => h.id === primaryLine.hcb_type_id);
        const tripTotalAmount = editTaxBreakdown.netTotal;
        const remainingQty = projectedOrder
          ? Math.max(0, (Number(projectedOrder.quantity) || 0) - (Number(projectedOrder.dispatched_quantity) || 0))
          : Math.max(0, (order.quantity || 0) - (order.dispatched_quantity || 0));

        setActiveInvoice({
          invoiceNo:
            toGdnDocumentNumber(dispatch.sale_invoice_no) ||
            `${getCustomerInvoicePrefix(order.customer_name, customers)}-${String(dispatch.trip_number || 1).padStart(3, "0")}`,
          fsNo: editForm.fs_no.trim() || undefined,
          orderNumber: order.order_number,
          tripNumber: dispatch.trip_number,
          date: editForm.date,
          customerName: order.customer_name,
          customerPhone: order.customer_phone,
          customerTin:
            order.customer_tin ||
            customers.find(
              (c) =>
                c.id === order.customer_id ||
                c.name.trim().toLowerCase() === order.customer_name.trim().toLowerCase()
            )?.tin,
          deliveryLocation: editForm.delivery_location.trim() || order.delivery_location,
          hcbTypeCode: primaryHcb?.code,
          hcbTypeName: primaryHcb?.name,
          hcbDescription: primaryHcb?.description,
          quantity: totalQty,
          unitPrice: validLines[0]?.unit_price || dispatch.unit_price || order.unit_price || 34,
          totalPrice: tripTotalAmount,
          grossTotal: editTaxBreakdown.grossTotal,
          withVat: editWithVat,
          withWht: editWithWht,
          whtAmount: editTaxBreakdown.whtAmount,
          items: validLines.map((li) => {
            const t = hcbTypes.find((h) => h.id === li.hcb_type_id);
            const m = machines.find((x) => x.id === li.machine_id);
            return {
              hcbTypeCode: t?.code || li.hcb_type_id,
              hcbTypeName: t?.name,
              hcbDescription: t?.description,
              machineCode: m?.code || li.machine_id?.toUpperCase(),
              quantity: li.quantity,
              unitPrice: li.unit_price,
              totalPrice: li.quantity * li.unit_price,
            };
          }),
          remainingQty,
          orderTotalQty: order.quantity,
          orderProgressByType,
          truckPlate: editForm.truck_plate.trim() || undefined,
          driverName: editForm.driver_name.trim() || undefined,
          dispatcherName: editForm.dispatcher_name.trim() || "Rozi",
          notes: editForm.notes.trim() || undefined,
        });
      }
      setEditingTarget(null);
    }
  };

  // Flatten all dispatches from all orders with parent order reference
  const allDispatches = useMemo(() => {
    const list: Array<{ order: CustomerOrder; dispatch: OrderDispatch }> = [];
    orders.forEach((order) => {
      if (order.dispatches && order.dispatches.length > 0) {
        order.dispatches.forEach((dispatch) => {
          list.push({ order, dispatch });
        });
      }
    });
    // Sort by selected date order; for same date & order keep trip_number ordered consistently
    return list.sort((a, b) => {
      const dateDiff = compareByDate(a.dispatch.date, b.dispatch.date, dateSortOrder);
      if (dateDiff !== 0) return dateDiff;
      if (a.order.id === b.order.id) {
        const tripA = Number(a.dispatch.trip_number) || 0;
        const tripB = Number(b.dispatch.trip_number) || 0;
        if (tripA !== tripB) {
          return dateSortOrder === "asc" ? tripA - tripB : tripB - tripA;
        }
      }
      return compareByDate(
        a.dispatch.created_at || a.dispatch.date,
        b.dispatch.created_at || b.dispatch.date,
        dateSortOrder
      );
    });
  }, [orders, dateSortOrder]);

  const filteredDispatches = useMemo(() => {
    return allDispatches.filter(({ order, dispatch }) => {
      const q = search.toLowerCase();
      const dispNo = toGdnDocumentNumber(dispatch.sale_invoice_no).toLowerCase();
      const matchSearch =
        order.customer_name.toLowerCase().includes(q) ||
        order.order_number.toLowerCase().includes(q) ||
        (dispNo && dispNo.includes(q)) ||
        (dispatch.fs_no && dispatch.fs_no.toLowerCase().includes(q)) ||
        (dispatch.truck_plate && dispatch.truck_plate.toLowerCase().includes(q)) ||
        (dispatch.driver_name && dispatch.driver_name.toLowerCase().includes(q));

      if (!matchSearch) return false;
      if (vatFilter !== "all") {
        const hasVat = Boolean(dispatch.with_vat ?? order.with_vat);
        if (vatFilter === "with_vat" && !hasVat) return false;
        if (vatFilter === "without_vat" && hasVat) return false;
      }
      if (selectedMachineFilter !== "all") {
        const lines = normalizeDispatchLineItems(dispatch, order);
        if (!lines.some((li) => li.machine_id === selectedMachineFilter)) return false;
      }
      return true;
    });
  }, [allDispatches, search, vatFilter, selectedMachineFilter]);

  const [newDispatchOpen, setNewDispatchOpen] = useState(false);
  const [newDspOrderId, setNewDspOrderId] = useState<string>("");
  const [newDspLines, setNewDspLines] = useState<NewDispatchLineDraft[]>([]);
  const [newDspDate, setNewDspDate] = useState<string>(todayISO());
  const [newDspFsNo, setNewDspFsNo] = useState<string>("");
  const [newDspTruckPlate, setNewDspTruckPlate] = useState<string>("");
  const [newDspDriverName, setNewDspDriverName] = useState<string>("");
  const [newDspDispatcherName, setNewDspDispatcherName] = useState<string>("Rozi");
  const [newDspDeliveryLocation, setNewDspDeliveryLocation] = useState<string>("");
  const [newDspLoadingStatus, setNewDspLoadingStatus] = useState<"Loaded by Labour" | "Not Loaded by Labour">("Not Loaded by Labour");
  const [newDspLoadedBy, setNewDspLoadedBy] = useState<string>("");
  const [newDspNotes, setNewDspNotes] = useState<string>("");

  const readyOrdersForDispatch = useMemo(() => {
    return orders.filter((o) => {
      const remaining = Math.max(0, o.quantity - (o.dispatched_quantity || 0));
      return (o.status === "confirmed" || o.status === "partially_dispatched") && remaining > 0;
    });
  }, [orders]);

  const activeNewDspOrder = useMemo(() => {
    if (!newDspOrderId) return null;
    return readyOrdersForDispatch.find((o) => o.id === newDspOrderId) || null;
  }, [readyOrdersForDispatch, newDspOrderId]);

  const initNewDispatchForOrder = (order: CustomerOrder | null) => {
    if (!order) {
      setNewDspLines([]);
      setNewDspDeliveryLocation("");
      return;
    }
    const orderItems = order.items && order.items.length > 0 ? order.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const targetHcbId = isMultiOrder ? "" : (orderItems?.[0]?.hcb_type_id || order.hcb_type_id);
    const rem = isMultiOrder
      ? 0
      : orderItems?.[0]
      ? Math.max(0, orderItems[0].quantity - (orderItems[0].dispatched_quantity || 0))
      : Math.max(0, order.quantity - (order.dispatched_quantity || 0));
    setNewDspLines([
      {
        hcb_type_id: targetHcbId,
        machine_id: "",
        quantity: rem > 0 ? rem : "",
      },
    ]);
    setNewDspDeliveryLocation(order.delivery_location || "");
    setNewDspFsNo(order.with_vat ? (order.fs_no?.trim() || suggestedFsNo) : "");
  };

  const handleOpenNewDispatch = () => {
    setNewDspOrderId("");
    setNewDspDate(todayISO());
    setNewDspFsNo("");
    setNewDspTruckPlate("");
    setNewDspDriverName("");
    setNewDspDispatcherName("Rozi");
    setNewDspLoadingStatus("Not Loaded by Labour");
    setNewDspLoadedBy("");
    setNewDspNotes("");
    initNewDispatchForOrder(null);
    setNewDispatchOpen(true);
  };

  useShortcutNew(handleOpenNewDispatch);

  const resolvedNewDspLines: NewDispatchLineDraft[] = useMemo(() => {
    if (!activeNewDspOrder) return [];
    if (newDspLines.length > 0) return newDspLines;
    const orderItems = activeNewDspOrder.items && activeNewDspOrder.items.length > 0 ? activeNewDspOrder.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const hcbId = isMultiOrder ? "" : (orderItems?.[0]?.hcb_type_id || activeNewDspOrder.hcb_type_id);
    const rem = isMultiOrder
      ? 0
      : orderItems?.[0]
      ? Math.max(0, orderItems[0].quantity - (orderItems[0].dispatched_quantity || 0))
      : Math.max(0, activeNewDspOrder.quantity - (activeNewDspOrder.dispatched_quantity || 0));
    return [
      {
        hcb_type_id: hcbId,
        machine_id: "",
        quantity: rem > 0 ? rem : ("" as const),
      },
    ];
  }, [activeNewDspOrder, newDspLines]);

  const handleAddNewDspLine = () => {
    if (!activeNewDspOrder) return;
    const orderItems = activeNewDspOrder.items && activeNewDspOrder.items.length > 0 ? activeNewDspOrder.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const nextHcbId = isMultiOrder ? "" : (orderItems?.[0]?.hcb_type_id || activeNewDspOrder.hcb_type_id);
    const rem = isMultiOrder
      ? 0
      : orderItems?.[0]
      ? Math.max(0, orderItems[0].quantity - (orderItems[0].dispatched_quantity || 0))
      : Math.max(0, activeNewDspOrder.quantity - (activeNewDspOrder.dispatched_quantity || 0));
    setNewDspLines([
      ...resolvedNewDspLines,
      {
        hcb_type_id: nextHcbId,
        machine_id: "",
        quantity: rem > 0 ? rem : ("" as const),
      },
    ]);
  };

  const handleUpdateNewDspLine = (idx: number, patch: Partial<NewDispatchLineDraft>) => {
    const base = resolvedNewDspLines;
    setNewDspLines(
      base.map((line, i) => {
        if (i !== idx) return line;
        const updated: NewDispatchLineDraft = { ...line, ...patch };
        if (patch.hcb_type_id && patch.hcb_type_id !== line.hcb_type_id && activeNewDspOrder) {
          const matchedItem = activeNewDspOrder.items?.find((it) => it.hcb_type_id === patch.hcb_type_id);
          const rem = matchedItem
            ? Math.max(0, matchedItem.quantity - (matchedItem.dispatched_quantity || 0))
            : Math.max(0, activeNewDspOrder.quantity - (activeNewDspOrder.dispatched_quantity || 0));
          if (patch.quantity === undefined) updated.quantity = rem > 0 ? rem : "";
        }
        return updated;
      })
    );
  };

  const handleRemoveNewDspLine = (idx: number) => {
    const base = resolvedNewDspLines;
    if (base.length <= 1) return;
    setNewDspLines(base.filter((_, i) => i !== idx));
  };

  const handleCreateDispatchSubmit = (e?: React.FormEvent, shouldPrint = true) => {
    e?.preventDefault();
    if (!activeNewDspOrder) {
      notifyError("Please select a customer order to dispatch.");
      return;
    }
    const isMultiOrder = Boolean(activeNewDspOrder.items && activeNewDspOrder.items.length > 1);
    if (isMultiOrder && resolvedNewDspLines.some((l) => Number(l.quantity) > 0 && !l.hcb_type_id)) {
      notifyError("Please select a block type for each trip load item.");
      return;
    }
    if (resolvedNewDspLines.some((l) => Number(l.quantity) > 0 && !l.machine_id)) {
      notifyError("Please select a Source Machine Line for each trip load item.");
      return;
    }
    const validLines = resolvedNewDspLines
      .map((l) => ({
        hcb_type_id: isMultiOrder ? l.hcb_type_id : (l.hcb_type_id || activeNewDspOrder.hcb_type_id),
        machine_id: l.machine_id,
        quantity: Number(l.quantity) || 0,
      }))
      .filter((l) => l.hcb_type_id && l.machine_id && l.quantity > 0);

    if (validLines.length === 0) {
      notifyError("Please select a block type and enter a valid trip quantity greater than 0.");
      return;
    }

    const totalQty = validLines.reduce((sum, l) => sum + l.quantity, 0);
    const primaryLine = validLines[0];
    const resolvedItems = validLines.map((l) => {
      const orderItem = activeNewDspOrder.items?.find((it) => it.hcb_type_id === l.hcb_type_id);
      return {
        hcb_type_id: l.hcb_type_id,
        machine_id: l.machine_id,
        quantity: l.quantity,
        unit_price: orderItem?.unit_price ?? activeNewDspOrder.unit_price,
      };
    });

    const nextTripNumber = getNextTripNumber(activeNewDspOrder.dispatches);
    const nextInvoiceNo = getNextCustomerInvoiceNumber(
      [
        ...sales.map((s) => s.invoice_no),
        ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
      ],
      activeNewDspOrder.customer_name,
      3,
      customers
    );

    const ok = dispatchOrderLoad(activeNewDspOrder.id, {
      date: newDspDate,
      machine_id: primaryLine.machine_id,
      hcb_type_id: primaryLine.hcb_type_id,
      quantity: totalQty,
      items: resolvedItems,
      truck_plate: newDspTruckPlate.trim(),
      driver_name: newDspDriverName.trim(),
      dispatcher_name: newDspDispatcherName.trim() || "Rozi",
      delivery_location: newDspDeliveryLocation.trim(),
      fs_no: newDspFsNo.trim() || undefined,
      loading_status: newDspLoadingStatus,
      loaded_by: newDspLoadingStatus === "Loaded by Labour" ? newDspLoadedBy.trim() : undefined,
      notes: newDspNotes.trim(),
    });

    if (ok) {
      if (shouldPrint) {
        const projectedOrder = projectOrderAfterDispatch(activeNewDspOrder, resolvedItems);
        const orderProgressByType = buildOrderProgressByType(
          projectedOrder,
          hcbTypes,
          resolvedItems.map((it) => it.hcb_type_id)
        );
        const primaryHcb = hcbTypes.find((h) => h.id === primaryLine.hcb_type_id);
        const tripGrossAmount = resolvedItems.reduce(
          (sum, it) => sum + it.quantity * (Number(it.unit_price) || 0),
          0
        );
        const newWithVat = Boolean(activeNewDspOrder.with_vat);
        const newWithWhtReq = Boolean(newWithVat && activeNewDspOrder.with_wht);
        const newTaxBreakdown = calculateSaleTaxBreakdown(tripGrossAmount, newWithVat, newWithWhtReq);
        const tripTotalAmount = newTaxBreakdown.netTotal;
        const remainingQty = projectedOrder
          ? Math.max(0, (Number(projectedOrder.quantity) || 0) - (Number(projectedOrder.dispatched_quantity) || 0))
          : undefined;

        setActiveInvoice({
          invoiceNo: nextInvoiceNo,
          fsNo: newDspFsNo.trim() || undefined,
          orderNumber: activeNewDspOrder.order_number,
          tripNumber: nextTripNumber,
          date: newDspDate,
          customerName: activeNewDspOrder.customer_name,
          customerPhone: activeNewDspOrder.customer_phone,
          customerTin:
            activeNewDspOrder.customer_tin ||
            customers.find(
              (c) =>
                c.id === activeNewDspOrder.customer_id ||
                c.name.trim().toLowerCase() === activeNewDspOrder.customer_name.trim().toLowerCase()
            )?.tin,
          deliveryLocation: newDspDeliveryLocation.trim() || activeNewDspOrder.delivery_location,
          hcbTypeCode: primaryHcb?.code,
          hcbTypeName: primaryHcb?.name,
          hcbDescription: primaryHcb?.description,
          quantity: totalQty,
          unitPrice: resolvedItems[0]?.unit_price || activeNewDspOrder.unit_price || 34,
          totalPrice: tripTotalAmount,
          grossTotal: newTaxBreakdown.grossTotal,
          withVat: newWithVat,
          withWht: newTaxBreakdown.whtAmount > 0,
          whtAmount: newTaxBreakdown.whtAmount,
          items: resolvedItems.map((li) => {
            const t = hcbTypes.find((h) => h.id === li.hcb_type_id);
            const m = machines.find((x) => x.id === li.machine_id);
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
          orderTotalQty: activeNewDspOrder.quantity,
          orderProgressByType,
          truckPlate: newDspTruckPlate.trim() || undefined,
          driverName: newDspDriverName.trim() || undefined,
          dispatcherName: newDspDispatcherName.trim() || "Rozi",
          notes: newDspNotes.trim() || undefined,
        });
      }
      setNewDispatchOpen(false);
      setNewDspLines([]);
      setNewDspFsNo("");
      setNewDspTruckPlate("");
      setNewDspDriverName("");
      setNewDspDispatcherName("Rozi");
      setNewDspDeliveryLocation("");
      setNewDspNotes("");
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dispatches & Truckload Delivery Logs"
        subtitle="Manage all multi-day order dispatches and delivery logs across machine lines"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {vatFilter === "with_vat" && (
              <Button
                variant="outline"
                onClick={() => {
                  setConvertTargets([]);
                  setConvertModalOpen(true);
                }}
                className="border-emerald-600/40 text-emerald-800 hover:bg-emerald-50"
              >
                Bulk Tax Changer (Inc-VAT)
              </Button>
            )}
            <Button onClick={handleOpenNewDispatch}>
              + Dispatch Load
            </Button>
          </div>
        }
      />

      {/* Filters Bar */}
      <div className="app-card p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex-1 max-w-md">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer, order #, FS #, truck plate, driver..."
            className="app-input"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={vatFilter}
            onChange={(e) => setVatFilter(e.target.value as "all" | "with_vat" | "without_vat")}
            className="app-input text-xs font-bold"
          >
            <option value="all">All VAT</option>
            <option value="with_vat">Sold With VAT Included</option>
            <option value="without_vat">Without VAT</option>
          </select>

          <select
            value={selectedMachineFilter}
            onChange={(e) => setSelectedMachineFilter(e.target.value)}
            className="app-input text-xs font-bold"
          >
            <option value="all">All Machines</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} - {m.name}
              </option>
            ))}
          </select>

          <select
            value={dateSortOrder}
            onChange={(e) => setDateSortOrder(e.target.value as DateSortOrder)}
            className="app-input text-xs font-bold w-full sm:w-36"
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>
        </div>
      </div>

      {/* Dispatches Table */}
      <div className="app-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 text-muted-foreground border-b border-border/60 font-semibold uppercase">
              <tr>
                <th className="py-3 px-4">Date &amp; Trip</th>
                <th className="py-3 px-4">Customer &amp; Order</th>
                <th className="py-3 px-4">HCB Type</th>
                <th className="py-3 px-4 text-right">Dispatched Qty</th>
                <th className="py-3 px-4">Truck &amp; Driver</th>
                <th className="py-3 px-4">Machine</th>
                <th className="py-3 px-4">Loading Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40 text-foreground">
              {filteredDispatches.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    No dispatch logs found matching your filters.
                  </td>
                </tr>
              ) : (
                filteredDispatches.map(({ order, dispatch }) => {
                  const dispLines = normalizeDispatchLineItems(dispatch, order);
                  const primaryHcb = hcbTypes.find((h) => h.id === (dispLines[0]?.hcb_type_id || dispatch.hcb_type_id || order.hcb_type_id));
                  const machineCodes = Array.from(
                    new Set(
                      dispLines.map((li) => machines.find((m) => m.id === li.machine_id)?.code || li.machine_id || "M1")
                    )
                  );
                  const remaining = Math.max(0, (order.quantity || 0) - (order.dispatched_quantity || 0));
                  const tripGrossAmount = dispLines.reduce((sum, li) => sum + li.quantity * li.unit_price, 0);
                  const dispWithVat = Boolean(dispatch.with_vat ?? order.with_vat);
                  const dispWithWht = Boolean(dispWithVat && (dispatch.with_wht ?? order.with_wht));
                  const dispTaxBreakdown = calculateSaleTaxBreakdown(tripGrossAmount, dispWithVat, dispWithWht);
                  const tripTotalAmount = dispTaxBreakdown.netTotal;

                  return (
                    <tr key={dispatch.id} className="hover:bg-slate-100/50 dark:hover:bg-slate-800/50 transition">
                      <td className="py-3 px-4 font-bold whitespace-nowrap">
                        <div>{formatDateWithDay(dispatch.date)}</div>
                        <span className="text-[10px] text-muted-foreground font-normal">
                          Trip #{dispatch.trip_number || 1}
                          {dispatch.sale_invoice_no ? ` · ${toGdnDocumentNumber(dispatch.sale_invoice_no)}` : ""}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-bold text-foreground">{order.customer_name}</div>
                        <span className="text-[10px] text-muted-foreground font-mono">{order.order_number}</span>
                        {dispatch.fs_no?.trim() && (
                          <span className="ml-1.5 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300">
                            · FS #{dispatch.fs_no.trim()}
                          </span>
                        )}
                        {dispWithVat && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/10 text-emerald-700 border border-emerald-500/30">
                            VAT
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 font-semibold">
                        <div className="flex flex-wrap gap-1">
                          {dispLines.map((li, idx) => {
                            const t = hcbTypes.find((h) => h.id === li.hcb_type_id);
                            return (
                              <span
                                key={`${li.hcb_type_id}-${idx}`}
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-border text-[11px] font-bold"
                              >
                                {t?.code || li.hcb_type_id}: {formatNumber(li.quantity)}
                              </span>
                            );
                          })}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-black tabular-nums text-foreground">
                        {formatNumber(dispatch.quantity)} blocks
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold">{dispatch.truck_plate || "—"}</div>
                        <span className="text-[10px] text-muted-foreground">{dispatch.driver_name || "—"}</span>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {machineCodes.map((code) => (
                            <span key={code} className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-foreground font-bold text-[10px]">
                              {code}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {dispatch.loading_status || "Dispatched"}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {vatFilter === "with_vat" && dispWithVat && (
                            <button
                              type="button"
                              onClick={() => {
                                const target: DeliveryConversionTarget = dispatch.created_sale_id
                                  ? {
                                      key: `sale:${dispatch.created_sale_id}`,
                                      saleId: dispatch.created_sale_id,
                                      orderId: order.id,
                                      dispatchId: dispatch.id,
                                    }
                                  : {
                                      key: `disp:${order.id}:${dispatch.id}`,
                                      orderId: order.id,
                                      dispatchId: dispatch.id,
                                    };
                                setConvertTargets([target]);
                                setConvertModalOpen(true);
                              }}
                              className="px-2 py-1 rounded border border-emerald-600/40 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition cursor-pointer"
                              title="Attach Official FS # & Post Inc-VAT Dispatch to Tax Ledger"
                            >
                              To Tax
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(order, dispatch)}
                            className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const orderProgressByType = buildOrderProgressByType(
                                order,
                                hcbTypes,
                                dispLines.map((li) => li.hcb_type_id)
                              );
                              setActiveInvoice({
                                invoiceNo:
                                  toGdnDocumentNumber(dispatch.sale_invoice_no) ||
                                  `${getCustomerInvoicePrefix(order.customer_name, customers)}-${String(dispatch.trip_number || 1).padStart(3, "0")}`,
                                fsNo: dispatch.fs_no,
                                orderNumber: order.order_number,
                                tripNumber: dispatch.trip_number,
                                date: dispatch.date,
                                customerName: order.customer_name,
                                customerPhone: order.customer_phone,
                                customerTin:
                                  order.customer_tin ||
                                  customers.find(
                                    (c) =>
                                      c.id === order.customer_id ||
                                      c.name.trim().toLowerCase() === order.customer_name.trim().toLowerCase()
                                  )?.tin,
                                deliveryLocation: dispatch.delivery_location || order.delivery_location,
                                hcbTypeCode: primaryHcb?.code,
                                hcbTypeName: primaryHcb?.name,
                                hcbDescription: primaryHcb?.description,
                                quantity: dispatch.quantity,
                                unitPrice: dispLines[0]?.unit_price || dispatch.unit_price || order.unit_price || 34,
                                totalPrice: tripTotalAmount,
                                grossTotal: dispTaxBreakdown.grossTotal,
                                withVat: dispWithVat,
                                withWht: dispWithWht,
                                whtAmount: dispTaxBreakdown.whtAmount,
                                items: dispLines.map((li) => {
                                  const t = hcbTypes.find((h) => h.id === li.hcb_type_id);
                                  const m = machines.find((x) => x.id === (li.machine_id || dispatch.machine_id));
                                  return {
                                    hcbTypeCode: t?.code || li.hcb_type_id,
                                    hcbTypeName: t?.name,
                                    hcbDescription: t?.description,
                                    machineCode: m?.code || (li.machine_id || dispatch.machine_id)?.toUpperCase(),
                                    quantity: li.quantity,
                                    unitPrice: li.unit_price,
                                    totalPrice: li.quantity * li.unit_price,
                                  };
                                }),
                                remainingQty: remaining,
                                orderTotalQty: order.quantity,
                                orderProgressByType,
                                truckPlate: dispatch.truck_plate,
                                driverName: dispatch.driver_name,
                                dispatcherName: dispatch.dispatcher_name,
                                notes: dispatch.notes,
                              });
                            }}
                            className="px-2.5 py-1 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold transition cursor-pointer"
                          >
                            Goods Delivery Note
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                orderId: order.id,
                                dispatchId: dispatch.id,
                                label: `${order.order_number} Trip #${dispatch.trip_number || 1} (${order.customer_name})`,
                              })
                            }
                            className="px-2.5 py-1 rounded border border-rose-300 text-rose-600 hover:bg-rose-50 text-xs font-bold transition cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Dispatch Modal */}
      {editingTarget && (() => {
        const { order, dispatch } = editingTarget;
        const orderItems = order.items && order.items.length > 0 ? order.items : null;
        const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
        const existingOldByMachineType = new Map<string, number>();
        normalizeDispatchLineItems(dispatch, order).forEach((li) => {
          const k = `${li.machine_id}|${li.hcb_type_id}`;
          existingOldByMachineType.set(k, (existingOldByMachineType.get(k) || 0) + li.quantity);
        });

        const requestedByType = new Map<string, number>();
        editLines.forEach((l) => {
          requestedByType.set(l.hcb_type_id, (requestedByType.get(l.hcb_type_id) || 0) + (Number(l.quantity) || 0));
        });

        let hasAnyLineError = false;
        const totalTripQty = editLines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
        const liveTripValue = editLines.reduce(
          (sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0),
          0
        );

        return (
          <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
            <div className="glass-popup w-full max-w-xl my-auto rounded p-5 sm:p-6 space-y-4 border border-slate-400 bg-white dark:bg-slate-900 text-foreground">
              <div className="flex items-center justify-between pb-3 border-b border-border/40">
                <div>
                  <span className="text-[10px] font-black uppercase text-primary">Edit Truckload Dispatch</span>
                  <h3 className="text-base font-black text-foreground">
                    {order.order_number} • Trip #{dispatch.trip_number || 1}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Customer: {order.customer_name} • {editLines.length} type{editLines.length > 1 ? "s" : ""} on trip
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingTarget(null)}
                  className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <EthiopianDateInput
                    label="Dispatch Date *"
                    required
                    value={editForm.date}
                    onChange={(d) => setEditForm({ ...editForm, date: d })}
                  />
                  <div>
                    <label className="app-label">FS No # (Commercial Inv)</label>
                    <input
                      type="text"
                      placeholder="Optional e.g. FS-000001"
                      value={editForm.fs_no}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditForm({
                          ...editForm,
                          fs_no: val,
                          has_tax_attachment: editForm.with_vat ? Boolean(val.trim()) : editForm.has_tax_attachment,
                        });
                      }}
                      className="app-input font-mono font-bold"
                    />
                  </div>
                </div>

                {/* Load Items on Trip */}
                <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-border/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="app-label mb-0">
                      Block Types in This Trip ({editLines.length}) *
                    </span>
                    {editLines.length < 4 && (
                      <button
                        type="button"
                        onClick={handleAddEditLine}
                        className="px-2.5 py-1 rounded bg-slate-900 hover:bg-black text-white text-[11px] font-bold transition cursor-pointer"
                      >
                        + Add Item to Trip
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {editLines.map((line, idx) => {
                      const maxForType = getTypeRemainingForEdit(order, dispatch.id, line.hcb_type_id);
                      const totalReqForType = requestedByType.get(line.hcb_type_id) || 0;
                      const qNum = Number(line.quantity) || 0;
                      const restoredStock = existingOldByMachineType.get(`${line.machine_id}|${line.hcb_type_id}`) || 0;
                      const availStock = getHcbStock(line.machine_id, line.hcb_type_id) + restoredStock;
                      const exceedsOrder = totalReqForType > maxForType;
                      const exceedsStock = qNum > availStock;
                      if (qNum <= 0 || exceedsOrder || exceedsStock) {
                        hasAnyLineError = true;
                      }
                      const tObj = hcbTypes.find((x) => x.id === line.hcb_type_id);

                      return (
                        <div key={idx} className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-black uppercase text-muted-foreground">
                              Load Item #{idx + 1}
                            </span>
                            {editLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveEditLine(idx)}
                                className="px-2 py-0.5 rounded border border-rose-300 text-rose-600 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <div>
                              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                                Block Type *
                              </label>
                              {isMultiOrder && orderItems ? (
                                <select
                                  value={line.hcb_type_id}
                                  onChange={(e) => handleUpdateEditLine(idx, { hcb_type_id: e.target.value })}
                                  className="app-input font-bold"
                                >
                                  {orderItems.map((it) => {
                                    const t = hcbTypes.find((x) => x.id === it.hcb_type_id);
                                    const rem = getTypeRemainingForEdit(order, dispatch.id, it.hcb_type_id);
                                    return (
                                      <option
                                        key={it.hcb_type_id}
                                        value={it.hcb_type_id}
                                        disabled={rem <= 0 && it.hcb_type_id !== line.hcb_type_id}
                                      >
                                        {t?.code || it.hcb_type_id} ({rem.toLocaleString()} left)
                                      </option>
                                    );
                                  })}
                                </select>
                              ) : (
                                <div className="app-input font-bold bg-slate-50 flex items-center">
                                  {tObj?.code || line.hcb_type_id}
                                </div>
                              )}
                            </div>

                            <div>
                              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                                Source Machine Line *
                              </label>
                              <select
                                value={line.machine_id}
                                onChange={(e) => handleUpdateEditLine(idx, { machine_id: e.target.value })}
                                className="app-input font-bold"
                              >
                                {machines.map((m) => {
                                  const extra = existingOldByMachineType.get(`${m.id}|${line.hcb_type_id}`) || 0;
                                  const st = getHcbStock(m.id, line.hcb_type_id) + extra;
                                  return (
                                    <option key={m.id} value={m.id}>
                                      {m.code} ({st.toLocaleString()} avail.)
                                    </option>
                                  );
                                })}
                              </select>
                            </div>

                            <div>
                              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                                Qty (Blocks) *
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="1"
                                max={maxForType > 0 ? maxForType : undefined}
                                required
                                value={line.quantity}
                                onChange={(e) =>
                                  handleUpdateEditLine(idx, {
                                    quantity: e.target.value === "" ? "" : Number(e.target.value),
                                  })
                                }
                                className="app-input font-mono font-bold"
                              />
                            </div>

                            <div>
                              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-0.5">
                                Unit Price *
                              </label>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                required
                                value={line.unit_price}
                                onChange={(e) =>
                                  handleUpdateEditLine(idx, {
                                    unit_price: e.target.value === "" ? "" : Number(e.target.value),
                                  })
                                }
                                className="app-input font-mono font-bold"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] pt-1 border-t border-border/50">
                            <span className={exceedsStock ? "text-rose-600 font-bold" : "text-muted-foreground"}>
                              Available Stock (incl. trip): <strong>{availStock.toLocaleString()}</strong> blks
                              {exceedsStock ? " (Insufficient!)" : ""}
                            </span>
                            <span className={exceedsOrder ? "text-rose-600 font-bold" : "text-muted-foreground"}>
                              Max Allowed for {tObj?.code || line.hcb_type_id}: <strong>{maxForType.toLocaleString()}</strong> blks
                              {exceedsOrder ? " (Exceeded!)" : ""}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-slate-50 dark:bg-slate-800/40 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editForm.with_vat}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const autoFs = checked ? (editForm.fs_no.trim() || suggestedFsNo) : editForm.fs_no;
                        setEditForm({
                          ...editForm,
                          with_vat: checked,
                          fs_no: autoFs,
                          has_tax_attachment: checked ? Boolean(autoFs.trim()) : false,
                          with_wht: checked ? editForm.with_wht : false,
                        });
                      }}
                      className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer"
                    />
                    <span className="font-bold text-foreground">Includes VAT (15%)</span>
                    <span className="text-[11px] text-muted-foreground ml-auto font-mono font-bold">
                      {totalTripQty.toLocaleString()} blks ·{" "}
                      {formatCurrency(
                        calculateSaleTaxBreakdown(liveTripValue, editForm.with_vat, editForm.with_wht).netTotal
                      )}
                    </span>
                  </label>

                  {editForm.with_vat && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="app-label mb-0">FS No (Tax Ledger Attachment)</label>
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm({
                              ...editForm,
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
                        value={editForm.fs_no}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditForm({
                            ...editForm,
                            fs_no: val,
                            has_tax_attachment: Boolean(val.trim()),
                          });
                        }}
                        className="app-input font-mono font-bold"
                      />
                      <p className="text-[11px] text-muted-foreground">
                        {editForm.fs_no.trim() ? `Posts to Tax Ledger with FS No ${editForm.fs_no.trim()}` : "Leave empty for dispatches only"}
                      </p>
                    </div>
                  )}

                  {editForm.with_vat && (() => {
                    const isEditWhtEligible = isBeforeVatWhtEligible(liveTripValue, editForm.with_vat);
                    return (
                      <label
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border select-none ${
                          isEditWhtEligible
                            ? "border-amber-500/30 bg-amber-500/5 dark:bg-amber-950/20 cursor-pointer"
                            : "border-border bg-slate-100/70 dark:bg-slate-800/30 opacity-75 cursor-not-allowed"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!isEditWhtEligible}
                          checked={isEditWhtEligible && editForm.with_wht}
                          onChange={(e) => setEditForm({ ...editForm, with_wht: e.target.checked })}
                          className="h-4 w-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:cursor-not-allowed"
                        />
                        <span className="font-bold text-foreground">Deduct 3% WHT (Before VAT ≥ Br 20,000)</span>
                        <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400 ml-auto">
                          {!isEditWhtEligible
                            ? `Requires Before VAT ≥ ${formatCurrency(WHT_BEFORE_VAT_THRESHOLD)}`
                            : liveTripValue > 0
                            ? `-${formatCurrency(
                                calculateSaleTaxBreakdown(liveTripValue, true, true).whtAmount
                              )}`
                            : "3% of (Total ÷ 1.15)"}
                        </span>
                      </label>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="app-label">Truck Plate</label>
                    <input
                      type="text"
                      value={editForm.truck_plate}
                      onChange={(e) => setEditForm({ ...editForm, truck_plate: e.target.value })}
                      className="app-input font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="app-label">Driver Name</label>
                    <input
                      type="text"
                      value={editForm.driver_name}
                      onChange={(e) => setEditForm({ ...editForm, driver_name: e.target.value })}
                      className="app-input"
                    />
                  </div>
                  <div>
                    <label className="app-label">Dispatcher</label>
                    <input
                      type="text"
                      value={editForm.dispatcher_name}
                      onChange={(e) => setEditForm({ ...editForm, dispatcher_name: e.target.value })}
                      className="app-input"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editForm.loading_status === "Loaded by Labour"}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          loading_status: e.target.checked ? "Loaded by Labour" : "Not Loaded by Labour",
                        })
                      }
                      className="h-4 w-4 rounded border-gray-300 text-blue-600 cursor-pointer"
                    />
                    <span className="font-bold text-foreground">Loaded by Factory Labour</span>
                  </label>
                  {editForm.loading_status === "Loaded by Labour" && (
                    <LoadedByField
                      label="Loaded By (Crew Name)"
                      labelClassName="app-label text-[10px]"
                      value={editForm.loaded_by}
                      onChange={(val) => setEditForm({ ...editForm, loaded_by: val })}
                      placeholder="e.g. Abebe, Bekele & Team"
                      inputClassName="app-input bg-white dark:bg-slate-900"
                    />
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="app-label">Delivery Site</label>
                    <input
                      type="text"
                      value={editForm.delivery_location}
                      onChange={(e) => setEditForm({ ...editForm, delivery_location: e.target.value })}
                      className="app-input"
                    />
                  </div>
                  <div>
                    <label className="app-label">Trip Notes</label>
                    <input
                      type="text"
                      value={editForm.notes}
                      onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                      className="app-input"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border/40">
                  <Button type="button" variant="outline" onClick={() => setEditingTarget(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={totalTripQty <= 0 || hasAnyLineError}
                    onClick={() => handleSaveEdit(undefined, false)}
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
            </div>
          </div>
        );
      })()}

      {/* Delete Dispatch Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete Dispatched Trip & Sale?"
        description={
          deleteTarget
            ? `Delete dispatch ${deleteTarget.label}? This will remove its linked sales invoice and payment receipts, recalculate the order's remaining quantity, and restore the dispatched blocks back to yard stock.`
            : ""
        }
        confirmLabel="Delete Dispatch & Restore Stock"
        onConfirm={() => {
          if (deleteTarget) {
            deleteOrderDispatch(deleteTarget.orderId, deleteTarget.dispatchId);
            setDeleteTarget(null);
          }
        }}
      />

      {/* New Dispatch Modal */}
      {newDispatchOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-lg my-auto max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded border border-slate-400 text-foreground overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-slate-300 shrink-0 bg-slate-100 dark:bg-slate-800/60">
              <div>
                <h3 className="text-sm font-black uppercase text-foreground">Dispatch Customer Order Load</h3>
                <p className="text-xs text-muted-foreground">
                  Dispatch hollow blocks from factory yard &amp; print goods delivery note
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewDispatchOpen(false)}
                className="px-2.5 py-1 rounded border border-border bg-white text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            {readyOrdersForDispatch.length === 0 ? (
              <div className="p-5 text-center space-y-3 bg-slate-50 m-4 rounded border border-slate-300">
                <div>
                  <h4 className="text-sm font-bold text-foreground">No Ready Orders to Dispatch</h4>
                  <p className="text-xs text-muted-foreground mt-1">
                    All customer orders are either fully delivered, pending price quote, or cancelled.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <Button type="button" onClick={() => { setNewDispatchOpen(false); navigate("/orders"); }}>
                    Go to Orders Page
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => handleCreateDispatchSubmit(e, true)} className="p-4 overflow-y-auto flex-1 space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                    Customer Order to Dispatch *
                  </label>
                  <select
                    required
                    value={activeNewDspOrder?.id || ""}
                    onChange={(e) => {
                      const nextOrder = readyOrdersForDispatch.find((o) => o.id === e.target.value) || null;
                      setNewDspOrderId(e.target.value);
                      initNewDispatchForOrder(nextOrder);
                    }}
                    className="app-input font-bold"
                  >
                    <option value="">-- Select Customer Order --</option>
                    {readyOrdersForDispatch.map((o) => {
                      const remaining = Math.max(0, (o.quantity || 0) - (o.dispatched_quantity || 0));
                      return (
                        <option key={o.id} value={o.id}>
                          {o.order_number} · {o.customer_name} ({remaining.toLocaleString()} left of {(o.quantity || 0).toLocaleString()})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {activeNewDspOrder && (
                  <div className="p-3 bg-slate-100 dark:bg-slate-800/50 border border-slate-300 rounded space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-foreground">{activeNewDspOrder.customer_name}</span>
                      <span className="font-mono font-bold text-foreground text-[11px]">
                        {Math.min(100, Math.round(((activeNewDspOrder.dispatched_quantity || 0) / (activeNewDspOrder.quantity || 1)) * 100))}% Loaded
                      </span>
                    </div>
                    <div className="space-y-1 pt-1 border-t border-slate-300 text-[11px]">
                      {(activeNewDspOrder.items && activeNewDspOrder.items.length > 0
                        ? activeNewDspOrder.items
                        : [{ hcb_type_id: activeNewDspOrder.hcb_type_id, quantity: activeNewDspOrder.quantity, dispatched_quantity: activeNewDspOrder.dispatched_quantity || 0 }]
                      ).map((it) => {
                        const t = hcbTypes.find((h) => h.id === it.hcb_type_id);
                        const disp = Number(it.dispatched_quantity) || 0;
                        const rem = Math.max(0, (Number(it.quantity) || 0) - disp);
                        return (
                          <div key={it.hcb_type_id} className="flex items-center justify-between">
                            <span className="font-bold text-foreground">{t?.code || it.hcb_type_id}</span>
                            <span className="font-mono text-foreground">
                              <strong>{disp.toLocaleString()}</strong> / {it.quantity.toLocaleString()} ({rem.toLocaleString()} left)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <EthiopianDateInput
                    label="Dispatch Date *"
                    required
                    compact
                    value={newDspDate}
                    onChange={setNewDspDate}
                  />
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] font-bold text-muted-foreground uppercase">
                        FS No # (Commercial Inv)
                      </label>
                      {activeNewDspOrder?.with_vat && (
                        <button
                          type="button"
                          onClick={() => setNewDspFsNo(suggestedFsNo)}
                          className="text-[10px] font-bold text-slate-700 underline hover:text-slate-950 cursor-pointer"
                        >
                          Use Next ({suggestedFsNo})
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Optional e.g. FS-000001"
                      value={newDspFsNo}
                      onChange={(e) => setNewDspFsNo(e.target.value)}
                      className="app-input font-mono font-bold"
                    />
                  </div>
                </div>

                <div className="space-y-2 p-2.5 rounded bg-slate-50 dark:bg-slate-800/40 border border-slate-300">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-muted-foreground uppercase">
                      Block Types in This Trip ({resolvedNewDspLines.length}) *
                    </label>
                    {resolvedNewDspLines.length < 4 && (
                      <button
                        type="button"
                        onClick={handleAddNewDspLine}
                        className="px-2 py-0.5 rounded bg-slate-900 hover:bg-black text-white text-[10px] font-bold cursor-pointer"
                      >
                        + Add Item to Trip
                      </button>
                    )}
                  </div>

                  {resolvedNewDspLines.map((line, idx) => {
                    const orderItems = activeNewDspOrder?.items && activeNewDspOrder.items.length > 0 ? activeNewDspOrder.items : null;
                    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
                    const matchedItem = orderItems?.find((it) => it.hcb_type_id === line.hcb_type_id);
                    const maxForType = matchedItem
                      ? Math.max(0, matchedItem.quantity - (matchedItem.dispatched_quantity || 0))
                      : Math.max(0, (activeNewDspOrder?.quantity || 0) - (activeNewDspOrder?.dispatched_quantity || 0));
                    const availStock = line.hcb_type_id ? getHcbStock(line.machine_id, line.hcb_type_id) : 0;
                    const tObj = hcbTypes.find((h) => h.id === line.hcb_type_id);

                    return (
                      <div key={idx} className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-300 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-muted-foreground">
                            Load Item #{idx + 1}
                          </span>
                          {resolvedNewDspLines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveNewDspLine(idx)}
                              className="text-[10px] text-rose-600 font-bold underline cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">
                              Block Type
                            </label>
                            {isMultiOrder && orderItems ? (
                              <select
                                required
                                value={line.hcb_type_id}
                                onChange={(e) => handleUpdateNewDspLine(idx, { hcb_type_id: e.target.value })}
                                className="app-input font-bold"
                              >
                                <option value="">-- Select HCB Type --</option>
                                {orderItems.map((it) => {
                                  const t = hcbTypes.find((h) => h.id === it.hcb_type_id);
                                  const rem = Math.max(0, it.quantity - (it.dispatched_quantity || 0));
                                  return (
                                    <option key={it.hcb_type_id} value={it.hcb_type_id} disabled={rem <= 0 && it.hcb_type_id !== line.hcb_type_id}>
                                      {t?.code || it.hcb_type_id} ({rem.toLocaleString()} left)
                                    </option>
                                  );
                                })}
                              </select>
                            ) : (
                              <div className="app-input font-bold bg-slate-50 flex items-center">
                                {tObj?.code || line.hcb_type_id}
                              </div>
                            )}
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-muted-foreground uppercase mb-0.5">
                              Source Machine Line *
                            </label>
                            <select
                              required
                              value={line.machine_id}
                              onChange={(e) => handleUpdateNewDspLine(idx, { machine_id: e.target.value })}
                              className="app-input"
                            >
                              <option value="">-- Select Machine --</option>
                              {machines.map((m) => {
                                const stock = activeNewDspOrder && line.hcb_type_id ? getHcbStock(m.id, line.hcb_type_id) : 0;
                                return (
                                  <option key={m.id} value={m.id}>
                                    {line.hcb_type_id ? `${m.code} (${stock.toLocaleString()})` : m.code}
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                          <div>
                            <div className="flex items-center justify-between mb-0.5">
                              <label className="text-[10px] font-bold text-muted-foreground uppercase">
                                Qty *
                              </label>
                              <button
                                type="button"
                                onClick={() => handleUpdateNewDspLine(idx, { quantity: maxForType })}
                                className="text-[10px] text-slate-900 underline font-bold cursor-pointer"
                              >
                                Fill ({maxForType.toLocaleString()})
                              </button>
                            </div>
                            <input
                              type="number"
                              min="1"
                              required
                              placeholder="e.g. 500"
                              value={line.quantity}
                              onChange={(e) =>
                                handleUpdateNewDspLine(idx, {
                                  quantity: e.target.value === "" ? "" : Number(e.target.value),
                                })
                              }
                              className="app-input font-mono font-bold text-sm"
                            />
                          </div>
                        </div>
                        <div className="text-[10px] text-muted-foreground flex justify-between">
                          <span>Yard Stock: <strong>{availStock.toLocaleString()} pcs</strong></span>
                          <span>Balance Left: <strong>{maxForType.toLocaleString()} pcs</strong></span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Dispatcher Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Rozi"
                      value={newDspDispatcherName}
                      onChange={(e) => setNewDspDispatcherName(e.target.value)}
                      className="app-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Truck Plate
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 3-AA-84920"
                      value={newDspTruckPlate}
                      onChange={(e) => setNewDspTruckPlate(e.target.value)}
                      className="app-input font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Driver Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Abebe Tadesse"
                      value={newDspDriverName}
                      onChange={(e) => setNewDspDriverName(e.target.value)}
                      className="app-input"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/40 border border-slate-300 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="dispatches-view-loaded-by-labour"
                      checked={newDspLoadingStatus === "Loaded by Labour"}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setNewDspLoadingStatus(checked ? "Loaded by Labour" : "Not Loaded by Labour");
                        if (checked && !newDspLoadedBy) {
                          setNewDspLoadedBy(getLastLoadedBy({ sales, orders }));
                        }
                      }}
                      className="h-4 w-4 rounded cursor-pointer"
                    />
                    <label
                      htmlFor="dispatches-view-loaded-by-labour"
                      className="text-xs font-bold text-foreground cursor-pointer select-none flex-1"
                    >
                      Loaded by Plant Yard Labour
                    </label>
                  </div>
                  {newDspLoadingStatus === "Loaded by Labour" && (
                    <div className="pt-2 border-t border-slate-300">
                      <LoadedByField
                        label="Loaded By (Crew)"
                        labelClassName="block text-[10px] font-bold text-muted-foreground uppercase mb-1"
                        placeholder="e.g. Abebe, Bekele & Team"
                        value={newDspLoadedBy}
                        onChange={(val) => setNewDspLoadedBy(val)}
                        inputClassName="app-input"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Delivery Site (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder={activeNewDspOrder?.delivery_location || "e.g. Bole Site"}
                      value={newDspDeliveryLocation}
                      onChange={(e) => setNewDspDeliveryLocation(e.target.value)}
                      className="app-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground uppercase mb-1">
                      Dispatch Notes
                    </label>
                    <input
                      type="text"
                      placeholder={`e.g. Haul to ${newDspDeliveryLocation || activeNewDspOrder?.delivery_location || "client site"}`}
                      value={newDspNotes}
                      onChange={(e) => setNewDspNotes(e.target.value)}
                      className="app-input"
                    />
                  </div>
                </div>

                <div className="pt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-300 shrink-0">
                  <Button type="button" variant="outline" onClick={() => setNewDispatchOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleCreateDispatchSubmit(undefined, false)}
                  >
                    Save Only
                  </Button>
                  <Button type="submit" className="bg-slate-900 hover:bg-black text-white font-bold">
                    Save &amp; Print
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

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
      />
    </div>
  );
}

