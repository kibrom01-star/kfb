import type {
  CustomerOrder,
  ManualVatSaleRecord,
  PayrollTaxRecord,
  SaleRecord,
  TaxSettlementRecord,
  VatPurchaseRecord,
} from "../types";
import {
  WHT_BEFORE_VAT_THRESHOLD,
  getSaleVatAmount,
  getSaleWhtAmount,
  inRange,
  toGdnDocumentNumber,
  todayISO,
} from "./format";
import {
  ETHIOPIAN_MONTHS,
  ethiopianToISODate,
  getDaysInEthiopianMonth,
  toEthiopianDate,
} from "./ethiopianCalendar";

export const DEFAULT_VAT_FS_NO = "FS 000000";

export function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function normalizeVatFsCodeInput(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (/^\d+$/.test(trimmed)) {
    const num = parseInt(trimmed, 10);
    if (num === 0) return DEFAULT_VAT_FS_NO;
    return `FS ${String(num).padStart(Math.max(6, trimmed.length), "0")}`;
  }
  return trimmed.replace(/^fs(?=\d)/i, "FS ");
}

export function formatNextFsCode(baseValue: string, offset: number): string {
  const normalized = normalizeVatFsCodeInput(baseValue);
  if (!normalized) return "";
  const match = normalized.match(/^(.*?)(\d+)$/);
  if (!match) return normalized;
  const [, prefix, digits] = match;
  const width = Math.max(6, digits.length);
  const nextNum = Math.max(0, parseInt(digits, 10) + offset);
  return `${prefix}${String(nextNum).padStart(width, "0")}`;
}

export function getVatPurchaseDisplayFsNo(vp: { fs_no?: string; invoice_no?: string }): string {
  const explicit = vp.fs_no?.trim();
  if (explicit) return explicit;
  const inv = vp.invoice_no?.trim();
  if (inv && /^fs[\s\-_]?\d+/i.test(inv)) return inv;
  return DEFAULT_VAT_FS_NO;
}

export interface EthiopianTaxPeriodRange {
  year: number | "all";
  month: number | "all";
  startISO: string;
  endISO: string;
  labelEn: string;
  labelAm: string;
}

export function getEthiopianTaxPeriodRange(
  ecYear: number | "all",
  ecMonth: number | "all"
): EthiopianTaxPeriodRange {
  if (ecYear === "all") {
    return {
      year: "all",
      month: "all",
      startISO: "",
      endISO: "",
      labelEn: "All Time",
      labelAm: "ሁሉም ጊዜ",
    };
  }
  if (ecMonth === "all") {
    const startISO = ethiopianToISODate(ecYear, 1, 1);
    const endISO = ethiopianToISODate(ecYear, 13, getDaysInEthiopianMonth(ecYear, 13));
    return {
      year: ecYear,
      month: "all",
      startISO,
      endISO,
      labelEn: `Year ${ecYear} E.C.`,
      labelAm: `${ecYear} ዓ.ም.`,
    };
  }
  const safeMonth = Math.min(13, Math.max(1, ecMonth));
  const mInfo = ETHIOPIAN_MONTHS[safeMonth - 1] || ETHIOPIAN_MONTHS[0];
  const startISO = ethiopianToISODate(ecYear, safeMonth, 1);
  const endISO = ethiopianToISODate(
    ecYear,
    safeMonth,
    getDaysInEthiopianMonth(ecYear, safeMonth)
  );
  return {
    year: ecYear,
    month: safeMonth,
    startISO,
    endISO,
    labelEn: `${mInfo.nameEn} ${ecYear} E.C.`,
    labelAm: `${mInfo.nameAm} ${ecYear} ዓ.ም.`,
  };
}

export function isTaxPeriodClosed(
  range: EthiopianTaxPeriodRange,
  refISO: string = todayISO()
): boolean {
  if (!range.endISO) return false;
  const cleanRef = String(refISO || "").split("T")[0];
  if (!cleanRef) return false;
  return range.endISO < cleanRef;
}

export function getLatestClosedEthiopianMonth(refISO: string = todayISO()): {
  year: number;
  month: number;
} {
  const ec = toEthiopianDate(refISO);
  if (ec.month > 1) {
    return { year: ec.year, month: ec.month - 1 };
  }
  return { year: ec.year - 1, month: 13 };
}

export function parseEthiopianPeriodLabel(
  label?: string
): { year: number; month?: number } | null {
  const clean = String(label || "").trim();
  if (!clean) return null;
  const yearMatch = clean.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  if (!yearMatch) return null;
  const year = parseInt(yearMatch[1], 10);
  const lower = clean.toLowerCase();
  // Require E.C. / ዓ.ም or an Ethiopian month name so Gregorian labels like "October 2026" aren't confused with EC years
  const matchedMonth = ETHIOPIAN_MONTHS.find(
    (m) =>
      lower.includes(m.nameEn.toLowerCase()) ||
      clean.includes(m.nameAm)
  );
  if (matchedMonth) {
    return { year, month: matchedMonth.index };
  }
  if (lower.includes("e.c") || clean.includes("ዓ.ም")) {
    return { year };
  }
  return null;
}

export function matchesEthiopianTaxPeriod(params: {
  periodLabel?: string;
  date?: string;
  range: EthiopianTaxPeriodRange;
}): boolean {
  const { periodLabel, date, range } = params;
  if (range.year === "all") return true;

  const parsed = parseEthiopianPeriodLabel(periodLabel);
  if (parsed) {
    if (range.month === "all") {
      return parsed.year === range.year;
    }
    if (parsed.month !== undefined) {
      return parsed.year === range.year && parsed.month === range.month;
    }
    return parsed.year === range.year;
  }

  const cleanDate = String(date || "").split("T")[0];
  if (!cleanDate) return false;
  if (range.startISO && range.endISO) {
    return inRange(cleanDate, range.startISO, range.endISO);
  }
  const ec = toEthiopianDate(cleanDate);
  if (range.month === "all") return ec.year === range.year;
  return ec.year === range.year && ec.month === range.month;
}

export function filterTaxLedgerRecordsByPeriod(params: {
  sales: SaleRecord[];
  orders: CustomerOrder[];
  manualVatSales: ManualVatSaleRecord[];
  vatPurchases: VatPurchaseRecord[];
  payrollTaxes: PayrollTaxRecord[];
  taxSettlements: TaxSettlementRecord[];
  range: EthiopianTaxPeriodRange;
}) {
  const {
    sales,
    orders,
    manualVatSales,
    vatPurchases,
    payrollTaxes,
    taxSettlements,
    range,
  } = params;

  if (range.year === "all") {
    return {
      sales,
      orders,
      manualVatSales,
      vatPurchases,
      payrollTaxes,
      taxSettlements,
    };
  }

  const dateInPeriod = (rawDate?: string) => {
    const clean = String(rawDate || "").split("T")[0];
    if (!clean) return false;
    return inRange(clean, range.startISO, range.endISO);
  };

  return {
    sales: sales.filter((s) => dateInPeriod(s.tax_invoice_date || s.date)),
    orders: orders.filter((o) =>
      dateInPeriod(o.price_set_at || o.confirmed_at || o.created_at)
    ),
    manualVatSales: manualVatSales.filter((ms) => dateInPeriod(ms.date)),
    vatPurchases: vatPurchases.filter((vp) => dateInPeriod(vp.date)),
    payrollTaxes: payrollTaxes.filter((pt) =>
      matchesEthiopianTaxPeriod({ periodLabel: pt.period, date: pt.date, range })
    ),
    taxSettlements: taxSettlements.filter((ts) =>
      matchesEthiopianTaxPeriod({ periodLabel: ts.tax_period, date: ts.date, range })
    ),
    knownSaleIds: sales.map((s) => s.id),
  };
}

export interface OutputVatRow {
  id: string;
  targetKind: "sale" | "batch" | "order" | "manual";
  targetIds: string[];
  source: "System Sale" | "Bulk Delivery Invoice" | "Customer Order" | "Manual Entry";
  date: string;
  referenceNo: string;
  fsNo: string;
  deliveryRefs?: string[];
  customerName: string;
  customerTin?: string;
  grossTotal: number;
  beforeVat: number;
  vatAmount: number;
  whtAmount: number;
  withWht: boolean;
  depositAccount?: string;
  deletableManualId?: string;
}

export interface WhtReceivableRow {
  id: string;
  targetKind: "sale" | "batch" | "order" | "manual";
  targetIds: string[];
  source: "System Sale" | "Bulk Delivery Invoice" | "Customer Order" | "Manual Entry";
  date: string;
  referenceNo: string;
  whtFsNo: string;
  deliveryRefs?: string[];
  customerName: string;
  customerTin?: string;
  beforeVat: number;
  whtCredit: number;
}

export interface TaxLedgerSummary {
  outputVatTotal: number;
  inputVatTotal: number;
  netVatPayable: number;
  whtReceivableTotal: number;
  whtPayableTotal: number;
  payrollTaxPayable: number;
  payrollTaxPaidTotal: number;
  totalSettlementsPaid: number;
  vatSettledTotal: number;
  whtSettledTotal: number;
  payrollSettledTotal: number;
  combinedSettledTotal: number;
  vatPayableDue: number;
  whtPayableDue: number;
  payrollPayableDue: number;
  combinedPayableDue: number;
  grossLiabilityBeforeCredits: number;
  netGovernmentLiability: number;
  outputVatRows: OutputVatRow[];
  whtReceivableRows: WhtReceivableRow[];
}

export function getPayableDueForTaxType(
  summary: TaxLedgerSummary,
  taxType: string
): number {
  if (taxType === "VAT Settlement") return summary.vatPayableDue;
  if (taxType === "Withholding Tax") return summary.whtPayableDue;
  if (taxType === "Payroll Tax") return summary.payrollPayableDue;
  return summary.combinedPayableDue;
}

export function buildTaxLedgerSummary(params: {
  sales: SaleRecord[];
  orders: CustomerOrder[];
  manualVatSales: ManualVatSaleRecord[];
  vatPurchases: VatPurchaseRecord[];
  payrollTaxes: PayrollTaxRecord[];
  taxSettlements: TaxSettlementRecord[];
  knownSaleIds?: string[];
}): TaxLedgerSummary {
  const {
    sales,
    orders,
    manualVatSales,
    vatPurchases,
    payrollTaxes,
    taxSettlements,
    knownSaleIds,
  } = params;

  const existingSaleIds = new Set(knownSaleIds && knownSaleIds.length > 0 ? knownSaleIds : sales.map((s) => s.id));
  const outputVatRows: OutputVatRow[] = [];
  const whtReceivableRows: WhtReceivableRow[] = [];

  // 1. System Sales (grouping deliveries that share a bulk tax_batch_id)
  const batchGroups = new Map<string, SaleRecord[]>();
  const singleSales: SaleRecord[] = [];
  for (const sale of sales) {
    const batchKey = String(sale.tax_batch_id || "").trim();
    if (batchKey) {
      const list = batchGroups.get(batchKey);
      if (list) list.push(sale);
      else batchGroups.set(batchKey, [sale]);
    } else {
      singleSales.push(sale);
    }
  }

  for (const sale of singleSales) {
    if (sale.has_tax_attachment === false) continue;

    const wht = getSaleWhtAmount(sale);
    const vat = getSaleVatAmount(sale);
    const gross = round2((Number(sale.total_price) || 0) + wht);
    const beforeVat = round2(Math.max(0, gross - vat));
    const effectiveDate = sale.tax_invoice_date || sale.date;
    const baseRef = toGdnDocumentNumber(sale.invoice_no) || sale.invoice_no || sale.id;
    const vatFsNo = sale.fs_no?.trim() || DEFAULT_VAT_FS_NO;
    const whtFsNo = sale.wht_fs_no?.trim() || "";

    if (sale.with_vat && vat > 0) {
      outputVatRows.push({
        id: `sale-${sale.id}`,
        targetKind: "sale",
        targetIds: [sale.id],
        source: "System Sale",
        date: effectiveDate,
        referenceNo: vatFsNo,
        fsNo: vatFsNo,
        deliveryRefs: [baseRef],
        customerName: sale.customer_name || "Walk-in Customer",
        customerTin: sale.customer_tin,
        grossTotal: gross,
        beforeVat,
        vatAmount: vat,
        whtAmount: wht,
        withWht: Boolean(sale.with_wht && wht > 0),
      });
    }

    if (sale.with_wht && wht > 0) {
      whtReceivableRows.push({
        id: `wht-sale-${sale.id}`,
        targetKind: "sale",
        targetIds: [sale.id],
        source: "System Sale",
        date: effectiveDate,
        referenceNo: whtFsNo,
        whtFsNo,
        deliveryRefs: [baseRef],
        customerName: sale.customer_name || "Walk-in Customer",
        customerTin: sale.customer_tin,
        beforeVat,
        whtCredit: wht,
      });
    }
  }

  for (const [batchKey, groupSales] of batchGroups.entries()) {
    const vatSalesInBatch = groupSales.filter(
      (s) => Boolean(s.with_vat) && s.has_tax_attachment !== false
    );
    if (vatSalesInBatch.length === 0) continue;

    let gross = 0;
    let wht = 0;
    for (const s of vatSalesInBatch) {
      const sWht = getSaleWhtAmount(s);
      wht += sWht;
      gross += (Number(s.total_price) || 0) + sWht;
    }
    gross = round2(gross);
    wht = round2(wht);
    const vat = round2((gross * 15) / 115);
    const beforeVat = round2(Math.max(0, gross - vat));
    const hasWht = vatSalesInBatch.some((s) => Boolean(s.with_wht)) && wht > 0 && beforeVat >= WHT_BEFORE_VAT_THRESHOLD;
    const effectiveWht = hasWht ? wht : 0;

    const first = vatSalesInBatch[0];
    const effectiveDate = vatSalesInBatch.find((s) => s.tax_invoice_date)?.tax_invoice_date || first.date;
    const vatFsNo = vatSalesInBatch.find((s) => s.fs_no?.trim())?.fs_no?.trim() || DEFAULT_VAT_FS_NO;
    const whtFsNo = vatSalesInBatch.find((s) => s.wht_fs_no?.trim())?.wht_fs_no?.trim() || "";
    const customerTin = vatSalesInBatch.find((s) => s.customer_tin?.trim())?.customer_tin?.trim();
    const deliveryRefs = vatSalesInBatch.map(
      (s) => toGdnDocumentNumber(s.invoice_no) || s.invoice_no || s.id
    );
    const batchSaleIds = vatSalesInBatch.map((s) => s.id);

    if (vat > 0) {
      outputVatRows.push({
        id: `batch-${batchKey}`,
        targetKind: "batch",
        targetIds: batchSaleIds,
        source: vatSalesInBatch.length > 1 ? "Bulk Delivery Invoice" : "System Sale",
        date: effectiveDate,
        referenceNo: vatFsNo,
        fsNo: vatFsNo,
        deliveryRefs,
        customerName: first.customer_name || "Customer",
        customerTin,
        grossTotal: gross,
        beforeVat,
        vatAmount: vat,
        whtAmount: effectiveWht,
        withWht: hasWht,
      });
    }

    if (hasWht && effectiveWht > 0) {
      whtReceivableRows.push({
        id: `wht-batch-${batchKey}`,
        targetKind: "batch",
        targetIds: batchSaleIds,
        source: vatSalesInBatch.length > 1 ? "Bulk Delivery Invoice" : "System Sale",
        date: effectiveDate,
        referenceNo: whtFsNo,
        whtFsNo,
        deliveryRefs,
        customerName: first.customer_name || "Customer",
        customerTin,
        beforeVat,
        whtCredit: effectiveWht,
      });
    }
  }

  // 2. Active Customer Orders (deduplicated against dispatched SaleRecords)
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    if (order.has_tax_attachment === false) continue;
    const netTotal = Number(order.total_price) || 0;
    if (netTotal <= 0 && (Number(order.gross_total) || 0) <= 0) continue;

    // Skip if order has a single linked sale already present in sales
    if (order.created_sale_id && existingSaleIds.has(order.created_sale_id)) {
      continue;
    }

    // Check multi-trip dispatches already converted into SaleRecords
    const dispatchedSales = (order.dispatches || []).filter(
      (d) => d.created_sale_id && existingSaleIds.has(d.created_sale_id)
    );
    let remainingRatio = 1;
    if (dispatchedSales.length > 0 && (order.quantity || 0) > 0) {
      const dispatchedQty = dispatchedSales.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);
      remainingRatio = Math.max(0, (order.quantity - dispatchedQty) / order.quantity);
      if (remainingRatio <= 0.001) continue;
    }

    const rawWht = order.with_wht
      ? Math.max(
          getSaleWhtAmount({
            total_price: netTotal,
            with_vat: order.with_vat,
            with_wht: order.with_wht,
            wht_amount: order.wht_amount,
          }),
          Number(order.wht_amount) || 0
        )
      : 0;
    const fullGross =
      Number(order.gross_total) && Number(order.gross_total) > 0
        ? Number(order.gross_total)
        : netTotal + rawWht;

    const gross = round2(fullGross * remainingRatio);
    const vat = order.with_vat ? round2(gross - gross / 1.15) : 0;
    const beforeVat = round2(Math.max(0, gross - vat));
    const wht = order.with_wht ? round2(rawWht > 0 ? rawWht * remainingRatio : beforeVat * 0.03) : 0;
    const orderDate = (order.price_set_at || order.confirmed_at || order.created_at || "").split("T")[0];
    const orderFsNo = order.fs_no?.trim() || DEFAULT_VAT_FS_NO;
    const orderWhtFsNo = order.wht_fs_no?.trim() || "";

    if (order.with_vat && vat > 0) {
      outputVatRows.push({
        id: `order-${order.id}`,
        targetKind: "order",
        targetIds: [order.id],
        source: "Customer Order",
        date: orderDate,
        referenceNo: orderFsNo,
        fsNo: orderFsNo,
        deliveryRefs: order.order_number ? [order.order_number] : undefined,
        customerName: order.customer_name || "Order Customer",
        customerTin: order.customer_tin,
        grossTotal: gross,
        beforeVat,
        vatAmount: vat,
        whtAmount: wht,
        withWht: Boolean(order.with_wht && wht > 0),
      });
    }

    if (order.with_wht && wht > 0) {
      whtReceivableRows.push({
        id: `wht-order-${order.id}`,
        targetKind: "order",
        targetIds: [order.id],
        source: "Customer Order",
        date: orderDate,
        referenceNo: orderWhtFsNo,
        whtFsNo: orderWhtFsNo,
        deliveryRefs: order.order_number ? [order.order_number] : undefined,
        customerName: order.customer_name || "Order Customer",
        customerTin: order.customer_tin,
        beforeVat,
        whtCredit: wht,
      });
    }
  }

  // 3. Manual VAT Sales
  for (const ms of manualVatSales) {
    const beforeVat = round2(ms.before_vat_amount);
    const vat = ms.with_vat ? round2(ms.vat_amount || beforeVat * 0.15) : 0;
    const wht = ms.with_wht ? round2(ms.wht_amount || beforeVat * 0.03) : 0;
    const gross = round2(ms.total_amount || beforeVat + vat);
    const manualVatFsNo =
      ms.fs_no?.trim() ||
      (ms.invoice_no?.trim() && /^fs[\s\-_]?\d+/i.test(ms.invoice_no.trim())
        ? ms.invoice_no.trim()
        : DEFAULT_VAT_FS_NO);
    const manualWhtFsNo = ms.wht_fs_no?.trim() || "";

    if (ms.with_vat && vat > 0) {
      outputVatRows.push({
        id: `manual-${ms.id}`,
        targetKind: "manual",
        targetIds: [ms.id],
        source: "Manual Entry",
        date: ms.date,
        referenceNo: manualVatFsNo,
        fsNo: manualVatFsNo,
        deliveryRefs: ms.invoice_no ? [ms.invoice_no] : undefined,
        customerName: ms.customer_name,
        customerTin: ms.customer_tin,
        grossTotal: gross,
        beforeVat,
        vatAmount: vat,
        whtAmount: wht,
        withWht: Boolean(ms.with_wht && wht > 0),
        depositAccount: ms.deposit_account,
        deletableManualId: ms.id,
      });
    }

    if (ms.with_wht && wht > 0) {
      whtReceivableRows.push({
        id: `wht-manual-${ms.id}`,
        targetKind: "manual",
        targetIds: [ms.id],
        source: "Manual Entry",
        date: ms.date,
        referenceNo: manualWhtFsNo,
        whtFsNo: manualWhtFsNo,
        deliveryRefs: ms.invoice_no ? [ms.invoice_no] : undefined,
        customerName: ms.customer_name,
        customerTin: ms.customer_tin,
        beforeVat,
        whtCredit: wht,
      });
    }
  }

  outputVatRows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  whtReceivableRows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const outputVatTotal = round2(outputVatRows.reduce((sum, r) => sum + r.vatAmount, 0));
  const inputVatTotal = round2(
    vatPurchases.reduce((sum, p) => sum + (Number(p.vat_amount) || 0), 0)
  );
  const netVatPayable = Math.max(0, round2(outputVatTotal - inputVatTotal));

  const whtReceivableTotal = round2(
    whtReceivableRows.reduce((sum, r) => sum + r.whtCredit, 0)
  );
  const whtPayableTotal = round2(
    vatPurchases.reduce(
      (sum, p) => sum + (p.with_wht ? Number(p.wht_amount) || 0 : 0),
      0
    )
  );

  const payrollTaxPayable = round2(
    payrollTaxes
      .filter((p) => p.status === "Declared & Unpaid")
      .reduce((sum, p) => sum + (Number(p.total_payable) || 0), 0)
  );
  const payrollTaxPaidTotal = round2(
    payrollTaxes
      .filter((p) => p.status === "Paid to Revenue Bureau")
      .reduce((sum, p) => sum + (Number(p.total_payable) || 0), 0)
  );

  let vatSettledTotal = 0;
  let whtSettledTotal = 0;
  let payrollSettledTotal = 0;
  let combinedSettledTotal = 0;

  for (const s of taxSettlements) {
    const amt = Number(s.amount_paid) || 0;
    if (s.tax_type === "VAT Settlement") vatSettledTotal += amt;
    else if (s.tax_type === "Withholding Tax") whtSettledTotal += amt;
    else if (s.tax_type === "Payroll Tax") payrollSettledTotal += amt;
    else combinedSettledTotal += amt;
  }

  vatSettledTotal = round2(vatSettledTotal);
  whtSettledTotal = round2(whtSettledTotal);
  payrollSettledTotal = round2(payrollSettledTotal);
  combinedSettledTotal = round2(combinedSettledTotal);

  const totalSettlementsPaid = round2(
    vatSettledTotal + whtSettledTotal + payrollSettledTotal + combinedSettledTotal
  );

  const grossLiabilityBeforeCredits = round2(
    netVatPayable + whtPayableTotal + payrollTaxPayable
  );
  const netGovernmentLiability = round2(
    grossLiabilityBeforeCredits - whtReceivableTotal - totalSettlementsPaid
  );

  const combinedPayableDue = Math.max(0, netGovernmentLiability);
  const vatPayableDue = Math.max(0, round2(netVatPayable - vatSettledTotal));
  const whtPayableDue = Math.max(0, round2(whtPayableTotal - whtSettledTotal));
  const payrollPayableDue = Math.max(0, round2(payrollTaxPayable - payrollSettledTotal));

  return {
    outputVatTotal,
    inputVatTotal,
    netVatPayable,
    whtReceivableTotal,
    whtPayableTotal,
    payrollTaxPayable,
    payrollTaxPaidTotal,
    totalSettlementsPaid,
    vatSettledTotal,
    whtSettledTotal,
    payrollSettledTotal,
    combinedSettledTotal,
    vatPayableDue,
    whtPayableDue,
    payrollPayableDue,
    combinedPayableDue,
    grossLiabilityBeforeCredits,
    netGovernmentLiability,
    outputVatRows,
    whtReceivableRows,
  };
}

export type VatPricingConversionMode = "included" | "add_on_top";

export interface BulkDeliveryAllocationItem {
  saleId: string;
  originalGross: number;
  newGross: number;
  allocatedWht: number;
  newNetTotal: number;
  updatedUnitPrice: number;
  updatedItems?: Array<{
    hcb_type_id: string;
    quantity: number;
    unit_price: number;
    machine_id?: string;
  }>;
}

export interface BulkDeliveryTaxPlan {
  saleCount: number;
  totalBlocks: number;
  originalTotal: number;
  grossTotal: number;
  beforeVat: number;
  vatAmount: number;
  isWhtEligible: boolean;
  whtAmount: number;
  netTotal: number;
  allocations: BulkDeliveryAllocationItem[];
}

export function computeBulkDeliveryTaxPlan(params: {
  sales: SaleRecord[];
  withVat?: boolean;
  withWht: boolean;
  pricingMode: VatPricingConversionMode;
}): BulkDeliveryTaxPlan {
  const { sales, withVat = true, withWht, pricingMode } = params;
  const multiplier = withVat && pricingMode === "add_on_top" ? 1.15 : 1;

  const computed = sales.map((sale) => {
    const existingWht = getSaleWhtAmount(sale);
    const items =
      sale.items && sale.items.length > 0
        ? sale.items
        : [
            {
              hcb_type_id: sale.hcb_type_id,
              quantity: Number(sale.quantity) || 0,
              unit_price: Number(sale.unit_price) || 0,
              machine_id: sale.machine_id,
            },
          ];

    const originalLineGross = items.reduce(
      (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0),
      0
    );
    const originalGross = round2(
      originalLineGross > 0 ? originalLineGross : (Number(sale.total_price) || 0) + existingWht
    );

    const updatedItems = items.map((it) => ({
      ...it,
      unit_price:
        multiplier === 1
          ? Number(it.unit_price) || 0
          : round2((Number(it.unit_price) || 0) * multiplier),
    }));

    const lineNewGross = updatedItems.reduce(
      (sum, it) => sum + (Number(it.quantity) || 0) * it.unit_price,
      0
    );
    const newGross = round2(
      multiplier === 1
        ? originalGross
        : lineNewGross > 0
        ? lineNewGross
        : originalGross * multiplier
    );

    const qty = Number(sale.quantity) || updatedItems.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const updatedUnitPrice =
      updatedItems.length === 1
        ? updatedItems[0].unit_price
        : qty > 0
        ? round2(newGross / qty)
        : round2((Number(sale.unit_price) || 0) * multiplier);

    return {
      saleId: sale.id,
      qty,
      originalGross,
      newGross,
      updatedUnitPrice,
      updatedItems: sale.items && sale.items.length > 0 ? updatedItems : undefined,
    };
  });

  const totalBlocks = computed.reduce((sum, c) => sum + c.qty, 0);
  const originalTotal = round2(computed.reduce((sum, c) => sum + c.originalGross, 0));
  const grossTotal = round2(computed.reduce((sum, c) => sum + c.newGross, 0));
  const beforeVat = withVat ? round2(grossTotal / 1.15) : grossTotal;
  const vatAmount = withVat ? round2(grossTotal - beforeVat) : 0;
  const isWhtEligible = Boolean(withVat && grossTotal > 0 && beforeVat >= WHT_BEFORE_VAT_THRESHOLD);
  const whtAmount = isWhtEligible && withWht ? round2(beforeVat * 0.03) : 0;
  const netTotal = Math.max(0, round2(grossTotal - whtAmount));

  // Distribute whtAmount proportionally across sales with cent-exact adjustment on last non-zero sale
  const allocations: BulkDeliveryAllocationItem[] = [];
  if (computed.length > 0) {
    let remainingWht = whtAmount;
    const totalGrossForWeights = computed.reduce((sum, c) => sum + c.newGross, 0);
    for (let i = 0; i < computed.length; i++) {
      const c = computed[i];
      let allocatedWht = 0;
      if (whtAmount > 0 && totalGrossForWeights > 0) {
        if (i === computed.length - 1) {
          allocatedWht = round2(Math.max(0, remainingWht));
        } else {
          allocatedWht = round2((whtAmount * c.newGross) / totalGrossForWeights);
          allocatedWht = Math.min(allocatedWht, remainingWht);
          remainingWht = round2(remainingWht - allocatedWht);
        }
      }
      allocations.push({
        saleId: c.saleId,
        originalGross: c.originalGross,
        newGross: c.newGross,
        allocatedWht,
        newNetTotal: Math.max(0, round2(c.newGross - allocatedWht)),
        updatedUnitPrice: c.updatedUnitPrice,
        updatedItems: c.updatedItems,
      });
    }
  }

  return {
    saleCount: computed.length,
    totalBlocks,
    originalTotal,
    grossTotal,
    beforeVat,
    vatAmount,
    isWhtEligible,
    whtAmount,
    netTotal,
    allocations,
  };
}


