import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { useData } from "../../context/DataContext";
import {
  formatNumber,
  getNextCustomerInvoiceNumber,
  getNextFsNumber,
  todayISO,
} from "../../lib/format";
import { notifyError, notifySuccess } from "../../lib/notify";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import type { DeliveryInvoiceData } from "../operations/DeliveryInvoiceModal";
import { buildOrderProgressByType, projectOrderAfterDispatch } from "../../lib/invoiceProgress";
import { LoadedByField } from "../common/LoadedByField";
import { getLastLoadedBy } from "../../lib/loadedByHistory";
import { getNextTripNumber } from "../../lib/tripOrder";

interface DashboardDispatchLine {
  hcb_type_id: string;
  machine_id: string;
  quantity: number | "";
}

interface DashboardDispatchModalProps {
  open: boolean;
  onClose: () => void;
  onGeneratedInvoice: (invoice: DeliveryInvoiceData) => void;
}

export function DashboardDispatchModal({
  open,
  onClose,
  onGeneratedInvoice,
}: DashboardDispatchModalProps) {
  const navigate = useNavigate();
  const {
    sales,
    customers = [],
    hcbTypes,
    machines,
    getHcbStock,
    orders,
    manualVatSales = [],
    dispatchOrderLoad,
  } = useData();

  const suggestedFsNo = useMemo(
    () => getNextFsNumber(sales, orders, manualVatSales),
    [sales, orders, manualVatSales]
  );

  const [dspOrderId, setDspOrderId] = useState<string>("");
  const [dspLines, setDspLines] = useState<DashboardDispatchLine[]>([]);
  const [dspDate, setDspDate] = useState<string>(todayISO());
  const [dspFsNo, setDspFsNo] = useState<string>("");
  const [dspTruckPlate, setDspTruckPlate] = useState<string>("");
  const [dspDriverName, setDspDriverName] = useState<string>("");
  const [dspDispatcherName, setDspDispatcherName] = useState<string>("Rozi");
  const [dspDeliveryLocation, setDspDeliveryLocation] = useState<string>("");
  const [dspLoadingStatus, setDspLoadingStatus] = useState<"Loaded by Labour" | "Not Loaded by Labour">(
    "Not Loaded by Labour"
  );
  const [dspLoadedBy, setDspLoadedBy] = useState<string>("");
  const [dspNotes, setDspNotes] = useState<string>("");

  const readyOrdersForDispatch = useMemo(() => {
    return orders.filter((o) => {
      const remaining = Math.max(0, o.quantity - (o.dispatched_quantity || 0));
      return (o.status === "confirmed" || o.status === "partially_dispatched") && remaining > 0;
    });
  }, [orders]);

  const activeDspOrder = useMemo(() => {
    if (!dspOrderId) return null;
    return readyOrdersForDispatch.find((o) => o.id === dspOrderId) || null;
  }, [readyOrdersForDispatch, dspOrderId]);

  const initForOrder = (order: (typeof orders)[0] | null) => {
    if (!order) {
      setDspLines([]);
      return;
    }
    const orderItems = order.items && order.items.length > 0 ? order.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const targetHcbId = isMultiOrder ? "" : orderItems?.[0]?.hcb_type_id || order.hcb_type_id;
    const rem = isMultiOrder
      ? 0
      : orderItems?.[0]
      ? Math.max(0, orderItems[0].quantity - (orderItems[0].dispatched_quantity || 0))
      : Math.max(0, order.quantity - (order.dispatched_quantity || 0));
    setDspLines([{ hcb_type_id: targetHcbId, machine_id: "", quantity: rem > 0 ? rem : "" }]);
    setDspDeliveryLocation(order.delivery_location || "");
    setDspFsNo(order.with_vat ? order.fs_no?.trim() || suggestedFsNo : "");
  };

  const resolvedDspLines: DashboardDispatchLine[] = useMemo(() => {
    if (!activeDspOrder) return [];
    if (dspLines.length > 0) return dspLines;
    const orderItems = activeDspOrder.items && activeDspOrder.items.length > 0 ? activeDspOrder.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const hcbId = isMultiOrder ? "" : orderItems?.[0]?.hcb_type_id || activeDspOrder.hcb_type_id;
    const rem = isMultiOrder
      ? 0
      : orderItems?.[0]
      ? Math.max(0, orderItems[0].quantity - (orderItems[0].dispatched_quantity || 0))
      : Math.max(0, activeDspOrder.quantity - (activeDspOrder.dispatched_quantity || 0));
    return [{ hcb_type_id: hcbId, machine_id: "", quantity: rem > 0 ? rem : ("" as const) }];
  }, [activeDspOrder, dspLines]);

  const handleAddDspLine = () => {
    if (!activeDspOrder) return;
    const orderItems = activeDspOrder.items && activeDspOrder.items.length > 0 ? activeDspOrder.items : null;
    const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
    const nextHcbId = isMultiOrder ? "" : orderItems?.[0]?.hcb_type_id || activeDspOrder.hcb_type_id;
    const rem = isMultiOrder
      ? 0
      : orderItems?.[0]
      ? Math.max(0, orderItems[0].quantity - (orderItems[0].dispatched_quantity || 0))
      : Math.max(0, activeDspOrder.quantity - (activeDspOrder.dispatched_quantity || 0));
    setDspLines([...resolvedDspLines, { hcb_type_id: nextHcbId, machine_id: "", quantity: rem > 0 ? rem : "" }]);
  };

  const handleUpdateDspLine = (idx: number, patch: Partial<DashboardDispatchLine>) => {
    setDspLines(
      resolvedDspLines.map((line, i) => {
        if (i !== idx) return line;
        const updated: DashboardDispatchLine = { ...line, ...patch };
        if (patch.hcb_type_id && patch.hcb_type_id !== line.hcb_type_id && activeDspOrder) {
          const matchedItem = activeDspOrder.items?.find((it) => it.hcb_type_id === patch.hcb_type_id);
          const rem = matchedItem
            ? Math.max(0, matchedItem.quantity - (matchedItem.dispatched_quantity || 0))
            : Math.max(0, activeDspOrder.quantity - (activeDspOrder.dispatched_quantity || 0));
          if (patch.quantity === undefined) updated.quantity = rem > 0 ? rem : "";
        }
        return updated;
      })
    );
  };

  const handleRemoveDspLine = (idx: number) => {
    if (resolvedDspLines.length <= 1) return;
    setDspLines(resolvedDspLines.filter((_, i) => i !== idx));
  };

  const resetAndClose = () => {
    setDspOrderId("");
    setDspLines([]);
    setDspFsNo("");
    setDspTruckPlate("");
    setDspDriverName("");
    setDspDispatcherName("Rozi");
    setDspDeliveryLocation("");
    setDspLoadingStatus("Not Loaded by Labour");
    setDspLoadedBy("");
    setDspNotes("");
    onClose();
  };

  const handleSubmit = (e?: React.FormEvent, shouldPrint = true) => {
    e?.preventDefault();
    if (!activeDspOrder) {
      notifyError("Please select a customer order to dispatch.");
      return;
    }
    const isMultiOrder = Boolean(activeDspOrder.items && activeDspOrder.items.length > 1);
    if (isMultiOrder && resolvedDspLines.some((l) => Number(l.quantity) > 0 && !l.hcb_type_id)) {
      notifyError("Please select a block type for each trip load item.");
      return;
    }
    if (resolvedDspLines.some((l) => Number(l.quantity) > 0 && !l.machine_id)) {
      notifyError("Please select a Yard Stack machine for each trip load item.");
      return;
    }
    const validLines = resolvedDspLines
      .map((l) => ({
        hcb_type_id: isMultiOrder ? l.hcb_type_id : l.hcb_type_id || activeDspOrder.hcb_type_id,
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
      const orderItem = activeDspOrder.items?.find((it) => it.hcb_type_id === l.hcb_type_id);
      return {
        hcb_type_id: l.hcb_type_id,
        machine_id: l.machine_id,
        quantity: l.quantity,
        unit_price: orderItem?.unit_price ?? activeDspOrder.unit_price,
      };
    });

    const nextTripNumber = getNextTripNumber(activeDspOrder.dispatches);
    const nextInvoiceNo = getNextCustomerInvoiceNumber(
      sales.map((s) => s.invoice_no),
      activeDspOrder.customer_name,
      3,
      customers
    );

    const ok = dispatchOrderLoad(activeDspOrder.id, {
      date: dspDate,
      machine_id: primaryLine.machine_id,
      hcb_type_id: primaryLine.hcb_type_id,
      quantity: totalQty,
      items: resolvedItems,
      truck_plate: dspTruckPlate.trim(),
      driver_name: dspDriverName.trim(),
      dispatcher_name: dspDispatcherName.trim() || "Rozi",
      delivery_location: dspDeliveryLocation.trim(),
      fs_no: dspFsNo.trim() || undefined,
      loading_status: dspLoadingStatus,
      loaded_by: dspLoadingStatus === "Loaded by Labour" ? dspLoadedBy.trim() : "",
      notes: dspNotes.trim(),
    });

    if (ok) {
      if (shouldPrint) {
        const projectedOrder = projectOrderAfterDispatch(activeDspOrder, resolvedItems);
        const orderProgressByType = buildOrderProgressByType(
          projectedOrder,
          hcbTypes,
          resolvedItems.map((it) => it.hcb_type_id)
        );
        const primaryHcb = hcbTypes.find((h) => h.id === primaryLine.hcb_type_id);
        const tripTotalAmount = resolvedItems.reduce(
          (sum, it) => sum + it.quantity * (Number(it.unit_price) || 0),
          0
        );
        const remainingQty = projectedOrder
          ? Math.max(0, (Number(projectedOrder.quantity) || 0) - (Number(projectedOrder.dispatched_quantity) || 0))
          : undefined;

        onGeneratedInvoice({
          invoiceNo: nextInvoiceNo,
          fsNo: dspFsNo.trim() || undefined,
          orderNumber: activeDspOrder.order_number,
          tripNumber: nextTripNumber,
          date: dspDate,
          customerName: activeDspOrder.customer_name,
          customerPhone: activeDspOrder.customer_phone,
          customerTin:
            activeDspOrder.customer_tin ||
            customers.find(
              (c) =>
                c.id === activeDspOrder.customer_id ||
                c.name.trim().toLowerCase() === activeDspOrder.customer_name.trim().toLowerCase()
            )?.tin,
          deliveryLocation: dspDeliveryLocation.trim() || activeDspOrder.delivery_location,
          hcbTypeCode: primaryHcb?.code,
          hcbTypeName: primaryHcb?.name,
          hcbDescription: primaryHcb?.description,
          quantity: totalQty,
          unitPrice: resolvedItems[0]?.unit_price || activeDspOrder.unit_price || 34,
          totalPrice: tripTotalAmount,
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
          orderTotalQty: activeDspOrder.quantity,
          orderProgressByType,
          truckPlate: dspTruckPlate.trim() || undefined,
          driverName: dspDriverName.trim() || undefined,
          dispatcherName: dspDispatcherName.trim() || "Rozi",
          notes: dspNotes.trim() || undefined,
        });
      }
      notifySuccess(`Dispatched ${formatNumber(totalQty)} blocks for ${activeDspOrder.customer_name}.`);
      resetAndClose();
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-900/35 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
    >
      <div className="glass-popup w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col text-slate-900 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-900/10 shrink-0 bg-white/45">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Quick Yard Dispatch &amp; Gate Pass</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Dispatch hollow blocks and generate a printable delivery note
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white/70 cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {readyOrdersForDispatch.length === 0 ? (
          <div className="p-6 text-center space-y-3 glass-inset m-4">
            <div>
              <h4 className="text-sm font-bold text-slate-900">No Ready Orders to Dispatch</h4>
              <p className="text-xs text-slate-500 mt-1">
                All customer orders are either fully delivered, pending price quote, or cancelled.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  resetAndClose();
                  navigate("/orders");
                }}
                className="glass-btn-primary cursor-pointer"
              >
                Go to Orders
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 text-xs">
            {/* Order Selection */}
            <div>
              <label className="app-label">Customer Order to Dispatch *</label>
              <select
                required
                value={activeDspOrder?.id || ""}
                onChange={(e) => {
                  const nextOrder = readyOrdersForDispatch.find((o) => o.id === e.target.value) || null;
                  setDspOrderId(e.target.value);
                  initForOrder(nextOrder);
                }}
                className="app-input font-semibold"
              >
                <option value="">-- Select Customer Order --</option>
                {readyOrdersForDispatch.map((o) => {
                  const remaining = Math.max(0, (o.quantity || 0) - (o.dispatched_quantity || 0));
                  return (
                    <option key={o.id} value={o.id}>
                      {o.order_number} · {o.customer_name} ({remaining.toLocaleString()} left of{" "}
                      {(o.quantity || 0).toLocaleString()})
                    </option>
                  );
                })}
              </select>
            </div>

            {activeDspOrder && (
              <div className="p-3 glass-inset space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">{activeDspOrder.customer_name}</span>
                  <span className="font-mono font-semibold text-slate-700 text-[11px]">
                    {Math.min(
                      100,
                      Math.round(((activeDspOrder.dispatched_quantity || 0) / (activeDspOrder.quantity || 1)) * 100)
                    )}
                    % loaded
                  </span>
                </div>
                <div className="space-y-1 pt-1.5 border-t border-slate-200 text-[11px]">
                  {(activeDspOrder.items && activeDspOrder.items.length > 0
                    ? activeDspOrder.items
                    : [
                        {
                          hcb_type_id: activeDspOrder.hcb_type_id,
                          quantity: activeDspOrder.quantity,
                          dispatched_quantity: activeDspOrder.dispatched_quantity || 0,
                        },
                      ]
                  ).map((it) => {
                    const t = hcbTypes.find((h) => h.id === it.hcb_type_id);
                    const disp = Number(it.dispatched_quantity) || 0;
                    const rem = Math.max(0, (Number(it.quantity) || 0) - disp);
                    return (
                      <div key={it.hcb_type_id} className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">{t?.code || it.hcb_type_id}</span>
                        <span className="font-mono text-slate-700">
                          <strong>{disp.toLocaleString()}</strong> / {it.quantity.toLocaleString()} ({rem.toLocaleString()} left)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <EthiopianDateInput label="Dispatch Date" required compact value={dspDate} onChange={setDspDate} />
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-semibold text-slate-600">FS No # (Commercial Inv)</label>
                  {activeDspOrder?.with_vat && (
                    <button
                      type="button"
                      onClick={() => setDspFsNo(suggestedFsNo)}
                      className="text-[11px] font-semibold text-slate-700 underline hover:text-slate-950 cursor-pointer"
                    >
                      Use Next ({suggestedFsNo})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Optional e.g. FS-000001"
                  value={dspFsNo}
                  onChange={(e) => setDspFsNo(e.target.value)}
                  className="app-input font-mono font-semibold"
                />
              </div>
            </div>

            <div className="space-y-2.5 p-3 glass-inset">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-700">
                  Block Types in This Trip ({resolvedDspLines.length}) *
                </label>
                {activeDspOrder?.items &&
                  activeDspOrder.items.length > 1 &&
                  resolvedDspLines.length < activeDspOrder.items.length && (
                    <button
                      type="button"
                      onClick={handleAddDspLine}
                      className="glass-btn-primary py-1 px-2.5 text-[11px] cursor-pointer"
                    >
                      + Add Type
                    </button>
                  )}
              </div>

              {resolvedDspLines.map((line, idx) => {
                const orderItems = activeDspOrder?.items && activeDspOrder.items.length > 0 ? activeDspOrder.items : null;
                const isMultiOrder = Boolean(orderItems && orderItems.length > 1);
                const matchedItem = orderItems?.find((it) => it.hcb_type_id === line.hcb_type_id);
                const maxForType = matchedItem
                  ? Math.max(0, matchedItem.quantity - (matchedItem.dispatched_quantity || 0))
                  : Math.max(0, (activeDspOrder?.quantity || 0) - (activeDspOrder?.dispatched_quantity || 0));
                const availStock = line.hcb_type_id ? getHcbStock(line.machine_id, line.hcb_type_id) : 0;
                const tObj = hcbTypes.find((h) => h.id === line.hcb_type_id);

                return (
                  <div key={idx} className="p-2.5 rounded-lg bg-white/75 border border-white/90 shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-500">Load Item #{idx + 1}</span>
                      {resolvedDspLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveDspLine(idx)}
                          className="text-[11px] text-rose-600 font-semibold hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="app-label">Block Type</label>
                        {isMultiOrder && orderItems ? (
                          <select
                            required
                            value={line.hcb_type_id}
                            onChange={(e) => handleUpdateDspLine(idx, { hcb_type_id: e.target.value })}
                            className="app-input font-semibold"
                          >
                            <option value="">-- Select HCB --</option>
                            {orderItems.map((it) => {
                              const t = hcbTypes.find((h) => h.id === it.hcb_type_id);
                              const rem = Math.max(0, it.quantity - (it.dispatched_quantity || 0));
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
                          <div className="app-input font-semibold bg-slate-50 flex items-center">
                            {tObj?.code || line.hcb_type_id}
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="app-label">Yard Stack *</label>
                        <select
                          required
                          value={line.machine_id}
                          onChange={(e) => handleUpdateDspLine(idx, { machine_id: e.target.value })}
                          className="app-input"
                        >
                          <option value="">-- Machine --</option>
                          {machines.map((m) => {
                            const stock = activeDspOrder && line.hcb_type_id ? getHcbStock(m.id, line.hcb_type_id) : 0;
                            return (
                              <option key={m.id} value={m.id}>
                                {line.hcb_type_id ? `${m.code} (${stock.toLocaleString()})` : m.code}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-semibold text-slate-600">Qty *</label>
                          <button
                            type="button"
                            onClick={() => handleUpdateDspLine(idx, { quantity: maxForType })}
                            className="text-[11px] text-slate-900 underline font-semibold cursor-pointer"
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
                            handleUpdateDspLine(idx, {
                              quantity: e.target.value === "" ? "" : Number(e.target.value),
                            })
                          }
                          className="app-input font-mono font-semibold"
                        />
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 flex justify-between">
                      <span>
                        Yard Stock: <strong className="text-slate-800">{availStock.toLocaleString()} pcs</strong>
                      </span>
                      <span>
                        Balance Left: <strong className="text-slate-800">{maxForType.toLocaleString()} pcs</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="dashboard_dispatcher_name" className="app-label">
                  Dispatcher Name
                </label>
                <input
                  type="text"
                  id="dashboard_dispatcher_name"
                  placeholder="e.g. Rozi"
                  value={dspDispatcherName}
                  onChange={(e) => setDspDispatcherName(e.target.value)}
                  className="app-input"
                />
              </div>
              <div>
                <label className="app-label">Truck License Plate</label>
                <input
                  type="text"
                  placeholder="e.g. 3-AA-84920"
                  value={dspTruckPlate}
                  onChange={(e) => setDspTruckPlate(e.target.value)}
                  className="app-input font-mono"
                />
              </div>
              <div>
                <label className="app-label">Driver Name</label>
                <input
                  type="text"
                  placeholder="e.g. Abebe Tadesse"
                  value={dspDriverName}
                  onChange={(e) => setDspDriverName(e.target.value)}
                  className="app-input"
                />
              </div>
            </div>

            <div className="p-3 glass-inset space-y-2">
              <label className="flex items-center gap-2.5 cursor-pointer select-none min-h-[36px]">
                <input
                  type="checkbox"
                  checked={dspLoadingStatus === "Loaded by Labour"}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDspLoadingStatus(checked ? "Loaded by Labour" : "Not Loaded by Labour");
                    if (checked && !dspLoadedBy) {
                      setDspLoadedBy(getLastLoadedBy({ sales, orders }));
                    }
                  }}
                  className="h-4 w-4 rounded cursor-pointer accent-slate-900"
                />
                <span className="text-xs font-semibold text-slate-900">
                  Loaded by Plant Yard Labour
                  <span className="block text-[11px] text-slate-500 font-normal">
                    Track labour loading in factory records
                  </span>
                </span>
              </label>
              {dspLoadingStatus === "Loaded by Labour" && (
                <div className="pt-2 border-t border-slate-200">
                  <LoadedByField
                    label="Loaded By (Crew)"
                    labelClassName="app-label"
                    placeholder="e.g. Abebe, Bekele & Team"
                    value={dspLoadedBy}
                    onChange={setDspLoadedBy}
                    inputClassName="app-input"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="app-label">Delivery Site (Optional)</label>
                <input
                  type="text"
                  placeholder={activeDspOrder?.delivery_location || "e.g. Bole Site"}
                  value={dspDeliveryLocation}
                  onChange={(e) => setDspDeliveryLocation(e.target.value)}
                  className="app-input"
                />
              </div>
              <div>
                <label className="app-label">Dispatch Notes</label>
                <input
                  type="text"
                  placeholder={`Haul to ${dspDeliveryLocation || activeDspOrder?.delivery_location || "client site"}`}
                  value={dspNotes}
                  onChange={(e) => setDspNotes(e.target.value)}
                  className="app-input"
                />
              </div>
            </div>

            <div className="pt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-900/10">
              <button
                type="button"
                onClick={resetAndClose}
                className="app-btn app-btn-outline cursor-pointer min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSubmit(undefined, false)}
                className="app-btn app-btn-outline cursor-pointer min-h-[42px]"
              >
                Dispatch Only
              </button>
              <button
                type="submit"
                className="glass-btn-primary cursor-pointer min-h-[42px]"
              >
                Save &amp; Print Note
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
