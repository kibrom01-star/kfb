import type {
  AuditLogEntry,
  CementOtherUse,
  CementTransaction,
  CompanySettings,
  Customer,
  CustomerOrder,
  CustomerPayment,
  ExpenseRecord,
  HcbStockTransaction,
  HcbType,
  LabourPayment,
  LabourRate,
  Machine,
  MaterialPurchase,
  ProductionRecord,
  SaleRecord,
} from "../types";
import {
  COMPANY_DEFAULTS,
  DEFAULT_HCB_TYPES,
  DEFAULT_LABOUR_RATES,
  DEFAULT_MACHINES,
} from "../lib/constants";
import { isoDate, todayISO } from "../lib/format";

export interface DemoSeedPayload {
  company: CompanySettings;
  machines: Machine[];
  hcbTypes: HcbType[];
  customers: Customer[];
  orders: CustomerOrder[];
  materialPurchases: MaterialPurchase[];
  cementTransactions: CementTransaction[];
  productions: ProductionRecord[];
  cementOtherUses: CementOtherUse[];
  hcbTransactions: HcbStockTransaction[];
  sales: SaleRecord[];
  payments: CustomerPayment[];
  expenses: ExpenseRecord[];
  labourRates: LabourRate[];
  labourPayments: LabourPayment[];
  auditLogs: AuditLogEntry[];
}

export function buildDemoSeedData(): DemoSeedPayload {
  const today = todayISO();
  const d = new Date();
  const yesterday = isoDate(new Date(d.getTime() - 86400000));
  const twoDaysAgo = isoDate(new Date(d.getTime() - 86400000 * 2));
  const threeDaysAgo = isoDate(new Date(d.getTime() - 86400000 * 3));

  const customers: Customer[] = [
    { id: "cust-1", name: "AfroTsion Real Estate", phone: "0922446688", address: "Bole Medhanialem Site 3", account_type: "Corporate", credit_limit: 200000, created_at: threeDaysAgo },
    { id: "cust-2", name: "Teklehaimanot Contractors", phone: "0911223344", address: "Goro Industrial Village", account_type: "Corporate", credit_limit: 150000, created_at: threeDaysAgo },
    { id: "cust-3", name: "Midroc Construction Site 4", phone: "0933557799", address: "Lemikura Ring Road", account_type: "Corporate", credit_limit: 250000, created_at: twoDaysAgo },
    { id: "cust-4", name: "Lemikura Residential Project", phone: "0944668800", address: "Around Goro Silasie", account_type: "Individual", credit_limit: 100000, created_at: yesterday },
  ];

  const materialPurchases: MaterialPurchase[] = [
    {
      id: "mp-1",
      date: threeDaysAgo,
      material_name: "Cement",
      supplier_name: "Dangote Cement Factory",
      quantity: 100,
      unit: "Quintals",
      unit_price: 1150,
      total_price: 115000,
      payment_method: "Transfer",
      unloaded_by_labour: true,
      reference_no: "PUR-001",
      notes: "Direct depot supply (200 bags)",
      created_at: threeDaysAgo,
    },
    {
      id: "mp-2",
      date: twoDaysAgo,
      material_name: "Pumice",
      supplier_name: "Debre Zeit Pumice Quarries",
      quantity: 3,
      unit: "Truck",
      unit_price: 9500,
      total_price: 28500,
      payment_method: "Cash",
      reference_no: "PUR-002",
      notes: "Grade A coarse pumice aggregate",
      created_at: twoDaysAgo,
    },
    {
      id: "mp-3",
      date: yesterday,
      material_name: "Aggregate",
      supplier_name: "Akaki Stone Crusher",
      quantity: 2,
      unit: "Truck",
      unit_price: 12000,
      total_price: 24000,
      payment_method: "Transfer",
      reference_no: "PUR-003",
      notes: "0-1 crushed fine stone",
      created_at: yesterday,
    },
  ];

  const cementTransactions: CementTransaction[] = [
    { id: "ctx-open", date: threeDaysAgo, type: "Opening Stock", quantity_bags: 120, notes: "Inventory carry forward", created_at: threeDaysAgo },
    { id: "ctx-p1", date: threeDaysAgo, type: "Purchase", quantity_bags: 200, ref_id: "mp-1", notes: "100 Quintals purchase", created_at: threeDaysAgo },
    { id: "ctx-prod1", date: twoDaysAgo, type: "Production Usage", quantity_bags: -25, ref_id: "prod-1", notes: "Used for HCB 20", created_at: twoDaysAgo },
    { id: "ctx-prod2", date: yesterday, type: "Production Usage", quantity_bags: -20, ref_id: "prod-2", notes: "Used for HCB 15", created_at: yesterday },
    { id: "ctx-prod3", date: today, type: "Production Usage", quantity_bags: -30, ref_id: "prod-3", notes: "Used for HCB 20", created_at: today },
    { id: "ctx-other1", date: yesterday, type: "Other Usage", quantity_bags: -5, ref_id: "cou-1", notes: "Machine base anchoring", created_at: yesterday },
  ];

  const productions: ProductionRecord[] = [
    {
      id: "prod-1",
      date: twoDaysAgo,
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      cement_bags_used: 25,
      panels_per_cement_bag: 15,
      total_panels: 375,
      blocks_per_panel: 4,
      total_blocks: 1500,
      broken_blocks: 22,
      good_blocks: 1478,
      notes: "Regular run - good compaction",
      created_at: twoDaysAgo,
    },
    {
      id: "prod-2",
      date: yesterday,
      machine_id: "m-1",
      hcb_type_id: "hcb-15",
      cement_bags_used: 20,
      panels_per_cement_bag: 16,
      total_panels: 320,
      blocks_per_panel: 5,
      total_blocks: 1600,
      broken_blocks: 18,
      good_blocks: 1582,
      notes: "Regular mix",
      created_at: yesterday,
    },
    {
      id: "prod-3",
      date: today,
      machine_id: "m-2",
      hcb_type_id: "hcb-20",
      cement_bags_used: 30,
      panels_per_cement_bag: 15,
      total_panels: 450,
      blocks_per_panel: 4,
      total_blocks: 1800,
      broken_blocks: 25,
      good_blocks: 1775,
      notes: "High efficiency batch today",
      created_at: today,
    },
  ];

  const cementOtherUses: CementOtherUse[] = [
    {
      id: "cou-1",
      date: yesterday,
      quantity_bags: 5,
      purpose: "Maintenance / Foundation",
      responsible_person: "Mekonnen W.",
      notes: "Machine base anchoring and curing pad repair",
      created_at: yesterday,
    },
  ];

  const hcbTransactions: HcbStockTransaction[] = [
    { id: "htx-o1", date: threeDaysAgo, machine_id: "m-1", hcb_type_id: "hcb-20", type: "Opening Stock", quantity: 800, notes: "Yard count", created_at: threeDaysAgo },
    { id: "htx-o2", date: threeDaysAgo, machine_id: "m-1", hcb_type_id: "hcb-15", type: "Opening Stock", quantity: 600, notes: "Yard count", created_at: threeDaysAgo },
    { id: "htx-o3", date: threeDaysAgo, machine_id: "m-2", hcb_type_id: "hcb-20", type: "Opening Stock", quantity: 500, notes: "Yard count", created_at: threeDaysAgo },
    { id: "htx-o4", date: threeDaysAgo, machine_id: "m-2", hcb_type_id: "hcb-10", type: "Opening Stock", quantity: 900, notes: "Yard count", created_at: threeDaysAgo },
    { id: "htx-o5", date: threeDaysAgo, machine_id: "m-1", hcb_type_id: "hcb-24", type: "Opening Stock", quantity: 450, notes: "Yard count", created_at: threeDaysAgo },
    { id: "htx-o6", date: threeDaysAgo, machine_id: "m-2", hcb_type_id: "hcb-24", type: "Opening Stock", quantity: 350, notes: "Yard count", created_at: threeDaysAgo },
    { id: "htx-p1", date: twoDaysAgo, machine_id: "m-1", hcb_type_id: "hcb-20", type: "Production", quantity: 1478, ref_id: "prod-1", created_at: twoDaysAgo },
    { id: "htx-p2", date: yesterday, machine_id: "m-1", hcb_type_id: "hcb-15", type: "Production", quantity: 1582, ref_id: "prod-2", created_at: yesterday },
    { id: "htx-p3", date: today, machine_id: "m-2", hcb_type_id: "hcb-20", type: "Production", quantity: 1775, ref_id: "prod-3", created_at: today },
    { id: "htx-s1", date: yesterday, machine_id: "m-1", hcb_type_id: "hcb-20", type: "Sale", quantity: -1200, ref_id: "sale-1", created_at: yesterday },
    { id: "htx-s2", date: today, machine_id: "m-1", hcb_type_id: "hcb-15", type: "Sale", quantity: -900, ref_id: "sale-2", created_at: today },
    { id: "htx-s3", date: today, machine_id: "m-2", hcb_type_id: "hcb-20", type: "Sale", quantity: -800, ref_id: "sale-3", created_at: today },
  ];

  const sales: SaleRecord[] = [
    {
      id: "sale-1",
      invoice_no: "GDN-001",
      date: yesterday,
      customer_id: "cust-1",
      customer_name: "AfroTsion Real Estate",
      customer_phone: "0922446688",
      machine_id: "m-1",
      hcb_type_id: "hcb-20",
      quantity: 1200,
      unit_price: 34,
      total_price: 40800,
      loading_status: "Loaded by Labour",
      site_delivery: true,
      delivery_location: "Bole Medhanialem Site 3",
      notes: "Direct site shipment",
      created_at: yesterday,
    },
    {
      id: "sale-2",
      invoice_no: "GDN-002",
      date: today,
      customer_id: "cust-2",
      customer_name: "Teklehaimanot Contractors",
      customer_phone: "0911223344",
      machine_id: "m-1",
      hcb_type_id: "hcb-15",
      quantity: 900,
      unit_price: 28,
      total_price: 25200,
      loading_status: "Loaded by Labour",
      site_delivery: false,
      delivery_location: "Factory Yard Pickup",
      notes: "Cash on delivery",
      created_at: today,
    },
    {
      id: "sale-3",
      invoice_no: "GDN-003",
      date: today,
      customer_id: "cust-3",
      customer_name: "Midroc Construction Site 4",
      customer_phone: "0933557799",
      machine_id: "m-2",
      hcb_type_id: "hcb-20",
      quantity: 800,
      unit_price: 34,
      total_price: 27200,
      loading_status: "Not Loaded by Labour",
      site_delivery: false,
      notes: "Partial payment agreed",
      created_at: today,
    },
  ];

  const payments: CustomerPayment[] = [
    { id: "pay-1", sale_id: "sale-1", amount: 30000, method: "Transfer", reference_number: "REC-001", date: yesterday, note: "Initial advance transfer", created_at: yesterday },
    { id: "pay-2", sale_id: "sale-2", amount: 25200, method: "Cash", reference_number: "REC-002", date: today, note: "Fully settled on yard pickup", created_at: today },
    { id: "pay-3", sale_id: "sale-3", amount: 15000, method: "Transfer", reference_number: "REC-003", date: today, note: "55% advance transfer", created_at: today },
  ];

  const expenses: ExpenseRecord[] = [
    {
      id: "exp-1",
      date: yesterday,
      expense_type: "Fuel",
      title: "Diesel for CAT 65kVA Generator",
      price: 4500,
      paid_to: "TotalEnergies Lemikura",
      payment_method: "Cash",
      receipt_no: "TOT-8761",
      notes: "Power outage operation backup",
      created_at: yesterday,
    },
    {
      id: "exp-2",
      date: today,
      expense_type: "Machine Maintenance",
      title: "Hydraulic oil replacement & filter check (M1)",
      price: 3200,
      paid_to: "Mesfin Engineering Services",
      payment_method: "Transfer",
      receipt_no: "MES-0091",
      notes: "Preventative valve inspection",
      created_at: today,
    },
    {
      id: "exp-3",
      date: today,
      expense_type: "Electricity",
      title: "Ethiopian Electric Utility monthly prepaid token",
      price: 5800,
      paid_to: "EEU Lemikura District",
      payment_method: "Transfer",
      receipt_no: "EEU-332991",
      notes: "Factory line 3-phase meter",
      created_at: today,
    },
  ];

  const labourPayments: LabourPayment[] = [
    {
      id: "lp-1",
      date: yesterday,
      worker_name: "Yared & Team (Loading Crew)",
      labour_rate_id: "lr-2",
      labour_rate_type: "HCB Loading (Per Block)",
      quantity_or_units: 1200,
      unit_rate: 1.2,
      total_amount: 1440,
      payment_method: "Cash",
      voucher_no: "VCH-089",
      notes: "Loaded 1200 blocks for AfroTsion truck",
      created_at: yesterday,
    },
    {
      id: "lp-2",
      date: today,
      worker_name: "Alemayehu T. (M1 Operator)",
      labour_rate_id: "lr-4",
      labour_rate_type: "Machine Operator (Weekly)",
      quantity_or_units: 1,
      unit_rate: 2800,
      total_amount: 2800,
      payment_method: "Transfer",
      voucher_no: "VCH-090",
      notes: "Weekly technician payroll",
      created_at: today,
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    { id: "l-1", timestamp: today + "T08:30:00.000Z", action: "Record Production", module: "Production", details: "M2 produced 1,775 good blocks (HCB 20)", user: "Manager" },
    { id: "l-2", timestamp: today + "T09:15:00.000Z", action: "Create Sale", module: "Sales", details: "GDN-003 to Midroc Construction: 800 blocks", user: "Manager" },
    { id: "l-3", timestamp: today + "T10:00:00.000Z", action: "Record Payment", module: "Sales", details: "Received ETB 15,000 for GDN-003 via Transfer", user: "Manager" },
  ];

  const orders: CustomerOrder[] = [
    {
      id: "ord-101",
      order_number: "ORD-001",
      customer_id: "cust-3",
      customer_name: "Midroc Construction Site 4",
      customer_phone: "0933557799",
      customer_account_type: "Corporate",
      hcb_type_id: "hcb-20",
      quantity: 2500,
      delivery_location: "Lemikura Ring Road Project Site",
      loading_status: "Loaded by Labour",
      customer_notes: "Require 2,500 HCB 20 standard blocks. Needs morning delivery.",
      status: "pending_quote",
      created_at: today,
    },
    {
      id: "ord-102",
      order_number: "ORD-002",
      customer_id: "cust-2",
      customer_name: "Teklehaimanot Contractors",
      customer_phone: "0911223344",
      customer_account_type: "Corporate",
      hcb_type_id: "hcb-15",
      quantity: 1200,
      delivery_location: "Goro Industrial Village Site B",
      loading_status: "Loaded by Labour",
      customer_notes: "Partition wall construction blocks.",
      unit_price: 28,
      delivery_fee: 1800,
      total_price: 1200 * 28 + 1800,
      price_set_by: "Manager",
      price_set_at: today,
      owner_notes: "Discounted corporate rate applied @ 28 ETB/block. Site delivery arranged.",
      status: "price_set",
      created_at: yesterday,
    },
    {
      id: "ord-103",
      order_number: "ORD-003",
      customer_id: "cust-1",
      customer_name: "AfroTsion Real Estate",
      customer_phone: "0922446688",
      customer_account_type: "Corporate",
      hcb_type_id: "hcb-20",
      quantity: 1500,
      delivery_location: "Factory Yard Collection",
      loading_status: "Loaded by Labour",
      customer_notes: "Customer dispatching own Sino truck to plant yard.",
      unit_price: 34,
      delivery_fee: 0,
      total_price: 1500 * 34,
      price_set_by: "Manager",
      price_set_at: yesterday,
      owner_notes: "Standard HCB 20 rate. Labour loading ready at yard.",
      status: "confirmed",
      confirmed_at: today,
      sale_invoice_no: "GDN-001",
      created_at: twoDaysAgo,
    },
    {
      id: "ord-104",
      order_number: "ORD-004",
      customer_id: "cust-3",
      customer_name: "Midroc Mega Commercial Complex",
      customer_phone: "0933557799",
      customer_account_type: "Corporate",
      hcb_type_id: "hcb-20",
      quantity: 10000,
      dispatched_quantity: 2400,
      dispatches: [
        {
          id: "disp-104-1",
          order_id: "ord-104",
          order_number: "ORD-004",
          trip_number: 1,
          date: twoDaysAgo,
          machine_id: "m-1",
          quantity: 1200,
          truck_plate: "AA 3-84729",
          driver_name: "Tadesse M.",
          loading_status: "Loaded by Labour",
          site_delivery: true,
          delivery_location: "Bole Medhanialem Project Site",
          sale_invoice_no: "GDN-004-1",
          notes: "Trip #1 - Morning load",
          created_at: twoDaysAgo,
        },
        {
          id: "disp-104-2",
          order_id: "ord-104",
          order_number: "ORD-004",
          trip_number: 2,
          date: yesterday,
          machine_id: "m-2",
          quantity: 1200,
          truck_plate: "AA 3-92144",
          driver_name: "Bekele K.",
          loading_status: "Loaded by Labour",
          site_delivery: true,
          delivery_location: "Bole Medhanialem Project Site",
          sale_invoice_no: "GDN-004-2",
          notes: "Trip #2 - Afternoon load",
          created_at: yesterday,
        },
      ],
      delivery_location: "Bole Medhanialem Project Site",
      loading_status: "Loaded by Labour",
      customer_notes: "Contract for 10,000 blocks (HCB 20). Partial dispatches over 2 weeks.",
      unit_price: 34,
      delivery_fee: 15000,
      total_price: 10000 * 34 + 15000,
      price_set_by: "Manager",
      price_set_at: threeDaysAgo,
      owner_notes: "Quoted wholesale rate @ 34 ETB/block. Multi-day haulage agreed.",
      status: "partially_dispatched",
      confirmed_at: twoDaysAgo,
      created_at: threeDaysAgo,
    },
  ];

  return {
    company: COMPANY_DEFAULTS,
    machines: DEFAULT_MACHINES,
    hcbTypes: DEFAULT_HCB_TYPES,
    customers,
    orders,
    materialPurchases,
    cementTransactions,
    productions,
    cementOtherUses,
    hcbTransactions,
    sales,
    payments,
    expenses,
    labourRates: DEFAULT_LABOUR_RATES,
    labourPayments,
    auditLogs,
  };
}
