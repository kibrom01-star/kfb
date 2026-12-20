import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_VAT_FS_NO,
  buildTaxLedgerSummary,
  computeBulkDeliveryTaxPlan,
  filterTaxLedgerRecordsByPeriod,
  formatNextFsCode,
  getEthiopianTaxPeriodRange,
  getLatestClosedEthiopianMonth,
  getPayableDueForTaxType,
  isTaxPeriodClosed,
  normalizeVatFsCodeInput,
} from "./taxLedger";
import type {
  CustomerOrder,
  ManualVatSaleRecord,
  PayrollTaxRecord,
  SaleRecord,
  TaxSettlementRecord,
  VatPurchaseRecord,
} from "../types";

const baseSale: SaleRecord = {
  id: "sale-1",
  invoice_no: "INV-001",
  date: "2026-10-05",
  customer_id: "c-1",
  customer_name: "Abebe Construction",
  machine_id: "m-1",
  hcb_type_id: "hcb-1",
  quantity: 1000,
  unit_price: 57.5,
  with_vat: true,
  with_wht: true,
  wht_amount: 1500,
  total_price: 56000, // Gross 57,500 - 1,500 WHT
  loading_status: "Not Loaded by Labour",
  site_delivery: false,
  created_at: "2026-10-05T10:00:00.000Z",
};

test("buildTaxLedgerSummary aggregates Output VAT, Input VAT, WHT Credit/Payable, Payroll Tax, and Settlements accurately", () => {
  const manualSales: ManualVatSaleRecord[] = [
    {
      id: "ms-1",
      date: "2026-10-06",
      invoice_no: "M-INV-001",
      customer_name: "Manual Corp",
      before_vat_amount: 10000,
      with_vat: true,
      vat_amount: 1500,
      with_wht: true,
      wht_amount: 300,
      total_amount: 11500,
    },
  ];

  const vatPurchases: VatPurchaseRecord[] = [
    {
      id: "vp-1",
      date: "2026-10-04",
      supplier_name: "Dangote Cement",
      invoice_no: "SUP-991",
      material_or_service: "Cement",
      before_vat_amount: 20000,
      vat_amount: 3000,
      with_wht: true,
      wht_amount: 600,
      total_amount: 23000,
    },
  ];

  const payrollTaxes: PayrollTaxRecord[] = [
    {
      id: "pt-1",
      period: "October 2026",
      date: "2026-10-10",
      department_or_group: "Production Crew",
      total_payable: 4000,
      status: "Declared & Unpaid",
    },
    {
      id: "pt-2",
      period: "September 2026",
      date: "2026-09-30",
      department_or_group: "Production Crew",
      total_payable: 2500,
      status: "Paid to Revenue Bureau",
    },
  ];

  const settlements: TaxSettlementRecord[] = [
    {
      id: "ts-1",
      date: "2026-10-12",
      tax_type: "Combined Tax Payment",
      tax_period: "October 2026",
      amount_paid: 2000,
      payment_method: "Bank Transfer",
      reference_no: "ERCA-101",
    },
  ];

  const summary = buildTaxLedgerSummary({
    sales: [baseSale],
    orders: [],
    manualVatSales: manualSales,
    vatPurchases,
    payrollTaxes,
    taxSettlements: settlements,
  });

  // Output VAT: 7,500 (sale-1) + 1,500 (ms-1) = 9,000
  assert.equal(summary.outputVatTotal, 9000);
  // Input VAT: 3,000
  assert.equal(summary.inputVatTotal, 3000);
  // Net VAT Payable: 9,000 - 3,000 = 6,000
  assert.equal(summary.netVatPayable, 6000);
  // WHT Receivable (3% credit): 1,500 + 300 = 1,800
  assert.equal(summary.whtReceivableTotal, 1800);
  // WHT Payable (3% supplier): 600
  assert.equal(summary.whtPayableTotal, 600);
  // Payroll Tax Payable (unpaid only): 4,000
  assert.equal(summary.payrollTaxPayable, 4000);
  assert.equal(summary.payrollTaxPaidTotal, 2500);
  // Settlements: 2,000
  assert.equal(summary.totalSettlementsPaid, 2000);
  // Net ERCA Liability: (6,000 + 600 + 4,000) - 1,800 - 2,000 = 6,800
  assert.equal(summary.netGovernmentLiability, 6800);
});

test("buildTaxLedgerSummary floors Net VAT Payable at 0 and deduplicates dispatched customer orders", () => {
  const activeUndispatchedOrder: CustomerOrder = {
    id: "ord-1",
    order_number: "ORD-001",
    customer_id: "c-2",
    customer_name: "Builder PLC",
    customer_phone: "0911000000",
    customer_account_type: "Corporate",
    hcb_type_id: "hcb-1",
    quantity: 1000,
    delivery_location: "Bole",
    loading_status: "Not Loaded by Labour",
    with_vat: true,
    with_wht: true,
    wht_amount: 1500,
    gross_total: 57500,
    total_price: 56000,
    status: "confirmed",
    created_at: "2026-10-01T08:00:00.000Z",
  };

  const alreadyDispatchedOrder: CustomerOrder = {
    ...activeUndispatchedOrder,
    id: "ord-2",
    order_number: "ORD-002",
    created_sale_id: "sale-1",
    status: "delivered",
  };

  const cancelledOrder: CustomerOrder = {
    ...activeUndispatchedOrder,
    id: "ord-3",
    order_number: "ORD-003",
    status: "cancelled",
  };

  const hugePurchase: VatPurchaseRecord = {
    id: "vp-big",
    date: "2026-10-08",
    supplier_name: "Quarry Co",
    invoice_no: "Q-77",
    material_or_service: "Pumice",
    before_vat_amount: 200000,
    vat_amount: 30000,
    with_wht: false,
    wht_amount: 0,
    total_amount: 230000,
  };

  const summary = buildTaxLedgerSummary({
    sales: [baseSale],
    orders: [activeUndispatchedOrder, alreadyDispatchedOrder, cancelledOrder],
    manualVatSales: [],
    vatPurchases: [hugePurchase],
    payrollTaxes: [],
    taxSettlements: [],
  });

  // Output VAT: sale-1 (7,500) + ord-1 (7,500) = 15,000; ord-2 & ord-3 excluded
  assert.equal(summary.outputVatTotal, 15000);
  // Input VAT = 30,000 -> Net VAT Payable floored at 0
  assert.equal(summary.netVatPayable, 0);
  // WHT Credit = 1,500 + 1,500 = 3,000 -> Net Liability = -3,000 (credit)
  assert.equal(summary.whtReceivableTotal, 3000);
  assert.equal(summary.netGovernmentLiability, -3000);
});

test("getPayableDueForTaxType computes category-specific payable dues and Ethiopian period filter isolates month", () => {
  const tahsasRange = getEthiopianTaxPeriodRange(2019, 4); // Tahsas 2019 E.C. (Dec 10, 2026 - Jan 8, 2027)
  const midTahsasISO = tahsasRange.startISO;
  const outsideISO = "2026-10-15"; // Tikimt 2019 E.C.

  const filtered = filterTaxLedgerRecordsByPeriod({
    range: tahsasRange,
    sales: [
      { ...baseSale, id: "s-in", date: midTahsasISO, with_wht: false, wht_amount: 0, total_price: 57500 },
      { ...baseSale, id: "s-out", date: outsideISO },
    ],
    orders: [],
    manualVatSales: [],
    vatPurchases: [
      {
        id: "vp-in",
        date: midTahsasISO,
        supplier_name: "Quarry",
        invoice_no: "P-1",
        material_or_service: "Pumice",
        before_vat_amount: 10000,
        vat_amount: 1500,
        with_wht: true,
        wht_amount: 300,
        total_amount: 11500,
      },
      {
        id: "vp-out",
        date: outsideISO,
        supplier_name: "Other",
        invoice_no: "P-2",
        material_or_service: "Cement",
        before_vat_amount: 20000,
        vat_amount: 3000,
        with_wht: true,
        wht_amount: 600,
        total_amount: 23000,
      },
    ],
    payrollTaxes: [
      {
        id: "pt-in",
        period: "Tahsas 2019 E.C.",
        date: "2027-01-12", // Paid/declared early next EC month for Tahsas period
        department_or_group: "Staff",
        total_payable: 2500,
        status: "Declared & Unpaid",
      },
    ],
    taxSettlements: [
      {
        id: "ts-vat",
        date: "2027-01-13",
        tax_type: "VAT Settlement",
        tax_period: "Tahsas 2019 E.C.",
        amount_paid: 2000,
        payment_method: "CBE - 1000",
        reference_no: "ERCA-1",
      },
    ],
  });

  const summary = buildTaxLedgerSummary(filtered);
  // Output VAT = 7,500, Input VAT = 1,500 => Net VAT = 6,000; VAT settled = 2,000 => VAT Due = 4,000
  assert.equal(summary.netVatPayable, 6000);
  assert.equal(getPayableDueForTaxType(summary, "VAT Settlement"), 4000);
  assert.equal(getPayableDueForTaxType(summary, "Withholding Tax"), 300);
  assert.equal(getPayableDueForTaxType(summary, "Payroll Tax"), 2500);
  // Combined = (6,000 + 300 + 2,500) - 0 - 2,000 = 6,800
  assert.equal(getPayableDueForTaxType(summary, "Combined Tax Payment"), 6800);
});

test("computeBulkDeliveryTaxPlan computes included vs add_on_top VAT and cent-exact bulk 3% WHT allocation", () => {
  // Three small trips across different dates (each < 20,000 before VAT individually: 10k, 10k, 10k)
  const trips: SaleRecord[] = [
    {
      ...baseSale,
      id: "t-1",
      invoice_no: "GDN-001",
      date: "2026-10-01",
      quantity: 200,
      unit_price: 50,
      total_price: 10000,
      with_vat: false,
      with_wht: false,
      wht_amount: 0,
    },
    {
      ...baseSale,
      id: "t-2",
      invoice_no: "GDN-002",
      date: "2026-10-05",
      quantity: 200,
      unit_price: 50,
      total_price: 10000,
      with_vat: false,
      with_wht: false,
      wht_amount: 0,
    },
    {
      ...baseSale,
      id: "t-3",
      invoice_no: "GDN-003",
      date: "2026-10-09",
      quantity: 200,
      unit_price: 50,
      total_price: 10000,
      with_vat: false,
      with_wht: false,
      wht_amount: 0,
    },
  ];

  // Mode A: add +15% VAT on top -> Gross = 34,500, Before VAT = 30,000 (>= 20,000 threshold!), VAT = 4,500, 3% WHT = 900, Net = 33,600
  const addOnTopPlan = computeBulkDeliveryTaxPlan({
    sales: trips,
    withVat: true,
    withWht: true,
    pricingMode: "add_on_top",
  });
  assert.equal(addOnTopPlan.originalTotal, 30000);
  assert.equal(addOnTopPlan.grossTotal, 34500);
  assert.equal(addOnTopPlan.beforeVat, 30000);
  assert.equal(addOnTopPlan.vatAmount, 4500);
  assert.equal(addOnTopPlan.isWhtEligible, true);
  assert.equal(addOnTopPlan.whtAmount, 900);
  assert.equal(addOnTopPlan.netTotal, 33600);
  assert.equal(addOnTopPlan.allocations[0].updatedUnitPrice, 57.5);
  assert.equal(
    addOnTopPlan.allocations.reduce((s, a) => s + a.allocatedWht, 0),
    900
  );
  assert.equal(
    addOnTopPlan.allocations.reduce((s, a) => s + a.newNetTotal, 0),
    33600
  );

  // Mode B: delivery price already includes 15% VAT -> Gross = 30,000, Before VAT = 26,086.96, VAT = 3,913.04, 3% WHT = 782.61, Net = 29,217.39
  const includedPlan = computeBulkDeliveryTaxPlan({
    sales: trips,
    withVat: true,
    withWht: true,
    pricingMode: "included",
  });
  assert.equal(includedPlan.grossTotal, 30000);
  assert.equal(includedPlan.beforeVat, 26086.96);
  assert.equal(includedPlan.vatAmount, 3913.04);
  assert.equal(includedPlan.isWhtEligible, true);
  assert.equal(includedPlan.whtAmount, 782.61);
  assert.equal(includedPlan.netTotal, 29217.39);
  assert.equal(includedPlan.allocations[0].updatedUnitPrice, 50);
  assert.equal(
    Math.round(includedPlan.allocations.reduce((s, a) => s + a.allocatedWht, 0) * 100) / 100,
    782.61
  );
});

test("buildTaxLedgerSummary groups bulk converted deliveries by tax_batch_id and filters by tax_invoice_date without double-counting parent orders", () => {
  const tahsasRange = getEthiopianTaxPeriodRange(2019, 4); // Dec 10, 2026 - Jan 8, 2027
  const hidarDate = "2026-11-25"; // Earlier month delivery
  const tahsasDate = tahsasRange.startISO; // Bulk VAT invoice date in Tahsas

  const batchSales: SaleRecord[] = [
    {
      ...baseSale,
      id: "s-b1",
      invoice_no: "GDN-010",
      fs_no: "FS-00500",
      date: hidarDate,
      tax_invoice_date: tahsasDate,
      tax_batch_id: "vbatch-1",
      quantity: 200,
      unit_price: 57.5,
      with_vat: true,
      with_wht: true,
      wht_amount: 300,
      total_price: 11200, // gross 11,500 (beforeVat 10,000 < 20k individually!)
    },
    {
      ...baseSale,
      id: "s-b2",
      invoice_no: "GDN-011",
      fs_no: "FS-00500",
      date: hidarDate,
      tax_invoice_date: tahsasDate,
      tax_batch_id: "vbatch-1",
      quantity: 200,
      unit_price: 57.5,
      with_vat: true,
      with_wht: true,
      wht_amount: 300,
      total_price: 11200,
    },
  ];

  // Order created in Tahsas whose dispatches were delivered earlier in Hidar -> already billed via batchSales
  const parentOrderInTahsas: CustomerOrder = {
    id: "ord-b1",
    order_number: "ORD-050",
    customer_id: "c-1",
    customer_name: "Abebe Construction",
    customer_phone: "0911000000",
    customer_account_type: "Corporate",
    hcb_type_id: "hcb-1",
    quantity: 400,
    dispatched_quantity: 400,
    delivery_location: "Bole",
    loading_status: "Not Loaded by Labour",
    with_vat: true,
    with_wht: true,
    wht_amount: 600,
    gross_total: 23000,
    total_price: 22400,
    status: "delivered",
    price_set_at: `${tahsasDate}T08:00:00.000Z`,
    created_at: `${hidarDate}T08:00:00.000Z`,
    dispatches: [
      {
        id: "d-1",
        order_id: "ord-b1",
        order_number: "ORD-050",
        trip_number: 1,
        date: hidarDate,
        machine_id: "m-1",
        hcb_type_id: "hcb-1",
        quantity: 200,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_sale_id: "s-b1",
        sale_invoice_no: "GDN-010",
      },
      {
        id: "d-2",
        order_id: "ord-b1",
        order_number: "ORD-050",
        trip_number: 2,
        date: hidarDate,
        machine_id: "m-1",
        hcb_type_id: "hcb-1",
        quantity: 200,
        loading_status: "Not Loaded by Labour",
        site_delivery: false,
        created_sale_id: "s-b2",
        sale_invoice_no: "GDN-011",
      },
    ],
  };

  const filtered = filterTaxLedgerRecordsByPeriod({
    range: tahsasRange,
    sales: batchSales,
    orders: [parentOrderInTahsas],
    manualVatSales: [],
    vatPurchases: [],
    payrollTaxes: [],
    taxSettlements: [],
  });

  const summary = buildTaxLedgerSummary(filtered);
  // Consolidated into ONE Bulk Delivery Invoice row
  assert.equal(summary.outputVatRows.length, 1);
  assert.equal(summary.outputVatRows[0].source, "Bulk Delivery Invoice");
  assert.equal(summary.outputVatRows[0].referenceNo, "FS-00500");
  assert.equal(summary.outputVatRows[0].fsNo, "FS-00500");
  assert.equal(summary.outputVatRows[0].grossTotal, 23000);
  assert.equal(summary.outputVatRows[0].beforeVat, 20000);
  assert.equal(summary.outputVatRows[0].vatAmount, 3000);
  assert.equal(summary.outputVatTotal, 3000);
  // Combined 20,000 before-VAT keeps full 600 WHT receivable, WHT FS starts empty unless set
  assert.equal(summary.whtReceivableRows.length, 1);
  assert.equal(summary.whtReceivableRows[0].whtFsNo, "");
  assert.equal(summary.whtReceivableTotal, 600);
});

test("Tax Ledger uses FS 000000 default for VAT, empty FS for WHT, cascades sequential FS codes, and excludes unattached VAT sales", () => {
  assert.equal(normalizeVatFsCodeInput("1"), "FS 000001");
  assert.equal(formatNextFsCode("FS 000001", 1), "FS 000002");
  assert.equal(formatNextFsCode("FS 000001", 2), "FS 000003");

  const attachedVatSale: SaleRecord = {
    ...baseSale,
    id: "s-attached",
    invoice_no: "INV-901",
    has_tax_attachment: true,
  };
  const unattachedVatSale: SaleRecord = {
    ...baseSale,
    id: "s-unattached",
    invoice_no: "INV-902",
    has_tax_attachment: false,
  };
  const unattachedOrder: CustomerOrder = {
    id: "ord-unattached",
    order_number: "ORD-901",
    customer_id: "c-9",
    customer_name: "Pending Attachment Co",
    customer_phone: "0911000000",
    customer_account_type: "Corporate",
    hcb_type_id: "hcb-1",
    quantity: 500,
    delivery_location: "Bole",
    loading_status: "Not Loaded by Labour",
    with_vat: true,
    with_wht: true,
    wht_amount: 750,
    gross_total: 28750,
    total_price: 28000,
    status: "confirmed",
    has_tax_attachment: false,
    created_at: "2026-10-02T08:00:00.000Z",
  };

  const summary = buildTaxLedgerSummary({
    sales: [attachedVatSale, unattachedVatSale],
    orders: [unattachedOrder],
    manualVatSales: [],
    vatPurchases: [],
    payrollTaxes: [],
    taxSettlements: [],
  });

  // Only the attached VAT sale enters Output VAT and WHT Receivable
  assert.equal(summary.outputVatRows.length, 1);
  assert.equal(summary.outputVatRows[0].fsNo, DEFAULT_VAT_FS_NO);
  assert.equal(summary.outputVatRows[0].referenceNo, DEFAULT_VAT_FS_NO);
  assert.equal(summary.whtReceivableRows.length, 1);
  assert.equal(summary.whtReceivableRows[0].whtFsNo, "");
  assert.equal(summary.whtReceivableRows[0].referenceNo, "");
});

test("isTaxPeriodClosed locks ongoing or future Ethiopian months until the month has completely passed", () => {
  const hidar2019 = getEthiopianTaxPeriodRange(2019, 3); // ends 2026-12-09
  const tahsas2019 = getEthiopianTaxPeriodRange(2019, 4); // 2026-12-10 to 2027-01-08
  const allTime = getEthiopianTaxPeriodRange("all", "all");

  // During Tahsas (Dec 16, 2026): Hidar is closed, Tahsas is NOT closed, All Time is false
  assert.equal(isTaxPeriodClosed(hidar2019, "2026-12-16"), true);
  assert.equal(isTaxPeriodClosed(tahsas2019, "2026-12-16"), false);
  // Even on the exact last day of Tahsas (2027-01-08), it is still ongoing
  assert.equal(isTaxPeriodClosed(tahsas2019, "2027-01-08"), false);
  // On Tir 1 (2027-01-09), Tahsas has completely passed
  assert.equal(isTaxPeriodClosed(tahsas2019, "2027-01-09"), true);
  assert.equal(isTaxPeriodClosed(allTime, "2027-01-09"), false);

  assert.deepEqual(getLatestClosedEthiopianMonth("2026-12-16"), { year: 2019, month: 3 });
});




