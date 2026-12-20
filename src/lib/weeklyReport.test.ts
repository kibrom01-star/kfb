import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWeeklyReportCsv,
  collectAvailablePeriods,
  computeWeekOverWeekComparison,
  computeWeeklyReport,
  hasWeeklyReportActivity,
  shiftWeekStartISO,
} from "./weeklyReport";
import type {
  CustomerPayment,
  ExpenseRecord,
  HcbType,
  LabourPayment,
  Machine,
  ManualVatSaleRecord,
  MaterialPurchase,
  ProductionRecord,
  PumicePurchase,
  SaleRecord,
  TaxSettlementRecord,
  VatPurchaseRecord,
} from "../types";

const machines: Machine[] = [
  { id: "m-1", code: "M1", name: "Main Press", status: "active" },
  { id: "m-2", code: "M2", name: "Line 2", status: "active" },
];

const hcbTypes: HcbType[] = [
  { id: "hcb-15", code: "HCB 15", name: "15cm Hollow Block", blocks_per_panel: 6, default_price: 34 },
  { id: "hcb-20", code: "HCB 20", name: "20cm Hollow Block", blocks_per_panel: 4, default_price: 42 },
];

test("computeWeeklyReport calculates profit/loss, total cost per block, price profitability, and cost minimization", () => {
  const weekStart = "2026-11-22"; // Sunday
  const weekEnd = "2026-11-28"; // Saturday

  const productions: ProductionRecord[] = [
    {
      id: "pr-1",
      date: "2026-11-23",
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      cement_bags_used: 40,
      panels_per_cement_bag: 15,
      total_panels: 600,
      blocks_per_panel: 4,
      total_blocks: 2400,
      broken_blocks: 400,
      good_blocks: 2000,
      created_at: "2026-11-23T10:00:00Z",
    },
    // Outside week - must be excluded
    {
      id: "pr-out",
      date: "2026-11-29", // Next Sunday
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      cement_bags_used: 99,
      panels_per_cement_bag: 15,
      total_panels: 999,
      blocks_per_panel: 4,
      total_blocks: 3996,
      broken_blocks: 0,
      good_blocks: 3996,
      created_at: "2026-11-29T10:00:00Z",
    },
  ];

  const sales: SaleRecord[] = [
    {
      id: "s-1",
      invoice_no: "SAN-001",
      date: "2026-11-24",
      customer_id: "c-1",
      customer_name: "Sante Construction",
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      quantity: 1000,
      unit_price: 40,
      total_price: 40000,
      loading_status: "Loaded by Labour",
      site_delivery: false,
      created_at: "2026-11-24T10:00:00Z",
    },
    {
      id: "s-2",
      invoice_no: "MID-001",
      date: "2026-11-26",
      customer_id: "c-2",
      customer_name: "Midroc",
      machine_id: "m-1",
      hcb_type_id: "hcb-15",
      quantity: 1000,
      unit_price: 36,
      total_price: 36000,
      loading_status: "Not Loaded by Labour",
      site_delivery: false,
      created_at: "2026-11-26T10:00:00Z",
    },
    // Dummy 0-qty advance deposit placeholder should not affect blocks sold
    {
      id: "s-adv",
      invoice_no: "DEP-001",
      date: "2026-11-25",
      customer_id: "c-1",
      customer_name: "Sante Construction",
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      quantity: 0,
      unit_price: 0,
      total_price: 0,
      loading_status: "Not Loaded by Labour",
      site_delivery: false,
      created_at: "2026-11-25T10:00:00Z",
    },
  ];

  const payments: CustomerPayment[] = [
    {
      id: "pay-1",
      sale_id: "s-1",
      amount: 30000,
      method: "Transfer",
      date: "2026-11-24",
      created_at: "2026-11-24T10:00:00Z",
    },
    {
      id: "pay-2",
      sale_id: "s-2",
      amount: 20000,
      method: "Cash",
      date: "2026-11-26",
      created_at: "2026-11-26T10:00:00Z",
    },
  ];

  const materialPurchases: MaterialPurchase[] = [
    {
      id: "mp-1",
      date: "2026-11-22",
      material_name: "Cement",
      supplier_name: "Dangote",
      quantity: 10,
      unit: "Quintals", // 20 bags @ 1,000/bag = 20,000
      unit_price: 2000,
      total_price: 20000,
      payment_status: "Paid",
      paid_amount: 20000,
      payment_method: "Transfer",
      created_at: "2026-11-22T09:00:00Z",
    },
  ];

  const pumicePurchases: PumicePurchase[] = [
    {
      id: "pp-1",
      date: "2026-11-23",
      machine_id: "m-1",
      owner_name: "Abebe Quarry",
      supplier_driver_name: "Kebede",
      truck_plate_number: "ET-1234",
      quantity_trucks: 2,
      unit: "Trip",
      unit_price: 5000,
      total_price: 10000,
      payment_status: "Paid",
      paid_amount: 10000,
      payment_method: "Transfer",
      created_at: "2026-11-23T09:00:00Z",
    },
  ];

  const labourPayments: LabourPayment[] = [
    {
      id: "lp-1",
      date: "2026-11-29", // Settled next Sunday, but for week 2026-11-22..2026-11-28
      week_start: "2026-11-22",
      week_end: "2026-11-28",
      worker_name: "Weekly Payroll",
      labour_rate_id: "weekly",
      labour_rate_type: "Payroll",
      quantity_or_units: 1,
      unit_rate: 10000,
      total_amount: 10000,
      payment_method: "Cash",
      created_at: "2026-11-29T08:00:00Z",
      items: [
        { type: "Produce Panel", quantity: 600, rate: 10, total: 6000 },
        { type: "Machine Operator", quantity: 1, rate: 4000, total: 4000 },
      ],
    },
  ];

  const expenses: ExpenseRecord[] = [
    {
      id: "ex-1",
      date: "2026-11-25",
      expense_type: "Fuel",
      title: "Generator Diesel",
      price: 4000,
      paid_to: "NOC",
      payment_method: "Cash",
      created_at: "2026-11-25T09:00:00Z",
    },
  ];

  const report = computeWeeklyReport({
    weekStart,
    weekEnd,
    productions,
    sales,
    payments,
    expenses,
    materialPurchases,
    labourPayments,
    pumicePurchases,
    hcbTypes,
    machines,
  });

  // Revenue = 40,000 + 36,000 = 76,000
  // Costs = 20,000 (cement) + 10,000 (pumice) + 10,000 (labour) + 4,000 (expense) = 44,000
  // Net Profit = 32,000
  assert.equal(report.profitLoss.revenue, 76000);
  assert.equal(report.profitLoss.totalCosts, 44000);
  assert.equal(report.profitLoss.netProfitLoss, 32000);
  assert.equal(report.profitLoss.isProfit, true);

  // Unit economics
  assert.equal(report.unitEconomics.blocksPerPumiceTrip, 1000);
  assert.equal(report.unitEconomics.totalBlocksPerPumiceTrip, 1200);
  assert.equal(report.unitEconomics.cementBagsPerBlock, 0.02);
  assert.equal(report.unitEconomics.cementKgPerBlock, 1);
  assert.equal(report.unitEconomics.blocksPerCementBag, 50);
  assert.equal(report.unitEconomics.labourPerBlock, 5);
  assert.equal(report.unitEconomics.expensePerBlock, 2);
  assert.equal(report.unitEconomics.avgSellingPrice, 38);

  // Total Cost per Block & Selling Price Profitability:
  // Cement cost/bag = 20,000 / 20 bags = 1,000/bag
  // Consumed cement cost = 40 bags * 1,000 = 40,000 -> 40,000 / 2,000 = 20 Br/blk
  // Pumice = 10,000 / 2,000 = 5 Br/blk
  // Labour = 10,000 / 2,000 = 5 Br/blk
  // Expense = 4,000 / 2,000 = 2 Br/blk
  // Total Cost per Block = 20 + 5 + 5 + 2 = 32 Br/blk
  assert.equal(report.unitEconomics.effectiveCementCostPerBag, 1000);
  assert.equal(report.unitEconomics.cementCostPerBlock, 20);
  assert.equal(report.unitEconomics.pumiceCostPerBlock, 5);
  assert.equal(report.unitEconomics.totalCostPerBlock, 32);
  assert.equal(report.unitEconomics.avgSellingPrice, 38);
  assert.equal(report.unitEconomics.profitPerBlock, 6);
  assert.equal(report.unitEconomics.isSellingPriceProfitable, true);

  // Cost minimization
  assert.equal(report.costMinimization.topCostDriver?.label, "Cement Usage");
  assert.equal(report.costMinimization.breakageLossBlocks, 400);
  assert.equal(report.costMinimization.breakageWasteCost, 12800);
  assert.equal(report.costMinimization.topExpenseCategory?.category, "Fuel");
  assert.ok(report.costMinimization.tips.length >= 3);
});

test("computeWeeklyReport detects unprofitable selling price and suggests break-even fix", () => {
  const report = computeWeeklyReport({
    weekStart: "2026-11-22",
    weekEnd: "2026-11-28",
    productions: [
      {
        id: "pr-1",
        date: "2026-11-23",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        cement_bags_used: 50,
        panels_per_cement_bag: 10,
        total_panels: 500,
        blocks_per_panel: 4,
        total_blocks: 2000,
        broken_blocks: 0,
        good_blocks: 2000,
        created_at: "2026-11-23T10:00:00Z",
      },
    ],
    sales: [
      {
        id: "s-1",
        invoice_no: "SAN-001",
        date: "2026-11-24",
        customer_id: "c-1",
        customer_name: "Sante",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        quantity: 1000,
        unit_price: 25,
        total_price: 25000,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_at: "2026-11-24T10:00:00Z",
      },
    ],
    payments: [],
    expenses: [
      {
        id: "ex-1",
        date: "2026-11-24",
        expense_type: "Rent",
        title: "Yard Rent",
        price: 10000,
        paid_to: "Landlord",
        payment_method: "Transfer",
        created_at: "2026-11-24T09:00:00Z",
      },
    ],
    materialPurchases: [
      {
        id: "mp-1",
        date: "2026-11-22",
        material_name: "Cement",
        supplier_name: "Dangote",
        quantity: 50,
        unit: "Bags",
        unit_price: 1000,
        total_price: 50000,
        payment_status: "Paid",
        paid_amount: 50000,
        payment_method: "Transfer",
        created_at: "2026-11-22T09:00:00Z",
      },
    ],
    labourPayments: [],
    pumicePurchases: [],
    hcbTypes,
    machines,
  });

  // Cement = 25 Br/blk + Expense = 5 Br/blk -> Total Cost/blk = 30 Br/blk vs Avg Selling Price = 25 Br/blk
  assert.equal(report.unitEconomics.totalCostPerBlock, 30);
  assert.equal(report.unitEconomics.avgSellingPrice, 25);
  assert.equal(report.unitEconomics.isSellingPriceProfitable, false);
  assert.equal(report.unitEconomics.profitPerBlock, -5);
  assert.equal(report.unitEconomics.breakEvenSellingPrice, 30);
  assert.ok(
    report.costMinimization.tips.some((t) => t.title.includes("Break-Even"))
  );
});

test("shiftWeekStartISO moves strictly Sunday to Saturday", () => {
  const prev = shiftWeekStartISO("2026-11-29", -1);
  assert.equal(prev.weekStart, "2026-11-22");
  assert.equal(prev.weekEnd, "2026-11-28");

  const next = shiftWeekStartISO("2026-11-22", 1);
  assert.equal(next.weekStart, "2026-11-29");
  assert.equal(next.weekEnd, "2026-12-05");
});

test("computeWeekOverWeekComparison detects improved vs worsened metrics and builds CSV", () => {
  const prevReport = computeWeeklyReport({
    weekStart: "2026-11-15",
    weekEnd: "2026-11-21",
    productions: [
      {
        id: "pr-prev",
        date: "2026-11-16",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        cement_bags_used: 50,
        panels_per_cement_bag: 10,
        total_panels: 500,
        blocks_per_panel: 4,
        total_blocks: 2000,
        broken_blocks: 200,
        good_blocks: 1800,
        created_at: "2026-11-16T10:00:00Z",
      },
    ],
    sales: [
      {
        id: "s-prev",
        invoice_no: "SAN-001",
        date: "2026-11-17",
        customer_id: "c-1",
        customer_name: "Sante",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        quantity: 1000,
        unit_price: 40,
        total_price: 40000,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_at: "2026-11-17T10:00:00Z",
      },
    ],
    payments: [],
    expenses: [
      {
        id: "ex-prev",
        date: "2026-11-18",
        expense_type: "Fuel",
        title: "Diesel",
        price: 9000,
        paid_to: "NOC",
        payment_method: "Cash",
        created_at: "2026-11-18T10:00:00Z",
      },
    ],
    materialPurchases: [
      {
        id: "mp-prev",
        date: "2026-11-16",
        material_name: "Cement",
        supplier_name: "Dangote",
        quantity: 50,
        unit: "Bags",
        unit_price: 1000,
        total_price: 50000,
        payment_status: "Paid",
        paid_amount: 50000,
        payment_method: "Transfer",
        created_at: "2026-11-16T09:00:00Z",
      },
    ],
    labourPayments: [],
    pumicePurchases: [
      {
        id: "pp-prev",
        date: "2026-11-16",
        machine_id: "m-1",
        owner_name: "Quarry",
        supplier_driver_name: "Driver",
        truck_plate_number: "ET-1",
        quantity_trucks: 2,
        unit: "Trip",
        unit_price: 4500,
        total_price: 9000,
        payment_status: "Paid",
        paid_amount: 9000,
        payment_method: "Cash",
        created_at: "2026-11-16T09:00:00Z",
      },
    ],
    hcbTypes,
    machines,
  });

  // Current week: higher pumice yield (1100 vs 900), lower total cost/block, higher net profit (+10,000 vs -28,000)
  const currReport = computeWeeklyReport({
    weekStart: "2026-11-22",
    weekEnd: "2026-11-28",
    productions: [
      {
        id: "pr-curr",
        date: "2026-11-23",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        cement_bags_used: 40,
        panels_per_cement_bag: 15,
        total_panels: 600,
        blocks_per_panel: 4,
        total_blocks: 2400,
        broken_blocks: 200,
        good_blocks: 2200,
        created_at: "2026-11-23T10:00:00Z",
      },
    ],
    sales: [
      {
        id: "s-curr",
        invoice_no: "SAN-002",
        date: "2026-11-24",
        customer_id: "c-1",
        customer_name: "Sante",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        quantity: 2000,
        unit_price: 42,
        total_price: 84000,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_at: "2026-11-24T10:00:00Z",
      },
    ],
    payments: [],
    expenses: [
      {
        id: "ex-curr",
        date: "2026-11-25",
        expense_type: "Fuel",
        title: "Diesel",
        price: 5000,
        paid_to: "NOC",
        payment_method: "Cash",
        created_at: "2026-11-25T10:00:00Z",
      },
    ],
    materialPurchases: [
      {
        id: "mp-curr",
        date: "2026-11-22",
        material_name: "Cement",
        supplier_name: "Dangote",
        quantity: 40,
        unit: "Bags",
        unit_price: 1000,
        total_price: 40000,
        payment_status: "Paid",
        paid_amount: 40000,
        payment_method: "Transfer",
        created_at: "2026-11-22T09:00:00Z",
      },
    ],
    labourPayments: [],
    pumicePurchases: [
      {
        id: "pp-curr",
        date: "2026-11-23",
        machine_id: "m-1",
        owner_name: "Quarry",
        supplier_driver_name: "Driver",
        truck_plate_number: "ET-1",
        quantity_trucks: 2,
        unit: "Trip",
        unit_price: 4500,
        total_price: 9000,
        payment_status: "Paid",
        paid_amount: 9000,
        payment_method: "Cash",
        created_at: "2026-11-23T09:00:00Z",
      },
    ],
    hcbTypes,
    machines,
  });

  const wow = computeWeekOverWeekComparison(currReport, prevReport);
  assert.equal(wow.hasPreviousData, true);
  assert.equal(wow.byKey.blocksPerPumiceTrip.status, "improved");
  assert.equal(wow.byKey.blocksPerPumiceTrip.delta, 200);
  assert.equal(wow.byKey.totalCostPerBlock.status, "improved");
  assert.ok((wow.byKey.totalCostPerBlock.delta ?? 0) < 0);
  assert.equal(wow.byKey.netProfitLoss.status, "improved");
  assert.equal(wow.byKey.netProfitLoss.delta, 58000); // +30,000 vs -28,000

  const csv = buildWeeklyReportCsv(currReport, wow, "Demo Factory");
  assert.ok(csv.startsWith("\uFEFFWEEKLY FACTORY REPORT,Demo Factory"));
  assert.ok(csv.includes("3. WEEK-OVER-WEEK COMPARISON"));
  assert.ok(csv.includes("1 Trip Pumice Yield (Blocks / Trip)"));
  assert.ok(csv.includes("IMPROVED"));
});

test("getPeriodRangeForDate and shiftPeriodRange handle Ethiopian monthly, term, and yearly periods", async () => {
  const mod = await import("./weeklyReport");
  const month = mod.getPeriodRangeForDate("monthly", "2026-11-23"); // Hidar 2019 E.C.
  assert.equal(month.mode, "monthly");
  assert.ok(month.start <= "2026-11-23" && month.end >= "2026-11-23");
  const prevMonth = mod.shiftPeriodRange("monthly", month.start, -1);
  assert.ok(prevMonth.end < month.start);

  const term = mod.getPeriodRangeForDate("term", "2026-11-23"); // Term 1 of 2019 E.C.
  assert.equal(term.mode, "term");
  assert.ok(term.labelEn.startsWith("Term 1"));
  const nextTerm = mod.shiftPeriodRange("term", term.start, 1);
  assert.ok(nextTerm.labelEn.startsWith("Term 2"));
  assert.ok(nextTerm.start > term.end);

  const year = mod.getPeriodRangeForDate("yearly", "2026-11-23"); // 2019 E.C.
  assert.equal(year.mode, "yearly");
  assert.ok(year.labelEn.includes("2019"));
  const prevYear = mod.shiftPeriodRange("yearly", year.start, -1);
  assert.ok(prevYear.labelEn.includes("2018"));
  assert.ok(prevYear.end < year.start);
});

test("computeWeeklyReport separates electricity, land rent, remaining expense, and office administration salary per block", () => {
  const report = computeWeeklyReport({
    weekStart: "2026-11-22",
    weekEnd: "2026-11-28",
    productions: [
      {
        id: "pr-split",
        date: "2026-11-23",
        machine_id: "m-1",
        hcb_type_id: "hcb-20",
        cement_bags_used: 20,
        panels_per_cement_bag: 25,
        total_panels: 500,
        blocks_per_panel: 4,
        total_blocks: 2000,
        broken_blocks: 0,
        good_blocks: 2000,
        created_at: "2026-11-23T10:00:00Z",
      },
    ],
    sales: [],
    payments: [],
    expenses: [
      {
        id: "ex-elec",
        date: "2026-11-24",
        expense_type: "Electricity",
        title: "EEU Power Bill",
        price: 4000,
        paid_to: "EEU",
        payment_method: "Transfer",
        created_at: "2026-11-24T09:00:00Z",
      },
      {
        id: "ex-rent",
        date: "2026-11-24",
        expense_type: "Rent",
        title: "Land Lease",
        price: 6000,
        paid_to: "Landlord",
        payment_method: "Transfer",
        created_at: "2026-11-24T09:30:00Z",
      },
      {
        id: "ex-other",
        date: "2026-11-25",
        expense_type: "Fuel",
        title: "Diesel",
        price: 2000,
        paid_to: "NOC",
        payment_method: "Cash",
        created_at: "2026-11-25T09:00:00Z",
      },
    ],
    materialPurchases: [
      {
        id: "mp-split",
        date: "2026-11-22",
        material_name: "Cement",
        supplier_name: "Dangote",
        quantity: 20,
        unit: "Bags",
        unit_price: 1000,
        total_price: 20000,
        payment_status: "Paid",
        paid_amount: 20000,
        payment_method: "Transfer",
        created_at: "2026-11-22T09:00:00Z",
      },
    ],
    labourPayments: [
      {
        id: "lp-split",
        date: "2026-11-29",
        week_start: "2026-11-22",
        week_end: "2026-11-28",
        worker_name: "Weekly Payroll",
        labour_rate_id: "weekly",
        labour_rate_type: "Payroll",
        quantity_or_units: 1,
        unit_rate: 10000,
        total_amount: 10000,
        payment_method: "Cash",
        created_at: "2026-11-29T08:00:00Z",
        items: [
          { type: "Produce Panel", quantity: 500, rate: 12, total: 6000 },
          { type: "Office Administration Salary", quantity: 1, rate: 4000, total: 4000 },
        ],
      },
    ],
    pumicePurchases: [],
    hcbTypes,
    machines,
  });

  // 2,000 good blocks:
  // Cement = 20,000 / 2,000 = 10
  // Factory Labour = 6,000 / 2,000 = 3
  // Office Admin Salary = 4,000 / 2,000 = 2
  // Electricity = 4,000 / 2,000 = 2
  // Land Rent = 6,000 / 2,000 = 3
  // Remaining Expense = 2,000 / 2,000 = 1
  // Total = 10 + 3 + 2 + 2 + 3 + 1 = 21
  assert.equal(report.unitEconomics.cementCostPerBlock, 10);
  assert.equal(report.unitEconomics.labourPerBlock, 3);
  assert.equal(report.unitEconomics.officeAdminSalaryPerBlock, 2);
  assert.equal(report.unitEconomics.electricityPerBlock, 2);
  assert.equal(report.unitEconomics.landRentPerBlock, 3);
  assert.equal(report.unitEconomics.expensePerBlock, 1);
  assert.equal(report.unitEconomics.totalCostPerBlock, 21);

  assert.equal(report.expenses.electricityAmount, 4000);
  assert.equal(report.expenses.landRentAmount, 6000);
  assert.equal(report.expenses.remainingAmount, 2000);
  assert.equal(report.labourPayments.factoryLabourAmount, 6000);
  assert.equal(report.labourPayments.officeAdminSalaryAmount, 4000);
});

test("computeWeeklyReport treats taxSettlements as expense and computes taxPerBlock + CSV rows", () => {
  const taxSettlements: TaxSettlementRecord[] = [
    {
      id: "tax-1",
      date: "2026-11-24",
      tax_type: "VAT Settlement",
      tax_period: "Hidar 2019 E.C.",
      amount_paid: 4000,
      payment_method: "CBE - 10001234",
      reference_no: "ERCA-001",
      tax_office: "ERCA Branch",
    },
    {
      id: "tax-out-of-range",
      date: "2026-12-05",
      tax_type: "Combined Tax Payment",
      tax_period: "Tahsas 2019 E.C.",
      amount_paid: 9999,
      payment_method: "Cash",
      reference_no: "ERCA-002",
    },
  ];

  const report = computeWeeklyReport({
    weekStart: "2026-11-22",
    weekEnd: "2026-11-28",
    productions: [
      {
        id: "pr-tax",
        date: "2026-11-24",
        machine_id: "m-1",
        hcb_type_id: "hcb-15",
        total_panels: 100,
        broken_blocks: 0,
        good_blocks: 2000,
        total_blocks: 2000,
        cement_bags_used: 40,
        created_at: "2026-11-24T08:00:00Z",
      },
    ],
    sales: [
      {
        id: "s-tax",
        date: "2026-11-24",
        customer_name: "Test Client",
        hcb_type_id: "hcb-15",
        quantity: 1000,
        unit_price: 50,
        total_price: 50000,
        paid_amount: 50000,
        payment_status: "Paid",
        payment_method: "Cash",
        created_at: "2026-11-24T10:00:00Z",
      },
    ],
    payments: [],
    expenses: [],
    materialPurchases: [],
    labourPayments: [],
    pumicePurchases: [],
    taxSettlements,
    hcbTypes,
    machines,
  });

  assert.equal(report.taxSettlements.count, 1);
  assert.equal(report.taxSettlements.totalAmount, 4000);
  assert.equal(report.profitLoss.taxCost, 4000);
  assert.equal(report.profitLoss.totalCosts, 4000);
  assert.equal(report.profitLoss.netProfitLoss, 46000);
  assert.equal(report.unitEconomics.taxPerBlock, 2);
  assert.equal(report.unitEconomics.totalCostPerBlock, 2);

  const comparison = computeWeekOverWeekComparison(report, report, "weekly");
  const csv = buildWeeklyReportCsv(report, comparison, "Demo Factory");
  assert.ok(csv.includes("Government Tax (-),1 tax payments,-4000.00"));
  assert.ok(csv.includes("Tax / Block,2.00,ETB / block"));
});

test("computeWeeklyReport includes Manual VAT Sales and deduplicates VAT Purchases with linked expenses", () => {
  const weekStart = "2026-11-22";
  const weekEnd = "2026-11-28";

  const sales: SaleRecord[] = [
    {
      id: "s-blk",
      invoice_no: "GDN-001",
      date: "2026-11-24",
      customer_id: "c-1",
      customer_name: "Builder One",
      machine_id: "m-1",
      hcb_type_id: "hcb-15",
      quantity: 1000,
      unit_price: 40,
      total_price: 40000,
      loading_status: "Not Loaded by Labour",
      site_delivery: false,
      created_at: "2026-11-24T10:00:00Z",
    },
  ];

  const manualVatSales: ManualVatSaleRecord[] = [
    {
      id: "mvs-1",
      date: "2026-11-25",
      invoice_no: "M-INV-001",
      customer_name: "Manual VAT Client",
      before_vat_amount: 10000,
      with_vat: true,
      vat_amount: 1500,
      with_wht: true,
      wht_amount: 300,
      total_amount: 11500, // net received after WHT = 11,200
      deposit_account: "CBE - 10001234",
      created_at: "2026-11-25T10:00:00Z",
    },
  ];

  const expenses: ExpenseRecord[] = [
    {
      id: "exp-linked-1",
      date: "2026-11-26",
      expense_type: "% of VAT",
      title: "5% of VAT — Quarry Fee",
      price: 750,
      paid_to: "Vendor A",
      payment_method: "Deducted from VAT Return",
      linked_vat_purchase_id: "vp-return",
      created_at: "2026-11-26T09:00:00Z",
    },
  ];

  const vatPurchases: VatPurchaseRecord[] = [
    // Paid VAT purchase WITHOUT return -> counts full netPaid (115,000 - 3,000 = 112,000) in vatPurchaseCost
    {
      id: "vp-direct",
      date: "2026-11-24",
      supplier_name: "Steel Co",
      invoice_no: "VP-001",
      material_or_service: "Steel Bars",
      before_vat_amount: 100000,
      vat_amount: 15000,
      with_wht: true,
      wht_amount: 3000,
      total_amount: 115000,
      payment_status: "Paid",
      payment_method: "CBE - 10001234",
      return_enabled: false,
      created_at: "2026-11-24T10:00:00Z",
    },
    // Paid VAT purchase WITH return + linked % of VAT expense -> already counted via exp-linked-1 (750), not double-counted
    {
      id: "vp-return",
      date: "2026-11-26",
      supplier_name: "Vendor A",
      invoice_no: "VP-002",
      material_or_service: "Quarry Fee",
      before_vat_amount: 100000,
      vat_amount: 15000,
      with_wht: false,
      wht_amount: 0,
      total_amount: 115000,
      payment_status: "Paid",
      payment_method: "CBE - 10001234",
      return_enabled: true,
      return_account: "Cash",
      vat_deduction_pct: 5,
      vat_deduction_amount: 750,
      returned_amount: 114250,
      linked_expense_id: "exp-linked-1",
      created_at: "2026-11-26T09:00:00Z",
    },
    // Unpaid VAT purchase -> 0 cash cost
    {
      id: "vp-unpaid",
      date: "2026-11-27",
      supplier_name: "Credit Vendor",
      invoice_no: "VP-003",
      material_or_service: "Machinery Parts",
      before_vat_amount: 10000,
      vat_amount: 1500,
      with_wht: false,
      wht_amount: 0,
      total_amount: 11500,
      payment_status: "Unpaid",
      payment_method: "Cash",
      return_enabled: false,
      created_at: "2026-11-27T09:00:00Z",
    },
  ];

  const report = computeWeeklyReport({
    weekStart,
    weekEnd,
    productions: [],
    sales,
    payments: [],
    expenses,
    materialPurchases: [],
    labourPayments: [],
    pumicePurchases: [],
    manualVatSales,
    vatPurchases,
    hcbTypes,
    machines,
  });

  // Revenue: 40,000 block sales + 11,200 manual VAT sale net of WHT = 51,200
  assert.equal(report.profitLoss.blockSalesRevenue, 40000);
  assert.equal(report.profitLoss.manualVatRevenue, 11200);
  assert.equal(report.profitLoss.revenue, 51200);
  assert.equal(report.unitEconomics.avgSellingPrice, 40); // unchanged by non-block manual VAT sale
  assert.equal(report.sales.transferCollected, 11200);
  assert.equal(report.sales.totalCollected, 11200);

  // Costs: 750 linked % of VAT expense + 112,000 direct VAT purchase = 112,750
  assert.equal(report.profitLoss.expenseCost, 750);
  assert.equal(report.profitLoss.vatPurchaseCost, 112000);
  assert.equal(report.profitLoss.totalCosts, 112750);
  assert.equal(report.profitLoss.netProfitLoss, 51200 - 112750);

  assert.equal(report.vatPurchases.count, 3);
  assert.equal(report.vatPurchases.paidCount, 2);
  assert.equal(report.vatPurchases.paidOutAmount, 227000);
  assert.equal(report.vatPurchases.returnedAmount, 114250);
  assert.equal(report.vatPurchases.inputVatTotal, 31500);

  const comparison = computeWeekOverWeekComparison(report, report, "weekly");
  const csv = buildWeeklyReportCsv(report, comparison, "Demo Factory");
  assert.ok(csv.includes("Manual VAT Sales (+),1 VAT entries,11200.00"));
  assert.ok(csv.includes("VAT Purchases (-),2 paid VAT purchases,-112000.00"));

  // Period detection & activity tracking for VAT-only week
  const vatOnlyReport = computeWeeklyReport({
    weekStart,
    weekEnd,
    productions: [],
    sales: [],
    payments: [],
    expenses: [],
    materialPurchases: [],
    labourPayments: [],
    pumicePurchases: [],
    manualVatSales,
    vatPurchases: [],
    hcbTypes,
    machines,
  });
  assert.equal(hasWeeklyReportActivity(vatOnlyReport), true);

  const periods = collectAvailablePeriods("weekly", {
    productions: [],
    sales: [],
    expenses: [],
    materialPurchases: [],
    labourPayments: [],
    pumicePurchases: [],
    manualVatSales,
    vatPurchases,
    referenceDate: new Date("2026-12-06T12:00:00Z"),
  });
  assert.ok(periods.some((p) => p.start === "2026-11-22"));
});

test("computeWeeklyReport counts VAT purchases marked as expense exactly once without double counting", () => {
  const weekStart = "2026-11-22";
  const weekEnd = "2026-11-28";

  const expenses: ExpenseRecord[] = [
    {
      id: "exp-pur-1",
      date: "2026-11-24",
      expense_type: "Machine Maintenance",
      title: "Hydraulic Pump Service",
      price: 11200,
      paid_to: "Addis Hydraulics",
      payment_method: "Cash",
      receipt_no: "VP-EXP-001",
      linked_vat_purchase_id: "vp-exp-1",
      created_at: "2026-11-24T10:00:00Z",
    },
  ];

  const vatPurchases: VatPurchaseRecord[] = [
    {
      id: "vp-exp-1",
      date: "2026-11-24",
      supplier_name: "Addis Hydraulics",
      invoice_no: "VP-EXP-001",
      material_or_service: "Pump Overhaul",
      before_vat_amount: 10000,
      vat_amount: 1500,
      with_wht: true,
      wht_amount: 300,
      total_amount: 11500,
      payment_method: "Cash",
      payment_status: "Paid",
      is_expense: true,
      expense_type: "Machine Maintenance",
      expense_description: "Hydraulic Pump Service",
      linked_purchase_expense_id: "exp-pur-1",
      created_at: "2026-11-24T10:00:00Z",
    },
  ];

  const report = computeWeeklyReport({
    weekStart,
    weekEnd,
    productions: [],
    sales: [],
    payments: [],
    expenses,
    materialPurchases: [],
    labourPayments: [],
    pumicePurchases: [],
    vatPurchases,
    hcbTypes,
    machines,
  });

  assert.equal(report.profitLoss.expenseCost, 11200);
  assert.equal(report.profitLoss.vatPurchaseCost, 0);
  assert.equal(report.profitLoss.totalCosts, 11200);
  assert.equal(report.vatPurchases.paidCount, 1);
  assert.equal(report.vatPurchases.paidOutAmount, 11200);
  assert.equal(report.vatPurchases.inputVatTotal, 1500);
});



