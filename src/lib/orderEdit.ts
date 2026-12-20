import type { CustomerOrder, CustomerOrderItem, OrderStatus } from "../types";
import { calculateSaleTaxBreakdown } from "./format";

export interface EditableOrderItemInput {
  hcb_type_id: string;
  quantity: number;
  unit_price: number;
}

export interface ComputedOrderEditResult {
  ok: boolean;
  error?: string;
  items?: CustomerOrderItem[];
  quantity?: number;
  dispatched_quantity?: number;
  hcb_type_id?: string;
  unit_price?: number;
  with_vat?: boolean;
  with_wht?: boolean;
  wht_amount?: number;
  total_price?: number;
  status?: OrderStatus;
}

export function computeUpdatedOrderTotals(
  existingOrder: CustomerOrder,
  updates: Partial<CustomerOrder> & { items?: EditableOrderItemInput[] }
): ComputedOrderEditResult {
  const prevDispatches = existingOrder.dispatches || [];
  const prevUnitPrice = existingOrder.unit_price || 34;

  // Calculate locked net value & locked WHT of already-dispatched trips
  const lockedStats = prevDispatches.reduce(
    (acc, d) => {
      let tripGross = 0;
      if (d.items && d.items.length > 0) {
        tripGross = d.items.reduce((s, li) => {
          const match = existingOrder.items?.find((it) => it.hcb_type_id === li.hcb_type_id);
          const up = Number(li.unit_price ?? match?.unit_price ?? d.unit_price ?? prevUnitPrice) || 0;
          return s + (Number(li.quantity) || 0) * up;
        }, 0);
      } else {
        const matchItem = existingOrder.items?.find(
          (it) => it.hcb_type_id === (d.hcb_type_id || existingOrder.hcb_type_id)
        );
        const up = Number(d.unit_price ?? matchItem?.unit_price ?? prevUnitPrice) || 0;
        tripGross = (Number(d.quantity) || 0) * up;
      }
      const dVat = d.with_vat ?? existingOrder.with_vat;
      const dWht = d.with_wht ?? existingOrder.with_wht;
      const tb = calculateSaleTaxBreakdown(tripGross, dVat, dWht);
      return {
        net: acc.net + tb.netTotal,
        wht: acc.wht + tb.whtAmount,
      };
    },
    { net: 0, wht: 0 }
  );

  const nextWithVat = updates.with_vat !== undefined ? Boolean(updates.with_vat) : Boolean(existingOrder.with_vat);
  const requestedWht =
    nextWithVat &&
    (updates.with_wht !== undefined ? Boolean(updates.with_wht) : Boolean(existingOrder.with_wht));

  if (updates.items && updates.items.length > 0) {
    // Merge/preserve dispatched quantities per block type
    const existingDispatchedByType = new Map<string, number>();
    if (existingOrder.items && existingOrder.items.length > 0) {
      for (const it of existingOrder.items) {
        existingDispatchedByType.set(
          it.hcb_type_id,
          (existingDispatchedByType.get(it.hcb_type_id) || 0) + (Number(it.dispatched_quantity) || 0)
        );
      }
    } else if (existingOrder.hcb_type_id && (existingOrder.dispatched_quantity || 0) > 0) {
      existingDispatchedByType.set(existingOrder.hcb_type_id, Number(existingOrder.dispatched_quantity) || 0);
    }

    const updatedItems: CustomerOrderItem[] = [];
    for (const raw of updates.items) {
      const q = Number(raw.quantity) || 0;
      const up = Number(raw.unit_price) || 0;
      if (!raw.hcb_type_id || q <= 0) {
        return { ok: false, error: "Every block type must have a quantity greater than 0." };
      }
      if (up <= 0) {
        return { ok: false, error: "Every block type must have a unit price greater than 0." };
      }
      const alreadyDisp = existingDispatchedByType.get(raw.hcb_type_id) || 0;
      if (q < alreadyDisp) {
        return {
          ok: false,
          error: `Quantity for ${raw.hcb_type_id} cannot be less than the ${alreadyDisp.toLocaleString()} already dispatched blocks.`,
        };
      }
      existingDispatchedByType.delete(raw.hcb_type_id);
      updatedItems.push({
        hcb_type_id: raw.hcb_type_id,
        quantity: q,
        dispatched_quantity: alreadyDisp,
        unit_price: up,
      });
    }

    // Ensure no already-dispatched item type was removed
    for (const [removedType, dispQty] of existingDispatchedByType.entries()) {
      if (dispQty > 0) {
        return {
          ok: false,
          error: `Cannot remove ${removedType} because ${dispQty.toLocaleString()} blocks were already dispatched.`,
        };
      }
    }

    const totalQty = updatedItems.reduce((sum, it) => sum + it.quantity, 0);
    const totalDispatched = updatedItems.reduce((sum, it) => sum + (it.dispatched_quantity || 0), 0);
    const remainingGross = updatedItems.reduce(
      (sum, it) => sum + Math.max(0, it.quantity - (it.dispatched_quantity || 0)) * it.unit_price,
      0
    );
    const remainingTax = calculateSaleTaxBreakdown(remainingGross, nextWithVat, requestedWht);
    const totalPrice =
      totalDispatched > 0
        ? Math.round((lockedStats.net + remainingTax.netTotal) * 100) / 100
        : remainingTax.netTotal;
    const totalWht =
      totalDispatched > 0
        ? Math.round((lockedStats.wht + remainingTax.whtAmount) * 100) / 100
        : remainingTax.whtAmount;

    let nextStatus: OrderStatus = updates.status || existingOrder.status;
    if (nextStatus !== "cancelled") {
      if (totalDispatched >= totalQty && totalQty > 0) {
        nextStatus = "delivered";
      } else if (totalDispatched > 0) {
        nextStatus = "partially_dispatched";
      } else if (nextStatus === "delivered" || nextStatus === "partially_dispatched") {
        nextStatus = "confirmed";
      }
    }

    return {
      ok: true,
      items: updatedItems,
      quantity: totalQty,
      dispatched_quantity: totalDispatched,
      hcb_type_id: updatedItems[0].hcb_type_id,
      unit_price: updatedItems[0].unit_price,
      with_vat: nextWithVat,
      with_wht: Boolean(nextWithVat && requestedWht && remainingTax.whtAmount > 0),
      wht_amount: totalWht,
      total_price: totalPrice,
      status: nextStatus,
    };
  }

  return {
    ok: true,
    items: existingOrder.items,
    quantity: updates.quantity ?? existingOrder.quantity,
    dispatched_quantity: existingOrder.dispatched_quantity,
    hcb_type_id: updates.hcb_type_id ?? existingOrder.hcb_type_id,
    unit_price: updates.unit_price ?? existingOrder.unit_price,
    with_vat: nextWithVat,
    with_wht: updates.with_wht !== undefined ? requestedWht : existingOrder.with_wht,
    wht_amount: updates.wht_amount ?? existingOrder.wht_amount,
    total_price: updates.total_price ?? existingOrder.total_price,
    status: updates.status ?? existingOrder.status,
  };
}
