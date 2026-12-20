import type { CustomerPayment, PaymentMethod, SaleRecord } from "../types";

export interface CustomerPaymentGroup {
  groupId: string;
  batchId?: string;
  representativeId: string;
  paymentIds: string[];
  payments: CustomerPayment[];
  saleIds: string[];
  invoiceNos: string[];
  fsNos: string[];
  customerName: string;
  date: string;
  createdAt: string;
  method: PaymentMethod;
  reference: string;
  note: string;
  totalAmount: number;
  isBulk: boolean;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeDateKey(d?: string): string {
  const clean = String(d || "").trim();
  if (!clean) return "";
  return clean.split("T")[0];
}

function buildGroupFromSliceList(
  groupId: string,
  items: CustomerPayment[],
  saleById: Map<string, SaleRecord>,
  batchId?: string
): CustomerPaymentGroup {
  const first = items[0];
  const saleIds: string[] = [];
  const saleIdSet = new Set<string>();
  const invoiceNos: string[] = [];
  const invSet = new Set<string>();
  const fsNos: string[] = [];
  const fsSet = new Set<string>();

  let resolvedCustomerName = "";
  let resolvedReference = "";
  let resolvedNote = "";
  let latestCreatedAt = first.created_at || "";
  let totalAmount = 0;

  for (const p of items) {
    totalAmount += Number(p.amount) || 0;
    if (p.sale_id && !saleIdSet.has(p.sale_id)) {
      saleIdSet.add(p.sale_id);
      saleIds.push(p.sale_id);
    }
    const sale = saleById.get(p.sale_id);
    if (sale) {
      if (!resolvedCustomerName && sale.customer_name?.trim()) {
        resolvedCustomerName = sale.customer_name.trim();
      }
      if (sale.invoice_no?.trim() && !invSet.has(sale.invoice_no.trim())) {
        invSet.add(sale.invoice_no.trim());
        invoiceNos.push(sale.invoice_no.trim());
      }
      if (sale.fs_no?.trim() && !fsSet.has(sale.fs_no.trim())) {
        fsSet.add(sale.fs_no.trim());
        fsNos.push(sale.fs_no.trim());
      }
    }
    const ref = (p.reference_number || p.reference_no || "").trim();
    if (!resolvedReference && ref) resolvedReference = ref;
    const note = (p.note || "").trim();
    if (!resolvedNote && note) resolvedNote = note;
    if (p.created_at && p.created_at > latestCreatedAt) {
      latestCreatedAt = p.created_at;
    }
  }

  return {
    groupId,
    batchId,
    representativeId: first.id,
    paymentIds: items.map((p) => p.id),
    payments: items,
    saleIds,
    invoiceNos,
    fsNos,
    customerName: resolvedCustomerName || "Customer",
    date: normalizeDateKey(first.date) || first.date || "",
    createdAt: latestCreatedAt || `${normalizeDateKey(first.date)}T00:00:00.000Z`,
    method: first.method || "Cash",
    reference: resolvedReference,
    note: resolvedNote,
    totalAmount: round2(totalAmount),
    isBulk: items.length > 1,
  };
}

/**
 * Consolidates bulk customer payment allocations (which are split per sale in storage
 * so every invoice balance stays exact) into a single display/ledger row for Rec & Pay,
 * Bank Statement, Cash Book, and Customer Account Statements.
 */
export function groupCustomerPayments(
  payments: CustomerPayment[],
  sales: SaleRecord[]
): CustomerPaymentGroup[] {
  const saleById = new Map<string, SaleRecord>();
  for (const s of sales) {
    if (s?.id) saleById.set(s.id, s);
  }

  const positivePayments = (Array.isArray(payments) ? payments : []).filter(
    (p) => p && (Number(p.amount) || 0) > 0
  );

  const batchBuckets = new Map<string, CustomerPayment[]>();
  const legacyCustCandidates: Array<{
    payment: CustomerPayment;
    customerKey: string;
    dateKey: string;
    methodKey: string;
    refKey: string;
    noteKey: string;
    createdMs: number;
  }> = [];
  const singles: CustomerPayment[] = [];

  for (const p of positivePayments) {
    const batchId = (p.batch_id || "").trim();
    if (batchId) {
      const bucket = batchBuckets.get(batchId) || [];
      bucket.push(p);
      batchBuckets.set(batchId, bucket);
      continue;
    }

    if (p.id && p.id.startsWith("pay-cust-")) {
      const sale = saleById.get(p.sale_id);
      const custKey =
        (sale?.customer_id || "").trim() ||
        (sale?.customer_name || "").trim().toLowerCase().replace(/\s+/g, " ") ||
        "unknown";
      const dateKey = normalizeDateKey(p.date);
      const methodKey = String(p.method || "").trim().toLowerCase();
      const refKey = String(p.reference_number || p.reference_no || "").trim().toLowerCase();
      const noteKey = String(p.note || "").trim().toLowerCase();
      const parsedMs = p.created_at ? Date.parse(p.created_at) : NaN;
      legacyCustCandidates.push({
        payment: p,
        customerKey: custKey,
        dateKey,
        methodKey,
        refKey,
        noteKey,
        createdMs: Number.isFinite(parsedMs) ? parsedMs : NaN,
      });
      continue;
    }

    singles.push(p);
  }

  const groups: CustomerPaymentGroup[] = [];

  // 1. Explicit batch_id groups
  for (const [batchId, items] of batchBuckets.entries()) {
    const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
    groups.push(buildGroupFromSliceList(`batch-${batchId}`, sorted, saleById, batchId));
  }

  // 2. Legacy pay-cust-* slices created in the exact same account-payment submit loop
  if (legacyCustCandidates.length > 0) {
    legacyCustCandidates.sort((a, b) => {
      if (a.customerKey !== b.customerKey) return a.customerKey.localeCompare(b.customerKey);
      if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
      if (a.methodKey !== b.methodKey) return a.methodKey.localeCompare(b.methodKey);
      if (a.refKey !== b.refKey) return a.refKey.localeCompare(b.refKey);
      if (a.noteKey !== b.noteKey) return a.noteKey.localeCompare(b.noteKey);
      if (!Number.isNaN(a.createdMs) && !Number.isNaN(b.createdMs) && a.createdMs !== b.createdMs) {
        return a.createdMs - b.createdMs;
      }
      return a.payment.id.localeCompare(b.payment.id);
    });

    let currentCluster: typeof legacyCustCandidates = [];
    const flushCluster = () => {
      if (currentCluster.length === 0) return;
      const items = currentCluster.map((c) => c.payment).sort((a, b) => a.id.localeCompare(b.id));
      const gid = items.length > 1 ? `legacy-${items[0].id}` : items[0].id;
      groups.push(buildGroupFromSliceList(gid, items, saleById));
      currentCluster = [];
    };

    for (const cand of legacyCustCandidates) {
      if (currentCluster.length === 0) {
        currentCluster.push(cand);
        continue;
      }
      const prev = currentCluster[currentCluster.length - 1];
      const sameSignature =
        cand.customerKey === prev.customerKey &&
        cand.dateKey === prev.dateKey &&
        cand.methodKey === prev.methodKey &&
        cand.refKey === prev.refKey &&
        cand.noteKey === prev.noteKey;
      const sameSubmissionWindow =
        (Number.isNaN(cand.createdMs) && Number.isNaN(prev.createdMs)) ||
        (!Number.isNaN(cand.createdMs) &&
          !Number.isNaN(prev.createdMs) &&
          Math.abs(cand.createdMs - prev.createdMs) <= 2000);

      if (sameSignature && sameSubmissionWindow) {
        currentCluster.push(cand);
      } else {
        flushCluster();
        currentCluster.push(cand);
      }
    }
    flushCluster();
  }

  // 3. Individual single-sale payments
  for (const p of singles) {
    groups.push(buildGroupFromSliceList(p.id, [p], saleById));
  }

  return groups;
}
