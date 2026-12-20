import type { HcbType, SaleRecord } from "../types";

export interface BlockTypeSoldSummary {
  hcbTypeId: string;
  code: string;
  name: string;
  quantity: number;
}

export interface LedgerBlocksSoldSummary {
  byType: BlockTypeSoldSummary[];
  totalBlocks: number;
}

/**
 * Aggregates blocks sold by HCB block type (by piece count) across sales records.
 * Deduplicates sales by id and supports both single-item and multi-item invoices.
 */
export function summarizeBlockTypesSold(
  sales: SaleRecord[],
  hcbTypes: HcbType[]
): LedgerBlocksSoldSummary {
  const seenIds = new Set<string>();
  const qtyByType = new Map<string, number>();

  for (const s of sales) {
    if (!s || seenIds.has(s.id)) continue;
    seenIds.add(s.id);

    const rows =
      s.items && s.items.length > 0
        ? s.items
        : [
            {
              hcb_type_id: s.hcb_type_id,
              quantity: s.quantity,
            },
          ];

    for (const row of rows) {
      const qty = Number(row.quantity) || 0;
      if (qty <= 0 || !row.hcb_type_id) continue;
      qtyByType.set(row.hcb_type_id, (qtyByType.get(row.hcb_type_id) || 0) + qty);
    }
  }

  const byType: BlockTypeSoldSummary[] = [];
  const includedIds = new Set<string>();

  for (const hcb of hcbTypes) {
    const qty = qtyByType.get(hcb.id) || 0;
    if (qty > 0) {
      byType.push({
        hcbTypeId: hcb.id,
        code: hcb.code,
        name: hcb.name,
        quantity: qty,
      });
      includedIds.add(hcb.id);
    }
  }

  for (const [typeId, qty] of qtyByType.entries()) {
    if (!includedIds.has(typeId) && qty > 0) {
      byType.push({
        hcbTypeId: typeId,
        code: typeId,
        name: typeId,
        quantity: qty,
      });
    }
  }

  const totalBlocks = byType.reduce((sum, item) => sum + item.quantity, 0);
  return { byType, totalBlocks };
}
