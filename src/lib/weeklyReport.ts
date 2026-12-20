import type {
  ExpenseRecord,
  HcbType,
  LabourPayment,
  Machine,
  ManualVatSaleRecord,
  MaterialPurchase,
  CustomerPayment,
  ProductionRecord,
  PumicePurchase,
  SaleRecord,
  TaxSettlementRecord,
  VatPurchaseRecord,
} from "../types";
import { getSaleNetRevenue, getSundayToSaturdayWeek, inRange, isoDate } from "./format";
import { isBankPaymentMethod, isCashPaymentMethod } from "./bankAccounts";
import {
  ETHIOPIAN_MONTHS,
  ethiopianToISODate,
  getDaysInEthiopianMonth,
  toEthiopianDate,
} from "./ethiopianCalendar";

export type ReportPeriodMode = "weekly" | "monthly" | "term" | "yearly";

export interface ReportPeriodRange {
  mode: ReportPeriodMode;
  start: string;
  end: string;
  labelEn: string;
  labelAm: string;
}

export interface WeeklyProductionByType {
  hcbTypeId: string;
  code: string;
  name: string;
  batches: number;
  panels: number;
  totalBlocks: number;
  brokenBlocks: number;
  goodBlocks: number;
  cementBagsUsed: number;
  blocksPerBag: number;
  sharePct: number;
}

export interface WeeklyProductionByMachine {
  machineId: string;
  code: string;
  name: string;
  batches: number;
  panels: number;
  totalBlocks: number;
  brokenBlocks: number;
  goodBlocks: number;
  cementBagsUsed: number;
}

export interface WeeklySalesByType {
  hcbTypeId: string;
  code: string;
  name: string;
  blocksSold: number;
  revenue: number;
  avgSellingPrice: number;
}

export interface WeeklyExpenseByCategory {
  category: string;
  count: number;
  total: number;
  sharePct: number;
}

export interface WeeklyPumiceByMachine {
  machineId: string;
  label: string;
  deliveries: number;
  trips: number;
  totalCost: number;
  paidAmount: number;
  balanceDue: number;
}

export interface CostMinimizationTip {
  title: string;
  titleAm?: string;
  impact: string;
  impactAm?: string;
  action: string;
  actionAm?: string;
}

export interface WeeklyCostMinimization {
  topCostDriver: {
    label: string;
    labelAm?: string;
    costPerBlock: number;
    sharePct: number;
  } | null;
  breakageLossBlocks: number;
  breakageWasteCost: number | null;
  topExpenseCategory: {
    category: string;
    total: number;
    sharePct: number;
    perBlock: number | null;
  } | null;
  scaleTargetGoodBlocks: number | null;
  projectedTotalCostPerBlockAtScale: number | null;
  tips: CostMinimizationTip[];
}

export interface WeeklyReportSummary {
  weekStart: string;
  weekEnd: string;
  profitLoss: {
    revenue: number;
    blockSalesRevenue: number;
    manualVatRevenue: number;
    cementPurchaseCost: number;
    pumicePurchaseCost: number;
    otherMaterialPurchaseCost: number;
    labourCost: number;
    expenseCost: number;
    vatPurchaseCost: number;
    taxCost: number;
    totalCosts: number;
    netProfitLoss: number;
    isProfit: boolean;
    marginPct: number | null;
  };
  unitEconomics: {
    blocksPerPumiceTrip: number | null; // goodBlocks / pumiceTrips
    totalBlocksPerPumiceTrip: number | null; // totalBlocks / pumiceTrips
    cementBagsPerBlock: number | null; // cementBagsUsed / goodBlocks
    cementKgPerBlock: number | null; // (cementBagsUsed * 50) / goodBlocks
    blocksPerCementBag: number | null; // goodBlocks / cementBagsUsed
    effectiveCementCostPerBag: number | null;
    cementCostPerBlock: number | null;
    pumiceCostPerBlock: number | null;
    otherMaterialCostPerBlock: number | null;
    labourPerBlock: number | null; // factoryLabourAmount / goodBlocks
    officeAdminSalaryPerBlock: number | null; // officeAdminSalaryAmount / goodBlocks
    electricityPerBlock: number | null; // electricityAmount / goodBlocks
    landRentPerBlock: number | null; // landRentAmount / goodBlocks
    expensePerBlock: number | null; // remainingExpensesAmount / goodBlocks
    vatPurchasePerBlock: number | null; // net unreturned vatPurchaseCost / goodBlocks
    taxPerBlock: number | null; // taxCost / goodBlocks
    totalCostPerBlock: number | null; // sum of all per-block cost components above
    cashSpendPerBlock: number | null; // totalWeeklyCosts / goodBlocks
    avgSellingPrice: number | null; // blockSalesRevenue / blocksSold
    profitPerBlock: number | null; // avgSellingPrice - totalCostPerBlock
    sellingPriceMarginPct: number | null; // (profitPerBlock / avgSellingPrice) * 100
    isSellingPriceProfitable: boolean | null; // profitPerBlock > 0
    breakEvenSellingPrice: number | null;
    targetPrice20PctMargin: number | null;
  };
  costMinimization: WeeklyCostMinimization;
  production: {
    batchesCount: number;
    totalPanels: number;
    totalBlocks: number;
    brokenBlocks: number;
    goodBlocks: number;
    breakageRatePct: number;
    cementBagsUsed: number;
    byType: WeeklyProductionByType[];
    byMachine: WeeklyProductionByMachine[];
    records: ProductionRecord[];
  };
  sales: {
    invoicesCount: number;
    blocksSold: number;
    totalRevenue: number;
    avgSellingPrice: number | null;
    cashCollected: number;
    transferCollected: number;
    totalCollected: number;
    byType: WeeklySalesByType[];
    records: SaleRecord[];
  };
  expenses: {
    count: number;
    totalAmount: number;
    electricityAmount: number;
    landRentAmount: number;
    remainingAmount: number;
    byCategory: WeeklyExpenseByCategory[];
    records: ExpenseRecord[];
  };
  cementPurchases: {
    deliveriesCount: number;
    totalBags: number;
    totalQuintals: number;
    totalCost: number;
    paidAmount: number;
    balanceDue: number;
    avgCostPerBag: number | null;
    records: MaterialPurchase[];
  };
  otherMaterialPurchases: {
    deliveriesCount: number;
    totalCost: number;
    paidAmount: number;
    balanceDue: number;
    records: MaterialPurchase[];
  };
  labourPayments: {
    paymentsCount: number;
    totalAmount: number;
    factoryLabourAmount: number;
    officeAdminSalaryAmount: number;
    producePanelAmount: number;
    operatorsAmount: number;
    loadingAmount: number;
    unloadingAmount: number;
    otherAmount: number;
    records: LabourPayment[];
  };
  pumicePurchases: {
    deliveriesCount: number;
    totalTrips: number;
    totalCost: number;
    paidAmount: number;
    balanceDue: number;
    avgCostPerTrip: number | null;
    byMachine: WeeklyPumiceByMachine[];
    records: PumicePurchase[];
  };
  taxSettlements: {
    count: number;
    totalAmount: number;
    records: TaxSettlementRecord[];
  };
  manualVatSales: {
    count: number;
    netRevenue: number;
    cashCollected: number;
    transferCollected: number;
    vatAmount: number;
    records: ManualVatSaleRecord[];
  };
  vatPurchases: {
    count: number;
    paidCount: number;
    paidOutAmount: number;
    returnedAmount: number;
    netCost: number;
    inputVatTotal: number;
    records: VatPurchaseRecord[];
  };
}

export interface WeeklyReportInput {
  weekStart: string;
  weekEnd: string;
  periodMode?: ReportPeriodMode;
  productions: ProductionRecord[];
  sales: SaleRecord[];
  payments: CustomerPayment[];
  expenses: ExpenseRecord[];
  materialPurchases: MaterialPurchase[];
  labourPayments: LabourPayment[];
  pumicePurchases: PumicePurchase[];
  taxSettlements?: TaxSettlementRecord[];
  manualVatSales?: ManualVatSaleRecord[];
  vatPurchases?: VatPurchaseRecord[];
  hcbTypes: HcbType[];
  machines: Machine[];
}

function getPurchasePaidAmount(item: {
  paid_amount?: number;
  payment_status?: string;
  total_price?: number;
}): number {
  if (item.paid_amount !== undefined) {
    return Number(item.paid_amount) || 0;
  }
  return item.payment_status === "Paid" ? Number(item.total_price) || 0 : 0;
}

function isElectricityExpense(expense: ExpenseRecord): boolean {
  const typeLower = (expense.expense_type || "").toLowerCase();
  const titleLower = (expense.title || "").toLowerCase();
  return typeLower.includes("electric") || titleLower.includes("electric");
}

function isLandRentExpense(expense: ExpenseRecord): boolean {
  const typeLower = (expense.expense_type || "").toLowerCase();
  const titleLower = (expense.title || "").toLowerCase();
  return (
    typeLower === "rent" ||
    typeLower.includes("land rent") ||
    titleLower.includes("land rent") ||
    titleLower.includes("yard rent")
  );
}

export function shiftWeekStartISO(weekStartISO: string, deltaWeeks: number): {
  weekStart: string;
  weekEnd: string;
} {
  const base = new Date(`${weekStartISO}T12:00:00`);
  base.setDate(base.getDate() + deltaWeeks * 7);
  const res = getSundayToSaturdayWeek(base);
  return {
    weekStart: res.sundayISO,
    weekEnd: res.saturdayISO,
  };
}

function getTermIndexForEthiopianMonth(ecMonth: number): 1 | 2 | 3 {
  if (ecMonth <= 4) return 1;
  if (ecMonth <= 8) return 2;
  return 3;
}

function buildEthiopianMonthRange(ecYear: number, ecMonth: number): ReportPeriodRange {
  const mInfo = ETHIOPIAN_MONTHS[ecMonth - 1] || ETHIOPIAN_MONTHS[0];
  const lastDay = getDaysInEthiopianMonth(ecYear, ecMonth);
  const start = ethiopianToISODate(ecYear, ecMonth, 1);
  const end = ethiopianToISODate(ecYear, ecMonth, lastDay);
  return {
    mode: "monthly",
    start,
    end,
    labelEn: `${mInfo.nameEn} ${ecYear} E.C.`,
    labelAm: `${mInfo.nameAm} ${ecYear} ዓ.ም.`,
  };
}

function buildEthiopianTermRange(ecYear: number, termIndex: 1 | 2 | 3): ReportPeriodRange {
  const startMonth = termIndex === 1 ? 1 : termIndex === 2 ? 5 : 9;
  const endMonth = termIndex === 1 ? 4 : termIndex === 2 ? 8 : 13;
  const startInfo = ETHIOPIAN_MONTHS[startMonth - 1];
  const endInfo = ETHIOPIAN_MONTHS[endMonth - 1];
  const start = ethiopianToISODate(ecYear, startMonth, 1);
  const end = ethiopianToISODate(ecYear, endMonth, getDaysInEthiopianMonth(ecYear, endMonth));
  return {
    mode: "term",
    start,
    end,
    labelEn: `Term ${termIndex} · ${ecYear} E.C. (${startInfo.shortEn}–${endInfo.shortEn})`,
    labelAm: `${termIndex}ኛ ተርም · ${ecYear} ዓ.ም. (${startInfo.nameAm}–${endInfo.nameAm})`,
  };
}

function buildEthiopianYearRange(ecYear: number): ReportPeriodRange {
  const start = ethiopianToISODate(ecYear, 1, 1);
  const end = ethiopianToISODate(ecYear, 13, getDaysInEthiopianMonth(ecYear, 13));
  return {
    mode: "yearly",
    start,
    end,
    labelEn: `Year ${ecYear} E.C.`,
    labelAm: `${ecYear} ዓ.ም. (ሙሉ ዓመት)`,
  };
}

export function getPeriodRangeForDate(
  mode: ReportPeriodMode,
  targetDate?: Date | string
): ReportPeriodRange {
  if (mode === "weekly") {
    const wk = getSundayToSaturdayWeek(targetDate);
    return {
      mode: "weekly",
      start: wk.sundayISO,
      end: wk.saturdayISO,
      labelEn: wk.weekLabel,
      labelAm: wk.weekLabel,
    };
  }
  const ec = toEthiopianDate(targetDate ?? new Date());
  if (mode === "monthly") {
    return buildEthiopianMonthRange(ec.year, ec.month);
  }
  if (mode === "term") {
    return buildEthiopianTermRange(ec.year, getTermIndexForEthiopianMonth(ec.month));
  }
  return buildEthiopianYearRange(ec.year);
}

export function shiftPeriodRange(
  mode: ReportPeriodMode,
  currentStartISO: string,
  delta: -1 | 1
): ReportPeriodRange {
  if (mode === "weekly") {
    const shifted = shiftWeekStartISO(currentStartISO, delta);
    return {
      mode: "weekly",
      start: shifted.weekStart,
      end: shifted.weekEnd,
      labelEn: `${shifted.weekStart} – ${shifted.weekEnd}`,
      labelAm: `${shifted.weekStart} – ${shifted.weekEnd}`,
    };
  }
  const ec = toEthiopianDate(currentStartISO);
  if (mode === "monthly") {
    let nextMonth = ec.month + delta;
    let nextYear = ec.year;
    if (nextMonth < 1) {
      nextMonth = 13;
      nextYear -= 1;
    } else if (nextMonth > 13) {
      nextMonth = 1;
      nextYear += 1;
    }
    return buildEthiopianMonthRange(nextYear, nextMonth);
  }
  if (mode === "term") {
    const curTerm = getTermIndexForEthiopianMonth(ec.month);
    let nextTerm = curTerm + delta;
    let nextYear = ec.year;
    if (nextTerm < 1) {
      nextTerm = 3;
      nextYear -= 1;
    } else if (nextTerm > 3) {
      nextTerm = 1;
      nextYear += 1;
    }
    return buildEthiopianTermRange(nextYear, nextTerm as 1 | 2 | 3);
  }
  return buildEthiopianYearRange(ec.year + delta);
}

export function collectAvailablePeriods(
  mode: ReportPeriodMode,
  params: {
    productions: ProductionRecord[];
    sales: SaleRecord[];
    expenses: ExpenseRecord[];
    materialPurchases: MaterialPurchase[];
    labourPayments: LabourPayment[];
    pumicePurchases: PumicePurchase[];
    taxSettlements?: TaxSettlementRecord[];
    manualVatSales?: ManualVatSaleRecord[];
    vatPurchases?: VatPurchaseRecord[];
    referenceDate?: Date;
  }
): ReportPeriodRange[] {
  const map = new Map<string, ReportPeriodRange>();

  const registerDate = (d?: string) => {
    if (!d) return;
    const clean = d.split("T")[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return;
    const period = getPeriodRangeForDate(mode, clean);
    if (!map.has(period.start)) {
      map.set(period.start, period);
    }
  };

  const currentPeriod = getPeriodRangeForDate(mode, params.referenceDate ?? new Date());
  map.set(currentPeriod.start, currentPeriod);

  params.productions.forEach((p) => registerDate(p.date));
  params.sales.forEach((s) => registerDate(s.date));
  params.expenses.forEach((e) => registerDate(e.date));
  params.materialPurchases.forEach((m) => registerDate(m.date));
  params.pumicePurchases.forEach((p) => registerDate(p.date));
  params.labourPayments.forEach((l) => registerDate(l.week_start || l.date));
  (params.taxSettlements || []).forEach((ts) => registerDate(ts.date));
  (params.manualVatSales || []).forEach((ms) => registerDate(ms.date));
  (params.vatPurchases || []).forEach((vp) => registerDate(vp.date));

  return Array.from(map.values()).sort((a, b) => b.start.localeCompare(a.start));
}

export function collectAvailableWeeks(params: {
  productions: ProductionRecord[];
  sales: SaleRecord[];
  expenses: ExpenseRecord[];
  materialPurchases: MaterialPurchase[];
  labourPayments: LabourPayment[];
  pumicePurchases: PumicePurchase[];
  taxSettlements?: TaxSettlementRecord[];
  manualVatSales?: ManualVatSaleRecord[];
  vatPurchases?: VatPurchaseRecord[];
  referenceDate?: Date;
}): Array<{ weekStart: string; weekEnd: string }> {
  return collectAvailablePeriods("weekly", params).map((p) => ({
    weekStart: p.start,
    weekEnd: p.end,
  }));
}

export function computeWeeklyReport(input: WeeklyReportInput): WeeklyReportSummary {
  const {
    weekStart,
    weekEnd,
    periodMode = "weekly",
    productions,
    sales,
    payments,
    expenses,
    materialPurchases,
    labourPayments,
    pumicePurchases,
    taxSettlements = [],
    manualVatSales = [],
    vatPurchases = [],
    hcbTypes,
    machines,
  } = input;

  // 1. PRODUCTION
  const weekProductions = productions.filter((p) => inRange(p.date, weekStart, weekEnd));
  const prodTotalPanels = weekProductions.reduce((sum, p) => sum + (Number(p.total_panels) || 0), 0);
  const prodTotalBlocks = weekProductions.reduce((sum, p) => sum + (Number(p.total_blocks) || 0), 0);
  const prodBrokenBlocks = weekProductions.reduce((sum, p) => sum + (Number(p.broken_blocks) || 0), 0);
  const prodGoodBlocks = weekProductions.reduce((sum, p) => sum + (Number(p.good_blocks) || 0), 0);
  const prodCementBagsUsed = weekProductions.reduce((sum, p) => sum + (Number(p.cement_bags_used) || 0), 0);
  const prodBreakageRatePct = prodTotalBlocks > 0 ? (prodBrokenBlocks / prodTotalBlocks) * 100 : 0;

  const prodByTypeMap = new Map<string, WeeklyProductionByType>();
  hcbTypes.forEach((ht) => {
    prodByTypeMap.set(ht.id, {
      hcbTypeId: ht.id,
      code: ht.code,
      name: ht.name,
      batches: 0,
      panels: 0,
      totalBlocks: 0,
      brokenBlocks: 0,
      goodBlocks: 0,
      cementBagsUsed: 0,
      blocksPerBag: 0,
      sharePct: 0,
    });
  });

  weekProductions.forEach((p) => {
    const existing = prodByTypeMap.get(p.hcb_type_id) || {
      hcbTypeId: p.hcb_type_id,
      code: p.hcb_type_id,
      name: p.hcb_type_id,
      batches: 0,
      panels: 0,
      totalBlocks: 0,
      brokenBlocks: 0,
      goodBlocks: 0,
      cementBagsUsed: 0,
      blocksPerBag: 0,
      sharePct: 0,
    };
    existing.batches += 1;
    existing.panels += Number(p.total_panels) || 0;
    existing.totalBlocks += Number(p.total_blocks) || 0;
    existing.brokenBlocks += Number(p.broken_blocks) || 0;
    existing.goodBlocks += Number(p.good_blocks) || 0;
    existing.cementBagsUsed += Number(p.cement_bags_used) || 0;
    prodByTypeMap.set(p.hcb_type_id, existing);
  });

  const prodByType = Array.from(prodByTypeMap.values())
    .map((row) => ({
      ...row,
      blocksPerBag: row.cementBagsUsed > 0 ? row.goodBlocks / row.cementBagsUsed : 0,
      sharePct: prodGoodBlocks > 0 ? (row.goodBlocks / prodGoodBlocks) * 100 : 0,
    }))
    .filter((row) => row.batches > 0 || row.goodBlocks > 0);

  const prodByMachineMap = new Map<string, WeeklyProductionByMachine>();
  machines.forEach((m) => {
    prodByMachineMap.set(m.id, {
      machineId: m.id,
      code: m.code,
      name: m.name,
      batches: 0,
      panels: 0,
      totalBlocks: 0,
      brokenBlocks: 0,
      goodBlocks: 0,
      cementBagsUsed: 0,
    });
  });

  weekProductions.forEach((p) => {
    const existing = prodByMachineMap.get(p.machine_id) || {
      machineId: p.machine_id,
      code: p.machine_id,
      name: p.machine_id,
      batches: 0,
      panels: 0,
      totalBlocks: 0,
      brokenBlocks: 0,
      goodBlocks: 0,
      cementBagsUsed: 0,
    };
    existing.batches += 1;
    existing.panels += Number(p.total_panels) || 0;
    existing.totalBlocks += Number(p.total_blocks) || 0;
    existing.brokenBlocks += Number(p.broken_blocks) || 0;
    existing.goodBlocks += Number(p.good_blocks) || 0;
    existing.cementBagsUsed += Number(p.cement_bags_used) || 0;
    prodByMachineMap.set(p.machine_id, existing);
  });

  const prodByMachine = Array.from(prodByMachineMap.values()).filter(
    (row) => row.batches > 0 || row.goodBlocks > 0
  );

  // 2. SALES
  const weekSales = sales.filter((s) => {
    if (!inRange(s.date, weekStart, weekEnd)) return false;
    const itemQty =
      s.items && s.items.length > 0
        ? s.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0)
        : Number(s.quantity) || 0;
    const rev = getSaleNetRevenue(s);
    // Skip zero-quantity/zero-price advance deposit dummy placeholders
    return itemQty > 0 || rev > 0;
  });

  let totalBlocksSold = 0;
  let totalSalesRevenue = 0;
  const salesByTypeMap = new Map<
    string,
    { hcbTypeId: string; code: string; name: string; blocksSold: number; revenue: number }
  >();

  const ensureSaleType = (hcbTypeId: string) => {
    const existing = salesByTypeMap.get(hcbTypeId);
    if (existing) return existing;
    const matched = hcbTypes.find((t) => t.id === hcbTypeId);
    const created = {
      hcbTypeId,
      code: matched?.code || hcbTypeId,
      name: matched?.name || hcbTypeId,
      blocksSold: 0,
      revenue: 0,
    };
    salesByTypeMap.set(hcbTypeId, created);
    return created;
  };

  weekSales.forEach((s) => {
    const rev = getSaleNetRevenue(s);
    totalSalesRevenue += rev;

    if (s.items && s.items.length > 0) {
      const itemsRawRevenue = s.items.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0),
        0
      );
      s.items.forEach((it) => {
        const qty = Number(it.quantity) || 0;
        const rawLineTotal = qty * (Number(it.unit_price) || 0);
        const allocatedRev = itemsRawRevenue > 0 ? rev * (rawLineTotal / itemsRawRevenue) : 0;
        totalBlocksSold += qty;
        const entry = ensureSaleType(it.hcb_type_id || s.hcb_type_id);
        entry.blocksSold += qty;
        entry.revenue += allocatedRev;
      });
    } else {
      const qty = Number(s.quantity) || 0;
      totalBlocksSold += qty;
      const entry = ensureSaleType(s.hcb_type_id);
      entry.blocksSold += qty;
      entry.revenue += rev;
    }
  });

  const salesByType: WeeklySalesByType[] = Array.from(salesByTypeMap.values())
    .filter((row) => row.blocksSold > 0 || row.revenue > 0)
    .map((row) => ({
      ...row,
      avgSellingPrice: row.blocksSold > 0 ? row.revenue / row.blocksSold : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const weekPayments = payments.filter((p) => inRange(p.date, weekStart, weekEnd));
  const receiptCashCollected = weekPayments
    .filter((p) => isCashPaymentMethod(p.method))
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const receiptTransferCollected = weekPayments
    .filter((p) => isBankPaymentMethod(p.method))
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  // 2B. MANUAL VAT SALES (net of WHT, aligned with Bank Statement & Cash Book)
  const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  const weekManualVatSales = manualVatSales.filter((ms) => inRange(ms.date, weekStart, weekEnd));
  let manualVatRevenue = 0;
  let manualVatCashCollected = 0;
  let manualVatTransferCollected = 0;
  let manualVatAmountTotal = 0;
  weekManualVatSales.forEach((ms) => {
    const wht = ms.with_wht ? Number(ms.wht_amount) || 0 : 0;
    const netAmt = Math.max(0, round2((Number(ms.total_amount) || 0) - wht));
    manualVatRevenue += netAmt;
    if (ms.with_vat) {
      manualVatAmountTotal += Number(ms.vat_amount) || 0;
    }
    const acct = ms.deposit_account || "Cash";
    if (isCashPaymentMethod(acct)) {
      manualVatCashCollected += netAmt;
    } else if (isBankPaymentMethod(acct)) {
      manualVatTransferCollected += netAmt;
    }
  });
  manualVatRevenue = round2(manualVatRevenue);
  manualVatCashCollected = round2(manualVatCashCollected);
  manualVatTransferCollected = round2(manualVatTransferCollected);
  manualVatAmountTotal = round2(manualVatAmountTotal);

  const cashCollected = round2(receiptCashCollected + manualVatCashCollected);
  const transferCollected = round2(receiptTransferCollected + manualVatTransferCollected);
  const totalCollected = round2(cashCollected + transferCollected);
  const combinedSalesRevenue = round2(totalSalesRevenue + manualVatRevenue);

  const avgSellingPrice = totalBlocksSold > 0 ? totalSalesRevenue / totalBlocksSold : null;

  // 3. EXPENSES
  const weekExpenses = expenses.filter((e) => inRange(e.date, weekStart, weekEnd));
  const totalExpensesAmount = weekExpenses.reduce((sum, e) => sum + (Number(e.price) || 0), 0);
  let electricityAmount = 0;
  let landRentAmount = 0;
  let remainingExpensesAmount = 0;
  const expCatMap = new Map<string, { count: number; total: number }>();
  weekExpenses.forEach((e) => {
    const price = Number(e.price) || 0;
    if (isElectricityExpense(e)) {
      electricityAmount += price;
    } else if (isLandRentExpense(e)) {
      landRentAmount += price;
    } else {
      remainingExpensesAmount += price;
    }
    const cat = e.expense_type || "Other";
    const cur = expCatMap.get(cat) || { count: 0, total: 0 };
    expCatMap.set(cat, {
      count: cur.count + 1,
      total: cur.total + price,
    });
  });
  const expensesByCategory: WeeklyExpenseByCategory[] = Array.from(expCatMap.entries())
    .map(([category, d]) => ({
      category,
      count: d.count,
      total: d.total,
      sharePct: totalExpensesAmount > 0 ? (d.total / totalExpensesAmount) * 100 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // 4. CEMENT PURCHASES & OTHER MATERIAL PURCHASES
  const weekMaterials = materialPurchases.filter((m) => inRange(m.date, weekStart, weekEnd));
  const weekCement = weekMaterials.filter((m) =>
    (m.material_name || "").toLowerCase().includes("cement")
  );
  const weekOtherMaterials = weekMaterials.filter(
    (m) => !(m.material_name || "").toLowerCase().includes("cement")
  );

  const cementTotalBags = weekCement.reduce((sum, m) => {
    const q = Number(m.quantity) || 0;
    return sum + (m.unit === "Quintals" ? q * 2 : q);
  }, 0);
  const cementTotalCost = weekCement.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
  const cementPaid = weekCement.reduce((sum, m) => sum + getPurchasePaidAmount(m), 0);
  const cementBalance = Math.max(0, cementTotalCost - cementPaid);

  const otherMatCost = weekOtherMaterials.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
  const otherMatPaid = weekOtherMaterials.reduce((sum, m) => sum + getPurchasePaidAmount(m), 0);
  const otherMatBalance = Math.max(0, otherMatCost - otherMatPaid);

  // Weighted cement bag cost across the week, falling back to overall historical cement purchases
  // so weeks that consume prior-week cement inventory still reflect true cement cost per block.
  const allCementPurchases = materialPurchases.filter((m) =>
    (m.material_name || "").toLowerCase().includes("cement")
  );
  const allCementBags = allCementPurchases.reduce((sum, m) => {
    const q = Number(m.quantity) || 0;
    return sum + (m.unit === "Quintals" ? q * 2 : q);
  }, 0);
  const allCementCost = allCementPurchases.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
  const weekAvgCementCostPerBag = cementTotalBags > 0 ? cementTotalCost / cementTotalBags : null;
  const effectiveCementCostPerBag =
    weekAvgCementCostPerBag ?? (allCementBags > 0 ? allCementCost / allCementBags : null);

  // 5. LABOUR PAYMENTS
  // Weekly payroll entries store `week_start` & `week_end` for the production week;
  // fallback to payment `date` if `week_start` is absent.
  const weekLabour = labourPayments.filter((l) =>
    l.week_start ? inRange(l.week_start, weekStart, weekEnd) : inRange(l.date, weekStart, weekEnd)
  );

  let labourTotal = 0;
  let producePanelAmount = 0;
  let operatorsAmount = 0;
  let loadingAmount = 0;
  let unloadingAmount = 0;
  let officeAdminSalaryAmount = 0;
  let otherAmount = 0;

  const classifyLabour = (typeStr: string | undefined, amount: number) => {
    const typeLower = (typeStr || "").toLowerCase();
    if (typeLower.includes("produce") || (typeLower.includes("panel") && !typeLower.includes("guy"))) {
      producePanelAmount += amount;
    } else if (typeLower.includes("operator") || typeLower.includes("mixer")) {
      operatorsAmount += amount;
    } else if (typeLower.includes("loading") && !typeLower.includes("unloading")) {
      loadingAmount += amount;
    } else if (typeLower.includes("unloading")) {
      unloadingAmount += amount;
    } else if (
      typeLower.includes("office administration") ||
      typeLower.includes("office admin") ||
      typeLower.includes("admin salary")
    ) {
      officeAdminSalaryAmount += amount;
    } else {
      otherAmount += amount;
    }
  };

  weekLabour.forEach((p) => {
    const amt = Number(p.total_amount) || 0;
    labourTotal += amt;
    if (p.items && p.items.length > 0) {
      p.items.forEach((item) => {
        const itemTotal =
          Number(item.total) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
        classifyLabour(item.type, itemTotal);
      });
    } else {
      classifyLabour(p.labour_rate_type, amt);
    }
  });
  const factoryLabourAmount = Math.max(0, labourTotal - officeAdminSalaryAmount);

  // 6. PUMICE PURCHASES
  const weekPumice = pumicePurchases.filter((p) => inRange(p.date, weekStart, weekEnd));
  const pumiceTotalTrips = weekPumice.reduce((sum, p) => sum + (Number(p.quantity_trucks) || 1), 0);
  const pumiceTotalCost = weekPumice.reduce((sum, p) => sum + (Number(p.total_price) || 0), 0);
  const pumicePaid = weekPumice.reduce((sum, p) => sum + getPurchasePaidAmount(p), 0);
  const pumiceBalance = Math.max(0, pumiceTotalCost - pumicePaid);

  const pumiceMachineMap = new Map<string, WeeklyPumiceByMachine>();
  weekPumice.forEach((p) => {
    const mId = p.machine_id || "unassigned";
    const matchedMachine = machines.find((m) => m.id === p.machine_id);
    const label = matchedMachine
      ? `${matchedMachine.code} (${matchedMachine.name})`
      : p.machine_id === "other"
      ? "Shared / General Yard"
      : p.machine_id || "Unassigned";

    const existing = pumiceMachineMap.get(mId) || {
      machineId: mId,
      label,
      deliveries: 0,
      trips: 0,
      totalCost: 0,
      paidAmount: 0,
      balanceDue: 0,
    };
    const cost = Number(p.total_price) || 0;
    const paid = getPurchasePaidAmount(p);
    existing.deliveries += 1;
    existing.trips += Number(p.quantity_trucks) || 1;
    existing.totalCost += cost;
    existing.paidAmount += paid;
    existing.balanceDue = Math.max(0, existing.totalCost - existing.paidAmount);
    pumiceMachineMap.set(mId, existing);
  });
  const pumiceByMachine = Array.from(pumiceMachineMap.values()).sort((a, b) => b.trips - a.trips);

  // 6B. GOVERNMENT TAX PAYMENTS (from Tax & VAT Ledger)
  const weekTaxSettlements = taxSettlements.filter((ts) => inRange(ts.date, weekStart, weekEnd));
  const taxCost = weekTaxSettlements.reduce((sum, ts) => sum + (Number(ts.amount_paid) || 0), 0);

  // 6C. VAT PURCHASES (deduplicated against linked % of VAT and full expense rows in weekExpenses)
  const weekVatPurchases = vatPurchases.filter((vp) => inRange(vp.date, weekStart, weekEnd));
  const weekExpenseIds = new Set(weekExpenses.map((e) => e.id));
  const weekLinkedVatReturnPurchaseIds = new Set(
    weekExpenses
      .filter(
        (e) =>
          e.linked_vat_purchase_id &&
          e.expense_type === "% of VAT" &&
          e.payment_method === "Deducted from VAT Return"
      )
      .map((e) => e.linked_vat_purchase_id)
      .filter(Boolean) as string[]
  );
  const weekLinkedPurchaseExpenseIds = new Set(
    weekExpenses
      .filter(
        (e) =>
          e.linked_vat_purchase_id &&
          !(e.expense_type === "% of VAT" && e.payment_method === "Deducted from VAT Return")
      )
      .map((e) => e.linked_vat_purchase_id)
      .filter(Boolean) as string[]
  );
  let vatPurchasesPaidCount = 0;
  let vatPurchasesPaidOut = 0;
  let vatPurchasesReturned = 0;
  let vatPurchaseCost = 0;
  let vatPurchasesInputVatTotal = 0;
  weekVatPurchases.forEach((vp) => {
    vatPurchasesInputVatTotal += Number(vp.vat_amount) || 0;
    if (vp.payment_status === "Unpaid") return;
    const wht = vp.with_wht ? Number(vp.wht_amount) || 0 : 0;
    const netPaid = Math.max(0, round2((Number(vp.total_amount) || 0) - wht));
    if (netPaid <= 0) return;
    vatPurchasesPaidCount += 1;
    vatPurchasesPaidOut += netPaid;

    let returnedAmt = 0;
    if (vp.return_enabled) {
      const vatDeduction =
        vp.vat_deduction_amount !== undefined
          ? Number(vp.vat_deduction_amount) || 0
          : round2((Number(vp.vat_amount) || 0) * ((Number(vp.vat_deduction_pct) || 0) / 100));
      returnedAmt =
        vp.returned_amount !== undefined
          ? Number(vp.returned_amount) || 0
          : Math.max(0, round2(netPaid - vatDeduction));
      vatPurchasesReturned += returnedAmt;
    }

    const hasLinkedPurchaseExpense =
      Boolean(vp.is_expense) &&
      ((Boolean(vp.linked_purchase_expense_id) &&
        weekExpenseIds.has(vp.linked_purchase_expense_id!)) ||
        weekLinkedPurchaseExpenseIds.has(vp.id));
    if (hasLinkedPurchaseExpense) {
      // Full net paid purchase amount is already included inside weekExpenses.
      return;
    }

    const hasLinkedReturnExpense =
      (Boolean(vp.linked_expense_id) && weekExpenseIds.has(vp.linked_expense_id!)) ||
      weekLinkedVatReturnPurchaseIds.has(vp.id);
    if (vp.return_enabled && hasLinkedReturnExpense) {
      // The net fee (% of VAT) is already included inside weekExpenses via linked_vat_purchase_id.
      return;
    }
    vatPurchaseCost += Math.max(0, round2(netPaid - returnedAmt));
  });
  vatPurchasesPaidOut = round2(vatPurchasesPaidOut);
  vatPurchasesReturned = round2(vatPurchasesReturned);
  vatPurchaseCost = round2(vatPurchaseCost);
  vatPurchasesInputVatTotal = round2(vatPurchasesInputVatTotal);

  // 7. PROFIT OR LOSS
  const totalCosts = round2(
    cementTotalCost +
      pumiceTotalCost +
      otherMatCost +
      labourTotal +
      totalExpensesAmount +
      vatPurchaseCost +
      taxCost
  );
  const netProfitLoss = round2(combinedSalesRevenue - totalCosts);
  const isProfit = netProfitLoss >= 0;
  const marginPct = combinedSalesRevenue > 0 ? (netProfitLoss / combinedSalesRevenue) * 100 : null;

  // 8. UNIT ECONOMICS & TOTAL COST PER BLOCK
  const blocksPerPumiceTrip = pumiceTotalTrips > 0 ? prodGoodBlocks / pumiceTotalTrips : null;
  const totalBlocksPerPumiceTrip = pumiceTotalTrips > 0 ? prodTotalBlocks / pumiceTotalTrips : null;
  const cementBagsPerBlock = prodGoodBlocks > 0 ? prodCementBagsUsed / prodGoodBlocks : null;
  const cementKgPerBlock = prodGoodBlocks > 0 ? (prodCementBagsUsed * 50) / prodGoodBlocks : null;
  const blocksPerCementBag = prodCementBagsUsed > 0 ? prodGoodBlocks / prodCementBagsUsed : null;
  const labourPerBlock = prodGoodBlocks > 0 ? factoryLabourAmount / prodGoodBlocks : null;
  const officeAdminSalaryPerBlock =
    prodGoodBlocks > 0 ? officeAdminSalaryAmount / prodGoodBlocks : null;
  const electricityPerBlock = prodGoodBlocks > 0 ? electricityAmount / prodGoodBlocks : null;
  const landRentPerBlock = prodGoodBlocks > 0 ? landRentAmount / prodGoodBlocks : null;
  const expensePerBlock = prodGoodBlocks > 0 ? remainingExpensesAmount / prodGoodBlocks : null;
  const vatPurchasePerBlock =
    prodGoodBlocks > 0 && vatPurchaseCost > 0 ? vatPurchaseCost / prodGoodBlocks : null;
  const taxPerBlock = prodGoodBlocks > 0 ? taxCost / prodGoodBlocks : null;

  const cementCostPerBlock =
    prodGoodBlocks > 0
      ? effectiveCementCostPerBag !== null
        ? (prodCementBagsUsed * effectiveCementCostPerBag) / prodGoodBlocks
        : cementTotalCost / prodGoodBlocks
      : null;
  const pumiceCostPerBlock = prodGoodBlocks > 0 ? pumiceTotalCost / prodGoodBlocks : null;
  const otherMaterialCostPerBlock = prodGoodBlocks > 0 ? otherMatCost / prodGoodBlocks : null;

  const totalCostPerBlock =
    prodGoodBlocks > 0
      ? (cementCostPerBlock || 0) +
        (pumiceCostPerBlock || 0) +
        (otherMaterialCostPerBlock || 0) +
        (labourPerBlock || 0) +
        (officeAdminSalaryPerBlock || 0) +
        (electricityPerBlock || 0) +
        (landRentPerBlock || 0) +
        (expensePerBlock || 0) +
        (vatPurchasePerBlock || 0) +
        (taxPerBlock || 0)
      : null;

  const cashSpendPerBlock = prodGoodBlocks > 0 ? totalCosts / prodGoodBlocks : null;

  const profitPerBlock =
    avgSellingPrice !== null && totalCostPerBlock !== null
      ? avgSellingPrice - totalCostPerBlock
      : null;
  const sellingPriceMarginPct =
    avgSellingPrice !== null && avgSellingPrice > 0 && profitPerBlock !== null
      ? (profitPerBlock / avgSellingPrice) * 100
      : null;
  const isSellingPriceProfitable = profitPerBlock !== null ? profitPerBlock > 0 : null;
  const breakEvenSellingPrice = totalCostPerBlock;
  const targetPrice20PctMargin = totalCostPerBlock !== null ? totalCostPerBlock / 0.8 : null;

  // 9. COST MINIMIZATION ANALYSIS
  const driverCandidates: Array<{ label: string; labelAm: string; costPerBlock: number }> = [];
  if (totalCostPerBlock !== null && totalCostPerBlock > 0) {
    if ((cementCostPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Cement Usage",
        labelAm: "የሲሚንቶ አጠቃቀም",
        costPerBlock: cementCostPerBlock || 0,
      });
    }
    if ((pumiceCostPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Pumice Supply",
        labelAm: "የፑምሚስ አቅርቦት",
        costPerBlock: pumiceCostPerBlock || 0,
      });
    }
    if ((labourPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Labour Payroll",
        labelAm: "የጉልበት ደመወዝ",
        costPerBlock: labourPerBlock || 0,
      });
    }
    if ((officeAdminSalaryPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Office Administration Salary",
        labelAm: "የቢሮ አስተዳደር ደመወዝ",
        costPerBlock: officeAdminSalaryPerBlock || 0,
      });
    }
    if ((electricityPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Electricity",
        labelAm: "ኤሌክትሪክ",
        costPerBlock: electricityPerBlock || 0,
      });
    }
    if ((landRentPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Land Rent",
        labelAm: "የመሬት ኪራይ",
        costPerBlock: landRentPerBlock || 0,
      });
    }
    if ((expensePerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Factory Expenses",
        labelAm: "የፋብሪካ ወጪዎች",
        costPerBlock: expensePerBlock || 0,
      });
    }
    if ((otherMaterialCostPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Other Materials",
        labelAm: "ሌሎች ጥሬ ዕቃዎች",
        costPerBlock: otherMaterialCostPerBlock || 0,
      });
    }
    if ((taxPerBlock || 0) > 0) {
      driverCandidates.push({
        label: "Government Tax",
        labelAm: "የመንግስት ታክስ",
        costPerBlock: taxPerBlock || 0,
      });
    }
  }
  driverCandidates.sort((a, b) => b.costPerBlock - a.costPerBlock);
  const topDriverRaw = driverCandidates[0] || null;
  const topCostDriver =
    topDriverRaw && totalCostPerBlock && totalCostPerBlock > 0
      ? {
          label: topDriverRaw.label,
          labelAm: topDriverRaw.labelAm,
          costPerBlock: topDriverRaw.costPerBlock,
          sharePct: (topDriverRaw.costPerBlock / totalCostPerBlock) * 100,
        }
      : null;

  const breakageWasteCost =
    prodBrokenBlocks > 0 && totalCostPerBlock !== null
      ? prodBrokenBlocks * totalCostPerBlock
      : null;

  const topExpRaw = expensesByCategory[0] || null;
  const topExpenseCategory = topExpRaw
    ? {
        category: topExpRaw.category,
        total: topExpRaw.total,
        sharePct: topExpRaw.sharePct,
        perBlock: prodGoodBlocks > 0 ? topExpRaw.total / prodGoodBlocks : null,
      }
    : null;

  // Fixed-cost dilution check (+15% good blocks output spreads expenses & weekly operator pay)
  const scaleTargetGoodBlocks = prodGoodBlocks > 0 ? Math.round(prodGoodBlocks * 1.15) : null;
  let projectedTotalCostPerBlockAtScale: number | null = null;
  if (scaleTargetGoodBlocks && scaleTargetGoodBlocks > 0 && totalCostPerBlock !== null) {
    // Variable costs per block (cement, pumice, piece-rate panel/loading) remain constant per block;
    // Semi-fixed costs (factory expenses + fixed operators/panel guy/other pay) dilute across +15% volume.
    const fixedLabour = Math.max(0, labourTotal - producePanelAmount - loadingAmount - unloadingAmount);
    const variableLabourPerBlock =
      prodGoodBlocks > 0 ? (producePanelAmount + loadingAmount + unloadingAmount) / prodGoodBlocks : 0;
    const variablePerBlock =
      (cementCostPerBlock || 0) +
      (pumiceCostPerBlock || 0) +
      (otherMaterialCostPerBlock || 0) +
      variableLabourPerBlock;
    const dilutedFixedPerBlock = (totalExpensesAmount + taxCost + fixedLabour) / scaleTargetGoodBlocks;
    projectedTotalCostPerBlockAtScale = variablePerBlock + dilutedFixedPerBlock;
  }

  const tips: CostMinimizationTip[] = [];
  const periodUnitEn =
    periodMode === "monthly"
      ? "mo"
      : periodMode === "term"
      ? "term"
      : periodMode === "yearly"
      ? "yr"
      : "wk";
  const periodUnitAm =
    periodMode === "monthly"
      ? "ወር"
      : periodMode === "term"
      ? "ተርም"
      : periodMode === "yearly"
      ? "ዓመት"
      : "ሳምንት";
  const periodNounEn =
    periodMode === "monthly"
      ? "this month"
      : periodMode === "term"
      ? "this term"
      : periodMode === "yearly"
      ? "this year"
      : "this week";
  const periodNounAm =
    periodMode === "monthly"
      ? "በዚህ ወር"
      : periodMode === "term"
      ? "በዚህ ተርም"
      : periodMode === "yearly"
      ? "በዚህ ዓመት"
      : "በዚህ ሳምንት";

  if (prodBrokenBlocks > 0 && breakageWasteCost !== null) {
    const saveHalf = breakageWasteCost * 0.5;
    tips.push({
      title: "Cut Block Breakage Waste",
      titleAm: "የተሰበሩ ብሎኬቶች ብክነትን ቀንስ",
      impact: `-${Math.round(prodBrokenBlocks / 2).toLocaleString("en-US")} broken blk (~Br ${Math.round(saveHalf).toLocaleString("en-US")}/${periodUnitEn} saved)`,
      impactAm: `-${Math.round(prodBrokenBlocks / 2).toLocaleString("en-US")} የተሰበሩ (~ብር ${Math.round(saveHalf).toLocaleString("en-US")}/${periodUnitAm} ይቆጥባል)`,
      action: `${prodBrokenBlocks.toLocaleString("en-US")} broken blocks (${prodBreakageRatePct.toFixed(1)}% rate) wasted ~Br ${Math.round(breakageWasteCost).toLocaleString("en-US")}. Improve curing moisture, board leveling, and stacking care to cut breakage by half.`,
      actionAm: `${prodBrokenBlocks.toLocaleString("en-US")} የተሰበሩ ብሎኬቶች (${prodBreakageRatePct.toFixed(1)}%) በግምት ብር ${Math.round(breakageWasteCost).toLocaleString("en-US")} አባክነዋል። የውሃ ማጠጣት፣ የፓሌት/ቦርድ ደረጃ እና አደራደርን በማሻሻል ስብራትን በግማሽ ይቀንሱ።`,
    });
  }

  if (topCostDriver) {
    tips.push({
      title: `Primary Cost Driver: ${topCostDriver.label}`,
      titleAm: `ዋናው የወጪ ምንጭ፡ ${topCostDriver.labelAm || topCostDriver.label}`,
      impact: `${topCostDriver.sharePct.toFixed(1)}% of unit cost (Br ${topCostDriver.costPerBlock.toFixed(2)}/blk)`,
      impactAm: `ከአንድ ብሎክ ወጪ ${topCostDriver.sharePct.toFixed(1)}% (ብር ${topCostDriver.costPerBlock.toFixed(2)}/ብሎክ)`,
      action:
        topCostDriver.label === "Cement Usage"
          ? `Optimize mix dosing and moisture curing to push yield higher${blocksPerCementBag ? ` (currently ${blocksPerCementBag.toFixed(1)} blk/bag)` : ""} and lock in bulk cement rates${effectiveCementCostPerBag ? ` (currently Br ${Math.round(effectiveCementCostPerBag).toLocaleString("en-US")}/bag)` : ""}.`
          : topCostDriver.label === "Pumice Supply"
          ? `Maximize full truckload compaction and machine output per pumice trip${blocksPerPumiceTrip ? ` (currently ${Math.round(blocksPerPumiceTrip).toLocaleString("en-US")} blk/trip)` : ""}.`
          : topCostDriver.label === "Labour Payroll"
          ? "Reduce overtime/idle shifts by batching production runs cleanly and keeping daily M1 cement usage >= 25 bags."
          : "Audit and schedule maintenance/fuel runs proactively to reduce emergency spending.",
      actionAm:
        topCostDriver.label === "Cement Usage"
          ? `የሲሚንቶና የፑምሚስ ድብልቅ መጠን እና ውሃ ማጠጣትን በማስተካከል ምርታማነትን ያሳድጉ${blocksPerCementBag ? ` (አሁን ${blocksPerCementBag.toFixed(1)} ብሎክ/ከረጢት)` : ""} እንዲሁም የሲሚንቶ ግዢ ዋጋን በጅምላ ይቀንሱ${effectiveCementCostPerBag ? ` (አሁን ብር ${Math.round(effectiveCementCostPerBag).toLocaleString("en-US")}/ከረጢት)` : ""}።`
          : topCostDriver.label === "Pumice Supply"
          ? `በአንድ የፑምሚስ መኪና የሚወጣውን የብሎክ መጠን ለመጨመር ሙሉ ጭነትና የማሽን ብቃትን ያረጋግጡ${blocksPerPumiceTrip ? ` (አሁን ${Math.round(blocksPerPumiceTrip).toLocaleString("en-US")} ብሎክ/መኪና)` : ""}።`
          : topCostDriver.label === "Labour Payroll"
          ? "ምርትን በዕቅድ በማከናወን እና የM1 ዕለታዊ የሲሚንቶ አጠቃቀም >= 25 ከረጢት እንዲሆን በማድረግ ትርፍ ሰዓትና ስራ-ፈት ክፍያን ይቀንሱ።"
          : "ድንገተኛ ወጪዎችን ለመቀነስ የጥገና እና የነዳጅ አጠቃቀምን አስቀድመው በዕቅድ ይቆጣጠሩ።",
    });
  }

  if (topExpenseCategory && topExpenseCategory.total > 0) {
    tips.push({
      title: `Control Top Overhead: ${topExpenseCategory.category}`,
      titleAm: `ከፍተኛውን ወጪ ይቆጣጠሩ፡ ${topExpenseCategory.category}`,
      impact: `${topExpenseCategory.sharePct.toFixed(1)}% of expenses${topExpenseCategory.perBlock !== null ? ` (Br ${topExpenseCategory.perBlock.toFixed(2)}/blk)` : ""}`,
      impactAm: `ከወጪዎች ${topExpenseCategory.sharePct.toFixed(1)}%${topExpenseCategory.perBlock !== null ? ` (ብር ${topExpenseCategory.perBlock.toFixed(2)}/ብሎክ)` : ""}`,
      action: `${topExpenseCategory.category} totaled Br ${Math.round(topExpenseCategory.total).toLocaleString("en-US")} ${periodNounEn}. Track usage per batch or negotiate vendor rates to trim overhead.`,
      actionAm: `${topExpenseCategory.category} ${periodNounAm} ጠቅላላ ብር ${Math.round(topExpenseCategory.total).toLocaleString("en-US")} ወጪ አስከትሏል። በየምርት ዙር አጠቃቀሙን በመከታተል ወይም ከአቅራቢዎች ጋር በመደራደር ወጪውን ይቀንሱ።`,
    });
  }

  if (
    projectedTotalCostPerBlockAtScale !== null &&
    totalCostPerBlock !== null &&
    totalCostPerBlock - projectedTotalCostPerBlockAtScale > 0.05 &&
    scaleTargetGoodBlocks !== null
  ) {
    const unitDrop = totalCostPerBlock - projectedTotalCostPerBlockAtScale;
    tips.push({
      title: "Spread Fixed Costs via Higher Output (+15%)",
      titleAm: "ምርትን በ15% በመጨመር ቋሚ ወጪን ይቀንሱ",
      impact: `-Br ${unitDrop.toFixed(2)}/blk unit cost (down to Br ${projectedTotalCostPerBlockAtScale.toFixed(2)}/blk)`,
      impactAm: `-ብር ${unitDrop.toFixed(2)}/ብሎክ ወጪ ይቀንሳል (ወደ ብር ${projectedTotalCostPerBlockAtScale.toFixed(2)}/ብሎክ)`,
      action: `Producing ${scaleTargetGoodBlocks.toLocaleString("en-US")} good blocks instead of ${prodGoodBlocks.toLocaleString("en-US")} spreads fixed expenses and operator pay over more blocks without raising overhead.`,
      actionAm: `ከ${prodGoodBlocks.toLocaleString("en-US")} ይልቅ ${scaleTargetGoodBlocks.toLocaleString("en-US")} ጤናማ ብሎኬቶችን ማምረት ቋሚ የፋብሪካ ወጪዎችን እና የኦፕሬተር ክፍያን በብዙ ብሎኮች ላይ በማከፋፈል የአንዱን ብሎክ ወጪ ይቀንሳል።`,
    });
  }

  if (isSellingPriceProfitable === false && breakEvenSellingPrice !== null && avgSellingPrice !== null) {
    const shortfall = breakEvenSellingPrice - avgSellingPrice;
    tips.push({
      title: "Adjust Selling Price Above Break-Even",
      titleAm: "የሽያጭ ዋጋን ከወጪ በላይ ያስተካክሉ",
      impact: `+Br ${shortfall.toFixed(2)}/blk needed just to break even`,
      impactAm: `ኪሳራ ለማስቀረት ቢያንስ +ብር ${shortfall.toFixed(2)}/ብሎክ መጨመር ያስፈልጋል`,
      action: `Current avg selling price (Br ${avgSellingPrice.toFixed(2)}) is below total cost (Br ${breakEvenSellingPrice.toFixed(2)}). Raise price above Br ${breakEvenSellingPrice.toFixed(2)} (target Br ${targetPrice20PctMargin?.toFixed(2)} for 20% margin) or cut unit costs.`,
      actionAm: `የአሁኑ አማካይ የሽያጭ ዋጋ (ብር ${avgSellingPrice.toFixed(2)}) ከጠቅላላ ወጪ (ብር ${breakEvenSellingPrice.toFixed(2)}) በታች ነው። ዋጋውን ከብር ${breakEvenSellingPrice.toFixed(2)} በላይ ያሳድጉ (ለ20% ትርፍ ዒላማ ብር ${targetPrice20PctMargin?.toFixed(2)}) ወይም የማምረቻ ወጪን ይቀንሱ።`,
    });
  }

  return {
    weekStart,
    weekEnd,
    profitLoss: {
      revenue: combinedSalesRevenue,
      blockSalesRevenue: totalSalesRevenue,
      manualVatRevenue,
      cementPurchaseCost: cementTotalCost,
      pumicePurchaseCost: pumiceTotalCost,
      otherMaterialPurchaseCost: otherMatCost,
      labourCost: labourTotal,
      expenseCost: totalExpensesAmount,
      vatPurchaseCost,
      taxCost,
      totalCosts,
      netProfitLoss,
      isProfit,
      marginPct,
    },
    unitEconomics: {
      blocksPerPumiceTrip,
      totalBlocksPerPumiceTrip,
      cementBagsPerBlock,
      cementKgPerBlock,
      blocksPerCementBag,
      effectiveCementCostPerBag,
      cementCostPerBlock,
      pumiceCostPerBlock,
      otherMaterialCostPerBlock,
      labourPerBlock,
      officeAdminSalaryPerBlock,
      electricityPerBlock,
      landRentPerBlock,
      expensePerBlock,
      vatPurchasePerBlock,
      taxPerBlock,
      totalCostPerBlock,
      cashSpendPerBlock,
      avgSellingPrice,
      profitPerBlock,
      sellingPriceMarginPct,
      isSellingPriceProfitable,
      breakEvenSellingPrice,
      targetPrice20PctMargin,
    },
    costMinimization: {
      topCostDriver,
      breakageLossBlocks: prodBrokenBlocks,
      breakageWasteCost,
      topExpenseCategory,
      scaleTargetGoodBlocks,
      projectedTotalCostPerBlockAtScale,
      tips,
    },
    production: {
      batchesCount: weekProductions.length,
      totalPanels: prodTotalPanels,
      totalBlocks: prodTotalBlocks,
      brokenBlocks: prodBrokenBlocks,
      goodBlocks: prodGoodBlocks,
      breakageRatePct: prodBreakageRatePct,
      cementBagsUsed: prodCementBagsUsed,
      byType: prodByType,
      byMachine: prodByMachine,
      records: weekProductions,
    },
    sales: {
      invoicesCount: weekSales.length,
      blocksSold: totalBlocksSold,
      totalRevenue: combinedSalesRevenue,
      avgSellingPrice,
      cashCollected,
      transferCollected,
      totalCollected,
      byType: salesByType,
      records: weekSales,
    },
    expenses: {
      count: weekExpenses.length,
      totalAmount: totalExpensesAmount,
      electricityAmount,
      landRentAmount,
      remainingAmount: remainingExpensesAmount,
      byCategory: expensesByCategory,
      records: weekExpenses,
    },
    cementPurchases: {
      deliveriesCount: weekCement.length,
      totalBags: cementTotalBags,
      totalQuintals: cementTotalBags / 2,
      totalCost: cementTotalCost,
      paidAmount: cementPaid,
      balanceDue: cementBalance,
      avgCostPerBag: weekAvgCementCostPerBag,
      records: weekCement,
    },
    otherMaterialPurchases: {
      deliveriesCount: weekOtherMaterials.length,
      totalCost: otherMatCost,
      paidAmount: otherMatPaid,
      balanceDue: otherMatBalance,
      records: weekOtherMaterials,
    },
    labourPayments: {
      paymentsCount: weekLabour.length,
      totalAmount: labourTotal,
      factoryLabourAmount,
      officeAdminSalaryAmount,
      producePanelAmount,
      operatorsAmount,
      loadingAmount,
      unloadingAmount,
      otherAmount,
      records: weekLabour,
    },
    pumicePurchases: {
      deliveriesCount: weekPumice.length,
      totalTrips: pumiceTotalTrips,
      totalCost: pumiceTotalCost,
      paidAmount: pumicePaid,
      balanceDue: pumiceBalance,
      avgCostPerTrip: pumiceTotalTrips > 0 ? pumiceTotalCost / pumiceTotalTrips : null,
      byMachine: pumiceByMachine,
      records: weekPumice,
    },
    taxSettlements: {
      count: weekTaxSettlements.length,
      totalAmount: taxCost,
      records: weekTaxSettlements,
    },
    manualVatSales: {
      count: weekManualVatSales.length,
      netRevenue: manualVatRevenue,
      cashCollected: manualVatCashCollected,
      transferCollected: manualVatTransferCollected,
      vatAmount: manualVatAmountTotal,
      records: weekManualVatSales,
    },
    vatPurchases: {
      count: weekVatPurchases.length,
      paidCount: vatPurchasesPaidCount,
      paidOutAmount: vatPurchasesPaidOut,
      returnedAmount: vatPurchasesReturned,
      netCost: vatPurchaseCost,
      inputVatTotal: vatPurchasesInputVatTotal,
      records: weekVatPurchases,
    },
  };
}

export function getCurrentSundayWeek(): { weekStart: string; weekEnd: string } {
  const res = getSundayToSaturdayWeek(isoDate(new Date()));
  return { weekStart: res.sundayISO, weekEnd: res.saturdayISO };
}

export type ComparisonDirection = "improved" | "worsened" | "unchanged" | "no_data";

export type WeeklyComparisonMetricKey =
  | "blocksPerPumiceTrip"
  | "cementCostPerBlock"
  | "totalCostPerBlock"
  | "netProfitLoss"
  | "avgSellingPrice"
  | "goodBlocks"
  | "revenue"
  | "breakageRatePct";

export interface WeeklyComparisonMetric {
  key: WeeklyComparisonMetricKey;
  label: string;
  labelAm?: string;
  unitKind: "blocks" | "currency" | "currency_decimal" | "percent";
  higherIsBetter: boolean;
  currentValue: number | null;
  previousValue: number | null;
  delta: number | null;
  pctChange: number | null;
  status: ComparisonDirection;
}

export interface WeeklyComparisonSummary {
  previousWeekStart: string;
  previousWeekEnd: string;
  hasPreviousData: boolean;
  metrics: WeeklyComparisonMetric[];
  byKey: Record<WeeklyComparisonMetricKey, WeeklyComparisonMetric>;
}

export function hasWeeklyReportActivity(report: WeeklyReportSummary): boolean {
  return (
    report.production.batchesCount > 0 ||
    report.sales.invoicesCount > 0 ||
    report.expenses.count > 0 ||
    report.cementPurchases.deliveriesCount > 0 ||
    report.otherMaterialPurchases.deliveriesCount > 0 ||
    report.pumicePurchases.deliveriesCount > 0 ||
    report.labourPayments.paymentsCount > 0 ||
    report.taxSettlements.count > 0 ||
    report.manualVatSales.count > 0 ||
    report.vatPurchases.count > 0
  );
}

function buildComparisonMetric(params: {
  key: WeeklyComparisonMetricKey;
  label: string;
  labelAm?: string;
  unitKind: WeeklyComparisonMetric["unitKind"];
  higherIsBetter: boolean;
  currentValue: number | null;
  previousValue: number | null;
}): WeeklyComparisonMetric {
  const { key, label, labelAm, unitKind, higherIsBetter, currentValue, previousValue } = params;
  if (currentValue === null || previousValue === null) {
    return {
      key,
      label,
      labelAm,
      unitKind,
      higherIsBetter,
      currentValue,
      previousValue,
      delta: null,
      pctChange: null,
      status: "no_data",
    };
  }
  const delta = currentValue - previousValue;
  const pctChange = previousValue !== 0 ? (delta / Math.abs(previousValue)) * 100 : null;
  let status: ComparisonDirection = "unchanged";
  if (Math.abs(delta) >= 0.005) {
    const isBetter = higherIsBetter ? delta > 0 : delta < 0;
    status = isBetter ? "improved" : "worsened";
  }
  return {
    key,
    label,
    labelAm,
    unitKind,
    higherIsBetter,
    currentValue,
    previousValue,
    delta,
    pctChange,
    status,
  };
}

export function computeWeekOverWeekComparison(
  current: WeeklyReportSummary,
  previous: WeeklyReportSummary,
  periodMode: ReportPeriodMode = "weekly"
): WeeklyComparisonSummary {
  const hasPreviousData = hasWeeklyReportActivity(previous);
  const hasCurrentData = hasWeeklyReportActivity(current);

  const netLabelEn =
    periodMode === "monthly"
      ? "Net Monthly Profit / Loss"
      : periodMode === "term"
      ? "Net Term Profit / Loss"
      : periodMode === "yearly"
      ? "Net Yearly Profit / Loss"
      : "Net Weekly Profit / Loss";
  const netLabelAm =
    periodMode === "monthly"
      ? "የወሩ ንጹህ ትርፍ / ኪሳራ"
      : periodMode === "term"
      ? "የተርሙ ንጹህ ትርፍ / ኪሳራ"
      : periodMode === "yearly"
      ? "የዓመቱ ንጹህ ትርፍ / ኪሳራ"
      : "የሳምንቱ ንጹህ ትርፍ / ኪሳራ";

  const metrics: WeeklyComparisonMetric[] = [
    buildComparisonMetric({
      key: "blocksPerPumiceTrip",
      label: "1 Trip Pumice Yield (Blocks / Trip)",
      labelAm: "የ1 መኪና ፑምሚስ ምርት (ብሎክ / መኪና)",
      unitKind: "blocks",
      higherIsBetter: true,
      currentValue: current.unitEconomics.blocksPerPumiceTrip,
      previousValue: previous.unitEconomics.blocksPerPumiceTrip,
    }),
    buildComparisonMetric({
      key: "cementCostPerBlock",
      label: "Cement Cost / Block",
      labelAm: "የሲሚንቶ ወጪ / ብሎክ",
      unitKind: "currency_decimal",
      higherIsBetter: false,
      currentValue: current.unitEconomics.cementCostPerBlock,
      previousValue: previous.unitEconomics.cementCostPerBlock,
    }),
    buildComparisonMetric({
      key: "totalCostPerBlock",
      label: "Total Cost / Block",
      labelAm: "ጠቅላላ ወጪ / ብሎክ",
      unitKind: "currency_decimal",
      higherIsBetter: false,
      currentValue: current.unitEconomics.totalCostPerBlock,
      previousValue: previous.unitEconomics.totalCostPerBlock,
    }),
    buildComparisonMetric({
      key: "netProfitLoss",
      label: netLabelEn,
      labelAm: netLabelAm,
      unitKind: "currency",
      higherIsBetter: true,
      currentValue: hasCurrentData ? current.profitLoss.netProfitLoss : null,
      previousValue: hasPreviousData ? previous.profitLoss.netProfitLoss : null,
    }),
    buildComparisonMetric({
      key: "avgSellingPrice",
      label: "Avg Selling Price / Block",
      labelAm: "አማካይ የሽያጭ ዋጋ / ብሎክ",
      unitKind: "currency_decimal",
      higherIsBetter: true,
      currentValue: current.unitEconomics.avgSellingPrice,
      previousValue: previous.unitEconomics.avgSellingPrice,
    }),
    buildComparisonMetric({
      key: "goodBlocks",
      label: "Good Blocks Produced",
      labelAm: "የተመረቱ ጤናማ ብሎኬቶች",
      unitKind: "blocks",
      higherIsBetter: true,
      currentValue: hasCurrentData ? current.production.goodBlocks : null,
      previousValue: hasPreviousData ? previous.production.goodBlocks : null,
    }),
    buildComparisonMetric({
      key: "revenue",
      label: "Sales Revenue",
      labelAm: "የሽያጭ ገቢ",
      unitKind: "currency",
      higherIsBetter: true,
      currentValue: hasCurrentData ? current.profitLoss.revenue : null,
      previousValue: hasPreviousData ? previous.profitLoss.revenue : null,
    }),
    buildComparisonMetric({
      key: "breakageRatePct",
      label: "Breakage Rate (%)",
      labelAm: "የተሰበሩ ብሎኬቶች መጠን (%)",
      unitKind: "percent",
      higherIsBetter: false,
      currentValue: current.production.totalBlocks > 0 ? current.production.breakageRatePct : null,
      previousValue: previous.production.totalBlocks > 0 ? previous.production.breakageRatePct : null,
    }),
  ];

  const byKey = metrics.reduce((acc, m) => {
    acc[m.key] = m;
    return acc;
  }, {} as Record<WeeklyComparisonMetricKey, WeeklyComparisonMetric>);

  return {
    previousWeekStart: previous.weekStart,
    previousWeekEnd: previous.weekEnd,
    hasPreviousData,
    metrics,
    byKey,
  };
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(csvCell).join(",");
}

function roundCsvNumber(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return "";
  return val.toFixed(decimals);
}

export function buildWeeklyReportCsv(
  report: WeeklyReportSummary,
  comparison: WeeklyComparisonSummary,
  companyName: string,
  periodMode: ReportPeriodMode = "weekly",
  periodLabel?: string
): string {
  const lines: string[] = [];

  const titlePrefix =
    periodMode === "monthly"
      ? "MONTHLY"
      : periodMode === "term"
      ? "TERM"
      : periodMode === "yearly"
      ? "YEARLY"
      : "WEEKLY";
  const periodTitleWord =
    periodMode === "monthly"
      ? "Month"
      : periodMode === "term"
      ? "Term"
      : periodMode === "yearly"
      ? "Year"
      : "Week";
  const comparisonHeading =
    periodMode === "weekly"
      ? "3. WEEK-OVER-WEEK COMPARISON"
      : periodMode === "monthly"
      ? "3. MONTH-OVER-MONTH COMPARISON"
      : periodMode === "term"
      ? "3. TERM-OVER-TERM COMPARISON"
      : "3. YEAR-OVER-YEAR COMPARISON";

  lines.push(csvRow([`${titlePrefix} FACTORY REPORT`, companyName]));
  lines.push(
    csvRow([
      periodMode === "weekly" ? "Reporting Week (Sun-Sat)" : `Reporting ${periodTitleWord}`,
      periodLabel ? `${periodLabel} (${report.weekStart} to ${report.weekEnd})` : `${report.weekStart} to ${report.weekEnd}`,
    ])
  );
  lines.push(
    csvRow([
      `Previous ${periodTitleWord} (Comparison)`,
      `${comparison.previousWeekStart} to ${comparison.previousWeekEnd}`,
    ])
  );
  lines.push("");

  // 1. Profit or Loss
  lines.push(csvRow([`1. ${titlePrefix} PROFIT OR LOSS`]));
  lines.push(csvRow(["Component", "Activity", "Amount (ETB)"]));
  lines.push(
    csvRow([
      "Sales Revenue (+)",
      `${report.sales.blocksSold} blocks (${report.sales.invoicesCount} invoices)`,
      roundCsvNumber(report.profitLoss.blockSalesRevenue),
    ])
  );
  if (report.profitLoss.manualVatRevenue > 0) {
    lines.push(
      csvRow([
        "Manual VAT Sales (+)",
        `${report.manualVatSales.count} VAT entries`,
        roundCsvNumber(report.profitLoss.manualVatRevenue),
      ])
    );
  }
  lines.push(
    csvRow([
      "Cement Purchases (-)",
      `${report.cementPurchases.totalBags} bags (${report.cementPurchases.totalQuintals.toFixed(1)} Qtl)`,
      roundCsvNumber(-report.profitLoss.cementPurchaseCost),
    ])
  );
  lines.push(
    csvRow([
      "Pumice Purchases (-)",
      `${report.pumicePurchases.totalTrips} trips`,
      roundCsvNumber(-report.profitLoss.pumicePurchaseCost),
    ])
  );
  lines.push(
    csvRow([
      "Other Material Purchases (-)",
      `${report.otherMaterialPurchases.deliveriesCount} deliveries`,
      roundCsvNumber(-report.profitLoss.otherMaterialPurchaseCost),
    ])
  );
  lines.push(
    csvRow([
      "Labour Payments (-)",
      `${report.labourPayments.paymentsCount} payroll entries`,
      roundCsvNumber(-report.profitLoss.labourCost),
    ])
  );
  lines.push(
    csvRow([
      "Factory Expenses (-)",
      `${report.expenses.count} expense entries`,
      roundCsvNumber(-report.profitLoss.expenseCost),
    ])
  );
  if (report.profitLoss.vatPurchaseCost > 0) {
    lines.push(
      csvRow([
        "VAT Purchases (-)",
        `${report.vatPurchases.paidCount} paid VAT purchases`,
        roundCsvNumber(-report.profitLoss.vatPurchaseCost),
      ])
    );
  }
  lines.push(
    csvRow([
      "Government Tax (-)",
      `${report.taxSettlements.count} tax payments`,
      roundCsvNumber(-report.profitLoss.taxCost),
    ])
  );
  lines.push(
    csvRow([
      "Total Weekly Costs",
      "",
      roundCsvNumber(report.profitLoss.totalCosts),
    ])
  );
  lines.push(
    csvRow([
      report.profitLoss.isProfit ? "Net Weekly Profit" : "Net Weekly Loss",
      report.profitLoss.marginPct !== null ? `${report.profitLoss.marginPct.toFixed(1)}% margin` : "",
      roundCsvNumber(report.profitLoss.netProfitLoss),
    ])
  );
  lines.push("");

  // 2. Unit Economics & Selling Price Check
  lines.push(csvRow(["2. UNIT ECONOMICS & SELLING PRICE PROFITABILITY"]));
  lines.push(csvRow(["Metric", "Value", "Unit / Notes"]));
  lines.push(
    csvRow([
      "1 Trip Pumice Produces",
      report.unitEconomics.blocksPerPumiceTrip !== null
        ? Math.round(report.unitEconomics.blocksPerPumiceTrip)
        : "",
      "good blocks / trip",
    ])
  );
  lines.push(
    csvRow([
      "Cement Usage / Block",
      roundCsvNumber(report.unitEconomics.cementBagsPerBlock, 3),
      report.unitEconomics.cementKgPerBlock !== null
        ? `bags (${report.unitEconomics.cementKgPerBlock.toFixed(2)} kg/blk)`
        : "bags",
    ])
  );
  lines.push(
    csvRow([
      "Cement Cost / Block",
      roundCsvNumber(report.unitEconomics.cementCostPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Pumice Cost / Block",
      roundCsvNumber(report.unitEconomics.pumiceCostPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Labour / Block",
      roundCsvNumber(report.unitEconomics.labourPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Salary / Block (Office Admin)",
      roundCsvNumber(report.unitEconomics.officeAdminSalaryPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Electricity / Block",
      roundCsvNumber(report.unitEconomics.electricityPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Land Rent / Block",
      roundCsvNumber(report.unitEconomics.landRentPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Expense / Block",
      roundCsvNumber(report.unitEconomics.expensePerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Tax / Block",
      roundCsvNumber(report.unitEconomics.taxPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Total Cost / Block",
      roundCsvNumber(report.unitEconomics.totalCostPerBlock),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Avg Selling Price (Sales)",
      roundCsvNumber(report.unitEconomics.avgSellingPrice),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Profit / Loss per Block",
      roundCsvNumber(report.unitEconomics.profitPerBlock),
      report.unitEconomics.isSellingPriceProfitable === true
        ? "PROFITABLE"
        : report.unitEconomics.isSellingPriceProfitable === false
        ? "NOT PROFITABLE"
        : "PENDING DATA",
    ])
  );
  lines.push(
    csvRow([
      "Break-Even Selling Price",
      roundCsvNumber(report.unitEconomics.breakEvenSellingPrice),
      "ETB / block",
    ])
  );
  lines.push(
    csvRow([
      "Target Price (20% Margin)",
      roundCsvNumber(report.unitEconomics.targetPrice20PctMargin),
      "ETB / block",
    ])
  );
  lines.push("");

  // 3. Period Comparison
  lines.push(csvRow([comparisonHeading]));
  lines.push(
    csvRow([
      "Metric",
      `Current ${periodTitleWord}`,
      `Previous ${periodTitleWord}`,
      "Change",
      "% Change",
      "Status",
    ])
  );
  comparison.metrics.forEach((m) => {
    const decimals = m.unitKind === "blocks" ? 0 : 2;
    lines.push(
      csvRow([
        m.label,
        roundCsvNumber(m.currentValue, decimals),
        roundCsvNumber(m.previousValue, decimals),
        roundCsvNumber(m.delta, decimals),
        m.pctChange !== null ? `${m.pctChange.toFixed(1)}%` : "",
        m.status.toUpperCase(),
      ])
    );
  });
  lines.push("");

  // 4. Production by HCB Type
  lines.push(csvRow(["4. PRODUCTION BY HCB TYPE"]));
  lines.push(csvRow(["HCB Type", "Batches", "Panels", "Good Blocks", "Broken Blocks", "Cement (Bags)", "Blocks / Bag"]));
  report.production.byType.forEach((row) => {
    lines.push(
      csvRow([
        row.code,
        row.batches,
        row.panels,
        row.goodBlocks,
        row.brokenBlocks,
        row.cementBagsUsed,
        row.blocksPerBag.toFixed(1),
      ])
    );
  });
  lines.push("");

  // 5. Sales by HCB Type
  lines.push(csvRow(["5. SALES BY HCB TYPE"]));
  lines.push(csvRow(["HCB Type", "Blocks Sold", "Revenue (ETB)", "Avg Price / Block (ETB)"]));
  report.sales.byType.forEach((row) => {
    lines.push(
      csvRow([
        row.code,
        row.blocksSold,
        roundCsvNumber(row.revenue),
        roundCsvNumber(row.avgSellingPrice),
      ])
    );
  });
  lines.push(
    csvRow([
      "Collections Breakdown",
      `Cash: ${roundCsvNumber(report.sales.cashCollected)} | Transfer: ${roundCsvNumber(report.sales.transferCollected)}`,
      roundCsvNumber(report.sales.totalCollected),
      "",
    ])
  );
  lines.push("");

  // 6. Expenses by Category
  lines.push(csvRow(["6. FACTORY EXPENSES BY CATEGORY"]));
  lines.push(csvRow(["Category", "Entries", "Total (ETB)", "Share (%)"]));
  report.expenses.byCategory.forEach((cat) => {
    lines.push(
      csvRow([
        cat.category,
        cat.count,
        roundCsvNumber(cat.total),
        `${cat.sharePct.toFixed(1)}%`,
      ])
    );
  });

  return "\uFEFF" + lines.join("\n");
}

