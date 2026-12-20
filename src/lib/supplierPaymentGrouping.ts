import type {
  MaterialPurchase,
  PaymentMethod,
  PumicePurchase,
  SupplierPayment,
} from "../types";

export interface SupplierPaymentGroup {
  groupId: string;
  batchId?: string;
  representativeId: string;
  paymentIds: string[];
  payments: SupplierPayment[];
  purchaseIds: string[];
  materials: string[];
  supplierName: string;
  date: string;
  createdAt: string;
  method: PaymentMethod;
  reference: string;
  notes: string;
  totalAmount: number;
  isBulk: boolean;
  isPumice: boolean;
  hasLinkedMaterialPurchase: boolean;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeDateKey(d?: string): string {
  const clean = String(d || "").trim();
  if (!clean) return "";
  return clean.split("T")[0];
}

function normalizeKey(s?: string): string {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function hasBatchSuffix(id?: string): boolean {
  return /-\d+$/.test(String(id || "").trim());
}

function buildGroupFromSliceList(
  groupId: string,
  items: SupplierPayment[],
  materialById: Map<string, MaterialPurchase>,
  pumiceById: Map<string, PumicePurchase>,
  batchId?: string
): SupplierPaymentGroup {
  const first = items[0];
  const purchaseIds: string[] = [];
  const purchaseIdSet = new Set<string>();
  const materials: string[] = [];
  const materialSet = new Set<string>();

  let resolvedSupplierName = "";
  let resolvedReference = "";
  let resolvedNotes = "";
  let latestCreatedAt = first.created_at || "";
  let totalAmount = 0;
  let isPumice = false;
  let hasLinkedMaterialPurchase = false;

  for (const sp of items) {
    totalAmount += Number(sp.amount) || 0;
    if (!resolvedSupplierName && sp.supplier_name?.trim()) {
      resolvedSupplierName = sp.supplier_name.trim();
    }
    if (sp.purchase_id && !purchaseIdSet.has(sp.purchase_id)) {
      purchaseIdSet.add(sp.purchase_id);
      purchaseIds.push(sp.purchase_id);
    }
    const linkedMp = sp.purchase_id ? materialById.get(sp.purchase_id) : undefined;
    const linkedPp = sp.purchase_id ? pumiceById.get(sp.purchase_id) : undefined;
    if (linkedMp) {
      hasLinkedMaterialPurchase = true;
    }
    if (
      sp.material_name === "Pumice" ||
      Boolean(linkedPp) ||
      Boolean((sp.notes || "").startsWith("Pumice"))
    ) {
      isPumice = true;
    }
    const mat = (sp.material_name || linkedMp?.material_name || (linkedPp ? "Pumice" : "")).trim();
    if (mat && !materialSet.has(mat)) {
      materialSet.add(mat);
      materials.push(mat);
    }
    const ref = (sp.reference_no || "").trim();
    if (!resolvedReference && ref) resolvedReference = ref;
    const note = (sp.notes || "").trim();
    if (!resolvedNotes && note) resolvedNotes = note;
    if (sp.created_at && sp.created_at > latestCreatedAt) {
      latestCreatedAt = sp.created_at;
    }
  }

  return {
    groupId,
    batchId,
    representativeId: first.id,
    paymentIds: items.map((sp) => sp.id),
    payments: items,
    purchaseIds,
    materials,
    supplierName: resolvedSupplierName || "Supplier",
    date: normalizeDateKey(first.date) || first.date || "",
    createdAt: latestCreatedAt || `${normalizeDateKey(first.date)}T00:00:00.000Z`,
    method: first.method || "Cash",
    reference: resolvedReference,
    notes: resolvedNotes,
    totalAmount: round2(totalAmount),
    isBulk: items.length > 1,
    isPumice,
    hasLinkedMaterialPurchase,
  };
}

/**
 * Consolidates bulk supplier/vendor payments (e.g. shared batch_id or multi-delivery
 * batch payments created in the same submission) into a single display row for Vendor Ledger,
 * Supplier Ledger, Rec & Pay, Bank Statement, and Cash Book while leaving individual payments separate.
 */
export function groupSupplierPayments(
  supplierPayments: SupplierPayment[],
  materialPurchases: MaterialPurchase[] = [],
  pumicePurchases: PumicePurchase[] = []
): SupplierPaymentGroup[] {
  const materialById = new Map<string, MaterialPurchase>();
  for (const mp of materialPurchases) {
    if (mp?.id) materialById.set(mp.id, mp);
  }
  const pumiceById = new Map<string, PumicePurchase>();
  for (const pp of pumicePurchases) {
    if (pp?.id) pumiceById.set(pp.id, pp);
  }

  const positivePayments = (Array.isArray(supplierPayments) ? supplierPayments : []).filter(
    (sp) => sp && (Number(sp.amount) || 0) > 0
  );

  const batchBuckets = new Map<string, SupplierPayment[]>();
  const legacyBatchCandidates: Array<{
    sp: SupplierPayment;
    supplierKey: string;
    dateKey: string;
    methodKey: string;
    refKey: string;
    materialKey: string;
    createdMs: number;
    hasIndexSuffix: boolean;
  }> = [];
  const singles: SupplierPayment[] = [];

  for (const sp of positivePayments) {
    const batchId = (sp.batch_id || "").trim();
    if (batchId) {
      const bucket = batchBuckets.get(batchId) || [];
      bucket.push(sp);
      batchBuckets.set(batchId, bucket);
      continue;
    }

    const parsedMs = sp.created_at ? Date.parse(sp.created_at) : NaN;
    if (Number.isFinite(parsedMs)) {
      legacyBatchCandidates.push({
        sp,
        supplierKey: normalizeKey(sp.supplier_name) || "unknown",
        dateKey: normalizeDateKey(sp.date),
        methodKey: normalizeKey(sp.method),
        refKey: normalizeKey(sp.reference_no),
        materialKey: normalizeKey(sp.material_name),
        createdMs: parsedMs,
        hasIndexSuffix: hasBatchSuffix(sp.id),
      });
      continue;
    }

    singles.push(sp);
  }

  const groups: SupplierPaymentGroup[] = [];

  // 1. Explicit batch_id groups
  for (const [batchId, items] of batchBuckets.entries()) {
    const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
    groups.push(
      buildGroupFromSliceList(`batch-${batchId}`, sorted, materialById, pumiceById, batchId)
    );
  }

  // 2. Legacy multi-delivery batch payments created in one exact submission (identical created_at or batched -idx ids)
  if (legacyBatchCandidates.length > 0) {
    legacyBatchCandidates.sort((a, b) => {
      if (a.supplierKey !== b.supplierKey) return a.supplierKey.localeCompare(b.supplierKey);
      if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
      if (a.methodKey !== b.methodKey) return a.methodKey.localeCompare(b.methodKey);
      if (a.refKey !== b.refKey) return a.refKey.localeCompare(b.refKey);
      if (a.materialKey !== b.materialKey) return a.materialKey.localeCompare(b.materialKey);
      if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
      return a.sp.id.localeCompare(b.sp.id);
    });

    let currentCluster: typeof legacyBatchCandidates = [];
    const flushCluster = () => {
      if (currentCluster.length === 0) return;
      const items = currentCluster.map((c) => c.sp).sort((a, b) => a.id.localeCompare(b.id));
      const gid = items.length > 1 ? `legacy-${items[0].id}` : items[0].id;
      groups.push(buildGroupFromSliceList(gid, items, materialById, pumiceById));
      currentCluster = [];
    };

    for (const cand of legacyBatchCandidates) {
      if (currentCluster.length === 0) {
        currentCluster.push(cand);
        continue;
      }
      const prev = currentCluster[currentCluster.length - 1];
      const sameSignature =
        cand.supplierKey === prev.supplierKey &&
        cand.dateKey === prev.dateKey &&
        cand.methodKey === prev.methodKey &&
        cand.refKey === prev.refKey &&
        cand.materialKey === prev.materialKey;
      const diffMs = Math.abs(cand.createdMs - prev.createdMs);
      const sameSubmission =
        diffMs === 0 || (diffMs <= 2000 && cand.hasIndexSuffix && prev.hasIndexSuffix);

      if (sameSignature && sameSubmission) {
        currentCluster.push(cand);
      } else {
        flushCluster();
        currentCluster.push(cand);
      }
    }
    flushCluster();
  }

  // 3. Fallback single payments without timestamps
  for (const sp of singles) {
    groups.push(buildGroupFromSliceList(sp.id, [sp], materialById, pumiceById));
  }

  return groups;
}
