import type { CustomerOrder, HcbType, OrderDispatch } from "../types";
import type { DeliveryInvoiceTypeProgress } from "../components/operations/DeliveryInvoiceModal";

export function normalizeDispatchLineItems(
  dispatch: Pick<OrderDispatch, "hcb_type_id" | "quantity" | "machine_id" | "unit_price" | "items">,
  order?: Pick<CustomerOrder, "hcb_type_id" | "unit_price" | "items">
): Array<{ hcb_type_id: string; quantity: number; machine_id: string; unit_price: number }> {
  if (dispatch.items && dispatch.items.length > 0) {
    return dispatch.items
      .filter((it) => it && it.hcb_type_id && (Number(it.quantity) || 0) > 0)
      .map((it) => {
        const orderItem = order?.items?.find((oi) => oi.hcb_type_id === it.hcb_type_id);
        return {
          hcb_type_id: it.hcb_type_id,
          quantity: Number(it.quantity) || 0,
          machine_id: it.machine_id || dispatch.machine_id,
          unit_price: Number(it.unit_price ?? orderItem?.unit_price ?? dispatch.unit_price ?? order?.unit_price) || 34,
        };
      });
  }

  const hcbId = dispatch.hcb_type_id || order?.hcb_type_id || "";
  const orderItem = order?.items?.find((oi) => oi.hcb_type_id === hcbId);
  return [
    {
      hcb_type_id: hcbId,
      quantity: Number(dispatch.quantity) || 0,
      machine_id: dispatch.machine_id,
      unit_price: Number(dispatch.unit_price ?? orderItem?.unit_price ?? order?.unit_price) || 34,
    },
  ];
}

export function buildOrderProgressByType(
  order: CustomerOrder | undefined,
  hcbTypes: HcbType[],
  hcbTypeIdsInTrip?: string[]
): DeliveryInvoiceTypeProgress[] | undefined {
  if (!order) return undefined;

  const uniqueTypeIds = hcbTypeIdsInTrip && hcbTypeIdsInTrip.length > 0
    ? Array.from(new Set(hcbTypeIdsInTrip.filter(Boolean)))
    : order.items && order.items.length > 0
    ? order.items.map((it) => it.hcb_type_id)
    : [order.hcb_type_id];

  if (uniqueTypeIds.length === 0) return undefined;

  return uniqueTypeIds.map((hcbId) => {
    const t = hcbTypes.find((x) => x.id === hcbId);
    const hcbCode = t?.code || hcbId || "HCB";
    const orderItem = order.items?.find((it) => it.hcb_type_id === hcbId);

    if (orderItem) {
      const orderTotalQty = Number(orderItem.quantity) || 0;
      const dispatchedQty = Number(orderItem.dispatched_quantity) || 0;
      const remainingQty = Math.max(0, orderTotalQty - dispatchedQty);
      return {
        hcbTypeCode: hcbCode,
        dispatchedQty,
        orderTotalQty,
        remainingQty,
      };
    }

    const orderTotalQty = Number(order.quantity) || 0;
    const dispatchedQty = Number(order.dispatched_quantity) || 0;
    const remainingQty = Math.max(0, orderTotalQty - dispatchedQty);
    return {
      hcbTypeCode: hcbCode,
      dispatchedQty,
      orderTotalQty,
      remainingQty,
    };
  });
}

export function projectOrderAfterDispatch(
  order: CustomerOrder | undefined,
  newLines: Array<{ hcb_type_id: string; quantity: number }>,
  excludeDispatchId?: string
): CustomerOrder | undefined {
  if (!order) return undefined;

  const oldDispatch = excludeDispatchId
    ? (order.dispatches || []).find((d) => d.id === excludeDispatchId)
    : undefined;
  const oldLines = oldDispatch ? normalizeDispatchLineItems(oldDispatch, order) : [];

  const oldQtyByType = new Map<string, number>();
  oldLines.forEach((li) => {
    oldQtyByType.set(li.hcb_type_id, (oldQtyByType.get(li.hcb_type_id) || 0) + (Number(li.quantity) || 0));
  });
  const oldTotalQty = oldLines.reduce((sum, li) => sum + (Number(li.quantity) || 0), 0);

  const newQtyByType = new Map<string, number>();
  newLines.forEach((li) => {
    newQtyByType.set(li.hcb_type_id, (newQtyByType.get(li.hcb_type_id) || 0) + (Number(li.quantity) || 0));
  });
  const newTotalQty = newLines.reduce((sum, li) => sum + (Number(li.quantity) || 0), 0);

  const updatedItems = order.items?.map((it) => {
    const baseDisp = Number(it.dispatched_quantity) || 0;
    const oldT = oldQtyByType.get(it.hcb_type_id) || 0;
    const newT = newQtyByType.get(it.hcb_type_id) || 0;
    return {
      ...it,
      dispatched_quantity: Math.max(0, baseDisp - oldT + newT),
    };
  });

  const baseOrderDisp = Number(order.dispatched_quantity) || 0;
  return {
    ...order,
    items: updatedItems,
    dispatched_quantity: Math.max(0, baseOrderDisp - oldTotalQty + newTotalQty),
  };
}
