import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from "react";
import { getCurrentDeviceProfile, getStoredDeviceTheme, saveDeviceTheme } from "../lib/theme";
import type {
  CompanySettings,
  Machine,
  HcbType,
  ProductionRecord,
  Customer,
  OwnerUser,
  SaleItem,
  SaleRecord,
  CustomerPayment,
  MaterialPurchase,
  CementTransaction,
  HcbStockTransaction,
  ExpenseRecord,
  CementOtherUse,
  LabourRate,
  LabourPayment,
  AuditLogEntry,
  CustomerOrder,
  CustomerOrderItem,
  OrderDispatch,
  OrderDispatchItem,
  OrderStatus,
  SupplierPayment,
  MachineEfficiencyStats,
  SystemAlert,
  CustomerLedgerStats,
  CustomerLedgerEntry,
  PumicePurchase,
  PaymentMethod,
  VatPurchaseRecord,
  PayrollTaxRecord,
  TaxSettlementRecord,
  ManualVatSaleRecord,
  InternalTransferRecord,
  PumiceStockTransaction,
  ProformaInvoice,
  OfficialLetter,
  SupplyAgreement,
} from "../types";
import {
  COMPANY_DEFAULTS,
  DEFAULT_MACHINES,
  DEFAULT_HCB_TYPES,
  DEFAULT_LABOUR_RATES,
  quintalToBags,
} from "../lib/constants";
import {
  todayISO,
  isoDate,
  getSaleNetRevenue,
  calculateSaleTaxBreakdown,
  getNextSequentialCode,
  getNextCustomerInvoiceNumber,
  normalizeEntityName,
  normalizeEntityKey,
  chooseBetterDisplayCase,
  canonicalizeEntityName,
  toGdnDocumentNumber,
} from "../lib/format";
import { round2 } from "../lib/taxLedger";
import { notifySuccess, notifyError } from "../lib/notify";
import { desktopBridge } from "../lib/desktopBridge";
import { clearAllDrafts, hydrateDraftsAndKvFromDesktop, saveKvMirror } from "../lib/draftStorage";
import { recordLoadedByInput } from "../lib/loadedByHistory";
import { computeUpdatedOrderTotals } from "../lib/orderEdit";
import { getNextTripNumber, sortDispatchesAsc } from "../lib/tripOrder";
import { getNextReceiptCode, getNextLabourVoucherCode } from "../lib/receiptOrder";
import {
  BACKUP_EXTRA_STORAGE_KEYS,
  clearAllBackupExtras,
  collectBackupExtras,
  restoreBackupExtras,
} from "../lib/backupExtras";
import {
  EXTERNAL_DEPOSIT_SOURCE,
  getDefaultBankPaymentMethod,
  isBankPaymentMethod,
  isCashPaymentMethod,
} from "../lib/bankAccounts";
import { computePumiceStockSummary, type PumiceStockSummary } from "../lib/pumiceStock";
import { saveAutoSnapshot } from "../lib/autoSnapshots";
import { buildDemoSeedData } from "./demoSeed";
import {
  mergeLabourRates as mergeLabourRatesHelper,
  normalizeLoadedPayload,
} from "./dataNormalization";
import {
  computeBulkDeliveryTaxPlan,
  type VatPricingConversionMode,
} from "../lib/taxLedger";
import { useAuth } from "./AuthContext";
import {
  ALL_SLICE_IDS,
  getOrCreateDeviceId,
  hashSlicePayload,
  hasMeaningfulFactoryData,
  splitDataIntoSlices,
  subscribeWorkspaceSlices,
  writeWorkspaceSlice,
  type SliceId,
  type SyncStatusState,
} from "../lib/firestoreSync";

interface DataContextType {
  // Config & Theme
  isDataLoaded: boolean;
  company: CompanySettings;
  updateCompany: (settings: Partial<CompanySettings>) => void;
  theme: "light" | "dark";
  toggleTheme: () => void;

  // Master Data
  machines: Machine[];
  addMachine: (m: Omit<Machine, "id">) => void;
  updateMachine: (id: string, m: Partial<Machine>) => void;
  deleteMachine: (id: string) => boolean;
  hcbTypes: HcbType[];
  addHcbType: (t: Omit<HcbType, "id">) => void;
  updateHcbType: (id: string, t: Partial<HcbType>) => void;
  deleteHcbType: (id: string) => void;
  customers: Customer[];
  addCustomer: (c: Omit<Customer, "id" | "created_at">) => Customer;
  updateCustomer: (id: string, c: Partial<Customer>) => void;
  deleteCustomer: (id: string) => void;

  // Operations
  productions: ProductionRecord[];
  createProduction: (p: Omit<ProductionRecord, "id" | "created_at" | "total_panels" | "total_blocks" | "good_blocks">) => boolean;
  updateProduction: (id: string, p: Partial<ProductionRecord>) => boolean;
  deleteProduction: (id: string) => boolean;
  deleteProductionsBulk: (ids: string[]) => boolean;

  sales: SaleRecord[];
  payments: CustomerPayment[];
  createSale: (s: Omit<SaleRecord, "id" | "created_at" | "total_price">, initialPayment?: number, paymentMethod?: PaymentMethod) => boolean;
  updateSale: (
    id: string,
    s: Partial<Omit<SaleRecord, "id" | "created_at">>,
    paymentConfig?: { payment_status?: "full" | "partial" | "unpaid"; paid_amount?: number; payment_method?: PaymentMethod }
  ) => boolean;
  addPaymentToSale: (saleId: string, amount: number, method: PaymentMethod, refNo?: string, date?: string, note?: string) => boolean;
  updateCustomerPayment: (
    id: string,
    updates: {
      date: string;
      amount: number;
      method: PaymentMethod;
      reference_number?: string;
      note?: string;
    }
  ) => boolean;
  updateCustomerPaymentGroup: (
    ids: string[],
    updates: {
      date: string;
      amount: number;
      method: PaymentMethod;
      reference_number?: string;
      note?: string;
    }
  ) => boolean;
  deleteCustomerPayment: (id: string) => boolean;
  recordCustomerAccountPayment: (customerId: string, amount: number, method: PaymentMethod, date: string, note?: string, refNo?: string) => boolean;
  convertDeliveryInvoicesToTaxSales: (input: {
    targets: Array<{ saleId?: string; orderId?: string; dispatchId?: string }>;
    fs_no?: string;
    tax_invoice_date: string;
    with_vat?: boolean;
    with_wht: boolean;
    vat_pricing_mode: VatPricingConversionMode;
    customer_tin?: string;
  }) => boolean;
  deleteSale: (id: string) => boolean;
  deleteSalesBulk: (targets: Array<{ saleId?: string; orderId?: string; dispatchId?: string }>) => boolean;

  // Customer Orders, Price Setting & Quotations
  orders: CustomerOrder[];
  createCustomerOrder: (
    order: Omit<CustomerOrder, "id" | "order_number" | "created_at" | "status"> & {
      unit_price?: number;
      with_vat?: boolean;
      with_wht?: boolean;
      owner_notes?: string;
      paid_amount?: number;
      payment_method?: PaymentMethod;
      items?: Array<{ hcb_type_id: string; quantity: number; unit_price?: number }>;
    }
  ) => CustomerOrder;
  setOrderPrice: (
    orderId: string,
    unitPrice: number,
    deliveryFee?: number,
    ownerNotes?: string,
    withVat?: boolean,
    withWht?: boolean,
    itemPrices?: Record<string, number>
  ) => boolean;
  confirmCustomerOrder: (orderId: string, customerNotes?: string) => boolean;
  dispatchOrderLoad: (
    orderId: string,
    dispatchData: {
      date: string;
      machine_id: string;
      hcb_type_id?: string;
      quantity: number;
      items?: Array<{ hcb_type_id: string; quantity: number; machine_id?: string; unit_price?: number }>;
      truck_plate?: string;
      driver_name?: string;
      dispatcher_name?: string;
      loading_status: "Loaded by Labour" | "Not Loaded by Labour";
      loaded_by?: string;
      delivery_location?: string;
      fs_no?: string;
      with_vat?: boolean;
      has_tax_attachment?: boolean;
      with_wht?: boolean;
      paid_amount?: number;
      payment_method?: PaymentMethod;
      notes?: string;
    }
  ) => boolean;
  updateOrderDispatch: (
    orderId: string,
    dispatchId: string,
    dispatchData: {
      date: string;
      machine_id: string;
      hcb_type_id?: string;
      quantity: number;
      items?: Array<{ hcb_type_id: string; quantity: number; machine_id?: string; unit_price?: number }>;
      unit_price?: number;
      with_vat?: boolean;
      has_tax_attachment?: boolean;
      with_wht?: boolean;
      sale_invoice_no?: string;
      fs_no?: string;
      truck_plate?: string;
      driver_name?: string;
      dispatcher_name?: string;
      loading_status: "Loaded by Labour" | "Not Loaded by Labour";
      loaded_by?: string;
      delivery_location?: string;
      notes?: string;
      paymentConfig?: {
        payment_status?: "full" | "partial" | "unpaid";
        paid_amount?: number;
        payment_method?: PaymentMethod;
      };
    }
  ) => boolean;
  deleteOrderDispatch: (orderId: string, dispatchId: string) => boolean;
  updateCustomerOrder: (orderId: string, updates: Partial<CustomerOrder>) => boolean;
  deleteCustomerOrder: (orderId: string) => boolean;

  // Customer Account Session & Auth
  currentCustomerUser: Customer | null;
  loginCustomer: (identifier: string, pin: string) => { success: boolean; customer?: Customer; error?: string };
  signupCustomer: (customerData: Omit<Customer, "id" | "created_at">) => { success: boolean; customer?: Customer; error?: string };
  logoutCustomer: () => void;

  // Owner & Factory Admin Session & Auth
  currentOwnerUser: OwnerUser | null;
  loginOwner: (identifier: string, pin: string) => { success: boolean; error?: string };
  loginOwnerWithGoogle: (user: { uid: string; displayName: string | null; email: string | null; photoURL?: string | null }) => void;
  logoutOwner: () => void;

  // Materials
  materialPurchases: MaterialPurchase[];
  pumicePurchases: PumicePurchase[];
  supplierPayments: SupplierPayment[];
  addMaterialPurchase: (mp: Omit<MaterialPurchase, "id" | "created_at">) => boolean;
  updateMaterialPurchase: (id: string, mp: Omit<MaterialPurchase, "id" | "created_at">) => boolean;
  addPumicePurchase: (pp: Omit<PumicePurchase, "id" | "created_at">) => boolean;
  addPumicePurchasesBatch: (items: Omit<PumicePurchase, "id" | "created_at">[]) => boolean;
  updatePumicePurchase: (id: string, pp: Omit<PumicePurchase, "id" | "created_at">) => boolean;
  updatePumiceVendor: (
    oldVendorName: string,
    updates: {
      owner_name: string;
      supplier_driver_name?: string;
      truck_plate_number?: string;
      material_place?: string;
      old_driver_name?: string;
      old_plate?: string;
      old_place?: string;
    }
  ) => boolean;
  updateMaterialSupplier: (oldSupplierName: string, updates: { supplier_name: string }) => boolean;
  payMaterialPurchase: (purchaseId: string, amount: number, method: PaymentMethod, referenceNo?: string) => boolean;
  paySupplierBalance: (supplierName: string, amount: number, method: PaymentMethod, referenceNo?: string) => boolean;
  payPumicePurchase: (purchaseId: string, amount: number, method: PaymentMethod, referenceNo?: string) => boolean;
  payPumiceVendorBalance: (vendorName: string, amount: number, method: PaymentMethod, referenceNo?: string) => boolean;
  updateSupplierPayment: (
    id: string,
    updates: {
      date: string;
      supplier_name: string;
      amount: number;
      method: PaymentMethod;
      reference_no?: string;
      notes?: string;
    }
  ) => boolean;
  updateSupplierPaymentGroup: (
    ids: string[],
    updates: {
      date: string;
      supplier_name: string;
      amount: number;
      method: PaymentMethod;
      reference_no?: string;
      notes?: string;
    }
  ) => boolean;
  deleteSupplierPayment: (id: string) => boolean;
  deleteMaterialPurchase: (id: string) => boolean;
  deleteMaterialPurchasesBulk: (ids: string[]) => boolean;
  deletePumicePurchase: (id: string) => boolean;
  deletePumicePurchasesBulk: (ids: string[]) => boolean;
  cementTransactions: CementTransaction[];
  hcbTransactions: HcbStockTransaction[];
  cementOtherUses: CementOtherUse[];
  addCementOtherUse: (cou: Omit<CementOtherUse, "id" | "created_at">) => boolean;
  deleteCementOtherUse: (id: string) => boolean;

  // Finance
  expenses: ExpenseRecord[];
  addExpense: (e: Omit<ExpenseRecord, "id" | "created_at">) => boolean;
  updateExpense: (id: string, e: Omit<ExpenseRecord, "id" | "created_at">) => boolean;
  deleteExpense: (id: string) => boolean;
  labourRates: LabourRate[];
  updateLabourRate: (id: string, rate: Partial<LabourRate>) => void;
  addLabourRate: (rate: Omit<LabourRate, "id">) => void;
  deleteLabourRate: (id: string) => void;
  resetLabourRatesToDefault: () => void;
  labourPayments: LabourPayment[];
  addLabourPayment: (lp: Omit<LabourPayment, "id" | "created_at"> & { total_amount?: number }) => boolean;
  updateLabourPayment: (id: string, updates: Partial<Omit<LabourPayment, "id" | "created_at">>) => boolean;
  deleteLabourPayment: (id: string) => boolean;
  deleteReceiptsAndPaymentsBulk: (
    items: Array<{
      kind: "customer-receipt" | "supplier-payment" | "expense" | "labour-payment" | "tax-settlement";
      id: string;
    }>
  ) => boolean;

  // Government Tax & VAT Ledger
  vatPurchases: VatPurchaseRecord[];
  addVatPurchase: (vp: Omit<VatPurchaseRecord, "id" | "created_at">) => boolean;
  updateVatPurchase: (id: string, updates: Partial<VatPurchaseRecord>) => boolean;
  deleteVatPurchase: (id: string) => boolean;
  payrollTaxes: PayrollTaxRecord[];
  addPayrollTax: (pt: Omit<PayrollTaxRecord, "id" | "created_at">) => boolean;
  togglePayrollTaxStatus: (id: string) => boolean;
  deletePayrollTax: (id: string) => boolean;
  taxSettlements: TaxSettlementRecord[];
  addTaxSettlement: (ts: Omit<TaxSettlementRecord, "id" | "created_at">) => boolean;
  updateTaxSettlement: (id: string, updates: Partial<Omit<TaxSettlementRecord, "id" | "created_at">>) => boolean;
  deleteTaxSettlement: (id: string) => boolean;
  manualVatSales: ManualVatSaleRecord[];
  addManualVatSale: (ms: Omit<ManualVatSaleRecord, "id" | "created_at">) => boolean;
  updateManualVatSale: (id: string, updates: Partial<ManualVatSaleRecord>) => boolean;
  deleteManualVatSale: (id: string) => boolean;
  updateTaxLedgerFsNumbers: (
    updates: Array<{
      targetKind: "sale" | "batch" | "order" | "manual" | "vat-purchase";
      targetIds: string[];
      field: "fs_no" | "wht_fs_no";
      value: string;
    }>
  ) => boolean;

  // Cash <-> Bank & Bank <-> Bank Internal Transfers
  internalTransfers: InternalTransferRecord[];
  addInternalTransfer: (tx: Omit<InternalTransferRecord, "id" | "created_at">) => boolean;
  updateInternalTransfer: (
    id: string,
    updates: Partial<Omit<InternalTransferRecord, "id" | "created_at">>
  ) => boolean;
  deleteInternalTransfer: (id: string) => boolean;
  hiddenBankStatementIds: string[];
  hideBankStatementEntry: (entryId: string, summaryLabel?: string) => void;
  hideBankStatementEntriesBulk: (entryIds: string[], summaryLabel?: string) => void;
  restoreBankStatementEntry: (entryId: string) => void;
  restoreAllBankStatementEntries: () => void;

  // Pumice Stock Ledger & Alerts
  pumiceTransactions: PumiceStockTransaction[];
  pumiceStockTrucks: number;
  pumiceStockSummary: PumiceStockSummary;
  addPumiceStockEntry: (entry: {
    date: string;
    type: "Opening Stock" | "Production Usage" | "Adjustment";
    quantity_trucks: number;
    notes?: string;
  }) => boolean;
  deletePumiceStockEntry: (id: string) => boolean;

  // Centralized Commercial Documents (Proforma Invoices, Official Letters & Supply Agreements)
  proformaInvoices: ProformaInvoice[];
  setProformaInvoices: React.Dispatch<React.SetStateAction<ProformaInvoice[]>>;
  officialLetters: OfficialLetter[];
  setOfficialLetters: React.Dispatch<React.SetStateAction<OfficialLetter[]>>;
  supplyAgreements: SupplyAgreement[];
  setSupplyAgreements: React.Dispatch<React.SetStateAction<SupplyAgreement[]>>;

  // Audit Log
  auditLogs: AuditLogEntry[];
  addAuditLog: (action: string, module: string, details: string) => void;

  // Derived Values
  cementStockBags: number;
  cementStockByLocation: { m1: number; m2: number; other: number; total: number };
  getCementStock: (locationId?: string) => number;
  cementStatus: "normal" | "low" | "critical" | "out";
  getHcbStock: (machineId?: string, hcbTypeId?: string) => number;
  hcbStockMatrix: Record<string, number>; // key: `${machine_id}|${hcb_type_id}` -> quantity
  getSalePaymentSummary: (saleId: string) => { paid: number; balance: number; status: "Paid" | "Partial" | "Unpaid" };
  getCustomerStats: (customerId: string) => CustomerLedgerStats;
  getCustomerLedgerEntries: (customerId: string) => CustomerLedgerEntry[];
  machineAnalytics: Record<string, MachineEfficiencyStats>;
  systemAlerts: SystemAlert[];

  // Pre-Stock & Opening Inventory Leftover
  addHcbPreStock: (params: {
    machine_id: string;
    hcb_type_id: string;
    quantity: number;
    date?: string;
    notes?: string;
  }) => boolean;
  deleteHcbPreStock: (id: string) => boolean;
  addCementPreStock: (params: {
    machine_id?: string;
    quantity_bags: number;
    date?: string;
    notes?: string;
  }) => boolean;

  // Stock Valuation in Br
  hcbValuationRates: Record<string, number>;
  setHcbValuationRate: (typeId: string, rate: number) => void;
  totalHcbStockValue: number;

  // Dashboard Metrics
  revenueToday: number;
  cashToday: number;
  transferToday: number;
  expenseToday: number;
  purchaseCostToday: number;
  labourToday: number;
  profitToday: number;
  outstandingTotal: number;
  goodBlocksToday: number;
  sevenDayTrend: Array<{
    date: string;
    label: string;
    blocks: number;
    revenue: number;
    expenses: number;
  }>;

  // Backup & Reset
  backupData: () => string;
  restoreData: (jsonStr: string) => boolean;
  resetToDemo: () => void;
  resetDashboardNumbers: () => void;
  clearAllData: () => void;

  // Multi-Device Cloud Sync
  syncState: SyncStatusState;
  triggerCloudSyncNow: () => Promise<void>;
}

const STORAGE_KEY = "app_mfg_store_v1";

const DataContext = createContext<DataContextType | null>(null);

export const mergeLabourRates = mergeLabourRatesHelper;

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    getStoredDeviceTheme(getCurrentDeviceProfile()) === "obsidian" ? "dark" : "light"
  );

  useEffect(() => {
    const syncFromDom = () => {
      const isDarkDom =
        document.documentElement.classList.contains("dark") ||
        document.documentElement.getAttribute("data-glass-theme") === "obsidian";
      setTheme(isDarkDom ? "dark" : "light");
    };
    syncFromDom();
    const observer = new MutationObserver(syncFromDom);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-glass-theme"],
    });
    return () => observer.disconnect();
  }, []);

  const toggleTheme = useCallback(() => {
    const profile = getCurrentDeviceProfile();
    if (profile === "desktop") {
      saveDeviceTheme("desktop", "sunset");
      setTheme("light");
      return;
    }
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      const nextGlass = next === "dark" ? "obsidian" : "sunset";
      saveDeviceTheme(profile, nextGlass);
      return next;
    });
  }, []);

  // State slices
  const [company, setCompany] = useState<CompanySettings>(COMPANY_DEFAULTS);
  const [machines, setMachines] = useState<Machine[]>(DEFAULT_MACHINES);
  const [hcbTypes, setHcbTypes] = useState<HcbType[]>(DEFAULT_HCB_TYPES);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [currentCustomerUser, setCurrentCustomerUser] = useState<Customer | null>(() => {
    try {
      const saved = localStorage.getItem("app_active_customer_session");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [currentOwnerUser, setCurrentOwnerUser] = useState<OwnerUser | null>(() => {
    try {
      const saved = localStorage.getItem("app_active_owner_session_v2");
      if (saved) return JSON.parse(saved);
      return null;
    } catch {
      return null;
    }
  });
  const [productions, setProductions] = useState<ProductionRecord[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [materialPurchases, setMaterialPurchases] = useState<MaterialPurchase[]>([]);
  const [pumicePurchases, setPumicePurchases] = useState<PumicePurchase[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
  const [cementTransactions, setCementTransactions] = useState<CementTransaction[]>([]);
  const [cementOtherUses, setCementOtherUses] = useState<CementOtherUse[]>([]);
  const [hcbTransactions, setHcbTransactions] = useState<HcbStockTransaction[]>([]);
  const [hcbValuationRates, setHcbValuationRates] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem("app_hcb_valuation_rates");
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      "hcb-20": 34,
      "hcb-15": 30,
      "hcb-10": 26,
      "hcb-hourdis-20": 42,
    };
  });
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [labourRates, setLabourRates] = useState<LabourRate[]>(DEFAULT_LABOUR_RATES);
  const [labourPayments, setLabourPayments] = useState<LabourPayment[]>([]);
  const [vatPurchases, setVatPurchases] = useState<VatPurchaseRecord[]>([]);
  const [payrollTaxes, setPayrollTaxes] = useState<PayrollTaxRecord[]>([]);
  const [taxSettlements, setTaxSettlements] = useState<TaxSettlementRecord[]>([]);
  const [manualVatSales, setManualVatSales] = useState<ManualVatSaleRecord[]>([]);
  const [internalTransfers, setInternalTransfers] = useState<InternalTransferRecord[]>([]);
  const [pumiceTransactions, setPumiceTransactions] = useState<PumiceStockTransaction[]>([]);
  const [proformaInvoices, setProformaInvoices] = useState<ProformaInvoice[]>(() => {
    try {
      const saved = localStorage.getItem(BACKUP_EXTRA_STORAGE_KEYS.proformas);
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [officialLetters, setOfficialLetters] = useState<OfficialLetter[]>(() => {
    try {
      const saved = localStorage.getItem(BACKUP_EXTRA_STORAGE_KEYS.officialLetters);
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [supplyAgreements, setSupplyAgreements] = useState<SupplyAgreement[]>(() => {
    try {
      const saved = localStorage.getItem(BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements);
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // Audit log helper (declared first before consumers)
  const addAuditLog = useCallback((action: string, module: string, details: string) => {
    const entry: AuditLogEntry = {
      id: "log-" + Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toISOString(),
      action,
      module,
      details,
      user: "Manager",
    };
    setAuditLogs((prev) => [entry, ...prev.slice(0, 199)]);
  }, []);

  // Seed demo data
  const seedDemoData = useCallback(() => {
    const seed = buildDemoSeedData();
    setCompany(seed.company);
    setMachines(seed.machines);
    setHcbTypes(seed.hcbTypes);
    setCustomers(seed.customers);
    setOrders(seed.orders);
    setMaterialPurchases(seed.materialPurchases);
    setCementTransactions(seed.cementTransactions);
    setProductions(seed.productions);
    setCementOtherUses(seed.cementOtherUses);
    setHcbTransactions(seed.hcbTransactions);
    setSales(seed.sales);
    setPayments(seed.payments);
    setExpenses(seed.expenses);
    setLabourRates(seed.labourRates);
    setLabourPayments(seed.labourPayments);
    setInternalTransfers([]);
    setPumiceTransactions([]);
    setAuditLogs(seed.auditLogs);

    notifySuccess("Demo database initialized with authentic manufacturing records.");
  }, []);

  // Track whether initial database load has completed
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const isLoadedRef = useRef(false);
  const latestDataRef = useRef<any>(null);

  // Cloud Sync (Firebase Firestore real-time + IndexedDB offline queue)
  const {
    user: cloudUser,
    authReady,
    workspaceId: activeWorkspaceId,
    isWorkspaceOwner,
  } = useAuth();
  const localDeviceIdRef = useRef<string>(getOrCreateDeviceId());
  const cloudSliceHashesRef = useRef<Partial<Record<SliceId, string>>>({});
  const cloudSliceRevisionsRef = useRef<Partial<Record<SliceId, number>>>({});
  const cloudReadyWorkspaceRef = useRef<string | null>(null);
  const cloudSyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudSyncInFlightRef = useRef<boolean>(false);
  const cloudSyncQueuedRef = useRef<boolean>(false);
  const cloudSyncForceQueuedRef = useRef<boolean>(false);
  const cloudInFlightSlicesRef = useRef<Set<SliceId>>(new Set());
  const [syncState, setSyncState] = useState<SyncStatusState>({
    status: "disconnected",
    pendingWrites: false,
    fromCache: false,
    lastSyncedAt: null,
    errorMessage: null,
    workspaceId: null,
    isOwner: true,
  });

  const applyLoadedPayload = useCallback((parsed: any) => {
    const normalized = normalizeLoadedPayload(parsed);
    if (!normalized) return;
    if (normalized.company) setCompany(normalized.company);
    if (normalized.machines) setMachines(normalized.machines);
    if (normalized.hcbTypes) setHcbTypes(normalized.hcbTypes);
    if (normalized.customers) setCustomers(normalized.customers);
    if (normalized.orders) setOrders(normalized.orders);
    if (normalized.productions) setProductions(normalized.productions);
    if (normalized.sales) setSales(normalized.sales);
    if (normalized.payments) setPayments(normalized.payments);
    if (normalized.materialPurchases) setMaterialPurchases(normalized.materialPurchases);
    if (normalized.pumicePurchases) setPumicePurchases(normalized.pumicePurchases);
    if (normalized.supplierPayments) setSupplierPayments(normalized.supplierPayments);
    if (normalized.cementTransactions) setCementTransactions(normalized.cementTransactions);
    if (normalized.cementOtherUses) setCementOtherUses(normalized.cementOtherUses);
    if (normalized.hcbTransactions) setHcbTransactions(normalized.hcbTransactions);
    if (normalized.hcbValuationRates) setHcbValuationRates(normalized.hcbValuationRates);
    if (normalized.expenses) setExpenses(normalized.expenses);
    if (normalized.labourRates) setLabourRates(normalized.labourRates);
    if (normalized.labourPayments) setLabourPayments(normalized.labourPayments);
    if (normalized.vatPurchases) setVatPurchases(normalized.vatPurchases);
    if (normalized.payrollTaxes) setPayrollTaxes(normalized.payrollTaxes);
    if (normalized.taxSettlements) setTaxSettlements(normalized.taxSettlements);
    if (normalized.manualVatSales) setManualVatSales(normalized.manualVatSales);
    if (normalized.internalTransfers) setInternalTransfers(normalized.internalTransfers);
    if (normalized.pumiceTransactions) setPumiceTransactions(normalized.pumiceTransactions);
    if (normalized.proformaInvoices) setProformaInvoices(normalized.proformaInvoices);
    if (normalized.officialLetters) setOfficialLetters(normalized.officialLetters);
    if (normalized.supplyAgreements) setSupplyAgreements(normalized.supplyAgreements);
    if (normalized.auditLogs) setAuditLogs(normalized.auditLogs);
  }, []);

  // Load from SQLite (WebView2 desktop host) or browser localStorage on mount
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      try {
        let loadedFromDesktop = false;

        if (desktopBridge.isDesktop()) {
          const res = await desktopBridge.getAllData();
          if (res.success && res.data) {
            const dbData = res.data;
            hydrateDraftsAndKvFromDesktop(dbData);
            const hasSqliteRecords =
              Boolean(dbData.company) ||
              (Array.isArray(dbData.sales) && dbData.sales.length > 0) ||
              (Array.isArray(dbData.orders) && dbData.orders.length > 0) ||
              (Array.isArray(dbData.productions) && dbData.productions.length > 0) ||
              (Array.isArray(dbData.customers) && dbData.customers.length > 0) ||
              (Array.isArray(dbData.machines) && dbData.machines.length > 0);

            if (hasSqliteRecords) {
              // Recover multi-item line arrays from localStorage cache if an older desktop SQLite schema dropped them
              try {
                const rawLocal = localStorage.getItem(STORAGE_KEY);
                if (rawLocal) {
                  const localParsed = JSON.parse(rawLocal);
                  if (Array.isArray(dbData.orders) && Array.isArray(localParsed?.orders)) {
                    const localOrderMap = new Map<string, any>(localParsed.orders.map((lo: any) => [lo.id, lo]));
                    dbData.orders = dbData.orders.map((ord: any) => {
                      if ((!Array.isArray(ord.items) || ord.items.length === 0) && localOrderMap.has(ord.id)) {
                        const localOrd = localOrderMap.get(ord.id);
                        if (Array.isArray(localOrd?.items) && localOrd.items.length > 0) {
                          const localQtySum = localOrd.items.reduce((sum: number, it: any) => sum + (Number(it.quantity) || 0), 0);
                          if (localQtySum === Number(ord.quantity)) {
                            return { ...ord, items: localOrd.items };
                          }
                        }
                      }
                      return ord;
                    });
                  }
                  if (Array.isArray(dbData.sales) && Array.isArray(localParsed?.sales)) {
                    const localSaleMap = new Map<string, any>(localParsed.sales.map((ls: any) => [ls.id, ls]));
                    dbData.sales = dbData.sales.map((s: any) => {
                      if ((!Array.isArray(s.items) || s.items.length === 0) && localSaleMap.has(s.id)) {
                        const localSale = localSaleMap.get(s.id);
                        if (Array.isArray(localSale?.items) && localSale.items.length > 0) {
                          const localQtySum = localSale.items.reduce((sum: number, it: any) => sum + (Number(it.quantity) || 0), 0);
                          if (localQtySum === Number(s.quantity)) {
                            return { ...s, items: localSale.items };
                          }
                        }
                      }
                      return s;
                    });
                  }
                }
              } catch {
                // Ignore localStorage recovery parse error
              }
              if (Array.isArray(dbData[BACKUP_EXTRA_STORAGE_KEYS.proformas]) && !dbData.proformaInvoices) {
                dbData.proformaInvoices = dbData[BACKUP_EXTRA_STORAGE_KEYS.proformas];
              }
              if (Array.isArray(dbData[BACKUP_EXTRA_STORAGE_KEYS.officialLetters]) && !dbData.officialLetters) {
                dbData.officialLetters = dbData[BACKUP_EXTRA_STORAGE_KEYS.officialLetters];
              }
              if (Array.isArray(dbData[BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements]) && !dbData.supplyAgreements) {
                dbData.supplyAgreements = dbData[BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements];
              }
              if (isMounted) applyLoadedPayload(dbData);
              loadedFromDesktop = true;
            }
          }
        }

        if (!loadedFromDesktop) {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (isMounted) applyLoadedPayload(parsed);

            // If running on Windows desktop with an empty SQLite DB, auto-migrate existing browser snapshot
            if (desktopBridge.isDesktop()) {
              desktopBridge.saveAllData(parsed).catch(() => {});
            }
          }
        }
      } catch (err) {
        console.error("Failed to load factory database:", err);
      } finally {
        if (isMounted) {
          isLoadedRef.current = true;
          setIsDataLoaded(true);
        }
      }
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [applyLoadedPayload]);

  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Sync centralized commercial documents (Proformas, Letters, Agreements) to localStorage & SQLite kv_store
  useEffect(() => {
    if (!isDataLoaded || !isLoadedRef.current) return;
    try {
      localStorage.setItem(BACKUP_EXTRA_STORAGE_KEYS.proformas, JSON.stringify(proformaInvoices));
    } catch {}
    saveKvMirror(BACKUP_EXTRA_STORAGE_KEYS.proformas, proformaInvoices);
  }, [isDataLoaded, proformaInvoices]);

  useEffect(() => {
    if (!isDataLoaded || !isLoadedRef.current) return;
    try {
      localStorage.setItem(BACKUP_EXTRA_STORAGE_KEYS.officialLetters, JSON.stringify(officialLetters));
    } catch {}
    saveKvMirror(BACKUP_EXTRA_STORAGE_KEYS.officialLetters, officialLetters);
  }, [isDataLoaded, officialLetters]);

  useEffect(() => {
    if (!isDataLoaded || !isLoadedRef.current) return;
    try {
      localStorage.setItem(BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements, JSON.stringify(supplyAgreements));
    } catch {}
    saveKvMirror(BACKUP_EXTRA_STORAGE_KEYS.supplyAgreements, supplyAgreements);
  }, [isDataLoaded, supplyAgreements]);

  // Debounced auto-save to SQLite (Desktop) & LocalStorage (Fallback/Cache)
  useEffect(() => {
    // CRITICAL: NEVER persist until initial database loading has completed!
    if (!isDataLoaded || !isLoadedRef.current) {
      return;
    }

    const dataToSave = {
      company,
      machines,
      hcbTypes,
      customers,
      orders,
      productions,
      sales,
      payments,
      materialPurchases,
      pumicePurchases,
      supplierPayments,
      cementTransactions,
      cementOtherUses,
      hcbTransactions,
      hcbValuationRates,
      expenses,
      labourRates,
      labourPayments,
      vatPurchases,
      payrollTaxes,
      taxSettlements,
      manualVatSales,
      internalTransfers,
      pumiceTransactions,
      proformaInvoices,
      officialLetters,
      supplyAgreements,
      auditLogs,
    };

    latestDataRef.current = dataToSave;

    // Periodic rolling recovery checkpoint (throttled to every 10 minutes, max 5 retained)
    saveAutoSnapshot("Auto-checkpoint", dataToSave, { minIntervalMs: 10 * 60 * 1000 });

    // Clear previous pending debounced save
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    // Short debounce (200ms) for fast crash-safe persistence without freezing UI during typing
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(dataToSave));
      } catch (e) {
        console.error("Failed to save to localStorage", e);
      }
      if (desktopBridge.isDesktop()) {
        desktopBridge.saveAllData(dataToSave).catch((err) => {
          console.error("Failed to save to SQLite via desktopBridge:", err);
        });
      }
    }, 200);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [
    isDataLoaded,
    company,
    machines,
    hcbTypes,
    customers,
    orders,
    productions,
    sales,
    payments,
    materialPurchases,
    pumicePurchases,
    supplierPayments,
    cementTransactions,
    cementOtherUses,
    hcbTransactions,
    hcbValuationRates,
    expenses,
    labourRates,
    labourPayments,
    vatPurchases,
    payrollTaxes,
    taxSettlements,
    manualVatSales,
    internalTransfers,
    pumiceTransactions,
    proformaInvoices,
    officialLetters,
    supplyAgreements,
    auditLogs,
  ]);

  // Flush changed domain slices to Firestore immediately (queues follow-up edits without dropping any)
  const flushCloudSync = useCallback(
    async (forceAll = false) => {
      if (
        !cloudUser?.uid ||
        !activeWorkspaceId ||
        cloudReadyWorkspaceRef.current !== activeWorkspaceId ||
        !latestDataRef.current
      ) {
        return;
      }

      if (cloudSyncInFlightRef.current) {
        cloudSyncQueuedRef.current = true;
        if (forceAll) cloudSyncForceQueuedRef.current = true;
        return;
      }

      const slices = splitDataIntoSlices(latestDataRef.current as Record<string, unknown>);
      const changed: Array<{ sliceId: SliceId; payload: Record<string, unknown>; hash: string }> = [];

      for (const sliceId of ALL_SLICE_IDS) {
        const payload = slices[sliceId];
        const hash = hashSlicePayload(payload);
        if (forceAll || cloudSliceHashesRef.current[sliceId] !== hash) {
          changed.push({ sliceId, payload, hash });
        }
      }

      if (changed.length === 0) return;

      cloudSyncInFlightRef.current = true;
      setSyncState((prev) => ({
        ...prev,
        status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "syncing",
        pendingWrites: true,
        errorMessage: null,
      }));

      let oversizedDetected = false;
      try {
        for (const item of changed) {
          const knownRevision = cloudSliceRevisionsRef.current[item.sliceId] || 0;
          cloudInFlightSlicesRef.current.add(item.sliceId);
          try {
            const res = await writeWorkspaceSlice({
              workspaceId: activeWorkspaceId,
              sliceId: item.sliceId,
              payload: item.payload,
              knownRevision,
              deviceId: localDeviceIdRef.current,
            });
            if (res.oversized) {
              oversizedDetected = true;
            } else if (!res.skipped) {
              cloudSliceHashesRef.current[item.sliceId] = item.hash;
              cloudSliceRevisionsRef.current[item.sliceId] = Math.max(
                cloudSliceRevisionsRef.current[item.sliceId] || 0,
                res.newRevision
              );
            }
          } finally {
            cloudInFlightSlicesRef.current.delete(item.sliceId);
          }
        }
        setSyncState((prev) => ({
          ...prev,
          status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "synced",
          pendingWrites: typeof navigator !== "undefined" && !navigator.onLine,
          lastSyncedAt: new Date().toISOString(),
          errorMessage: oversizedDetected
            ? "One data section exceeded cloud size limits. Export a JSON backup to archive old records."
            : null,
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Cloud sync write failed.";
        console.warn("Cloud sync error (data kept safely offline):", msg);
        setSyncState((prev) => ({
          ...prev,
          status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error",
          pendingWrites: true,
          errorMessage: msg,
        }));
      } finally {
        cloudSyncInFlightRef.current = false;
        if (cloudSyncQueuedRef.current) {
          const nextForce = cloudSyncForceQueuedRef.current;
          cloudSyncQueuedRef.current = false;
          cloudSyncForceQueuedRef.current = false;
          void flushCloudSync(nextForce);
        }
      }
    },
    [cloudUser?.uid, activeWorkspaceId]
  );

  const triggerCloudSyncNow = useCallback(async () => {
    if (!cloudUser?.uid || !activeWorkspaceId) return;
    if (cloudSyncTimeoutRef.current) {
      clearTimeout(cloudSyncTimeoutRef.current);
      cloudSyncTimeoutRef.current = null;
    }
    await flushCloudSync(true);
  }, [cloudUser?.uid, activeWorkspaceId, flushCloudSync]);

  // Real-time Firestore listener (auto-sync across phones, desktop & browser tabs + offline cache)
  const cloudUid = cloudUser?.uid || null;
  useEffect(() => {
    if (!authReady || !cloudUid || !activeWorkspaceId || !isDataLoaded) {
      cloudReadyWorkspaceRef.current = null;
      cloudSliceHashesRef.current = {};
      cloudSliceRevisionsRef.current = {};
      cloudSyncQueuedRef.current = false;
      cloudSyncForceQueuedRef.current = false;
      cloudInFlightSlicesRef.current.clear();
      if (cloudSyncTimeoutRef.current) {
        clearTimeout(cloudSyncTimeoutRef.current);
        cloudSyncTimeoutRef.current = null;
      }
      setSyncState({
        status: "disconnected",
        pendingWrites: false,
        fromCache: false,
        lastSyncedAt: null,
        errorMessage: null,
        workspaceId: null,
        isOwner: true,
      });
      return;
    }

    setSyncState((prev) => ({
      ...prev,
      status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "connecting",
      workspaceId: activeWorkspaceId,
      isOwner: isWorkspaceOwner,
      errorMessage: null,
    }));

    const unsubscribe = subscribeWorkspaceSlices({
      workspaceId: activeWorkspaceId,
      localDeviceId: localDeviceIdRef.current,
      onSnapshotData: ({
        mergedPayload,
        slicePayloads,
        sliceDevices,
        revisions,
        sliceHashes,
        hasAnyDocs,
        pendingWrites,
        fromCache,
      }) => {
        for (const sliceId of ALL_SLICE_IDS) {
          const rev = revisions[sliceId];
          if (typeof rev === "number") {
            cloudSliceRevisionsRef.current[sliceId] = Math.max(
              cloudSliceRevisionsRef.current[sliceId] || 0,
              rev
            );
          }
        }

        const isInitial = cloudReadyWorkspaceRef.current !== activeWorkspaceId;
        if (isInitial) {
          cloudReadyWorkspaceRef.current = activeWorkspaceId;
          const localHasData = hasMeaningfulFactoryData((latestDataRef.current || {}) as Record<string, unknown>);
          const cloudHasData = hasMeaningfulFactoryData(mergedPayload);

          if (hasAnyDocs && (cloudHasData || !localHasData)) {
            cloudSliceHashesRef.current = { ...sliceHashes };
            applyLoadedPayload(mergedPayload);
          } else {
            // Empty cloud workspace or local device has records to upload first
            void flushCloudSync(true);
          }
        } else {
          // Apply ONLY the specific slices that changed remotely so concurrent local edits stay intact
          const remotePatch: Record<string, unknown> = {};
          const localSlices = latestDataRef.current
            ? splitDataIntoSlices(latestDataRef.current as Record<string, unknown>)
            : null;
          let changedRemotely = false;

          for (const sliceId of ALL_SLICE_IDS) {
            const incomingHash = sliceHashes[sliceId];
            const incomingPayload = slicePayloads[sliceId];
            const incomingDevice = sliceDevices[sliceId];
            if (!incomingHash || !incomingPayload) continue;
            if (incomingDevice === localDeviceIdRef.current) {
              // Own echo from this exact tab — keep hash aligned without re-applying
              if (!cloudInFlightSlicesRef.current.has(sliceId)) {
                cloudSliceHashesRef.current[sliceId] = incomingHash;
              }
              continue;
            }
            if (incomingHash === cloudSliceHashesRef.current[sliceId]) continue;

            // Skip overwriting a slice that currently has an unsaved local edit waiting to upload
            if (cloudInFlightSlicesRef.current.has(sliceId)) continue;
            if (localSlices && cloudSliceHashesRef.current[sliceId]) {
              const localHash = hashSlicePayload(localSlices[sliceId]);
              if (localHash !== cloudSliceHashesRef.current[sliceId] && cloudSyncTimeoutRef.current) {
                continue;
              }
            }

            changedRemotely = true;
            cloudSliceHashesRef.current[sliceId] = incomingHash;
            Object.assign(remotePatch, incomingPayload);
          }

          if (changedRemotely && Object.keys(remotePatch).length > 0) {
            applyLoadedPayload(remotePatch);
          }
        }

        const isOfflineNow = typeof navigator !== "undefined" && !navigator.onLine;
        setSyncState((prev) => ({
          ...prev,
          status: pendingWrites ? (isOfflineNow ? "offline" : "syncing") : isOfflineNow && fromCache ? "offline" : "synced",
          pendingWrites,
          fromCache,
          lastSyncedAt: new Date().toISOString(),
          workspaceId: activeWorkspaceId,
          isOwner: isWorkspaceOwner,
          errorMessage: null,
        }));
      },
      onError: (err) => {
        const msg = err instanceof Error ? err.message : "Permission or connection error.";
        setSyncState((prev) => ({
          ...prev,
          status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error",
          errorMessage: msg,
        }));
      },
    });

    const handleOnline = () => {
      setSyncState((prev) => ({
        ...prev,
        status: "syncing",
        errorMessage: null,
      }));
      void flushCloudSync(false);
    };
    const handleOffline = () => {
      setSyncState((prev) => ({
        ...prev,
        status: "offline",
      }));
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubscribe();
    };
  }, [authReady, cloudUid, activeWorkspaceId, isDataLoaded, isWorkspaceOwner, applyLoadedPayload, flushCloudSync]);

  // Real-time push on every entry edit (250ms coalescing batches multi-array saves into one crisp write)
  useEffect(() => {
    if (
      !isDataLoaded ||
      !isLoadedRef.current ||
      !cloudUid ||
      !activeWorkspaceId ||
      cloudReadyWorkspaceRef.current !== activeWorkspaceId
    ) {
      return;
    }

    if (cloudSyncTimeoutRef.current) {
      clearTimeout(cloudSyncTimeoutRef.current);
    }

    cloudSyncTimeoutRef.current = setTimeout(() => {
      cloudSyncTimeoutRef.current = null;
      void flushCloudSync(false);
    }, 250);

    return () => {
      if (cloudSyncTimeoutRef.current) {
        clearTimeout(cloudSyncTimeoutRef.current);
      }
    };
  }, [
    isDataLoaded,
    cloudUid,
    activeWorkspaceId,
    flushCloudSync,
    company,
    machines,
    hcbTypes,
    customers,
    orders,
    productions,
    sales,
    payments,
    materialPurchases,
    pumicePurchases,
    supplierPayments,
    cementTransactions,
    cementOtherUses,
    hcbTransactions,
    hcbValuationRates,
    expenses,
    labourRates,
    labourPayments,
    vatPurchases,
    payrollTaxes,
    taxSettlements,
    manualVatSales,
    internalTransfers,
    pumiceTransactions,
    proformaInvoices,
    officialLetters,
    supplyAgreements,
    auditLogs,
  ]);

  // Flush latest local and cloud changes before window unloads, hides, or enters background
  useEffect(() => {
    const flushLatest = () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        if (isLoadedRef.current && latestDataRef.current) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(latestDataRef.current));
          } catch (e) {
            console.error("Failed to flush to localStorage on unload", e);
          }
          if (desktopBridge.isDesktop()) {
            desktopBridge.saveAllData(latestDataRef.current).catch(() => {});
          }
        }
      }
      if (cloudSyncTimeoutRef.current) {
        clearTimeout(cloudSyncTimeoutRef.current);
        cloudSyncTimeoutRef.current = null;
        void flushCloudSync(false);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushLatest();
      }
    };
    window.addEventListener("beforeunload", flushLatest);
    window.addEventListener("pagehide", flushLatest);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", flushLatest);
      window.removeEventListener("pagehide", flushLatest);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [flushCloudSync]);

  const persistItem = useCallback((collectionName: string, _id: string, data: object) => {
    if (desktopBridge.isDesktop()) {
      desktopBridge.saveEntity(collectionName, data as Record<string, unknown>).catch(() => {});
    }
  }, []);
  const removeItem = useCallback((collectionName: string, id: string) => {
    if (desktopBridge.isDesktop()) {
      desktopBridge.deleteEntity(collectionName, id).catch(() => {});
    }
  }, []);

  // FAST INDEXED LOOKUP MAPS FOR O(1) LOOKUPS (Major performance boost on large datasets)
  const paymentsBySaleMap = useMemo(() => {
    const map = new Map<string, CustomerPayment[]>();
    for (let i = 0; i < payments.length; i++) {
      const p = payments[i];
      if (!p.sale_id) continue;
      const list = map.get(p.sale_id);
      if (list) {
        list.push(p);
      } else {
        map.set(p.sale_id, [p]);
      }
    }
    return map;
  }, [payments]);

  const salesByCustomerMap = useMemo(() => {
    const byId = new Map<string, SaleRecord[]>();
    const byName = new Map<string, SaleRecord[]>();
    for (let i = 0; i < sales.length; i++) {
      const s = sales[i];
      if (s.customer_id) {
        const list = byId.get(s.customer_id);
        if (list) list.push(s);
        else byId.set(s.customer_id, [s]);
      }
      if (s.customer_name) {
        const key = normalizeEntityKey(s.customer_name);
        const list = byName.get(key);
        if (list) list.push(s);
        else byName.set(key, [s]);
      }
    }
    return { byId, byName };
  }, [sales]);

  // DERIVED VALUES:
  // 1. Cement stock separated dynamically per machine (M1, M2, M3, etc. - no "Other")
  const cementStockByMachine = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    machines.forEach((m) => {
      map[m.id] = 0;
    });
    const fallbackMachineId = machines[0]?.id || "m-1";
    cementTransactions.forEach((t) => {
      const qty = Number(t.quantity_bags) || 0;
      const targetId = t.machine_id && map[t.machine_id] !== undefined ? t.machine_id : fallbackMachineId;
      map[targetId] = (map[targetId] || 0) + qty;
    });
    return map;
  }, [cementTransactions, machines]);

  const cementStockByLocation = useMemo(() => {
    const m1 = cementStockByMachine["m-1"] || 0;
    const m2 = cementStockByMachine["m-2"] || 0;
    const total = Object.values(cementStockByMachine).reduce((acc, v) => acc + v, 0);
    return { m1, m2, other: 0, total };
  }, [cementStockByMachine]);

  const cementStockBags = cementStockByLocation.total;

  const getCementStock = useCallback(
    (locationId?: string): number => {
      if (!locationId || locationId === "all") return cementStockByLocation.total;
      return cementStockByMachine[locationId] || 0;
    },
    [cementStockByLocation.total, cementStockByMachine]
  );

  const cementStatus = useMemo<"normal" | "low" | "critical" | "out">(() => {
    const low = company.cement_low_threshold || 50;
    const crit = company.cement_critical_threshold || 8;
    if (cementStockBags <= 0) return "out";
    if (cementStockBags <= crit) return "critical";
    if (cementStockBags <= low) return "low";
    return "normal";
  }, [cementStockBags, company.cement_low_threshold, company.cement_critical_threshold]);

  // 1b. Pumice Stock Balance & Ledger Summary (Trucks / Trips)
  const pumiceStockSummary = useMemo<PumiceStockSummary>(
    () =>
      computePumiceStockSummary({
        pumicePurchases,
        pumiceTransactions,
        lowThreshold: company.pumice_low_threshold || 0,
      }),
    [pumicePurchases, pumiceTransactions, company.pumice_low_threshold]
  );
  const pumiceStockTrucks = pumiceStockSummary.balanceTrucks;

  // 2. HCB Stock Matrix: key = `${machine_id}|${hcb_type_id}`
  const hcbStockMatrix = useMemo<Record<string, number>>(() => {
    const matrix: Record<string, number> = {};
    hcbTransactions.forEach((tx) => {
      const key = `${tx.machine_id}|${tx.hcb_type_id}`;
      matrix[key] = (matrix[key] || 0) + (Number(tx.quantity) || 0);
    });
    return matrix;
  }, [hcbTransactions]);

  const getHcbStock = useCallback(
    (machineId?: string, hcbTypeId?: string): number => {
      if (machineId && hcbTypeId) {
        return hcbStockMatrix[`${machineId}|${hcbTypeId}`] || 0;
      }
      if (hcbTypeId && !machineId) {
        let total = 0;
        machines.forEach((m) => {
          total += hcbStockMatrix[`${m.id}|${hcbTypeId}`] || 0;
        });
        return total;
      }
      if (machineId && !hcbTypeId) {
        let total = 0;
        hcbTypes.forEach((t) => {
          total += hcbStockMatrix[`${machineId}|${t.id}`] || 0;
        });
        return total;
      }
      // Total all HCB
      return Object.values(hcbStockMatrix).reduce((acc, val) => acc + val, 0);
    },
    [hcbStockMatrix, machines, hcbTypes]
  );

  // 3. Sale Payment status & balances (Optimized with O(1) payments map lookup)
  const getSalePaymentSummary = useCallback(
    (saleId: string) => {
      const sale = sales.find((s) => s.id === saleId);
      const total = sale?.total_price || 0;
      const salePayments = paymentsBySaleMap.get(saleId) || [];
      const paid = salePayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
      const balance = Math.max(0, total - paid);
      let status: "Paid" | "Partial" | "Unpaid" = "Unpaid";
      if (balance <= 0.01 && total > 0) {
        status = "Paid";
      } else if (paid > 0.01) {
        status = "Partial";
      }
      return { paid, balance, status };
    },
    [sales, paymentsBySaleMap]
  );

  // 4. Customer aggregates & Full Ledger Entries (Optimized with indexed lookups)
  const getCustomerStats = useCallback(
    (customerId: string): CustomerLedgerStats => {
      const cust = customers.find((c) => c.id === customerId);
      const byIdSales = salesByCustomerMap.byId.get(customerId) || [];
      const byNameSales = cust?.name ? (salesByCustomerMap.byName.get(normalizeEntityKey(cust.name)) || []) : [];

      let customerSales: SaleRecord[];
      if (byIdSales.length > 0 && byNameSales.length > 0) {
        const seen = new Set<string>();
        customerSales = [];
        for (let i = 0; i < byIdSales.length; i++) {
          seen.add(byIdSales[i].id);
          customerSales.push(byIdSales[i]);
        }
        for (let i = 0; i < byNameSales.length; i++) {
          if (!seen.has(byNameSales[i].id)) customerSales.push(byNameSales[i]);
        }
      } else {
        customerSales = byIdSales.length > 0 ? byIdSales : byNameSales;
      }

      const totalPurchases = customerSales.reduce((acc, s) => acc + (Number(s.total_price) || 0), 0);
      const totalBlocksPurchased = customerSales.reduce((acc, s) => acc + (Number(s.quantity) || 0), 0);
      let totalPaid = 0;
      let paymentsCount = 0;
      let lastTransactionDate: string | undefined;

      customerSales.forEach((s) => {
        if (!lastTransactionDate || s.date > lastTransactionDate) {
          lastTransactionDate = s.date;
        }
        const salePayments = paymentsBySaleMap.get(s.id) || [];
        paymentsCount += salePayments.length;
        salePayments.forEach((p) => {
          totalPaid += Number(p.amount) || 0;
          if (!lastTransactionDate || p.date > lastTransactionDate) {
            lastTransactionDate = p.date;
          }
        });
      });

      const balance = Math.max(0, totalPurchases - totalPaid);
      const creditLimit = Number(cust?.credit_limit) || 0;
      const availableCredit = creditLimit > 0 ? Math.max(0, creditLimit - balance) : 0;
      const creditUtilizationPct =
        creditLimit > 0 ? Math.min(999, Number(((balance / creditLimit) * 100).toFixed(1))) : 0;
      const isOverCreditLimit = creditLimit > 0 && balance > creditLimit;

      return {
        totalPurchases,
        totalPaid,
        balance,
        salesCount: customerSales.length,
        paymentsCount,
        totalBlocksPurchased,
        creditLimit,
        availableCredit,
        creditUtilizationPct,
        isOverCreditLimit,
        lastTransactionDate,
      };
    },
    [salesByCustomerMap, paymentsBySaleMap, customers]
  );

  const getCustomerLedgerEntries = useCallback(
    (customerId: string): CustomerLedgerEntry[] => {
      const cust = customers.find((c) => c.id === customerId);
      const byIdSales = salesByCustomerMap.byId.get(customerId) || [];
      const byNameSales = cust?.name ? (salesByCustomerMap.byName.get(normalizeEntityKey(cust.name)) || []) : [];

      let customerSales: SaleRecord[];
      if (byIdSales.length > 0 && byNameSales.length > 0) {
        const seen = new Set<string>();
        customerSales = [];
        for (let i = 0; i < byIdSales.length; i++) {
          seen.add(byIdSales[i].id);
          customerSales.push(byIdSales[i]);
        }
        for (let i = 0; i < byNameSales.length; i++) {
          if (!seen.has(byNameSales[i].id)) customerSales.push(byNameSales[i]);
        }
      } else {
        customerSales = byIdSales.length > 0 ? byIdSales : byNameSales;
      }

      const rawEvents: Omit<CustomerLedgerEntry, "runningBalance">[] = [];

      customerSales.forEach((s) => {
        const hcb = hcbTypes.find((t) => t.id === s.hcb_type_id);
        const machine = machines.find((m) => m.id === s.machine_id);
        const isDepositOnly = s.quantity === 0 && s.total_price === 0;

        if (!isDepositOnly) {
          const itemSummary =
            s.items && s.items.length > 1
              ? s.items
                  .map((it) => {
                    const itHcb = hcbTypes.find((t) => t.id === it.hcb_type_id);
                    return `${it.quantity.toLocaleString()}×${itHcb?.code || "HCB"} @ ${it.unit_price}`;
                  })
                  .join(" + ")
              : `${s.quantity.toLocaleString()} pcs × ${hcb?.code || "HCB"} @ ${s.unit_price} ETB`;

          rawEvents.push({
            id: `inv-${s.id}`,
            date: s.date,
            created_at: s.created_at || s.date,
            type: "invoice",
            reference: s.invoice_no,
            description: `${itemSummary} (${machine?.code || s.machine_id})`,
            debit: Number(s.total_price) || 0,
            credit: 0,
            sale_id: s.id,
            invoice_no: s.invoice_no,
          });
        }

        const salePayments = paymentsBySaleMap.get(s.id) || [];
        salePayments.forEach((p) => {
          rawEvents.push({
            id: `pay-${p.id}`,
            date: p.date,
            created_at: p.created_at || p.date,
            type: "payment",
            reference: p.reference_number || `RCPT-${p.id.slice(-4).toUpperCase()}`,
            description: `${p.note || `Payment against Invoice ${s.invoice_no}`} (${p.method})`,
            debit: 0,
            credit: Number(p.amount) || 0,
            method: p.method,
            sale_id: s.id,
            invoice_no: s.invoice_no,
          });
        });
      });

      // Sort chronologically by date, then created_at (invoices before payments on same timestamp)
      rawEvents.sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        if (a.created_at !== b.created_at) return a.created_at.localeCompare(b.created_at);
        if (a.type !== b.type) return a.type === "invoice" ? -1 : 1;
        return 0;
      });

      let running = 0;
      return rawEvents.map((ev) => {
        running = running + ev.debit - ev.credit;
        return {
          ...ev,
          runningBalance: Math.max(0, running),
        };
      });
    },
    [customers, salesByCustomerMap, paymentsBySaleMap, hcbTypes, machines]
  );

  // 4b. Machine Efficiency & Cost-Per-Block Analytics
  const machineAnalytics = useMemo<Record<string, MachineEfficiencyStats>>(() => {
    // Derive average cement cost per bag from recorded Cement purchases (fallback 1,100 ETB/bag)
    const cementPurchases = materialPurchases.filter((m) => m.material_name === "Cement");
    let totalCementSpend = 0;
    let totalCementBagsBought = 0;
    cementPurchases.forEach((cp) => {
      const bags = cp.unit === "Quintals" ? quintalToBags(Number(cp.quantity) || 0) : (Number(cp.quantity) || 0);
      totalCementBagsBought += bags;
      totalCementSpend += Number(cp.total_price) || 0;
    });
    const cementCostPerBag = totalCementBagsBought > 0 ? totalCementSpend / totalCementBagsBought : 1100;

    // Panel production piece rate
    const panelRateObj = labourRates.find((r) => r.rate_type === "Produce Panel (Per Panel)");
    const panelRate = panelRateObj ? Number(panelRateObj.rate_amount) || 8 : 8;

    const avgSellingPrice =
      sales.length > 0
        ? sales.reduce((acc, s) => acc + (Number(s.unit_price) || 34), 0) / sales.length
        : hcbTypes[0]?.default_price || 34;

    const result: Record<string, MachineEfficiencyStats> = {};
    machines.forEach((m) => {
      const mProds = productions.filter((p) => p.machine_id === m.id);
      const totalRuns = mProds.length;
      const totalPanels = mProds.reduce((acc, p) => acc + (Number(p.total_panels) || 0), 0);
      const totalPressedBlocks = mProds.reduce((acc, p) => acc + (Number(p.total_blocks) || 0), 0);
      const totalGoodBlocks = mProds.reduce((acc, p) => acc + (Number(p.good_blocks) || 0), 0);
      const totalBrokenBlocks = mProds.reduce((acc, p) => acc + (Number(p.broken_blocks) || 0), 0);
      const cementBagsUsed = mProds.reduce((acc, p) => acc + (Number(p.cement_bags_used) || 0), 0);

      const breakageRatePct =
        totalPressedBlocks > 0 ? Number(((totalBrokenBlocks / totalPressedBlocks) * 100).toFixed(1)) : 0;
      const avgBlocksPerBag =
        cementBagsUsed > 0 ? Number((totalGoodBlocks / cementBagsUsed).toFixed(1)) : 36;

      const cementCostPerBlock =
        avgBlocksPerBag > 0 ? Number((cementCostPerBag / avgBlocksPerBag).toFixed(2)) : Number((cementCostPerBag / 36).toFixed(2));

      // Labour cost per block: panel pressing rate / 4 blocks per panel + operator & mixer weekly allocation
      const weeklyOpCost = (Number(m.machine_operator_rate) || 2800) + (Number(m.mixer_operator_rate) || 2500);
      const operatorPerBlock = totalGoodBlocks > 0 ? weeklyOpCost / Math.max(totalGoodBlocks, 2500) : weeklyOpCost / 5000;
      const labourCostPerBlock = Number(((panelRate / 4) + operatorPerBlock).toFixed(2));
      const totalCostPerBlock = Number((cementCostPerBlock + labourCostPerBlock).toFixed(2));
      const estimatedMarginPerBlock = Number((avgSellingPrice - totalCostPerBlock).toFixed(2));

      result[m.id] = {
        machine_id: m.id,
        machine_code: m.code,
        machine_name: m.name,
        totalRuns,
        totalPanels,
        totalPressedBlocks,
        totalGoodBlocks,
        totalBrokenBlocks,
        breakageRatePct,
        cementBagsUsed,
        avgBlocksPerBag,
        cementCostPerBag: Number(cementCostPerBag.toFixed(0)),
        cementCostPerBlock,
        labourCostPerBlock,
        totalCostPerBlock,
        avgSellingPrice: Number(avgSellingPrice.toFixed(1)),
        estimatedMarginPerBlock,
      };
    });
    return result;
  }, [machines, productions, materialPurchases, labourRates, sales, hcbTypes]);

  // 4c. Real-Time Low Stock & Unpaid Credit Alert Notifications
  const systemAlerts = useMemo<SystemAlert[]>(() => {
    const alerts: SystemAlert[] = [];

    // 1. Overall & Per-Machine Cement Stock Alerts
    if (cementStatus === "out" || cementStatus === "critical") {
      alerts.push({
        id: "alert-cement-total-crit",
        category: "cement",
        severity: "critical",
        title: cementStatus === "out" ? "Warehouse Cement Depleted (0 Bags)" : `Critical Cement Stock (${cementStockBags} Bags)`,
        description: `Total yard cement is below the critical threshold (${company.cement_critical_threshold} bags). Restock immediately.`,
        actionLabel: "Restock Cement",
        route: "/material-purchase",
      });
    } else if (cementStatus === "low") {
      alerts.push({
        id: "alert-cement-total-low",
        category: "cement",
        severity: "warning",
        title: `Low Warehouse Cement (${cementStockBags} Bags)`,
        description: `Total yard cement is below the low stock threshold (${company.cement_low_threshold} bags).`,
        actionLabel: "View Cement Stock",
        route: "/material-stock",
      });
    }

    machines.forEach((m) => {
      const mBags = getCementStock(m.id);
      if (mBags <= 10) {
        alerts.push({
          id: `alert-cement-${m.id}`,
          category: "cement",
          severity: mBags <= 0 ? "critical" : "warning",
          title: `${m.code} Cement Stock Low (${mBags} Bags)`,
          description: `${m.name} (${m.code}) has ${mBags} cement bags remaining in stock.`,
          actionLabel: `Purchase for ${m.code}`,
          route: "/material-purchase",
        });
      }
    });

    // 1b. Pumice Low / Out Stock Alert (when pumice threshold or ledger is configured)
    if ((company.pumice_low_threshold || 0) > 0 && (pumiceStockSummary.status === "out" || pumiceStockSummary.status === "low")) {
      alerts.push({
        id: "alert-pumice-stock",
        category: "pumice",
        severity: pumiceStockSummary.status === "out" ? "critical" : "warning",
        title:
          pumiceStockSummary.status === "out"
            ? "Pumice Yard Stock Depleted (0 Trucks)"
            : `Low Pumice Stock (${pumiceStockSummary.balanceTrucks} Trucks)`,
        description: `Available pumice (${pumiceStockSummary.balanceTrucks} trucks) is at or below alert threshold (${company.pumice_low_threshold} trucks).`,
        actionLabel: "Record Pumice Purchase",
        route: "/pumice-purchase",
      });
    }

    // 2. Low HCB Block Stock Alerts
    hcbTypes.forEach((t) => {
      const stock = getHcbStock(undefined, t.id);
      if (stock < 500) {
        alerts.push({
          id: `alert-hcb-${t.id}`,
          category: "hcb",
          severity: stock <= 0 ? "critical" : "warning",
          title: `Low Block Stock: ${t.code} (${stock.toLocaleString()} pcs)`,
          description: `${t.name} yard balance is below 500 blocks.`,
          actionLabel: "Record Production",
          route: "/production",
        });
      }
    });

    // 3. Unpaid Supplier Credit Alerts (case-insensitive & whitespace-normalized)
    const supplierBalances = new Map<string, { displayName: string; balance: number }>();
    materialPurchases.forEach((mp) => {
      const status = mp.payment_status || "Paid";
      const paid =
        mp.paid_amount !== undefined
          ? Number(mp.paid_amount)
          : status === "Credit"
          ? 0
          : mp.total_price;
      const bal = Math.max(0, mp.total_price - paid);
      if (bal > 0) {
        const name = normalizeEntityName(mp.supplier_name) || "Supplier";
        const key = name.toLowerCase();
        const existing = supplierBalances.get(key);
        if (!existing) {
          supplierBalances.set(key, { displayName: name, balance: bal });
        } else {
          existing.displayName = chooseBetterDisplayCase(existing.displayName, name);
          existing.balance += bal;
        }
      }
    });
    supplierBalances.forEach(({ displayName: supplierName, balance: bal }, supKey) => {
      alerts.push({
        id: `alert-sup-${supKey}`,
        category: "supplier_credit",
        severity: bal >= 50000 ? "critical" : "warning",
        title: `Supplier Credit Due: ${supplierName}`,
        description: `Unpaid purchase balance of ${bal.toLocaleString()} ETB payable to ${supplierName}.`,
        actionLabel: "Pay Supplier",
        route: "/material-purchase",
      });
    });

    // 3b. Unpaid Pumice Vendor Credit Alerts (case-insensitive & whitespace-normalized)
    const pumiceVendorBalances = new Map<string, { displayName: string; balance: number }>();
    pumicePurchases.forEach((pp) => {
      const paid =
        pp.paid_amount !== undefined
          ? Number(pp.paid_amount)
          : pp.payment_status === "Credit"
          ? 0
          : pp.total_price;
      const bal = Math.max(0, pp.total_price - paid);
      if (bal > 0) {
        const vendor = normalizeEntityName(pp.owner_name) || normalizeEntityName(pp.supplier_driver_name) || "Pumice Vendor";
        const key = vendor.toLowerCase();
        const existing = pumiceVendorBalances.get(key);
        if (!existing) {
          pumiceVendorBalances.set(key, { displayName: vendor, balance: bal });
        } else {
          existing.displayName = chooseBetterDisplayCase(existing.displayName, vendor);
          existing.balance += bal;
        }
      }
    });
    pumiceVendorBalances.forEach(({ displayName: vendorName, balance: bal }, vendorKey) => {
      alerts.push({
        id: `alert-pumice-${vendorKey}`,
        category: "supplier_credit",
        severity: bal >= 50000 ? "critical" : "warning",
        title: `Pumice Vendor Credit Due: ${vendorName}`,
        description: `Unpaid pumice balance of ${bal.toLocaleString()} ETB payable to ${vendorName}.`,
        actionLabel: "Open Vendor Ledger",
        route: "/pumice-purchase",
      });
    });

    // 4. Unpaid Customer Credit & Credit Limit Alerts
    customers.forEach((c) => {
      const stats = getCustomerStats(c.id);
      if (stats.balance > 0) {
        const overLimit = stats.isOverCreditLimit;
        alerts.push({
          id: `alert-cust-${c.id}`,
          category: "customer_credit",
          severity: overLimit || stats.balance >= 50000 ? "critical" : "warning",
          title: overLimit
            ? `Credit Limit Exceeded: ${c.name}`
            : `Customer Balance Due: ${c.name}`,
          description: overLimit
            ? `Balance of ${stats.balance.toLocaleString()} ETB exceeds credit limit of ${stats.creditLimit.toLocaleString()} ETB (${stats.creditUtilizationPct}%).`
            : `Outstanding receivable of ${stats.balance.toLocaleString()} ETB across ${stats.salesCount} sale(s).`,
          actionLabel: "Open Ledger",
          route: `/customers?customerId=${c.id}`,
        });
      }
    });

    return alerts;
  }, [
    cementStatus,
    cementStockBags,
    company.cement_critical_threshold,
    company.cement_low_threshold,
    company.pumice_low_threshold,
    pumiceStockSummary,
    machines,
    getCementStock,
    hcbTypes,
    getHcbStock,
    materialPurchases,
    pumicePurchases,
    customers,
    getCustomerStats,
  ]);

  // 5. Dashboard real-time metrics
  const today = todayISO();

  const revenueToday = useMemo(() => {
    return sales
      .filter((s) => s.date === today)
      .reduce((acc, s) => acc + getSaleNetRevenue(s), 0);
  }, [sales, today]);

  const cashToday = useMemo(() => {
    return payments
      .filter((p) => p.date === today && isCashPaymentMethod(p.method))
      .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  }, [payments, today]);

  const transferToday = useMemo(() => {
    return payments
      .filter((p) => p.date === today && isBankPaymentMethod(p.method))
      .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  }, [payments, today]);

  const expenseToday = useMemo(() => {
    return expenses
      .filter((e) => e.date === today)
      .reduce((acc, e) => acc + (Number(e.price) || 0), 0);
  }, [expenses, today]);

  const purchaseCostToday = useMemo(() => {
    const matCost = materialPurchases
      .filter((mp) => mp.date === today)
      .reduce((acc, mp) => acc + (Number(mp.total_price) || 0), 0);
    const pumCost = pumicePurchases
      .filter((pp) => pp.date === today)
      .reduce((acc, pp) => acc + (Number(pp.total_price) || 0), 0);
    return matCost + pumCost;
  }, [materialPurchases, pumicePurchases, today]);

  const labourToday = useMemo(() => {
    return labourPayments
      .filter((lp) => lp.date === today)
      .reduce((acc, lp) => acc + (Number(lp.total_amount) || 0), 0);
  }, [labourPayments, today]);

  const profitToday = useMemo(() => {
    return revenueToday - purchaseCostToday - labourToday - expenseToday;
  }, [revenueToday, purchaseCostToday, labourToday, expenseToday]);

  const outstandingTotal = useMemo(() => {
    const totalSales = sales.reduce((acc, s) => acc + (Number(s.total_price) || 0), 0);
    const totalPaid = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    return Math.max(0, totalSales - totalPaid);
  }, [sales, payments]);

  const goodBlocksToday = useMemo(() => {
    return productions
      .filter((p) => p.date === today)
      .reduce((acc, p) => acc + (Number(p.good_blocks) || 0), 0);
  }, [productions, today]);

  // 7-day trend (Optimized into a single-pass O(N) aggregation)
  const sevenDayTrend = useMemo(() => {
    const dates: string[] = [];
    const dateMap = new Map<string, { label: string; blocks: number; revenue: number; expenses: number }>();

    for (let i = 6; i >= 0; i--) {
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() - i);
      const iso = isoDate(targetDate);
      dates.push(iso);
      dateMap.set(iso, {
        label: targetDate.toLocaleDateString("en-US", { weekday: "short" }),
        blocks: 0,
        revenue: 0,
        expenses: 0,
      });
    }

    for (let i = 0; i < productions.length; i++) {
      const p = productions[i];
      const entry = dateMap.get(p.date);
      if (entry) entry.blocks += Number(p.good_blocks) || 0;
    }

    for (let i = 0; i < sales.length; i++) {
      const s = sales[i];
      const entry = dateMap.get(s.date);
      if (entry) entry.revenue += getSaleNetRevenue(s);
    }

    for (let i = 0; i < expenses.length; i++) {
      const e = expenses[i];
      const entry = dateMap.get(e.date);
      if (entry) entry.expenses += Number(e.price) || 0;
    }

    for (let i = 0; i < materialPurchases.length; i++) {
      const m = materialPurchases[i];
      const entry = dateMap.get(m.date);
      if (entry) entry.expenses += Number(m.total_price) || 0;
    }

    for (let i = 0; i < pumicePurchases.length; i++) {
      const p = pumicePurchases[i];
      const entry = dateMap.get(p.date);
      if (entry) entry.expenses += Number(p.total_price) || 0;
    }

    return dates.map((iso) => {
      const d = dateMap.get(iso)!;
      return {
        date: iso,
        label: d.label,
        blocks: d.blocks,
        revenue: d.revenue,
        expenses: d.expenses,
      };
    });
  }, [productions, sales, expenses, materialPurchases, pumicePurchases]);

  // CRUD ACTIONS WITH LEDGER REVERSALS

  // PRODUCTION:
  // Formula:
  // total_panels = cement_bags_used * panels_per_cement_bag
  // total_blocks = total_panels * blocks_per_panel
  // good_blocks = max(0, total_blocks - broken_blocks)
  const createProduction = useCallback(
    (input: Omit<ProductionRecord, "id" | "created_at" | "total_panels" | "total_blocks" | "good_blocks">): boolean => {
      const cementUsed = Number(input.cement_bags_used) || 0;
      if (cementUsed < 0) {
        notifyError("Cement bags used cannot be negative.");
        return false;
      }
      if (cementUsed > 0) {
        const machineCementAvail = getCementStock(input.machine_id);
        if (cementUsed > machineCementAvail && cementUsed > cementStockBags) {
          notifyError(
            `Insufficient cement stock! Available on ${input.machine_id === "m-2" ? "M2" : "M1"}: ${machineCementAvail} bags (Total Yard: ${cementStockBags} bags).`
          );
          return false;
        }
      }

      const totalPanels = cementUsed > 0 ? Math.round(cementUsed * (Number(input.panels_per_cement_bag) || 0)) : 0;
      const blocksPerPanel = Number(input.blocks_per_panel) || 4;
      const totalBlocks = cementUsed > 0 ? totalPanels * blocksPerPanel : (Number(input.broken_blocks) || 0);
      const broken = Number(input.broken_blocks) || 0;
      if (cementUsed === 0 && broken <= 0) {
        notifyError("Please enter valid broken blocks quantity.");
        return false;
      }
      if (cementUsed > 0 && broken > totalBlocks) {
        notifyError(`Broken blocks (${broken}) cannot exceed total blocks produced (${totalBlocks}).`);
        return false;
      }
      const goodBlocks = Math.max(0, totalBlocks - broken);

      const id = "prod-" + Math.random().toString(36).substring(2, 9);
      const newRecord: ProductionRecord = {
        ...input,
        id,
        total_panels: totalPanels,
        total_blocks: totalBlocks,
        broken_blocks: broken,
        good_blocks: goodBlocks,
        created_at: new Date().toISOString(),
      };

      // 1. Add Cement deduction transaction if cement was used
      const cementTx: CementTransaction | null = cementUsed > 0 ? {
        id: "ctx-" + Math.random().toString(36).substring(2, 9),
        date: input.date,
        machine_id: input.machine_id || "m-1",
        type: "Production Usage",
        quantity_bags: -cementUsed,
        ref_id: id,
        notes: `Production of ${goodBlocks} blocks (${input.machine_id === "m-2" ? "M2" : "M1"})`,
        created_at: new Date().toISOString(),
      } : null;

      // 2. Add HCB stock addition transaction if good blocks produced
      const hcbTx: HcbStockTransaction | null = goodBlocks > 0 ? {
        id: "htx-" + Math.random().toString(36).substring(2, 9),
        date: input.date,
        machine_id: input.machine_id,
        hcb_type_id: input.hcb_type_id,
        type: "Production",
        quantity: goodBlocks,
        ref_id: id,
        notes: `Produced ${goodBlocks} good blocks`,
        created_at: new Date().toISOString(),
      } : null;

      setProductions((prev) => [newRecord, ...prev]);
      if (cementTx) {
        setCementTransactions((prev) => [cementTx, ...prev]);
      }
      if (hcbTx) {
        setHcbTransactions((prev) => [hcbTx, ...prev]);
      }

      addAuditLog(
        "Create Production",
        "Production",
        cementUsed > 0 ? `Produced ${goodBlocks} blocks on machine ${input.machine_id} using ${cementUsed} cement bags` : `Logged ${broken} broken blocks for HCB type ${input.hcb_type_id}`
      );
      notifySuccess(cementUsed > 0 ? `Production recorded! Added ${goodBlocks.toLocaleString()} blocks to stock.` : `Logged ${broken.toLocaleString()} broken blocks.`);
      return true;
    },
    [cementStockBags, getCementStock, addAuditLog]
  );

  const updateProduction = useCallback(
    (id: string, input: Partial<ProductionRecord>): boolean => {
      const old = productions.find((p) => p.id === id);
      if (!old) return false;

      const newCement = input.cement_bags_used !== undefined ? Number(input.cement_bags_used) : old.cement_bags_used;
      const newPanelsPerBag = input.panels_per_cement_bag !== undefined ? Number(input.panels_per_cement_bag) : old.panels_per_cement_bag;
      const newBlocksPerPanel = input.blocks_per_panel !== undefined ? Number(input.blocks_per_panel) : old.blocks_per_panel;
      const newBroken = input.broken_blocks !== undefined ? Number(input.broken_blocks) : old.broken_blocks;

      // Net cement change check
      const netCementDifference = newCement - old.cement_bags_used;
      if (netCementDifference > cementStockBags) {
        notifyError(`Not enough cement! Additional required: ${netCementDifference} bags, available: ${cementStockBags}`);
        return false;
      }

      const totalPanels = Math.round(newCement * newPanelsPerBag);
      const totalBlocks = totalPanels * newBlocksPerPanel;
      if (newBroken > totalBlocks) {
        notifyError("Broken blocks cannot exceed total blocks.");
        return false;
      }
      const goodBlocks = Math.max(0, totalBlocks - newBroken);

      const updatedRecord: ProductionRecord = {
        ...old,
        ...input,
        total_panels: totalPanels,
        total_blocks: totalBlocks,
        broken_blocks: newBroken,
        good_blocks: goodBlocks,
      };

      // Ledger Reversal Pattern:
      // Remove old txs for this production
      setCementTransactions((prev) => {
        const filtered = prev.filter((tx) => tx.ref_id !== id);
        const newTx: CementTransaction = {
          id: "ctx-" + Math.random().toString(36).substring(2, 9),
          date: updatedRecord.date,
          machine_id: updatedRecord.machine_id || "m-1",
          type: "Production Usage",
          quantity_bags: -newCement,
          ref_id: id,
          notes: `Updated production (${goodBlocks} blocks)`,
          created_at: new Date().toISOString(),
        };
        return [newTx, ...filtered];
      });

      setHcbTransactions((prev) => {
        const filtered = prev.filter((tx) => tx.ref_id !== id);
        const newTx: HcbStockTransaction = {
          id: "htx-" + Math.random().toString(36).substring(2, 9),
          date: updatedRecord.date,
          machine_id: updatedRecord.machine_id,
          hcb_type_id: updatedRecord.hcb_type_id,
          type: "Production",
          quantity: goodBlocks,
          ref_id: id,
          notes: `Updated production (${goodBlocks} good blocks)`,
          created_at: new Date().toISOString(),
        };
        return [newTx, ...filtered];
      });

      setProductions((prev) => prev.map((p) => (p.id === id ? updatedRecord : p)));
      addAuditLog("Edit Production", "Production", `Updated production ${id} -> ${goodBlocks} blocks`);
      notifySuccess("Production record and stock ledgers updated.");
      return true;
    },
    [productions, cementStockBags, addAuditLog]
  );

  const deleteProduction = useCallback(
    (id: string): boolean => {
      const prod = productions.find((p) => p.id === id);
      if (!prod) return false;

      // Reversal: remove cement deduction (adds back cement), remove HCB addition
      setCementTransactions((prev) => prev.filter((tx) => tx.ref_id !== id));
      setHcbTransactions((prev) => prev.filter((tx) => tx.ref_id !== id));
      setProductions((prev) => prev.filter((p) => p.id !== id));

      addAuditLog("Delete Production", "Production", `Deleted production ${id} (${prod.good_blocks} blocks) and reversed stock ledgers`);
      notifySuccess("Production deleted. Cement restored & HCB stock adjusted.");
      return true;
    },
    [productions, addAuditLog]
  );

  const deleteProductionsBulk = useCallback(
    (ids: string[]): boolean => {
      const targetIds = Array.from(new Set(ids.filter(Boolean)));
      if (targetIds.length === 0) return false;
      const idSet = new Set(targetIds);
      const matched = productions.filter((p) => idSet.has(p.id));
      if (matched.length === 0) return false;

      const matchedSet = new Set(matched.map((p) => p.id));
      const totalGoodBlocks = matched.reduce((sum, p) => sum + (Number(p.good_blocks) || 0), 0);

      setCementTransactions((prev) => prev.filter((tx) => !tx.ref_id || !matchedSet.has(tx.ref_id)));
      setHcbTransactions((prev) => prev.filter((tx) => !tx.ref_id || !matchedSet.has(tx.ref_id)));
      setProductions((prev) => prev.filter((p) => !matchedSet.has(p.id)));

      addAuditLog(
        "Bulk Delete Production",
        "Production",
        `Deleted ${matched.length} production record(s) (${totalGoodBlocks.toLocaleString()} good blocks) and reversed stock ledgers`
      );
      notifySuccess(`Deleted ${matched.length} production record${matched.length === 1 ? "" : "s"}. Cement & HCB stock reversed.`);
      return true;
    },
    [productions, addAuditLog]
  );

  // PRE-STOCK & OPENING INVENTORY LEFTOVER:
  const addHcbPreStock = useCallback(
    (params: {
      machine_id: string;
      hcb_type_id: string;
      quantity: number;
      date?: string;
      notes?: string;
    }): boolean => {
      const qty = Number(params.quantity) || 0;
      if (qty <= 0) {
        notifyError("Please enter a valid leftover stock quantity greater than 0.");
        return false;
      }
      const hcbTx: HcbStockTransaction = {
        id: "htx-pre-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
        date: params.date || todayISO(),
        machine_id: params.machine_id,
        hcb_type_id: params.hcb_type_id,
        type: "Opening Stock",
        quantity: qty,
        notes: params.notes || "Previous stock left over / Opening inventory balance",
        created_at: new Date().toISOString(),
      };
      setHcbTransactions((prev) => [hcbTx, ...prev]);
      addAuditLog(
        "Add Pre-Stock",
        "HCB Stock",
        `Input previous leftover stock: ${qty.toLocaleString()} blocks (${params.hcb_type_id}) on machine ${params.machine_id}`
      );
      notifySuccess(`Pre-stock recorded! +${qty.toLocaleString()} leftover blocks added to inventory.`);
      return true;
    },
    [addAuditLog]
  );

  const updateManualVatSale = useCallback(
    (id: string, updates: Partial<ManualVatSaleRecord>): boolean => {
      let success = false;
      setManualVatSales((prev) =>
        prev.map((m) => {
          if (m.id !== id) return m;
          success = true;
          const beforeVat = updates.before_vat_amount !== undefined ? Math.max(0, Number(updates.before_vat_amount) || 0) : m.before_vat_amount;
          const withVat = updates.with_vat !== undefined ? updates.with_vat : m.with_vat;
          const vatAmt = withVat ? (updates.vat_amount !== undefined ? Number(updates.vat_amount) : round2(beforeVat * 0.15)) : 0;
          const withWht = updates.with_wht !== undefined ? updates.with_wht : m.with_wht;
          const whtAmt = withWht ? (updates.wht_amount !== undefined ? Number(updates.wht_amount) : round2(beforeVat * 0.03)) : 0;
          const gross = round2(beforeVat + vatAmt);
          return {
            ...m,
            ...updates,
            customer_name: updates.customer_name !== undefined ? updates.customer_name.trim() : m.customer_name,
            invoice_no: updates.invoice_no !== undefined ? updates.invoice_no.trim() : m.invoice_no,
            before_vat_amount: beforeVat,
            with_vat: withVat,
            vat_amount: vatAmt,
            with_wht: withWht,
            wht_amount: whtAmt,
            total_amount: gross,
          };
        })
      );
      if (success) {
        addAuditLog("Update Manual VAT Sale", "Tax Ledger", `Updated manual VAT sale ${id}`);
        notifySuccess("Manual VAT sale updated.");
      }
      return success;
    },
    [addAuditLog]
  );

  const updateVatPurchase = useCallback(
    (id: string, updates: Partial<VatPurchaseRecord>): boolean => {
      const existing = vatPurchases.find((p) => p.id === id);
      if (!existing) return false;

      const beforeVat =
        updates.before_vat_amount !== undefined
          ? Math.max(0, Number(updates.before_vat_amount) || 0)
          : existing.before_vat_amount;
      const vatAmt =
        updates.vat_amount !== undefined
          ? Number(updates.vat_amount)
          : round2(beforeVat * 0.15);
      const withWht =
        updates.with_wht !== undefined ? updates.with_wht : existing.with_wht;
      const whtAmt = withWht
        ? updates.wht_amount !== undefined
          ? Number(updates.wht_amount)
          : round2(beforeVat * 0.03)
        : 0;
      const totAmt = round2(beforeVat + vatAmt);
      const netPaid = Math.max(0, round2(totAmt - (withWht ? whtAmt : 0)));

      const nextDate = updates.date !== undefined ? updates.date : existing.date;
      const nextSupplier =
        updates.supplier_name !== undefined
          ? updates.supplier_name.trim()
          : existing.supplier_name;
      const nextInvoiceNo =
        updates.invoice_no !== undefined
          ? updates.invoice_no.trim()
          : existing.invoice_no;
      const nextMaterialOrService =
        updates.material_or_service !== undefined
          ? updates.material_or_service.trim()
          : existing.material_or_service;
      const nextPaymentMethod =
        updates.payment_method !== undefined
          ? updates.payment_method
          : existing.payment_method || "Cash";
      const nextNotes =
        updates.notes !== undefined ? updates.notes.trim() : existing.notes;

      const nextIsExpense =
        updates.is_expense !== undefined
          ? Boolean(updates.is_expense)
          : Boolean(existing.is_expense);
      const rawExpenseType =
        updates.expense_type !== undefined
          ? updates.expense_type
          : existing.expense_type;
      const nextExpenseType: ExpenseRecord["expense_type"] =
        rawExpenseType && rawExpenseType !== "% of VAT"
          ? rawExpenseType
          : "Other";
      const nextExpenseDesc =
        updates.expense_description !== undefined
          ? updates.expense_description.trim() || nextMaterialOrService
          : (existing.expense_description || "").trim() || nextMaterialOrService;

      let nextLinkedPurchaseExpenseId = existing.linked_purchase_expense_id;
      const existingPurchaseExp = nextLinkedPurchaseExpenseId
        ? expenses.find((e) => e.id === nextLinkedPurchaseExpenseId)
        : undefined;

      if (nextIsExpense && netPaid > 0) {
        if (existingPurchaseExp) {
          setExpenses((prev) =>
            prev.map((e) =>
              e.id === existingPurchaseExp.id
                ? {
                    ...e,
                    date: nextDate,
                    expense_type: nextExpenseType,
                    title: nextExpenseDesc,
                    price: netPaid,
                    paid_to: nextSupplier,
                    payment_method: nextPaymentMethod,
                    receipt_no: nextInvoiceNo || undefined,
                    notes: nextNotes || undefined,
                    linked_vat_purchase_id: id,
                  }
                : e
            )
          );
        } else {
          nextLinkedPurchaseExpenseId =
            "exp-" + Math.random().toString(36).substring(2, 9);
          const newPurchaseExp: ExpenseRecord = {
            id: nextLinkedPurchaseExpenseId,
            date: nextDate,
            expense_type: nextExpenseType,
            title: nextExpenseDesc,
            price: netPaid,
            paid_to: nextSupplier,
            payment_method: nextPaymentMethod,
            receipt_no: nextInvoiceNo || undefined,
            notes: nextNotes || undefined,
            linked_vat_purchase_id: id,
            created_at: new Date().toISOString(),
          };
          setExpenses((prev) => [newPurchaseExp, ...prev]);
        }
      } else if (existing.linked_purchase_expense_id) {
        const expIdToRemove = existing.linked_purchase_expense_id;
        setExpenses((prev) => prev.filter((e) => e.id !== expIdToRemove));
        nextLinkedPurchaseExpenseId = undefined;
      } else {
        nextLinkedPurchaseExpenseId = undefined;
      }

      setVatPurchases((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          return {
            ...p,
            ...updates,
            date: nextDate,
            supplier_name: nextSupplier,
            invoice_no: nextInvoiceNo,
            material_or_service: nextMaterialOrService,
            before_vat_amount: beforeVat,
            vat_amount: vatAmt,
            with_wht: withWht,
            wht_amount: whtAmt,
            total_amount: totAmt,
            payment_method: nextPaymentMethod,
            notes: nextNotes,
            is_expense: nextIsExpense,
            expense_type: nextIsExpense ? nextExpenseType : undefined,
            expense_description: nextIsExpense ? nextExpenseDesc : undefined,
            linked_purchase_expense_id: nextLinkedPurchaseExpenseId,
          };
        })
      );

      addAuditLog("Update VAT Purchase", "Tax Ledger", `Updated VAT purchase ${id}`);
      notifySuccess("VAT purchase updated.");
      return true;
    },
    [vatPurchases, expenses, addAuditLog]
  );

  const deleteHcbPreStock = useCallback(
    (id: string): boolean => {
      const target = hcbTransactions.find((tx) => tx.id === id);
      if (!target) return false;
      setHcbTransactions((prev) => prev.filter((tx) => tx.id !== id));
      addAuditLog("Delete Pre-Stock", "HCB Stock", `Deleted pre-stock entry ${id} (${target.quantity} blocks)`);
      notifySuccess("Pre-stock record removed from inventory.");
      return true;
    },
    [hcbTransactions, addAuditLog]
  );

  const addCementPreStock = useCallback(
    (params: {
      machine_id?: string;
      quantity_bags: number;
      date?: string;
      notes?: string;
    }): boolean => {
      const qty = Number(params.quantity_bags) || 0;
      if (qty <= 0) {
        notifyError("Please enter a valid leftover cement quantity in bags.");
        return false;
      }
      const ctx: CementTransaction = {
        id: "ctx-pre-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
        date: params.date || todayISO(),
        machine_id: params.machine_id || "m-1",
        type: "Opening Stock",
        quantity_bags: qty,
        notes: params.notes || "Previous cement stock left over",
        created_at: new Date().toISOString(),
      };
      setCementTransactions((prev) => [ctx, ...prev]);
      addAuditLog("Add Cement Pre-Stock", "Materials", `Input previous cement leftover: ${qty} bags`);
      notifySuccess(`Cement pre-stock recorded! +${qty} bags added to inventory.`);
      return true;
    },
    [addAuditLog]
  );

  // STOCK VALUATION:
  const setHcbValuationRate = useCallback((typeId: string, rate: number) => {
    const cleanRate = Math.max(0, Number(rate) || 0);
    setHcbValuationRates((prev) => {
      const updated = { ...prev, [typeId]: cleanRate };
      try {
        localStorage.setItem("app_hcb_valuation_rates", JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setHcbTypes((prev) =>
      prev.map((t) => (t.id === typeId ? { ...t, default_price: cleanRate } : t))
    );
  }, []);

  const totalHcbStockValue = useMemo(() => {
    let totalVal = 0;
    hcbTypes.forEach((t) => {
      const qty = getHcbStock(undefined, t.id);
      const rate = hcbValuationRates[t.id] ?? t.default_price ?? 30;
      totalVal += qty * rate;
    });
    return totalVal;
  }, [hcbTypes, getHcbStock, hcbValuationRates]);

  // SALES:
  const createSale = useCallback(
    (
      input: Omit<SaleRecord, "id" | "created_at" | "total_price">,
      initialPayment = 0,
      paymentMethod: PaymentMethod = "Cash"
    ): boolean => {
      const rawItems =
        input.items && input.items.length > 0
          ? input.items
          : [
              {
                hcb_type_id: input.hcb_type_id,
                quantity: Number(input.quantity) || 0,
                unit_price: Number(input.unit_price) || 0,
                machine_id: input.machine_id,
              },
            ];

      if (rawItems.length > 4) {
        notifyError("A sales invoice supports up to 4 block types maximum.");
        return false;
      }

      const resolvedItems = rawItems.map((it) => ({
        hcb_type_id: it.hcb_type_id,
        quantity: Number(it.quantity) || 0,
        unit_price: Number(it.unit_price) || 0,
        machine_id: it.machine_id || input.machine_id,
      }));

      if (resolvedItems.length === 0 || resolvedItems.some((it) => !it.hcb_type_id || it.quantity <= 0)) {
        notifyError("Every item on the sales invoice must have a block type and quantity greater than 0.");
        return false;
      }

      // Aggregate requested quantity per (machine_id, hcb_type_id) and validate stock
      const requestedByKey = new Map<string, number>();
      resolvedItems.forEach((it) => {
        const mId = it.machine_id || input.machine_id;
        const key = `${mId}|${it.hcb_type_id}`;
        requestedByKey.set(key, (requestedByKey.get(key) || 0) + it.quantity);
      });

      for (const [key, reqQty] of requestedByKey.entries()) {
        const [mId, hcbId] = key.split("|");
        const available = getHcbStock(mId, hcbId);
        if (available < reqQty) {
          const hcbCode = hcbTypes.find((t) => t.id === hcbId)?.code || hcbId;
          notifyError(
            `Insufficient stock for ${hcbCode}! Available on selected machine: ${available.toLocaleString()} blocks.`
          );
          return false;
        }
      }

      const qty = resolvedItems.reduce((sum, it) => sum + it.quantity, 0);
      const grossTotal = resolvedItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
      const withVat = Boolean(input.with_vat);
      const withWht = Boolean(withVat && input.with_wht);
      const taxBreakdown = calculateSaleTaxBreakdown(grossTotal, withVat, withWht);
      const totalPrice = taxBreakdown.netTotal;
      const primaryHcbTypeId = resolvedItems[0].hcb_type_id;
      const unitPrice =
        resolvedItems.length === 1
          ? resolvedItems[0].unit_price
          : qty > 0
          ? Math.round((grossTotal / qty) * 100) / 100
          : resolvedItems[0].unit_price;
      const id = "sale-" + Math.random().toString(36).substring(2, 9);

      // Auto-register or enrich customer (case-insensitive & space-normalized)
      let finalCustomerId = input.customer_id;
      const cleanName = normalizeEntityName(input.customer_name);
      const cleanNameKey = normalizeEntityKey(cleanName);
      let canonicalCustomerName = cleanName || input.customer_name;
      if (cleanName) {
        const existingCust =
          customers.find((c) => normalizeEntityKey(c.name) === cleanNameKey) ||
          customers.find((c) => c.id === input.customer_id);
        if (!existingCust) {
          const newCustId = "cust-" + Math.random().toString(36).substring(2, 9);
          const newCust: Customer = {
            id: newCustId,
            name: cleanName,
            phone: input.customer_phone?.trim() || "",
            tin: input.customer_tin?.trim() || undefined,
            address: input.delivery_location?.trim() || undefined,
            truck_plate: input.truck_plate?.trim().toUpperCase() || undefined,
            driver_name: normalizeEntityName(input.driver_name) || undefined,
            created_at: new Date().toISOString(),
          };
          setCustomers((prev) => [newCust, ...prev]);
          finalCustomerId = newCustId;
          canonicalCustomerName = newCust.name;
          addAuditLog("Add Customer", "Customers", `Auto-registered customer ${cleanName} from sale`);
        } else {
          finalCustomerId = existingCust.id;
          canonicalCustomerName = existingCust.name;
          const patch: Partial<Customer> = {};
          if (!existingCust.phone && input.customer_phone?.trim()) patch.phone = input.customer_phone.trim();
          if (!existingCust.tin && input.customer_tin?.trim()) patch.tin = input.customer_tin.trim();
          if (!existingCust.address && input.delivery_location?.trim()) patch.address = input.delivery_location.trim();
          if (!existingCust.truck_plate && input.truck_plate?.trim()) patch.truck_plate = input.truck_plate.trim().toUpperCase();
          if (!existingCust.driver_name && normalizeEntityName(input.driver_name)) {
            patch.driver_name = normalizeEntityName(input.driver_name);
          }
          if (Object.keys(patch).length > 0) {
            setCustomers((prev) => prev.map((c) => (c.id === existingCust.id ? { ...c, ...patch } : c)));
          }
        }
      }

      const resolvedInvoiceNo =
        toGdnDocumentNumber((input.invoice_no || "").trim()) ||
        getNextCustomerInvoiceNumber(
          [
            ...sales.map((s) => s.invoice_no),
            ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
          ],
          canonicalCustomerName || input.customer_name,
          3,
          customers
        );

      const newSale: SaleRecord = {
        ...input,
        invoice_no: resolvedInvoiceNo,
        fs_no: input.fs_no?.trim() || undefined,
        customer_id: finalCustomerId,
        customer_name: canonicalCustomerName,
        driver_name: normalizeEntityName(input.driver_name) || undefined,
        hcb_type_id: primaryHcbTypeId,
        quantity: qty,
        unit_price: unitPrice,
        items: resolvedItems,
        id,
        total_price: totalPrice,
        with_vat: withVat,
        has_tax_attachment: withVat ? input.has_tax_attachment !== false : undefined,
        with_wht: Boolean(withVat && withWht && taxBreakdown.whtAmount > 0),
        wht_amount: taxBreakdown.whtAmount,
        created_at: new Date().toISOString(),
      };

      // 1. Stock reduction transactions (one per line item, all linked via ref_id: id)
      const nowIso = new Date().toISOString();
      const hcbTxs: HcbStockTransaction[] = resolvedItems.map((it, idx) => {
        const hcbCode = hcbTypes.find((t) => t.id === it.hcb_type_id)?.code || it.hcb_type_id;
        return {
          id: `htx-${Math.random().toString(36).substring(2, 9)}-${idx}`,
          date: input.date,
          machine_id: it.machine_id || input.machine_id,
          hcb_type_id: it.hcb_type_id,
          type: "Sale",
          quantity: -it.quantity,
          ref_id: id,
          notes: `Sale ${resolvedInvoiceNo} (${hcbCode}) to ${canonicalCustomerName}`,
          created_at: nowIso,
        };
      });

      // 2. Initial payment record if provided
      const initPay = Number(initialPayment) || 0;
      if (initPay > 0) {
        const payRecord: CustomerPayment = {
          id: "pay-" + Math.random().toString(36).substring(2, 9),
          sale_id: id,
          amount: Math.min(initPay, totalPrice),
          method: paymentMethod,
          reference_number: resolvedInvoiceNo + "-PAY1",
          date: input.date,
          note: "Initial payment on sale confirmation",
          created_at: nowIso,
        };
        setPayments((prev) => [payRecord, ...prev]);
      }

      setSales((prev) => [newSale, ...prev]);
      setHcbTransactions((prev) => [...hcbTxs, ...prev]);
      if (newSale.loading_status === "Loaded by Labour" && newSale.loaded_by?.trim()) {
        recordLoadedByInput(newSale.loaded_by);
      }

      addAuditLog(
        "Create Sale",
        "Sales",
        `Created invoice ${resolvedInvoiceNo}: ${qty} blocks (${resolvedItems.length} type${resolvedItems.length > 1 ? "s" : ""}) = ${totalPrice} ETB for ${canonicalCustomerName}`
      );
      notifySuccess(`Sale saved! Stock reduced by ${qty.toLocaleString()} blocks & invoice generated.`);
      return true;
    },
    [sales, getHcbStock, hcbTypes, customers, addAuditLog]
  );

  const addPaymentToSale = useCallback(
    (saleId: string, amount: number, method: PaymentMethod, refNo?: string, date?: string, note?: string): boolean => {
      const sale = sales.find((s) => s.id === saleId);
      if (!sale) return false;
      const numAmount = Number(amount) || 0;
      if (numAmount <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }

      const summary = getSalePaymentSummary(saleId);
      if (numAmount > summary.balance + 0.01) {
        notifyError(`Payment amount (${numAmount} ETB) exceeds outstanding balance (${summary.balance} ETB).`);
        return false;
      }

      const nextReceiptNo = (refNo || "").trim() || getNextReceiptCode(payments);
      const payment: CustomerPayment = {
        id: "pay-" + Math.random().toString(36).substring(2, 9),
        sale_id: saleId,
        amount: numAmount,
        method,
        reference_number: nextReceiptNo,
        date: date || todayISO(),
        note: (note || "").trim() || `Payment for ${sale.invoice_no}`,
        created_at: new Date().toISOString(),
      };

      setPayments((prev) => [payment, ...prev]);
      addAuditLog("Record Payment", "Sales", `Received ${numAmount} ETB (${method}) [${nextReceiptNo}] for invoice ${sale.invoice_no}`);
      notifySuccess(`Payment of ETB ${numAmount.toLocaleString()} (${nextReceiptNo}) recorded successfully.`);
      return true;
    },
    [sales, payments, getSalePaymentSummary, addAuditLog]
  );

  const updateCustomerPayment = useCallback(
    (
      id: string,
      updates: {
        date: string;
        amount: number;
        method: PaymentMethod;
        reference_number?: string;
        note?: string;
      }
    ): boolean => {
      const existing = payments.find((p) => p.id === id);
      if (!existing) {
        notifyError("Customer receipt record not found.");
        return false;
      }
      const nextAmount = Math.round((Number(updates.amount) || 0) * 100) / 100;
      if (nextAmount <= 0) {
        notifyError("Receipt amount must be greater than 0.");
        return false;
      }

      const nextMethod = (updates.method || "").trim() || existing.method || "Cash";
      const nextRef = updates.reference_number?.trim() || undefined;
      const updatedPayment: CustomerPayment = {
        ...existing,
        date: updates.date || existing.date,
        amount: nextAmount,
        method: nextMethod,
        reference_number: nextRef,
        reference_no: nextRef,
        note: updates.note?.trim() || undefined,
      };

      const nextPayments = payments.map((p) => (p.id === id ? updatedPayment : p));
      setPayments(nextPayments);

      // Sync linked OrderDispatch paid_amount if tied to an order dispatch sale
      const totalPaidForSale = Math.round(
        nextPayments
          .filter((p) => p.sale_id === existing.sale_id)
          .reduce((sum, p) => sum + (Number(p.amount) || 0), 0) * 100
      ) / 100;
      setOrders((prev) =>
        prev.map((ord) => {
          if (!ord.dispatches?.some((d) => d.created_sale_id === existing.sale_id)) return ord;
          return {
            ...ord,
            dispatches: ord.dispatches.map((d) =>
              d.created_sale_id === existing.sale_id
                ? { ...d, paid_amount: totalPaidForSale, payment_method: nextMethod }
                : d
            ),
          };
        })
      );

      const sale = sales.find((s) => s.id === existing.sale_id);
      addAuditLog(
        "Edit Customer Receipt",
        "Finance",
        `Updated receipt ${nextRef || id} (${sale?.customer_name || existing.sale_id}): Br ${nextAmount.toLocaleString()} via ${nextMethod}`
      );
      notifySuccess("Customer receipt updated.");
      return true;
    },
    [payments, sales, addAuditLog]
  );

  const updateCustomerPaymentGroup = useCallback(
    (
      ids: string[],
      updates: {
        date: string;
        amount: number;
        method: PaymentMethod;
        reference_number?: string;
        note?: string;
      }
    ): boolean => {
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      if (uniqueIds.length === 0) return false;
      if (uniqueIds.length === 1) {
        return updateCustomerPayment(uniqueIds[0], updates);
      }

      const idSet = new Set(uniqueIds);
      const targetPayments = payments.filter((p) => idSet.has(p.id));
      if (targetPayments.length === 0) {
        notifyError("Customer receipt records not found.");
        return false;
      }

      const nextAmount = round2(Number(updates.amount) || 0);
      if (nextAmount <= 0) {
        notifyError("Receipt amount must be greater than 0.");
        return false;
      }

      const saleById = new Map<string, SaleRecord>();
      for (const s of sales) saleById.set(s.id, s);

      const orderedTargets = [...targetPayments].sort((a, b) => {
        const sa = saleById.get(a.sale_id);
        const sb = saleById.get(b.sale_id);
        const dCmp = (sa?.date || "").localeCompare(sb?.date || "");
        if (dCmp !== 0) return dCmp;
        return a.id.localeCompare(b.id);
      });

      const currentGroupTotal = round2(
        orderedTargets.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
      );
      const sharedBatchId =
        orderedTargets.find((p) => p.batch_id)?.batch_id ||
        "pbatch-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7);
      const nextMethod = (updates.method || "").trim() || orderedTargets[0].method || "Cash";
      const nextRef = updates.reference_number?.trim() || undefined;
      const nextDate = updates.date || orderedTargets[0].date;
      const nextNote = updates.note?.trim() || undefined;

      const updatedById = new Map<string, CustomerPayment>();
      if (Math.abs(nextAmount - currentGroupTotal) <= 0.009) {
        for (const p of orderedTargets) {
          updatedById.set(p.id, {
            ...p,
            batch_id: sharedBatchId,
            date: nextDate,
            method: nextMethod,
            reference_number: nextRef,
            reference_no: nextRef,
            note: nextNote,
          });
        }
      } else {
        let remaining = nextAmount;
        for (let i = 0; i < orderedTargets.length; i++) {
          const p = orderedTargets[i];
          if (remaining <= 0) continue;
          const isLast = i === orderedTargets.length - 1;
          let alloc = remaining;
          if (!isLast) {
            const sale = saleById.get(p.sale_id);
            const otherPaid = payments
              .filter((op) => op.sale_id === p.sale_id && !idSet.has(op.id))
              .reduce((s, op) => s + (Number(op.amount) || 0), 0);
            const saleTotal = Number(sale?.total_price) || 0;
            const cap =
              saleTotal > 0
                ? Math.max(0, round2(saleTotal - otherPaid))
                : Number(p.amount) || 0;
            alloc = Math.min(remaining, cap);
          }
          alloc = round2(alloc);
          if (alloc > 0) {
            updatedById.set(p.id, {
              ...p,
              batch_id: sharedBatchId,
              date: nextDate,
              amount: alloc,
              method: nextMethod,
              reference_number: nextRef,
              reference_no: nextRef,
              note: nextNote,
            });
            remaining = round2(remaining - alloc);
          }
        }
      }

      const nextPayments: CustomerPayment[] = [];
      for (const p of payments) {
        if (!idSet.has(p.id)) {
          nextPayments.push(p);
        } else {
          const replacement = updatedById.get(p.id);
          if (replacement) nextPayments.push(replacement);
        }
      }
      setPayments(nextPayments);

      const affectedSaleIds = new Set(orderedTargets.map((p) => p.sale_id).filter(Boolean));
      const saleTotals = new Map<string, number>();
      affectedSaleIds.forEach((sid) => {
        const sum = round2(
          nextPayments
            .filter((p) => p.sale_id === sid)
            .reduce((acc, p) => acc + (Number(p.amount) || 0), 0)
        );
        saleTotals.set(sid, sum);
      });

      setOrders((prev) =>
        prev.map((ord) => {
          if (!ord.dispatches?.some((d) => d.created_sale_id && affectedSaleIds.has(d.created_sale_id))) {
            return ord;
          }
          return {
            ...ord,
            dispatches: ord.dispatches.map((d) =>
              d.created_sale_id && affectedSaleIds.has(d.created_sale_id)
                ? {
                    ...d,
                    paid_amount: saleTotals.get(d.created_sale_id) ?? 0,
                    payment_method: nextMethod,
                  }
                : d
            ),
          };
        })
      );

      const firstSale = saleById.get(orderedTargets[0].sale_id);
      addAuditLog(
        "Edit Customer Receipt",
        "Finance",
        `Updated bulk receipt ${nextRef || sharedBatchId} (${firstSale?.customer_name || "Customer"}): Br ${nextAmount.toLocaleString()} via ${nextMethod}`
      );
      notifySuccess("Customer receipt updated.");
      return true;
    },
    [payments, sales, updateCustomerPayment, addAuditLog]
  );

  const deleteCustomerPayment = useCallback(
    (id: string): boolean => {
      const existing = payments.find((p) => p.id === id);
      if (!existing) return false;

      const nextPayments = payments.filter((p) => p.id !== id);
      setPayments(nextPayments);

      const totalPaidForSale = Math.round(
        nextPayments
          .filter((p) => p.sale_id === existing.sale_id)
          .reduce((sum, p) => sum + (Number(p.amount) || 0), 0) * 100
      ) / 100;
      setOrders((prev) =>
        prev.map((ord) => {
          if (!ord.dispatches?.some((d) => d.created_sale_id === existing.sale_id)) return ord;
          return {
            ...ord,
            dispatches: ord.dispatches.map((d) =>
              d.created_sale_id === existing.sale_id
                ? { ...d, paid_amount: totalPaidForSale }
                : d
            ),
          };
        })
      );

      const sale = sales.find((s) => s.id === existing.sale_id);
      addAuditLog(
        "Delete Customer Receipt",
        "Finance",
        `Deleted receipt ${existing.reference_number || existing.reference_no || id} (${sale?.customer_name || existing.sale_id}, Br ${existing.amount})`
      );
      notifySuccess("Customer receipt deleted.");
      return true;
    },
    [payments, sales, addAuditLog]
  );

  const recordCustomerAccountPayment = useCallback(
    (customerId: string, amount: number, method: PaymentMethod, date: string, note?: string, refNo?: string): boolean => {
      const numAmount = Number(amount) || 0;
      if (numAmount <= 0) {
        notifyError("Payment amount must be greater than zero.");
        return false;
      }
      const cust = customers.find((c) => c.id === customerId);
      const customerSales = sales
        .filter(
          (s) =>
            s.customer_id === customerId ||
            (cust && normalizeEntityKey(s.customer_name) === normalizeEntityKey(cust.name))
        )
        .sort((a, b) => a.date.localeCompare(b.date));

      const paymentDate = date || todayISO();
      const baseRef = (refNo || "").trim() || getNextReceiptCode(payments);
      const nowIso = new Date().toISOString();
      const batchId = "pbatch-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7);

      if (customerSales.length === 0) {
        const dummySaleId = "sale-adv-" + Math.random().toString(36).substring(2, 9);
        const dummySale: SaleRecord = {
          id: dummySaleId,
          invoice_no: getNextSequentialCode(sales.map((s) => s.invoice_no), "DEP", 3),
          date: paymentDate,
          customer_id: customerId,
          customer_name: cust?.name || "Customer",
          customer_phone: cust?.phone,
          machine_id: machines[0]?.id || "m-1",
          hcb_type_id: hcbTypes[0]?.id || "hcb-20",
          quantity: 0,
          unit_price: 0,
          total_price: 0,
          loading_status: "Not Loaded by Labour",
          site_delivery: false,
          notes: "Customer Account Advance Deposit",
          created_at: nowIso,
        };
        const payment: CustomerPayment = {
          id: "pay-cust-" + Math.random().toString(36).substring(2, 9),
          sale_id: dummySaleId,
          batch_id: batchId,
          amount: numAmount,
          method,
          reference_number: baseRef,
          date: paymentDate,
          note: note || `Account payment received`,
          created_at: nowIso,
        };
        setSales((prev) => [dummySale, ...prev]);
        setPayments((prev) => [payment, ...prev]);
      } else {
        let remainingToAllocate = numAmount;
        const newPayments: CustomerPayment[] = [];

        for (const s of customerSales) {
          if (remainingToAllocate <= 0) break;
          const alreadyPaid = payments
            .filter((p) => p.sale_id === s.id)
            .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
          const saleBalance = Math.max(0, (Number(s.total_price) || 0) - alreadyPaid);
          if (saleBalance > 0) {
            const alloc = Math.min(remainingToAllocate, saleBalance);
            newPayments.push({
              id: "pay-cust-" + Math.random().toString(36).substring(2, 9),
              sale_id: s.id,
              batch_id: batchId,
              amount: alloc,
              method,
              reference_number: baseRef,
              date: paymentDate,
              note: note || `Customer account payment (${cust?.name || s.customer_name})`,
              created_at: nowIso,
            });
            remainingToAllocate -= alloc;
          }
        }

        if (remainingToAllocate > 0) {
          const fallbackSaleId = customerSales[customerSales.length - 1].id;
          newPayments.push({
            id: "pay-cust-" + Math.random().toString(36).substring(2, 9),
            sale_id: fallbackSaleId,
            batch_id: batchId,
            amount: remainingToAllocate,
            method,
            reference_number: baseRef,
            date: paymentDate,
            note: note || `Customer account payment (${cust?.name || "Advance"})`,
            created_at: nowIso,
          });
        }

        setPayments((prev) => [...newPayments, ...prev]);
      }

      addAuditLog(
        "Customer Payment",
        "Finance",
        `Received ${numAmount.toLocaleString()} ETB (${method}) on ${paymentDate} from ${cust?.name || customerId}`
      );
      notifySuccess(`Payment of ${numAmount.toLocaleString()} ETB recorded successfully!`);
      return true;
    },
    [sales, payments, customers, machines, hcbTypes, addAuditLog]
  );

  const deleteSale = useCallback(
    (id: string): boolean => {
      const sale = sales.find((s) => s.id === id);
      if (!sale) return false;

      // Reversal: remove HCB deduction (adds back stock) & remove payments
      setHcbTransactions((prev) => prev.filter((tx) => tx.ref_id !== id));
      setPayments((prev) => prev.filter((p) => p.sale_id !== id));
      setSales((prev) => prev.filter((s) => s.id !== id));

      // Reversal for linked order dispatches (supports multi-item dispatches)
      setOrders((prev) =>
        prev.map((ord) => {
          const matchingDisp = ord.dispatches?.find(
            (d) =>
              d.created_sale_id === id ||
              Boolean(sale.invoice_no && d.sale_invoice_no && d.sale_invoice_no === sale.invoice_no)
          );
          if (matchingDisp) {
            const newDispatches = sortDispatchesAsc((ord.dispatches || []).filter((d) => d.id !== matchingDisp.id));
            const sumTypeDispatched = (hcbId: string) =>
              newDispatches.reduce((sum, d) => {
                const lines =
                  d.items && d.items.length > 0
                    ? d.items
                    : [{ hcb_type_id: d.hcb_type_id || ord.hcb_type_id, quantity: d.quantity }];
                return (
                  sum +
                  lines
                    .filter((li) => li.hcb_type_id === hcbId)
                    .reduce((s2, li) => s2 + (Number(li.quantity) || 0), 0)
                );
              }, 0);

            const updatedItems = ord.items?.map((item) => ({
              ...item,
              dispatched_quantity: sumTypeDispatched(item.hcb_type_id),
            }));
            const newDispatchedQty = updatedItems
              ? updatedItems.reduce((sum, it) => sum + (it.dispatched_quantity || 0), 0)
              : newDispatches.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);

            const isFullyDelivered = updatedItems
              ? updatedItems.every((it) => (it.dispatched_quantity || 0) >= it.quantity)
              : newDispatchedQty >= ord.quantity;
            const nextStatus: OrderStatus =
              ord.status === "cancelled"
                ? "cancelled"
                : isFullyDelivered
                ? "delivered"
                : newDispatchedQty > 0
                ? "partially_dispatched"
                : "confirmed";

            const lastRemainingInvoice =
              newDispatches.length > 0
                ? newDispatches[newDispatches.length - 1].sale_invoice_no
                : undefined;

            return {
              ...ord,
              items: updatedItems,
              dispatched_quantity: newDispatchedQty,
              dispatches: newDispatches,
              status: nextStatus,
              sale_invoice_no:
                ord.sale_invoice_no === sale.invoice_no ? lastRemainingInvoice : ord.sale_invoice_no,
              created_sale_id: ord.created_sale_id === id ? undefined : ord.created_sale_id,
            };
          }
          if (ord.created_sale_id === id || (sale.invoice_no && ord.sale_invoice_no === sale.invoice_no)) {
            return {
              ...ord,
              created_sale_id: undefined,
              sale_invoice_no: undefined,
            };
          }
          return ord;
        })
      );

      addAuditLog("Delete Sale", "Sales", `Deleted invoice ${sale.invoice_no} and restored ${sale.quantity} blocks to stock`);
      notifySuccess(`Invoice ${sale.invoice_no} deleted. Stock restored.`);
      return true;
    },
    [sales, addAuditLog]
  );

  const deleteSalesBulk = useCallback(
    (targets: Array<{ saleId?: string; orderId?: string; dispatchId?: string }>): boolean => {
      if (!targets || targets.length === 0) return false;

      const saleIdsToRemove = new Set<string>();
      const saleInvoicesToRemove = new Set<string>();
      const dispatchIdsToRemove = new Set<string>();

      for (const t of targets) {
        if (t.saleId) {
          const found = sales.find((s) => s.id === t.saleId);
          if (found) {
            saleIdsToRemove.add(found.id);
            if (found.invoice_no) saleInvoicesToRemove.add(found.invoice_no);
          }
        }
        if (t.orderId && t.dispatchId) {
          dispatchIdsToRemove.add(t.dispatchId);
          const ord = orders.find((o) => o.id === t.orderId);
          const disp = ord?.dispatches?.find((d) => d.id === t.dispatchId);
          if (disp?.created_sale_id) saleIdsToRemove.add(disp.created_sale_id);
          if (disp?.sale_invoice_no) {
            saleInvoicesToRemove.add(disp.sale_invoice_no);
            const matchedByInv = sales.find((s) => s.invoice_no === disp.sale_invoice_no);
            if (matchedByInv) saleIdsToRemove.add(matchedByInv.id);
          }
        }
      }

      if (saleIdsToRemove.size === 0 && dispatchIdsToRemove.size === 0) return false;

      const deletedSales = sales.filter((s) => saleIdsToRemove.has(s.id));
      const totalBlocksRestored = deletedSales.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);

      setHcbTransactions((prev) =>
        prev.filter((tx) => !tx.ref_id || (!saleIdsToRemove.has(tx.ref_id) && !dispatchIdsToRemove.has(tx.ref_id)))
      );
      setPayments((prev) => prev.filter((p) => !saleIdsToRemove.has(p.sale_id)));
      setSales((prev) => prev.filter((s) => !saleIdsToRemove.has(s.id)));

      setOrders((prev) =>
        prev.map((ord) => {
          const matchedDispatches = (ord.dispatches || []).filter(
            (d) =>
              dispatchIdsToRemove.has(d.id) ||
              (d.created_sale_id && saleIdsToRemove.has(d.created_sale_id)) ||
              Boolean(d.sale_invoice_no && saleInvoicesToRemove.has(d.sale_invoice_no))
          );

          if (matchedDispatches.length > 0) {
            const removedDispIds = new Set(matchedDispatches.map((d) => d.id));
            const newDispatches = sortDispatchesAsc(
              (ord.dispatches || []).filter((d) => !removedDispIds.has(d.id))
            );
            const sumTypeDispatched = (hcbId: string) =>
              newDispatches.reduce((sum, d) => {
                const lines =
                  d.items && d.items.length > 0
                    ? d.items
                    : [{ hcb_type_id: d.hcb_type_id || ord.hcb_type_id, quantity: d.quantity }];
                return (
                  sum +
                  lines
                    .filter((li) => li.hcb_type_id === hcbId)
                    .reduce((s2, li) => s2 + (Number(li.quantity) || 0), 0)
                );
              }, 0);

            const updatedItems = ord.items?.map((item) => ({
              ...item,
              dispatched_quantity: sumTypeDispatched(item.hcb_type_id),
            }));
            const newDispatchedQty = updatedItems
              ? updatedItems.reduce((sum, it) => sum + (it.dispatched_quantity || 0), 0)
              : newDispatches.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);

            const isFullyDelivered = updatedItems
              ? updatedItems.every((it) => (it.dispatched_quantity || 0) >= it.quantity)
              : newDispatchedQty >= ord.quantity;
            const nextStatus: OrderStatus =
              ord.status === "cancelled"
                ? "cancelled"
                : isFullyDelivered
                ? "delivered"
                : newDispatchedQty > 0
                ? "partially_dispatched"
                : "confirmed";

            const lastRemainingInvoice =
              newDispatches.length > 0
                ? newDispatches[newDispatches.length - 1].sale_invoice_no
                : undefined;

            return {
              ...ord,
              items: updatedItems,
              dispatched_quantity: newDispatchedQty,
              dispatches: newDispatches,
              status: nextStatus,
              sale_invoice_no:
                ord.sale_invoice_no && saleInvoicesToRemove.has(ord.sale_invoice_no)
                  ? lastRemainingInvoice
                  : ord.sale_invoice_no,
              created_sale_id:
                ord.created_sale_id && saleIdsToRemove.has(ord.created_sale_id)
                  ? undefined
                  : ord.created_sale_id,
            };
          }

          if (
            (ord.created_sale_id && saleIdsToRemove.has(ord.created_sale_id)) ||
            (ord.sale_invoice_no && saleInvoicesToRemove.has(ord.sale_invoice_no))
          ) {
            return {
              ...ord,
              created_sale_id: undefined,
              sale_invoice_no: undefined,
            };
          }
          return ord;
        })
      );

      const count = Math.max(deletedSales.length, dispatchIdsToRemove.size);
      addAuditLog(
        "Bulk Delete Sales",
        "Sales",
        `Deleted ${count} sales invoice(s) and restored ${totalBlocksRestored.toLocaleString()} blocks to stock`
      );
      notifySuccess(`Deleted ${count} sales invoice${count === 1 ? "" : "s"}. Stock & payments reversed.`);
      return true;
    },
    [sales, orders, addAuditLog]
  );

  const updateSale = useCallback(
    (
      id: string,
      input: Partial<Omit<SaleRecord, "id" | "created_at">>,
      paymentConfig?: { payment_status?: "full" | "partial" | "unpaid"; paid_amount?: number; payment_method?: PaymentMethod }
    ): boolean => {
      const existing = sales.find((s) => s.id === id);
      if (!existing) {
        notifyError("Sales invoice not found.");
        return false;
      }

      const nextMachineId = input.machine_id ?? existing.machine_id;
      const rawNextItems =
        input.items && input.items.length > 0
          ? input.items
          : input.hcb_type_id !== undefined || input.quantity !== undefined || input.unit_price !== undefined
          ? [
              {
                hcb_type_id: input.hcb_type_id ?? existing.hcb_type_id,
                quantity: Number(input.quantity ?? existing.quantity) || 0,
                unit_price: Number(input.unit_price ?? existing.unit_price) || 0,
                machine_id: nextMachineId,
              },
            ]
          : existing.items && existing.items.length > 0
          ? existing.items.map((it) => ({ ...it, machine_id: it.machine_id || nextMachineId }))
          : [
              {
                hcb_type_id: existing.hcb_type_id,
                quantity: Number(existing.quantity) || 0,
                unit_price: Number(existing.unit_price) || 0,
                machine_id: nextMachineId,
              },
            ];

      if (rawNextItems.length > 4) {
        notifyError("A sales invoice supports up to 4 block types maximum.");
        return false;
      }

      const nextItems = rawNextItems.map((it) => ({
        hcb_type_id: it.hcb_type_id,
        quantity: Number(it.quantity) || 0,
        unit_price: Number(it.unit_price) || 0,
        machine_id: it.machine_id || nextMachineId,
      }));

      if (nextItems.length === 0 || nextItems.some((it) => !it.hcb_type_id || it.quantity <= 0)) {
        notifyError("Every item on the sales invoice must have a block type and quantity greater than 0.");
        return false;
      }

      // Compute restored quantities from existing sale per (machine_id, hcb_type_id)
      const existingItems =
        existing.items && existing.items.length > 0
          ? existing.items
          : [
              {
                hcb_type_id: existing.hcb_type_id,
                quantity: Number(existing.quantity) || 0,
                unit_price: Number(existing.unit_price) || 0,
                machine_id: existing.machine_id,
              },
            ];

      const restoredByKey = new Map<string, number>();
      existingItems.forEach((it) => {
        const key = `${it.machine_id || existing.machine_id}|${it.hcb_type_id}`;
        restoredByKey.set(key, (restoredByKey.get(key) || 0) + (Number(it.quantity) || 0));
      });

      const requestedByKey = new Map<string, number>();
      nextItems.forEach((it) => {
        const key = `${it.machine_id || nextMachineId}|${it.hcb_type_id}`;
        requestedByKey.set(key, (requestedByKey.get(key) || 0) + it.quantity);
      });

      for (const [key, reqQty] of requestedByKey.entries()) {
        const [mId, hcbId] = key.split("|");
        const currentAvailable = getHcbStock(mId, hcbId);
        const restoredQty = restoredByKey.get(key) || 0;
        if (currentAvailable + restoredQty < reqQty) {
          const hcbCode = hcbTypes.find((t) => t.id === hcbId)?.code || hcbId;
          notifyError(
            `Insufficient stock for ${hcbCode}! Available on selected machine (with restored invoice qty): ${(
              currentAvailable + restoredQty
            ).toLocaleString()} blocks.`
          );
          return false;
        }
      }

      const nextQty = nextItems.reduce((sum, it) => sum + it.quantity, 0);
      const nextGrossTotal = nextItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
      const nextWithVat = input.with_vat !== undefined ? Boolean(input.with_vat) : Boolean(existing.with_vat);
      const nextWithWht =
        nextWithVat &&
        (input.with_wht !== undefined ? Boolean(input.with_wht) : Boolean(existing.with_wht));
      const nextTaxBreakdown = calculateSaleTaxBreakdown(nextGrossTotal, nextWithVat, nextWithWht);
      const nextTotalPrice = nextTaxBreakdown.netTotal;
      const nextHcbTypeId = nextItems[0].hcb_type_id;
      const nextUnitPrice =
        nextItems.length === 1
          ? nextItems[0].unit_price
          : nextQty > 0
          ? Math.round((nextGrossTotal / nextQty) * 100) / 100
          : nextItems[0].unit_price;
      const nextDate = input.date ?? existing.date;
      const nextInvoiceNo = (input.invoice_no ?? existing.invoice_no).trim() || existing.invoice_no;

      // Auto-register or enrich customer if newly entered (case-insensitive & space-normalized)
      let finalCustomerId = input.customer_id ?? existing.customer_id;
      const cleanName = normalizeEntityName(input.customer_name ?? existing.customer_name);
      const cleanNameKey = normalizeEntityKey(cleanName);
      let canonicalCustomerName = cleanName || existing.customer_name;
      if (cleanName) {
        const existingCust =
          customers.find((c) => normalizeEntityKey(c.name) === cleanNameKey) ||
          customers.find((c) => c.id === finalCustomerId);
        if (!existingCust) {
          const newCustId = "cust-" + Math.random().toString(36).substring(2, 9);
          const newCust: Customer = {
            id: newCustId,
            name: cleanName,
            phone: (input.customer_phone ?? existing.customer_phone)?.trim() || "",
            tin: (input.customer_tin ?? existing.customer_tin)?.trim() || undefined,
            address: (input.delivery_location ?? existing.delivery_location)?.trim() || undefined,
            truck_plate: (input.truck_plate ?? existing.truck_plate)?.trim().toUpperCase() || undefined,
            driver_name: normalizeEntityName(input.driver_name ?? existing.driver_name) || undefined,
            created_at: new Date().toISOString(),
          };
          setCustomers((prev) => [newCust, ...prev]);
          finalCustomerId = newCustId;
          canonicalCustomerName = newCust.name;
          addAuditLog("Add Customer", "Customers", `Auto-registered customer ${cleanName} from edited sale`);
        } else {
          finalCustomerId = existingCust.id;
          canonicalCustomerName = existingCust.name;
          const patch: Partial<Customer> = {};
          const nextPhone = (input.customer_phone ?? existing.customer_phone)?.trim();
          const nextTin = (input.customer_tin ?? existing.customer_tin)?.trim();
          const nextAddr = (input.delivery_location ?? existing.delivery_location)?.trim();
          const nextPlate = (input.truck_plate ?? existing.truck_plate)?.trim().toUpperCase();
          const nextDriver = normalizeEntityName(input.driver_name ?? existing.driver_name);
          if (!existingCust.phone && nextPhone) patch.phone = nextPhone;
          if (!existingCust.tin && nextTin) patch.tin = nextTin;
          if (!existingCust.address && nextAddr) patch.address = nextAddr;
          if (!existingCust.truck_plate && nextPlate) patch.truck_plate = nextPlate;
          if (!existingCust.driver_name && nextDriver) patch.driver_name = nextDriver;
          if (Object.keys(patch).length > 0) {
            setCustomers((prev) => prev.map((c) => (c.id === existingCust.id ? { ...c, ...patch } : c)));
          }
        }
      }

      const nextFsNo =
        input.fs_no !== undefined ? input.fs_no.trim() || undefined : existing.fs_no;
      const nextHasTaxAttachment = nextWithVat
        ? input.has_tax_attachment !== undefined
          ? Boolean(input.has_tax_attachment)
          : existing.has_tax_attachment !== false
        : undefined;

      const updatedSale: SaleRecord = {
        ...existing,
        ...input,
        invoice_no: nextInvoiceNo,
        fs_no: nextFsNo,
        date: nextDate,
        customer_id: finalCustomerId,
        customer_name: canonicalCustomerName,
        driver_name: normalizeEntityName(input.driver_name ?? existing.driver_name) || undefined,
        machine_id: nextMachineId,
        hcb_type_id: nextHcbTypeId,
        quantity: nextQty,
        unit_price: nextUnitPrice,
        items: nextItems,
        total_price: nextTotalPrice,
        with_vat: nextWithVat,
        has_tax_attachment: nextHasTaxAttachment,
        with_wht: Boolean(nextWithVat && nextWithWht && nextTaxBreakdown.whtAmount > 0),
        wht_amount: nextTaxBreakdown.whtAmount,
      };

      setSales((prev) => prev.map((s) => (s.id === id ? updatedSale : s)));
      if (updatedSale.loading_status === "Loaded by Labour" && updatedSale.loaded_by?.trim()) {
        recordLoadedByInput(updatedSale.loaded_by);
      }

      // Update HCB stock transactions for all line items on this sale
      const nowIso = new Date().toISOString();
      setHcbTransactions((prev) => {
        const remaining = prev.filter((tx) => tx.ref_id !== id);
        const updatedTxs: HcbStockTransaction[] = nextItems.map((it, idx) => {
          const hcbCode = hcbTypes.find((t) => t.id === it.hcb_type_id)?.code || it.hcb_type_id;
          return {
            id: `htx-${Math.random().toString(36).substring(2, 9)}-${idx}`,
            date: updatedSale.date,
            machine_id: it.machine_id || updatedSale.machine_id,
            hcb_type_id: it.hcb_type_id,
            type: "Sale",
            quantity: -it.quantity,
            ref_id: id,
            notes: `Sale ${updatedSale.invoice_no} (${hcbCode}) to ${updatedSale.customer_name}`,
            created_at: nowIso,
          };
        });
        return [...updatedTxs, ...remaining];
      });

      // Reconcile customer payments if paymentConfig provided
      if (paymentConfig) {
        const targetPaid =
          paymentConfig.payment_status === "full"
            ? nextTotalPrice
            : paymentConfig.payment_status === "unpaid"
            ? 0
            : Math.min(nextTotalPrice, Math.max(0, Number(paymentConfig.paid_amount) || 0));

        setPayments((prev) => {
          const withoutSale = prev.filter((p) => p.sale_id !== id);
          if (targetPaid <= 0) return withoutSale;
          const payRecord: CustomerPayment = {
            id: "pay-" + Math.random().toString(36).substring(2, 9),
            sale_id: id,
            amount: targetPaid,
            method: paymentConfig.payment_method || "Cash",
            reference_number: updatedSale.invoice_no + "-PAY1",
            date: updatedSale.date,
            note: "Updated payment on sale edit",
            created_at: nowIso,
          };
          return [payRecord, ...withoutSale];
        });
      }

      // If linked to an OrderDispatch, keep the dispatch & order totals aligned (including multi-item lines)
      setOrders((prev) =>
        prev.map((ord) => {
          const hasDisp = ord.dispatches?.some((d) => d.created_sale_id === id);
          if (!hasDisp) return ord;
          const updatedDispatches = sortDispatchesAsc(
            (ord.dispatches || []).map((d) =>
              d.created_sale_id === id
                ? {
                    ...d,
                    date: updatedSale.date,
                    machine_id: updatedSale.machine_id,
                    hcb_type_id: updatedSale.hcb_type_id,
                    quantity: nextQty,
                    items: nextItems.map((it) => ({
                      hcb_type_id: it.hcb_type_id,
                      quantity: it.quantity,
                      machine_id: it.machine_id || updatedSale.machine_id,
                      unit_price: it.unit_price,
                    })),
                    unit_price: nextUnitPrice,
                    with_vat: Boolean(updatedSale.with_vat),
                    has_tax_attachment: updatedSale.has_tax_attachment,
                    with_wht: Boolean(updatedSale.with_wht),
                    wht_amount: Number(updatedSale.wht_amount) || 0,
                    truck_plate: updatedSale.truck_plate,
                    driver_name: updatedSale.driver_name,
                    dispatcher_name: updatedSale.dispatcher_name,
                    loading_status: updatedSale.loading_status,
                    loaded_by: updatedSale.loaded_by,
                    delivery_location: updatedSale.delivery_location,
                    sale_invoice_no: updatedSale.invoice_no,
                    fs_no: updatedSale.fs_no,
                  }
                : d
            )
          );
          const updatedItems = ord.items?.map((it) => {
            const dispSum = updatedDispatches.reduce((acc, d) => {
              const lines =
                d.items && d.items.length > 0
                  ? d.items
                  : [{ hcb_type_id: d.hcb_type_id || ord.hcb_type_id, quantity: d.quantity }];
              return (
                acc +
                lines
                  .filter((li) => li.hcb_type_id === it.hcb_type_id)
                  .reduce((s2, li) => s2 + (Number(li.quantity) || 0), 0)
              );
            }, 0);
            return { ...it, dispatched_quantity: dispSum };
          });
          const newDispatchedQty = updatedItems
            ? updatedItems.reduce((sum, it) => sum + (it.dispatched_quantity || 0), 0)
            : updatedDispatches.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);
          const isFullyDelivered = updatedItems
            ? updatedItems.every((it) => (it.dispatched_quantity || 0) >= it.quantity)
            : newDispatchedQty >= ord.quantity;
          return {
            ...ord,
            items: updatedItems,
            dispatches: updatedDispatches,
            dispatched_quantity: newDispatchedQty,
            status: isFullyDelivered ? "delivered" : newDispatchedQty > 0 ? "partially_dispatched" : "confirmed",
          };
        })
      );

      addAuditLog(
        "Edit Sale",
        "Sales",
        `Updated invoice ${updatedSale.invoice_no}: ${nextQty} blocks (${nextItems.length} type${nextItems.length > 1 ? "s" : ""}) = ${nextTotalPrice} Br`
      );
      notifySuccess(`Sales invoice ${updatedSale.invoice_no} updated.`);
      return true;
    },
    [sales, customers, getHcbStock, hcbTypes, addAuditLog]
  );

  const convertDeliveryInvoicesToTaxSales = useCallback(
    (input: {
      targets: Array<{ saleId?: string; orderId?: string; dispatchId?: string }>;
      fs_no?: string;
      tax_invoice_date: string;
      with_vat?: boolean;
      with_wht: boolean;
      vat_pricing_mode: VatPricingConversionMode;
      customer_tin?: string;
    }): boolean => {
      if (!input.targets || input.targets.length === 0) {
        notifyError("Please select at least one delivery invoice to convert.");
        return false;
      }

      const cleanTaxDate = (input.tax_invoice_date || "").trim() || todayISO();
      const cleanFsNo = input.fs_no?.trim() || undefined;
      const cleanTin = input.customer_tin?.trim() || undefined;
      const withVat = input.with_vat !== undefined ? Boolean(input.with_vat) : true;

      const resolvedSalesById = new Map<string, SaleRecord>();
      const newlyLinkedSales: SaleRecord[] = [];
      const newlyLinkedPayments: CustomerPayment[] = [];
      const newlyLinkedDispatchMap = new Map<string, string>(); // dispatchId -> saleId

      for (const target of input.targets) {
        if (target.saleId) {
          const foundSale = sales.find((s) => s.id === target.saleId);
          if (foundSale && !resolvedSalesById.has(foundSale.id)) {
            resolvedSalesById.set(foundSale.id, foundSale);
            continue;
          }
        }
        if (target.orderId && target.dispatchId) {
          const ord = orders.find((o) => o.id === target.orderId);
          const disp = ord?.dispatches?.find((d) => d.id === target.dispatchId);
          if (!ord || !disp) continue;

          const matchedSale = sales.find(
            (s) =>
              (disp.created_sale_id && s.id === disp.created_sale_id) ||
              Boolean(disp.sale_invoice_no && s.invoice_no === disp.sale_invoice_no)
          );
          if (matchedSale) {
            if (!resolvedSalesById.has(matchedSale.id)) {
              resolvedSalesById.set(matchedSale.id, matchedSale);
            }
            continue;
          }

          // Legacy standalone dispatch without a SaleRecord: materialize a linked SaleRecord (no duplicate stock tx)
          const dispLines =
            disp.items && disp.items.length > 0
              ? disp.items.map((li) => ({
                  hcb_type_id: li.hcb_type_id || ord.hcb_type_id,
                  quantity: Number(li.quantity) || 0,
                  unit_price: Number(li.unit_price ?? disp.unit_price ?? ord.unit_price) || 34,
                  machine_id: li.machine_id || disp.machine_id,
                }))
              : [
                  {
                    hcb_type_id: disp.hcb_type_id || ord.hcb_type_id,
                    quantity: Number(disp.quantity) || 0,
                    unit_price: Number(disp.unit_price ?? ord.unit_price) || 34,
                    machine_id: disp.machine_id,
                  },
                ];
          const tripQty = dispLines.reduce((sum, li) => sum + li.quantity, 0) || Number(disp.quantity) || 0;
          const tripGross = dispLines.reduce((sum, li) => sum + li.quantity * li.unit_price, 0);
          const avgPrice =
            dispLines.length === 1
              ? dispLines[0].unit_price
              : tripQty > 0
              ? Math.round((tripGross / tripQty) * 100) / 100
              : Number(disp.unit_price ?? ord.unit_price) || 34;

          const newSaleId = "sale-dsp-" + Math.random().toString(36).substring(2, 9);
          const invNo =
            toGdnDocumentNumber(disp.sale_invoice_no) ||
            `${getNextCustomerInvoiceNumber(
              [
                ...sales.map((s) => s.invoice_no),
                ...newlyLinkedSales.map((s) => s.invoice_no),
                ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
              ],
              ord.customer_name,
              3,
              customers
            )}`;
          const dispVat = Boolean(disp.with_vat ?? ord.with_vat);
          const dispWhtReq = Boolean(dispVat && (disp.with_wht ?? ord.with_wht));
          const dispTb = calculateSaleTaxBreakdown(tripGross, dispVat, dispWhtReq);

          const materializedSale: SaleRecord = {
            id: newSaleId,
            invoice_no: invNo,
            fs_no: disp.fs_no,
            date: disp.date,
            customer_id: ord.customer_id,
            customer_name: ord.customer_name,
            customer_phone: ord.customer_phone,
            customer_tin: ord.customer_tin,
            machine_id: disp.machine_id,
            hcb_type_id: dispLines[0]?.hcb_type_id || ord.hcb_type_id,
            quantity: tripQty,
            unit_price: avgPrice,
            items: dispLines,
            with_vat: dispVat,
            with_wht: Boolean(dispVat && dispWhtReq && dispTb.whtAmount > 0),
            wht_amount: dispTb.whtAmount,
            total_price: dispTb.netTotal,
            loading_status: disp.loading_status || "Not Loaded by Labour",
            loaded_by: disp.loaded_by,
            driver_name: disp.driver_name,
            truck_plate: disp.truck_plate,
            dispatcher_name: disp.dispatcher_name || "Rozi",
            site_delivery: disp.site_delivery,
            delivery_location: disp.delivery_location || ord.delivery_location,
            notes: disp.notes || `Trip #${disp.trip_number || 1} for Order ${ord.order_number}`,
            created_at: disp.created_at || new Date().toISOString(),
          };
          resolvedSalesById.set(newSaleId, materializedSale);
          newlyLinkedSales.push(materializedSale);
          newlyLinkedDispatchMap.set(disp.id, newSaleId);

          if ((Number(disp.paid_amount) || 0) > 0) {
            newlyLinkedPayments.push({
              id: "pay-dsp-" + Math.random().toString(36).substring(2, 9),
              sale_id: newSaleId,
              amount: Number(disp.paid_amount) || 0,
              method: disp.payment_method || ord.payment_method || "Cash",
              reference_number: getNextReceiptCode([...payments, ...newlyLinkedPayments]),
              date: disp.date,
              note: `Payment for Order ${ord.order_number} Trip #${disp.trip_number || 1}`,
              created_at: disp.created_at || new Date().toISOString(),
            });
          }
        }
      }

      const allTargetSales = Array.from(resolvedSalesById.values());
      const targetSales = allTargetSales.filter((s) => Boolean(s.with_vat));
      if (targetSales.length === 0) {
        notifyError("Bulk Tax Changer only applies to sales sold with Inc. VAT.");
        return false;
      }

      const plan = computeBulkDeliveryTaxPlan({
        sales: targetSales,
        withVat,
        withWht: Boolean(withVat && input.with_wht),
        pricingMode: "included",
      });

      const taxBatchId =
        targetSales.length > 1
          ? "vbatch-" + Math.random().toString(36).substring(2, 9)
          : undefined;

      const allocBySaleId = new Map(plan.allocations.map((a) => [a.saleId, a]));
      const updatedSaleMap = new Map<string, SaleRecord>();

      for (const s of targetSales) {
        const alloc = allocBySaleId.get(s.id);
        if (!alloc) continue;
        const effectiveWithWht = Boolean(
          withVat && input.with_wht && plan.whtAmount > 0 && alloc.allocatedWht > 0
        );
        const updated: SaleRecord = {
          ...s,
          with_vat: withVat,
          has_tax_attachment: true,
          with_wht: effectiveWithWht,
          wht_amount: alloc.allocatedWht,
          total_price: alloc.newNetTotal,
          unit_price: alloc.updatedUnitPrice,
          items: alloc.updatedItems ?? s.items,
          fs_no: cleanFsNo ?? s.fs_no,
          tax_invoice_date: cleanTaxDate,
          tax_batch_id: taxBatchId,
          customer_tin: cleanTin ?? s.customer_tin,
        };
        updatedSaleMap.set(s.id, updated);
      }

      setSales((prev) => {
        const mappedExisting = prev.map((s) => updatedSaleMap.get(s.id) || s);
        if (newlyLinkedSales.length === 0) return mappedExisting;
        const convertedNew = newlyLinkedSales.map((ns) => updatedSaleMap.get(ns.id) || ns);
        return [...convertedNew, ...mappedExisting];
      });

      if (newlyLinkedPayments.length > 0) {
        setPayments((prev) => [...newlyLinkedPayments, ...prev]);
      }

      // Sync linked OrderDispatches inside orders
      setOrders((prev) =>
        prev.map((ord) => {
          if (!ord.dispatches || ord.dispatches.length === 0) return ord;
          let changed = false;
          const nextDispatches = ord.dispatches.map((d) => {
            const linkedSaleId = d.created_sale_id || newlyLinkedDispatchMap.get(d.id);
            const updatedSale = linkedSaleId ? updatedSaleMap.get(linkedSaleId) : undefined;
            if (!updatedSale) return d;
            changed = true;
            return {
              ...d,
              created_sale_id: updatedSale.id,
              sale_invoice_no: updatedSale.invoice_no,
              fs_no: updatedSale.fs_no,
              tax_invoice_date: updatedSale.tax_invoice_date,
              tax_batch_id: updatedSale.tax_batch_id,
              with_vat: Boolean(updatedSale.with_vat),
              has_tax_attachment: true,
              with_wht: Boolean(updatedSale.with_wht),
              wht_amount: Number(updatedSale.wht_amount) || 0,
              unit_price: updatedSale.unit_price,
              items: updatedSale.items
                ? updatedSale.items.map((it) => ({
                    hcb_type_id: it.hcb_type_id,
                    quantity: it.quantity,
                    machine_id: it.machine_id || d.machine_id,
                    unit_price: it.unit_price,
                  }))
                : d.items,
            };
          });
          return changed ? { ...ord, dispatches: nextDispatches } : ord;
        })
      );

      // Enrich customer TIN if entered & missing on customer master record
      if (cleanTin) {
        const affectedCustomerIds = new Set(
          targetSales.map((s) => s.customer_id).filter(Boolean) as string[]
        );
        const affectedCustomerKeys = new Set(
          targetSales.map((s) => normalizeEntityKey(s.customer_name)).filter(Boolean)
        );
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.tin?.trim()) return c;
            if (
              affectedCustomerIds.has(c.id) ||
              affectedCustomerKeys.has(normalizeEntityKey(c.name))
            ) {
              return { ...c, tin: cleanTin };
            }
            return c;
          })
        );
      }

      const refList = targetSales.map((s) => toGdnDocumentNumber(s.invoice_no) || s.invoice_no).join(", ");
      const fsLabel = cleanFsNo ? `FS #${cleanFsNo}` : "VAT Invoice";
      addAuditLog(
        "Convert to Tax Sale",
        "Tax Ledger",
        `Converted ${targetSales.length} delivery invoice(s) [${refList}] into ${fsLabel} on ${cleanTaxDate}: Gross Br ${plan.grossTotal.toLocaleString()}, VAT Br ${plan.vatAmount.toLocaleString()}${plan.whtAmount > 0 ? `, 3% WHT Br ${plan.whtAmount.toLocaleString()}` : ""}`
      );
      notifySuccess(
        `Posted ${targetSales.length} delivery invoice${targetSales.length > 1 ? "s" : ""} to Tax Ledger${cleanFsNo ? ` (${cleanFsNo})` : ""} — Output VAT: Br ${plan.vatAmount.toLocaleString()}`
      );
      return true;
    },
    [sales, orders, customers, payments, addAuditLog]
  );

  // CUSTOMER ORDERS & PRICING WORKFLOW
  const createCustomerOrder = useCallback(
    (
      input: Omit<CustomerOrder, "id" | "order_number" | "created_at" | "status"> & {
        unit_price?: number;
        with_vat?: boolean;
        with_wht?: boolean;
        owner_notes?: string;
        paid_amount?: number;
        payment_method?: PaymentMethod;
        items?: Array<{ hcb_type_id: string; quantity: number; unit_price?: number }>;
      }
    ): CustomerOrder => {
      const id = "ord-" + Math.random().toString(36).substring(2, 9);
      const orderNumber = getNextSequentialCode(orders.map((o) => o.order_number), "ORD", 3);

      // Auto-register or enrich customer if not existing (case-insensitive & space-normalized)
      let finalCustomerId = input.customer_id;
      const cleanCustName = normalizeEntityName(input.customer_name);
      const cleanCustKey = normalizeEntityKey(cleanCustName);
      let canonicalCustName = cleanCustName || input.customer_name;
      if (cleanCustName) {
        const existingCust = customers.find(
          (c) =>
            normalizeEntityKey(c.name) === cleanCustKey ||
            c.id === input.customer_id ||
            (c.phone && input.customer_phone && c.phone.trim() === input.customer_phone.trim())
        );
        if (!existingCust) {
          const newCustId = "cust-" + Math.random().toString(36).substring(2, 9);
          const newCust: Customer = {
            id: newCustId,
            name: cleanCustName,
            phone: input.customer_phone?.trim() || "",
            tin: input.customer_tin?.trim() || undefined,
            account_type: input.customer_account_type || "Corporate",
            address: input.delivery_location || "",
            created_at: new Date().toISOString(),
          };
          setCustomers((prev) => [newCust, ...prev]);
          finalCustomerId = newCustId;
          canonicalCustName = newCust.name;
          addAuditLog("Add Customer", "Customers", `Auto-registered customer ${cleanCustName} from order booking`);
        } else {
          finalCustomerId = existingCust.id;
          canonicalCustName = existingCust.name;
          const patch: Partial<Customer> = {};
          if (!existingCust.phone && input.customer_phone?.trim()) patch.phone = input.customer_phone.trim();
          if (!existingCust.tin && input.customer_tin?.trim()) patch.tin = input.customer_tin.trim();
          if (!existingCust.address && input.delivery_location?.trim()) patch.address = input.delivery_location.trim();
          if (Object.keys(patch).length > 0) {
            setCustomers((prev) => prev.map((c) => (c.id === existingCust.id ? { ...c, ...patch } : c)));
          }
        }
      }

      // Normalize single or multi-type line items
      const fallbackRate = Number(input.unit_price) || 34;
      let normalizedItems: CustomerOrderItem[] | undefined;
      if (input.items && input.items.length > 0) {
        const mergedMap = new Map<string, CustomerOrderItem>();
        input.items.forEach((raw) => {
          const qty = Number(raw.quantity) || 0;
          if (!raw.hcb_type_id || qty <= 0) return;
          const rate = Number(raw.unit_price ?? fallbackRate) || 34;
          const prev = mergedMap.get(raw.hcb_type_id);
          if (prev) {
            mergedMap.set(raw.hcb_type_id, {
              ...prev,
              quantity: prev.quantity + qty,
              unit_price: rate,
            });
          } else {
            mergedMap.set(raw.hcb_type_id, {
              hcb_type_id: raw.hcb_type_id,
              quantity: qty,
              dispatched_quantity: 0,
              unit_price: rate,
            });
          }
        });
        const merged = Array.from(mergedMap.values());
        if (merged.length > 0) {
          normalizedItems = merged;
        }
      }

      const totalQty = normalizedItems
        ? normalizedItems.reduce((sum, it) => sum + it.quantity, 0)
        : Number(input.quantity) || 0;
      const primaryHcbTypeId = normalizedItems ? normalizedItems[0].hcb_type_id : input.hcb_type_id;
      const primaryUnitPrice = normalizedItems ? normalizedItems[0].unit_price : fallbackRate;
      const grossOrderTotal = normalizedItems
        ? normalizedItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0)
        : totalQty * primaryUnitPrice;
      const orderWithVat = Boolean(input.with_vat);
      const requestedOrderWht = Boolean(orderWithVat && input.with_wht);
      const orderTax = calculateSaleTaxBreakdown(grossOrderTotal, orderWithVat, requestedOrderWht);
      const totalPrice = orderTax.netTotal;

      const newOrder: CustomerOrder = {
        ...input,
        id,
        customer_id: finalCustomerId,
        customer_name: canonicalCustName,
        order_number: orderNumber,
        hcb_type_id: primaryHcbTypeId,
        quantity: totalQty,
        items: normalizedItems,
        unit_price: primaryUnitPrice,
        with_vat: orderWithVat,
        with_wht: Boolean(orderWithVat && requestedOrderWht && orderTax.whtAmount > 0),
        wht_amount: orderTax.whtAmount,
        delivery_fee: 0,
        total_price: totalPrice,
        price_set_by: "Owner / Direct Booking",
        price_set_at: new Date().toISOString(),
        owner_notes: input.owner_notes || "Pricing included at order registration.",
        status: "confirmed",
        created_at: new Date().toISOString(),
      };

      setOrders((prev) => [newOrder, ...prev]);
      addAuditLog(
        "Create Order",
        "Orders",
        `New order ${orderNumber} placed by ${canonicalCustName}: ${totalQty} units${normalizedItems && normalizedItems.length > 1 ? ` across ${normalizedItems.length} types` : ` @ ${primaryUnitPrice} Br`} (Total: ${totalPrice.toLocaleString()} Br)`
      );
      notifySuccess(`Order ${orderNumber} created successfully!`);
      return newOrder;
    },
    [orders, customers, addAuditLog]
  );

  const setOrderPrice = useCallback(
    (
      orderId: string,
      unitPrice: number,
      _deliveryFee = 0,
      ownerNotes = "",
      withVat?: boolean,
      withWht?: boolean,
      itemPrices?: Record<string, number>
    ): boolean => {
      const order = orders.find((o) => o.id === orderId);
      if (!order) {
        notifyError("Order not found.");
        return false;
      }
      const numUnitPrice = Number(unitPrice) || 0;
      if (!itemPrices && numUnitPrice <= 0) {
        notifyError("Unit price must be greater than zero.");
        return false;
      }

      const previousUnitPrice = order.unit_price || 34;
      const lockedDispatches = (order.dispatches || []).map((d) => {
        const matchItem = order.items?.find((it) => it.hcb_type_id === (d.hcb_type_id || order.hcb_type_id));
        return {
          ...d,
          unit_price: d.unit_price ?? matchItem?.unit_price ?? previousUnitPrice,
          with_vat: d.with_vat ?? order.with_vat,
          with_wht: d.with_wht ?? order.with_wht,
        };
      });
      const dispatchedQty = order.dispatched_quantity || 0;
      const lockedStats = lockedDispatches.reduce(
        (acc, d) => {
          const tripGross =
            d.items && d.items.length > 0
              ? d.items.reduce((s, li) => {
                  const match = order.items?.find((it) => it.hcb_type_id === li.hcb_type_id);
                  const up = Number(li.unit_price ?? match?.unit_price ?? d.unit_price ?? previousUnitPrice) || 0;
                  return s + (Number(li.quantity) || 0) * up;
                }, 0)
              : d.quantity * (d.unit_price ?? previousUnitPrice);
          const tb = calculateSaleTaxBreakdown(tripGross, d.with_vat, d.with_wht);
          return { net: acc.net + tb.netTotal, wht: acc.wht + tb.whtAmount };
        },
        { net: 0, wht: 0 }
      );
      const remainingQty = Math.max(0, order.quantity - dispatchedQty);

      const nextWithVat = withVat !== undefined ? Boolean(withVat) : Boolean(order.with_vat);
      const requestedWithWht =
        nextWithVat && (withWht !== undefined ? Boolean(withWht) : Boolean(order.with_wht));

      let updatedItems = order.items;
      let remainingGross = 0;
      let primaryUnitPrice = numUnitPrice > 0 ? numUnitPrice : previousUnitPrice;

      if (order.items && order.items.length > 0 && itemPrices) {
        for (const it of order.items) {
          const p = Number(itemPrices[it.hcb_type_id]);
          if (!p || p <= 0) {
            notifyError("All block type prices must be greater than zero.");
            return false;
          }
        }
        updatedItems = order.items.map((it) => ({
          ...it,
          unit_price: Number(itemPrices[it.hcb_type_id]) || it.unit_price,
        }));
        remainingGross = updatedItems.reduce(
          (sum, it) => sum + Math.max(0, it.quantity - (it.dispatched_quantity || 0)) * it.unit_price,
          0
        );
        primaryUnitPrice = updatedItems[0]?.unit_price || primaryUnitPrice;
      } else {
        if (order.items && order.items.length === 1) {
          updatedItems = [{ ...order.items[0], unit_price: primaryUnitPrice }];
        }
        remainingGross = remainingQty * primaryUnitPrice;
      }

      const remainingTax = calculateSaleTaxBreakdown(remainingGross, nextWithVat, requestedWithWht);
      const totalPrice =
        dispatchedQty > 0
          ? Math.round((lockedStats.net + remainingTax.netTotal) * 100) / 100
          : remainingTax.netTotal;
      const totalWht =
        dispatchedQty > 0
          ? Math.round((lockedStats.wht + remainingTax.whtAmount) * 100) / 100
          : remainingTax.whtAmount;

      const nextStatus: OrderStatus =
        order.status === "pending_quote" || order.status === "price_set"
          ? "confirmed"
          : order.status;

      const updatedOrder: CustomerOrder = {
        ...order,
        items: updatedItems,
        unit_price: primaryUnitPrice,
        with_vat: nextWithVat,
        with_wht: Boolean(nextWithVat && requestedWithWht && (remainingTax.whtAmount > 0 || lockedStats.wht > 0)),
        wht_amount: totalWht,
        delivery_fee: 0,
        total_price: totalPrice,
        dispatches: lockedDispatches,
        price_set_by: "Owner (Price Adjusted)",
        price_set_at: new Date().toISOString(),
        owner_notes: ownerNotes || order.owner_notes,
        status: nextStatus,
      };

      setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));
      addAuditLog(
        "Adjust Order Price",
        "Orders",
        `Adjusted unit price for ${order.order_number} for remaining ${remainingQty.toLocaleString()} blocks (previous ${dispatchedQty.toLocaleString()} dispatched blocks unchanged). New total: Br ${totalPrice.toLocaleString()}`
      );
      notifySuccess(
        `Price updated for remaining ${remainingQty.toLocaleString()} blocks. Previous dispatches are unaffected.`
      );
      return true;
    },
    [orders, addAuditLog]
  );

  const confirmCustomerOrder = useCallback(
    (orderId: string, customerNotes?: string): boolean => {
      const order = orders.find((o) => o.id === orderId);
      if (!order) {
        notifyError("Order not found.");
        return false;
      }
      if (!order.unit_price || order.unit_price <= 0) {
        notifyError("Cannot confirm order: Company has not quoted the price yet.");
        return false;
      }

      const finalNotes = customerNotes !== undefined ? customerNotes : (order.customer_notes || "");

      const updatedOrder: CustomerOrder = {
        ...order,
        customer_notes: finalNotes,
        status: "confirmed",
        confirmed_at: new Date().toISOString(),
        dispatched_quantity: order.dispatched_quantity || 0,
        dispatches: order.dispatches || [],
      };

      setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));
      addAuditLog(
        "Confirm Order",
        "Orders",
        `Order quotation confirmed for ${order.order_number} (${order.quantity.toLocaleString()} blocks). Ready for plant dispatches.`
      );
      notifySuccess(`Order ${order.order_number} confirmed! Ready for multi-day truck dispatches.`);
      return true;
    },
    [orders, addAuditLog]
  );

  const dispatchOrderLoad = useCallback(
    (
      orderId: string,
      dispatchData: {
        date: string;
        machine_id: string;
        hcb_type_id?: string;
        quantity: number;
        items?: Array<{ hcb_type_id: string; quantity: number; machine_id?: string; unit_price?: number }>;
        truck_plate?: string;
        driver_name?: string;
        dispatcher_name?: string;
        loading_status: "Loaded by Labour" | "Not Loaded by Labour";
        loaded_by?: string;
        delivery_location?: string;
        fs_no?: string;
        with_vat?: boolean;
        with_wht?: boolean;
        has_tax_attachment?: boolean;
        paid_amount?: number;
        payment_method?: PaymentMethod;
        notes?: string;
      }
    ): boolean => {
      const order = orders.find((o) => o.id === orderId);
      if (!order) {
        notifyError("Order not found.");
        return false;
      }

      const rawLines =
        dispatchData.items && dispatchData.items.length > 0
          ? dispatchData.items
          : [
              {
                hcb_type_id: dispatchData.hcb_type_id || order.hcb_type_id,
                quantity: Number(dispatchData.quantity) || 0,
                machine_id: dispatchData.machine_id,
              },
            ];

      const validLines = rawLines
        .map((it) => ({
          hcb_type_id: it.hcb_type_id || order.hcb_type_id,
          quantity: Number(it.quantity) || 0,
          machine_id: it.machine_id || dispatchData.machine_id,
          unit_price: it.unit_price,
        }))
        .filter((it) => it.hcb_type_id && it.quantity > 0);

      if (validLines.length === 0) {
        notifyError("Dispatch quantity must be greater than 0.");
        return false;
      }

      const hasMultiItems = Boolean(order.items && order.items.length > 0);
      const totalDispatchedSoFar = order.dispatched_quantity || 0;

      // Aggregate requested quantity per HCB type to validate against contract balance
      const requestedByType = new Map<string, number>();
      validLines.forEach((line) => {
        requestedByType.set(line.hcb_type_id, (requestedByType.get(line.hcb_type_id) || 0) + line.quantity);
      });

      for (const [hcbId, typeQty] of requestedByType.entries()) {
        const targetItem = hasMultiItems
          ? order.items!.find((it) => it.hcb_type_id === hcbId)
          : hcbId === order.hcb_type_id
          ? undefined
          : undefined;
        if (hasMultiItems && !targetItem) {
          const code = hcbTypes.find((t) => t.id === hcbId)?.code || hcbId;
          notifyError(`${code} is not part of order ${order.order_number}.`);
          return false;
        }
        const itemRemainingBalance = targetItem
          ? Math.max(0, targetItem.quantity - (targetItem.dispatched_quantity || 0))
          : Math.max(0, order.quantity - totalDispatchedSoFar);

        if (typeQty > itemRemainingBalance) {
          const code = hcbTypes.find((t) => t.id === hcbId)?.code || hcbId;
          notifyError(
            `Cannot dispatch ${typeQty.toLocaleString()} blocks of ${code}: Only ${itemRemainingBalance.toLocaleString()} blocks remain on this order.`
          );
          return false;
        }
      }

      // Resolve machine & validate yard stock per line item
      const resolvedLines: Array<{
        hcb_type_id: string;
        quantity: number;
        machine_id: string;
        unit_price: number;
      }> = [];

      const usedStockByMachineAndType = new Map<string, number>();
      for (const line of validLines) {
        let targetMachineId = line.machine_id || dispatchData.machine_id;
        const usedOnSelected = usedStockByMachineAndType.get(`${targetMachineId}|${line.hcb_type_id}`) || 0;
        const availOnSelected = getHcbStock(targetMachineId, line.hcb_type_id) - usedOnSelected;

        if (availOnSelected < line.quantity) {
          const altMachine = machines.find((m) => {
            const usedAlt = usedStockByMachineAndType.get(`${m.id}|${line.hcb_type_id}`) || 0;
            return getHcbStock(m.id, line.hcb_type_id) - usedAlt >= line.quantity;
          });
          if (altMachine) {
            targetMachineId = altMachine.id;
          } else {
            const usedTypeTotal = Array.from(usedStockByMachineAndType.entries())
              .filter(([k]) => k.endsWith(`|${line.hcb_type_id}`))
              .reduce((s, [, v]) => s + v, 0);
            const totalYardStock = getHcbStock(undefined, line.hcb_type_id) - usedTypeTotal;
            if (totalYardStock < line.quantity) {
              const code = hcbTypes.find((t) => t.id === line.hcb_type_id)?.code || line.hcb_type_id;
              notifyError(
                `Insufficient yard stock for ${code}! Only ${Math.max(0, totalYardStock).toLocaleString()} blocks available in factory yard.`
              );
              return false;
            }
          }
        }

        usedStockByMachineAndType.set(
          `${targetMachineId}|${line.hcb_type_id}`,
          (usedStockByMachineAndType.get(`${targetMachineId}|${line.hcb_type_id}`) || 0) + line.quantity
        );

        const targetOrderItem = hasMultiItems
          ? order.items!.find((it) => it.hcb_type_id === line.hcb_type_id)
          : undefined;
        const unitPrice =
          line.unit_price !== undefined && Number(line.unit_price) >= 0
            ? Number(line.unit_price)
            : targetOrderItem?.unit_price || order.unit_price || 34;

        resolvedLines.push({
          hcb_type_id: line.hcb_type_id,
          quantity: line.quantity,
          machine_id: targetMachineId,
          unit_price: unitPrice,
        });
      }

      const qty = resolvedLines.reduce((sum, it) => sum + it.quantity, 0);
      const tripGrossTotal = resolvedLines.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
      const dispWithVat = dispatchData.with_vat !== undefined ? Boolean(dispatchData.with_vat) : Boolean(order.with_vat);
      const requestedDispWht = Boolean(
        dispWithVat && (dispatchData.with_wht !== undefined ? dispatchData.with_wht : order.with_wht)
      );
      const tripTaxBreakdown = calculateSaleTaxBreakdown(tripGrossTotal, dispWithVat, requestedDispWht);
      const dispWithWht = Boolean(dispWithVat && requestedDispWht && tripTaxBreakdown.whtAmount > 0);
      const tripTotal = tripTaxBreakdown.netTotal;
      const primaryLine = resolvedLines[0];
      const avgUnitPrice =
        resolvedLines.length === 1
          ? primaryLine.unit_price
          : qty > 0
          ? Math.round((tripGrossTotal / qty) * 100) / 100
          : primaryLine.unit_price;

      const currentDispatches = order.dispatches || [];
      const tripNumber = getNextTripNumber(currentDispatches);
      const tripInvoiceNo = getNextCustomerInvoiceNumber(
        [
          ...sales.map((s) => s.invoice_no),
          ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
        ],
        order.customer_name,
        3,
        customers
      );
      const tripSaleId = "sale-dsp-" + Math.random().toString(36).substring(2, 9);
      const nowIso = new Date().toISOString();

      const saleItems: SaleItem[] = resolvedLines.map((it) => ({
        hcb_type_id: it.hcb_type_id,
        quantity: it.quantity,
        unit_price: it.unit_price,
        machine_id: it.machine_id,
      }));

      const trimmedFsNo = dispatchData.fs_no?.trim() || undefined;

      // 1. Create a linked Sale Record for this physical truck trip (supports 1 or multiple HCB types)
      const newSale: SaleRecord = {
        id: tripSaleId,
        invoice_no: tripInvoiceNo,
        fs_no: trimmedFsNo,
        date: dispatchData.date,
        customer_id: order.customer_id,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone,
        customer_tin: order.customer_tin,
        machine_id: primaryLine.machine_id,
        hcb_type_id: primaryLine.hcb_type_id,
        quantity: qty,
        unit_price: avgUnitPrice,
        items: saleItems,
        with_vat: dispWithVat,
        has_tax_attachment: dispWithVat
          ? dispatchData.has_tax_attachment !== undefined
            ? Boolean(dispatchData.has_tax_attachment)
            : order.has_tax_attachment !== false
          : undefined,
        with_wht: dispWithWht,
        wht_amount: tripTaxBreakdown.whtAmount,
        total_price: tripTotal,
        loading_status: dispatchData.loading_status,
        loaded_by: dispatchData.loaded_by?.trim(),
        driver_name: dispatchData.driver_name?.trim(),
        truck_plate: dispatchData.truck_plate?.trim(),
        dispatcher_name: dispatchData.dispatcher_name?.trim() || "Rozi",
        site_delivery: Boolean(
          (dispatchData.delivery_location?.trim() || order.delivery_location) &&
            (dispatchData.delivery_location?.trim() || order.delivery_location) !== "Factory Gate Yard"
        ),
        delivery_location: dispatchData.delivery_location?.trim() || order.delivery_location,
        notes: `Trip #${tripNumber} for Order ${order.order_number}. Truck: ${dispatchData.truck_plate || "N/A"}. Driver: ${dispatchData.driver_name || "N/A"}. ${dispatchData.notes || ""}`.trim(),
        created_at: nowIso,
      };

      // 2. Deduct HCB stock per line item for this dispatch trip
      const newHcbTxs: HcbStockTransaction[] = resolvedLines.map((it, idx) => {
        const hcbCode = hcbTypes.find((t) => t.id === it.hcb_type_id)?.code || it.hcb_type_id;
        return {
          id: `htx-dsp-${Math.random().toString(36).substring(2, 9)}-${idx}`,
          date: dispatchData.date,
          machine_id: it.machine_id,
          hcb_type_id: it.hcb_type_id,
          type: "Sale",
          quantity: -it.quantity,
          ref_id: tripSaleId,
          notes: `Order ${order.order_number} Trip #${tripNumber} (${it.quantity.toLocaleString()} ${hcbCode})`,
          created_at: nowIso,
        };
      });

      // Calculate payment for this dispatch: use explicit dispatch payment, or allocate from order prepaid amount
      const totalOrderPrepaid = Number(order.paid_amount) || 0;
      const previousAllocated = currentDispatches.reduce((sum, d) => sum + (Number(d.paid_amount) || 0), 0);
      const remainingPrepaid = Math.max(0, totalOrderPrepaid - previousAllocated);
      let tripPaidAmount = 0;
      if (dispatchData.paid_amount !== undefined && Number(dispatchData.paid_amount) > 0) {
        tripPaidAmount = Number(dispatchData.paid_amount);
      } else if (remainingPrepaid > 0) {
        tripPaidAmount = Math.min(tripTotal, remainingPrepaid);
      } else if (order.status === "confirmed" && totalOrderPrepaid >= (order.total_price || 0)) {
        tripPaidAmount = tripTotal;
      }

      // 3. Create the OrderDispatch log
      const newDispatch: OrderDispatch = {
        id: "disp-" + Math.random().toString(36).substring(2, 9),
        order_id: order.id,
        order_number: order.order_number,
        trip_number: tripNumber,
        date: dispatchData.date,
        machine_id: primaryLine.machine_id,
        hcb_type_id: primaryLine.hcb_type_id,
        quantity: qty,
        items: resolvedLines,
        truck_plate: dispatchData.truck_plate?.trim(),
        driver_name: dispatchData.driver_name?.trim(),
        dispatcher_name: dispatchData.dispatcher_name?.trim() || "Rozi",
        loading_status: dispatchData.loading_status,
        loaded_by: dispatchData.loaded_by?.trim(),
        site_delivery: Boolean(
          (dispatchData.delivery_location?.trim() || order.delivery_location) &&
            (dispatchData.delivery_location?.trim() || order.delivery_location) !== "Factory Gate Yard"
        ),
        delivery_location: dispatchData.delivery_location?.trim() || order.delivery_location,
        created_sale_id: tripSaleId,
        sale_invoice_no: tripInvoiceNo,
        fs_no: trimmedFsNo,
        paid_amount: tripPaidAmount,
        payment_method: dispatchData.payment_method || order.payment_method || "Cash",
        unit_price: avgUnitPrice,
        with_vat: dispWithVat,
        has_tax_attachment: newSale.has_tax_attachment,
        with_wht: dispWithWht,
        wht_amount: tripTaxBreakdown.whtAmount,
        notes: dispatchData.notes?.trim(),
        created_at: nowIso,
      };
      if (newDispatch.loading_status === "Loaded by Labour" && newDispatch.loaded_by?.trim()) {
        recordLoadedByInput(newDispatch.loaded_by);
      }

      // 4. Record payment if collected on dispatch OR allocated from order payment
      if (tripPaidAmount > 0) {
        const tripPayment: CustomerPayment = {
          id: "pay-dsp-" + Math.random().toString(36).substring(2, 9),
          sale_id: tripSaleId,
          amount: tripPaidAmount,
          method: dispatchData.payment_method || order.payment_method || "Cash",
          reference_number: getNextReceiptCode(payments),
          date: dispatchData.date,
          note: `Payment for Order ${order.order_number} Trip #${tripNumber}`,
          created_at: nowIso,
        };
        setPayments((prev) => [tripPayment, ...prev]);
      }

      const nextDispatches = sortDispatchesAsc([...currentDispatches, newDispatch]);
      const updatedItems = order.items?.map((it) => {
        const dispForType = resolvedLines
          .filter((rl) => rl.hcb_type_id === it.hcb_type_id)
          .reduce((sum, rl) => sum + rl.quantity, 0);
        return { ...it, dispatched_quantity: (it.dispatched_quantity || 0) + dispForType };
      });
      const newDispatchedTotal = updatedItems
        ? updatedItems.reduce((sum, it) => sum + (it.dispatched_quantity || 0), 0)
        : totalDispatchedSoFar + qty;
      const isFullyDelivered = updatedItems
        ? updatedItems.every((it) => (it.dispatched_quantity || 0) >= it.quantity)
        : newDispatchedTotal >= order.quantity;
      const newStatus: OrderStatus = isFullyDelivered ? "delivered" : "partially_dispatched";

      const updatedOrder: CustomerOrder = {
        ...order,
        items: updatedItems,
        dispatched_quantity: newDispatchedTotal,
        dispatches: nextDispatches,
        status: newStatus,
        sale_invoice_no: tripInvoiceNo,
      };

      setSales((prev) => [newSale, ...prev]);
      setHcbTransactions((prev) => [...prev, ...newHcbTxs]);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));

      addAuditLog(
        "Dispatch Order Load",
        "Orders",
        `Dispatched Trip #${tripNumber} for ${order.order_number}: ${qty.toLocaleString()} blocks (${resolvedLines.length} type${resolvedLines.length > 1 ? "s" : ""}) to ${order.customer_name}. ${Math.max(0, order.quantity - newDispatchedTotal).toLocaleString()} blocks remaining.`
      );

      notifySuccess(
        `Dispatched Trip #${tripNumber} (${qty.toLocaleString()} blocks)! Remaining: ${Math.max(0, order.quantity - newDispatchedTotal).toLocaleString()} blocks.`
      );
      return true;
    },
    [orders, sales, payments, customers, machines, hcbTypes, getHcbStock, addAuditLog]
  );

  const updateOrderDispatch = useCallback(
    (
      orderId: string,
      dispatchId: string,
      dispatchData: {
        date: string;
        machine_id: string;
        hcb_type_id?: string;
        quantity: number;
        items?: Array<{ hcb_type_id: string; quantity: number; machine_id?: string; unit_price?: number }>;
        unit_price?: number;
        with_vat?: boolean;
        with_wht?: boolean;
        has_tax_attachment?: boolean;
        sale_invoice_no?: string;
        fs_no?: string;
        truck_plate?: string;
        driver_name?: string;
        dispatcher_name?: string;
        loading_status: "Loaded by Labour" | "Not Loaded by Labour";
        loaded_by?: string;
        delivery_location?: string;
        notes?: string;
        paymentConfig?: {
          payment_status?: "full" | "partial" | "unpaid";
          paid_amount?: number;
          payment_method?: PaymentMethod;
        };
      }
    ): boolean => {
      const order = orders.find((o) => o.id === orderId);
      if (!order) {
        notifyError("Order not found.");
        return false;
      }
      const currentDispatches = order.dispatches || [];
      const existingDisp = currentDispatches.find((d) => d.id === dispatchId);
      if (!existingDisp) {
        notifyError("Dispatch record not found.");
        return false;
      }

      const rawLines =
        dispatchData.items && dispatchData.items.length > 0
          ? dispatchData.items
          : [
              {
                hcb_type_id: dispatchData.hcb_type_id || existingDisp.hcb_type_id || order.hcb_type_id,
                quantity: Number(dispatchData.quantity) || 0,
                machine_id: dispatchData.machine_id || existingDisp.machine_id,
                unit_price: dispatchData.unit_price,
              },
            ];

      const validLines = rawLines
        .map((it) => ({
          hcb_type_id: it.hcb_type_id || existingDisp.hcb_type_id || order.hcb_type_id,
          quantity: Number(it.quantity) || 0,
          machine_id: it.machine_id || dispatchData.machine_id || existingDisp.machine_id,
          unit_price: it.unit_price,
        }))
        .filter((it) => it.hcb_type_id && it.quantity > 0);

      if (validLines.length === 0) {
        notifyError("Dispatch quantity must be greater than 0.");
        return false;
      }

      const hasMultiItems = Boolean(order.items && order.items.length > 0);

      // Compute dispatched quantities on OTHER trips per HCB type
      const otherTripsByType = new Map<string, number>();
      currentDispatches
        .filter((d) => d.id !== dispatchId)
        .forEach((d) => {
          const lines =
            d.items && d.items.length > 0
              ? d.items
              : [{ hcb_type_id: d.hcb_type_id || order.hcb_type_id, quantity: d.quantity }];
          lines.forEach((li) => {
            otherTripsByType.set(li.hcb_type_id, (otherTripsByType.get(li.hcb_type_id) || 0) + (Number(li.quantity) || 0));
          });
        });

      const requestedByType = new Map<string, number>();
      validLines.forEach((li) => {
        requestedByType.set(li.hcb_type_id, (requestedByType.get(li.hcb_type_id) || 0) + li.quantity);
      });

      for (const [hcbId, typeQty] of requestedByType.entries()) {
        const targetItem = hasMultiItems ? order.items!.find((it) => it.hcb_type_id === hcbId) : undefined;
        if (hasMultiItems && !targetItem) {
          const code = hcbTypes.find((t) => t.id === hcbId)?.code || hcbId;
          notifyError(`${code} is not part of order ${order.order_number}.`);
          return false;
        }
        const contractQtyForType = targetItem ? targetItem.quantity : order.quantity;
        const maxAllowed = Math.max(0, contractQtyForType - (otherTripsByType.get(hcbId) || 0));
        if (typeQty > maxAllowed) {
          const code = hcbTypes.find((t) => t.id === hcbId)?.code || hcbId;
          notifyError(
            `Cannot update ${code} dispatch to ${typeQty.toLocaleString()} blocks: Only ${maxAllowed.toLocaleString()} blocks available under this order commitment.`
          );
          return false;
        }
      }

      // Compute restored yard stock from existing dispatch per (machine_id, hcb_type_id) and total per hcb_type_id
      const existingLines =
        existingDisp.items && existingDisp.items.length > 0
          ? existingDisp.items
          : [
              {
                hcb_type_id: existingDisp.hcb_type_id || order.hcb_type_id,
                quantity: Number(existingDisp.quantity) || 0,
                machine_id: existingDisp.machine_id,
              },
            ];
      const restoredByMachineType = new Map<string, number>();
      const restoredByTypeTotal = new Map<string, number>();
      existingLines.forEach((li) => {
        const mId = li.machine_id || existingDisp.machine_id;
        const q = Number(li.quantity) || 0;
        restoredByMachineType.set(`${mId}|${li.hcb_type_id}`, (restoredByMachineType.get(`${mId}|${li.hcb_type_id}`) || 0) + q);
        restoredByTypeTotal.set(li.hcb_type_id, (restoredByTypeTotal.get(li.hcb_type_id) || 0) + q);
      });

      const resolvedLines: Array<{
        hcb_type_id: string;
        quantity: number;
        machine_id: string;
        unit_price: number;
      }> = [];
      const usedStockByMachineType = new Map<string, number>();

      for (const line of validLines) {
        const targetMachineId = line.machine_id || existingDisp.machine_id;
        const key = `${targetMachineId}|${line.hcb_type_id}`;
        const availOnMachine =
          getHcbStock(targetMachineId, line.hcb_type_id) +
          (restoredByMachineType.get(key) || 0) -
          (usedStockByMachineType.get(key) || 0);
        const usedTypeTotal = Array.from(usedStockByMachineType.entries())
          .filter(([k]) => k.endsWith(`|${line.hcb_type_id}`))
          .reduce((s, [, v]) => s + v, 0);
        const totalYardAvail =
          getHcbStock(undefined, line.hcb_type_id) + (restoredByTypeTotal.get(line.hcb_type_id) || 0) - usedTypeTotal;

        if (availOnMachine < line.quantity && totalYardAvail < line.quantity) {
          const code = hcbTypes.find((t) => t.id === line.hcb_type_id)?.code || line.hcb_type_id;
          notifyError(
            `Insufficient yard stock for ${code}! Only ${Math.max(0, totalYardAvail).toLocaleString()} blocks available.`
          );
          return false;
        }

        usedStockByMachineType.set(key, (usedStockByMachineType.get(key) || 0) + line.quantity);
        const targetItem = hasMultiItems ? order.items!.find((it) => it.hcb_type_id === line.hcb_type_id) : undefined;
        const existingItem = existingDisp.items?.find((it) => it.hcb_type_id === line.hcb_type_id);
        const lineUnitPrice =
          line.unit_price !== undefined && Number(line.unit_price) >= 0
            ? Number(line.unit_price)
            : dispatchData.unit_price !== undefined && Number(dispatchData.unit_price) >= 0 && validLines.length === 1
            ? Number(dispatchData.unit_price)
            : existingItem?.unit_price ??
              (existingDisp.hcb_type_id === line.hcb_type_id ? existingDisp.unit_price : undefined) ??
              targetItem?.unit_price ??
              order.unit_price ??
              34;

        resolvedLines.push({
          hcb_type_id: line.hcb_type_id,
          quantity: line.quantity,
          machine_id: targetMachineId,
          unit_price: lineUnitPrice,
        });
      }

      const qty = resolvedLines.reduce((sum, it) => sum + it.quantity, 0);
      const tripGrossTotal = resolvedLines.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
      const primaryLine = resolvedLines[0];
      const unitPrice =
        resolvedLines.length === 1
          ? primaryLine.unit_price
          : qty > 0
          ? Math.round((tripGrossTotal / qty) * 100) / 100
          : primaryLine.unit_price;

      const nextWithVat =
        dispatchData.with_vat !== undefined
          ? Boolean(dispatchData.with_vat)
          : Boolean(existingDisp.with_vat ?? order.with_vat);
      const requestedNextWht =
        nextWithVat &&
        (dispatchData.with_wht !== undefined
          ? Boolean(dispatchData.with_wht)
          : Boolean(existingDisp.with_wht ?? order.with_wht));
      const tripTaxBreakdown = calculateSaleTaxBreakdown(tripGrossTotal, nextWithVat, requestedNextWht);
      const nextWithWht = Boolean(nextWithVat && requestedNextWht && tripTaxBreakdown.whtAmount > 0);
      const tripTotal = tripTaxBreakdown.netTotal;
      const nextLoc = dispatchData.delivery_location?.trim() || order.delivery_location || "";
      const nextInvoiceNo =
        toGdnDocumentNumber(dispatchData.sale_invoice_no?.trim() || existingDisp.sale_invoice_no) ||
        existingDisp.sale_invoice_no;
      const nextFsNo =
        dispatchData.fs_no !== undefined ? dispatchData.fs_no.trim() || undefined : existingDisp.fs_no;

      let nextPaidAmount = existingDisp.paid_amount;
      let nextPayMethod = existingDisp.payment_method;
      if (dispatchData.paymentConfig) {
        const pc = dispatchData.paymentConfig;
        nextPaidAmount =
          pc.payment_status === "full"
            ? tripTotal
            : pc.payment_status === "unpaid"
            ? 0
            : Math.min(tripTotal, Math.max(0, Number(pc.paid_amount) || 0));
        nextPayMethod = pc.payment_method || existingDisp.payment_method || "Cash";
      }

      const nextHasTaxAttachment = nextWithVat
        ? dispatchData.has_tax_attachment !== undefined
          ? Boolean(dispatchData.has_tax_attachment)
          : (existingDisp.has_tax_attachment ?? order.has_tax_attachment) !== false
        : undefined;

      const updatedDispatch: OrderDispatch = {
        ...existingDisp,
        date: dispatchData.date,
        machine_id: primaryLine.machine_id,
        hcb_type_id: primaryLine.hcb_type_id,
        quantity: qty,
        items: resolvedLines,
        unit_price: unitPrice,
        with_vat: nextWithVat,
        has_tax_attachment: nextHasTaxAttachment,
        with_wht: nextWithWht,
        wht_amount: tripTaxBreakdown.whtAmount,
        sale_invoice_no: nextInvoiceNo,
        fs_no: nextFsNo,
        paid_amount: nextPaidAmount,
        payment_method: nextPayMethod,
        truck_plate: dispatchData.truck_plate?.trim(),
        driver_name: dispatchData.driver_name?.trim(),
        dispatcher_name: dispatchData.dispatcher_name?.trim() || "Rozi",
        loading_status: dispatchData.loading_status,
        loaded_by:
          dispatchData.loading_status === "Loaded by Labour"
            ? dispatchData.loaded_by?.trim()
            : undefined,
        site_delivery: Boolean(nextLoc && nextLoc !== "Factory Gate Yard"),
        delivery_location: nextLoc,
        notes: dispatchData.notes?.trim(),
      };

      const updatedDispatches = sortDispatchesAsc(
        currentDispatches.map((d) => (d.id === dispatchId ? updatedDispatch : d))
      );
      const updatedItems = order.items?.map((it) => {
        const dispSum = updatedDispatches.reduce((acc, d) => {
          const lines =
            d.items && d.items.length > 0
              ? d.items
              : [{ hcb_type_id: d.hcb_type_id || order.hcb_type_id, quantity: d.quantity }];
          return (
            acc +
            lines
              .filter((li) => li.hcb_type_id === it.hcb_type_id)
              .reduce((s2, li) => s2 + (Number(li.quantity) || 0), 0)
          );
        }, 0);
        return { ...it, dispatched_quantity: dispSum };
      });
      const newDispatchedTotal = updatedItems
        ? updatedItems.reduce((sum, it) => sum + (it.dispatched_quantity || 0), 0)
        : updatedDispatches.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);
      const isFullyDelivered = updatedItems
        ? updatedItems.every((it) => (it.dispatched_quantity || 0) >= it.quantity)
        : newDispatchedTotal >= order.quantity;
      const newStatus: OrderStatus = isFullyDelivered
        ? "delivered"
        : newDispatchedTotal > 0
        ? "partially_dispatched"
        : "confirmed";

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                items: updatedItems,
                dispatched_quantity: newDispatchedTotal,
                dispatches: updatedDispatches,
                status: newStatus,
              }
            : o
        )
      );
      if (updatedDispatch.loading_status === "Loaded by Labour" && updatedDispatch.loaded_by?.trim()) {
        recordLoadedByInput(updatedDispatch.loaded_by);
      }

      // Keep linked SaleRecord, HcbStockTransactions, and CustomerPayment synced
      const linkedSaleId = existingDisp.created_sale_id;
      if (linkedSaleId) {
        const nextSaleItems: SaleItem[] = resolvedLines.map((it) => ({
          hcb_type_id: it.hcb_type_id,
          quantity: it.quantity,
          unit_price: it.unit_price,
          machine_id: it.machine_id,
        }));

        setSales((prev) =>
          prev.map((s) =>
            s.id === linkedSaleId
              ? {
                  ...s,
                  invoice_no: nextInvoiceNo || s.invoice_no,
                  fs_no: nextFsNo,
                  date: updatedDispatch.date,
                  machine_id: primaryLine.machine_id,
                  hcb_type_id: primaryLine.hcb_type_id,
                  quantity: qty,
                  unit_price: unitPrice,
                  items: nextSaleItems,
                  with_vat: nextWithVat,
                  has_tax_attachment: nextHasTaxAttachment,
                  with_wht: nextWithWht,
                  wht_amount: tripTaxBreakdown.whtAmount,
                  total_price: tripTotal,
                  loading_status: updatedDispatch.loading_status,
                  loaded_by: updatedDispatch.loaded_by,
                  driver_name: updatedDispatch.driver_name,
                  truck_plate: updatedDispatch.truck_plate,
                  dispatcher_name: updatedDispatch.dispatcher_name,
                  site_delivery: updatedDispatch.site_delivery,
                  delivery_location: updatedDispatch.delivery_location,
                  notes:
                    updatedDispatch.notes ||
                    `Trip #${updatedDispatch.trip_number} for Order ${order.order_number}`,
                }
              : s
          )
        );

        const nowIso = new Date().toISOString();
        setHcbTransactions((prev) => {
          const filtered = prev.filter((tx) => tx.ref_id !== linkedSaleId);
          const newTxs: HcbStockTransaction[] = resolvedLines.map((it, idx) => {
            const hcbCode = hcbTypes.find((t) => t.id === it.hcb_type_id)?.code || it.hcb_type_id;
            return {
              id: `htx-dsp-${Math.random().toString(36).substring(2, 9)}-${idx}`,
              date: updatedDispatch.date,
              machine_id: it.machine_id,
              hcb_type_id: it.hcb_type_id,
              type: "Sale",
              quantity: -it.quantity,
              ref_id: linkedSaleId,
              notes: `Order ${order.order_number} Trip #${updatedDispatch.trip_number} (${it.quantity.toLocaleString()} ${hcbCode})`,
              created_at: nowIso,
            };
          });
          return [...filtered, ...newTxs];
        });

        if (dispatchData.paymentConfig) {
          const targetPaid = Number(nextPaidAmount) || 0;
          setPayments((prev) => {
            const withoutSale = prev.filter((p) => p.sale_id !== linkedSaleId);
            if (targetPaid <= 0) return withoutSale;
            const payRecord: CustomerPayment = {
              id: "pay-dsp-" + Math.random().toString(36).substring(2, 9),
              sale_id: linkedSaleId,
              amount: targetPaid,
              method: nextPayMethod || "Cash",
              reference_number: (nextInvoiceNo || order.order_number) + "-PAY1",
              date: updatedDispatch.date,
              note: `Payment for Order ${order.order_number} Trip #${updatedDispatch.trip_number}`,
              created_at: nowIso,
            };
            return [payRecord, ...withoutSale];
          });
        }
      }

      addAuditLog(
        "Edit Dispatch",
        "Orders",
        `Updated Trip #${updatedDispatch.trip_number} for ${order.order_number}: ${qty.toLocaleString()} blocks`
      );
      notifySuccess(`Dispatch Trip #${updatedDispatch.trip_number} updated.`);
      return true;
    },
    [orders, hcbTypes, getHcbStock, addAuditLog]
  );

  const deleteOrderDispatch = useCallback(
    (orderId: string, dispatchId: string): boolean => {
      const order = orders.find((o) => o.id === orderId);
      if (!order) return false;
      const targetDisp = (order.dispatches || []).find((d) => d.id === dispatchId);
      if (!targetDisp) return false;

      // Remove any matching SaleRecord, payments, and HCB stock deductions
      const matchedSales = sales.filter(
        (s) =>
          (targetDisp.created_sale_id && s.id === targetDisp.created_sale_id) ||
          Boolean(targetDisp.sale_invoice_no && s.invoice_no === targetDisp.sale_invoice_no)
      );
      const matchedSaleIds = new Set<string>(matchedSales.map((s) => s.id));
      if (targetDisp.created_sale_id) matchedSaleIds.add(targetDisp.created_sale_id);

      if (matchedSaleIds.size > 0) {
        setSales((prev) => prev.filter((s) => !matchedSaleIds.has(s.id)));
        setPayments((prev) => prev.filter((p) => !matchedSaleIds.has(p.sale_id)));
        setHcbTransactions((prev) => prev.filter((tx) => !tx.ref_id || !matchedSaleIds.has(tx.ref_id)));
      }

      const newDispatches = sortDispatchesAsc((order.dispatches || []).filter((d) => d.id !== dispatchId));
      const updatedItems = order.items?.map((it) => {
        const dispSum = newDispatches.reduce((acc, d) => {
          const lines =
            d.items && d.items.length > 0
              ? d.items
              : [{ hcb_type_id: d.hcb_type_id || order.hcb_type_id, quantity: d.quantity }];
          return (
            acc +
            lines
              .filter((li) => li.hcb_type_id === it.hcb_type_id)
              .reduce((s2, li) => s2 + (Number(li.quantity) || 0), 0)
          );
        }, 0);
        return { ...it, dispatched_quantity: dispSum };
      });
      const newDispatchedTotal = updatedItems
        ? updatedItems.reduce((sum, it) => sum + (it.dispatched_quantity || 0), 0)
        : newDispatches.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);
      const isFullyDelivered = updatedItems
        ? updatedItems.every((it) => (it.dispatched_quantity || 0) >= it.quantity)
        : newDispatchedTotal >= order.quantity;
      const nextStatus: OrderStatus =
        order.status === "cancelled"
          ? "cancelled"
          : isFullyDelivered
          ? "delivered"
          : newDispatchedTotal > 0
          ? "partially_dispatched"
          : "confirmed";

      const lastRemainingInvoice =
        newDispatches.length > 0 ? newDispatches[newDispatches.length - 1].sale_invoice_no : undefined;

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                items: updatedItems,
                dispatched_quantity: newDispatchedTotal,
                dispatches: newDispatches,
                status: nextStatus,
                sale_invoice_no:
                  o.sale_invoice_no === targetDisp.sale_invoice_no ? lastRemainingInvoice : o.sale_invoice_no,
                created_sale_id:
                  o.created_sale_id && matchedSaleIds.has(o.created_sale_id)
                    ? undefined
                    : o.created_sale_id,
              }
            : o
        )
      );

      addAuditLog(
        "Delete Dispatch",
        "Sales",
        `Deleted dispatch Trip #${targetDisp.trip_number || 1} (${targetDisp.sale_invoice_no || targetDisp.id}) for Order ${order.order_number} and restored ${targetDisp.quantity} blocks`
      );
      notifySuccess(`Dispatched trip deleted and stock restored.`);
      return true;
    },
    [orders, sales, addAuditLog]
  );

  const updateCustomerOrder = useCallback(
    (orderId: string, updates: Partial<CustomerOrder>): boolean => {
      const existingOrder = orders.find((o) => o.id === orderId);
      if (!existingOrder) {
        notifyError("Order not found.");
        return false;
      }

      const nextUpdates: Partial<CustomerOrder> = { ...updates };
      if (updates.customer_name !== undefined) {
        const canonName = canonicalizeEntityName(
          updates.customer_name,
          customers.map((c) => c.name)
        );
        const matchedCust = customers.find((c) => normalizeEntityKey(c.name) === normalizeEntityKey(canonName));
        nextUpdates.customer_name = matchedCust ? matchedCust.name : canonName;
        if (matchedCust && !nextUpdates.customer_id) {
          nextUpdates.customer_id = matchedCust.id;
        }
      }

      const computed = computeUpdatedOrderTotals(existingOrder, nextUpdates);
      if (!computed.ok) {
        notifyError(computed.error || "Cannot update order items.");
        return false;
      }

      const mergedOrder: CustomerOrder = {
        ...existingOrder,
        ...nextUpdates,
        items: computed.items,
        quantity: computed.quantity ?? existingOrder.quantity,
        dispatched_quantity: computed.dispatched_quantity ?? existingOrder.dispatched_quantity,
        hcb_type_id: computed.hcb_type_id ?? existingOrder.hcb_type_id,
        unit_price: computed.unit_price ?? existingOrder.unit_price,
        with_vat: computed.with_vat ?? existingOrder.with_vat,
        with_wht: computed.with_wht ?? existingOrder.with_wht,
        wht_amount: computed.wht_amount ?? existingOrder.wht_amount,
        total_price: computed.total_price ?? existingOrder.total_price,
        status: computed.status ?? existingOrder.status,
      };

      setOrders((prev) => prev.map((o) => (o.id === orderId ? mergedOrder : o)));
      addAuditLog(
        "Edit Order",
        "Orders",
        `Updated order ${mergedOrder.order_number} (${mergedOrder.customer_name}): ${(Number(mergedOrder.quantity) || 0).toLocaleString()} blocks (Total: ${(Number(mergedOrder.total_price) || 0).toLocaleString()} Br)`
      );
      notifySuccess(`Order ${mergedOrder.order_number} updated.`);
      return true;
    },
    [orders, customers, addAuditLog]
  );

  const deleteCustomerOrder = useCallback(
    (orderId: string): boolean => {
      const targetOrder = orders.find((o) => o.id === orderId);
      if (!targetOrder) return false;

      // Collect all sale IDs and invoice numbers linked to this order and its dispatches
      const linkedSaleIds = new Set<string>();
      const linkedInvoiceNos = new Set<string>();

      if (targetOrder.created_sale_id) linkedSaleIds.add(targetOrder.created_sale_id);
      if (targetOrder.sale_invoice_no) linkedInvoiceNos.add(targetOrder.sale_invoice_no);

      (targetOrder.dispatches || []).forEach((d) => {
        if (d.created_sale_id) linkedSaleIds.add(d.created_sale_id);
        if (d.sale_invoice_no) linkedInvoiceNos.add(d.sale_invoice_no);
      });

      const matchingSales = sales.filter(
        (s) =>
          linkedSaleIds.has(s.id) ||
          Boolean(s.invoice_no && linkedInvoiceNos.has(s.invoice_no)) ||
          Boolean(targetOrder.order_number && s.notes && s.notes.includes(targetOrder.order_number))
      );
      matchingSales.forEach((s) => linkedSaleIds.add(s.id));

      if (linkedSaleIds.size > 0) {
        setSales((prev) => prev.filter((s) => !linkedSaleIds.has(s.id)));
        setPayments((prev) => prev.filter((p) => !linkedSaleIds.has(p.sale_id)));
        setHcbTransactions((prev) => prev.filter((tx) => !tx.ref_id || !linkedSaleIds.has(tx.ref_id)));
      }

      setOrders((prev) => prev.filter((o) => o.id !== orderId));

      addAuditLog(
        "Delete Order",
        "Orders",
        `Deleted order ${targetOrder.order_number}${
          matchingSales.length > 0
            ? ` along with ${matchingSales.length} dispatched sale record(s) and restored stock`
            : ""
        }`
      );
      notifySuccess(
        matchingSales.length > 0
          ? `Order ${targetOrder.order_number} and its ${matchingSales.length} dispatched sale(s) deleted; stock restored.`
          : "Order removed from queue."
      );
      return true;
    },
    [orders, sales, addAuditLog]
  );

  // CUSTOMER AUTHENTICATION & SESSION
  const loginCustomer = useCallback(
    (identifier: string, pin: string) => {
      const clean = normalizeEntityKey(identifier);
      const customer = customers.find(
        (c) =>
          ((c.phone || "").replace(/[^0-9]/g, "") !== "" &&
            (c.phone || "").replace(/[^0-9]/g, "") === clean.replace(/[^0-9]/g, "")) ||
          normalizeEntityKey(c.name) === clean ||
          c.id.toLowerCase() === clean
      );
      if (!customer) {
        return { success: false, error: "Account not found with this Phone Number or Name." };
      }
      if (pin && customer.password_pin && customer.password_pin !== pin) {
        return { success: false, error: "Incorrect PIN / Password." };
      }
      setCurrentCustomerUser(customer);
      try {
        localStorage.setItem("app_active_customer_session", JSON.stringify(customer));
      } catch (e) {
        console.error(e);
      }
      notifySuccess(`Welcome back, ${customer.name}!`);
      return { success: true, customer };
    },
    [customers]
  );

  const signupCustomer = useCallback(
    (data: Omit<Customer, "id" | "created_at">) => {
      if (!data.name.trim() || !data.phone.trim()) {
        return { success: false, error: "Name and Phone Number are required." };
      }
      const existing = customers.find(
        (c) =>
          (c.phone || "").replace(/[^0-9]/g, "") !== "" &&
          (c.phone || "").replace(/[^0-9]/g, "") === data.phone.replace(/[^0-9]/g, "")
      );
      if (existing) {
        setCurrentCustomerUser(existing);
        try {
          localStorage.setItem("app_active_customer_session", JSON.stringify(existing));
        } catch (e) {
          console.error(e);
        }
        notifySuccess(`Existing customer profile linked. Logged in as ${existing.name}.`);
        return { success: true, customer: existing };
      }

      const id = "cust-" + Math.random().toString(36).substring(2, 9);
      const newCust: Customer = {
        ...data,
        id,
        account_type: data.account_type || "Corporate",
        password_pin: data.password_pin || "1234",
        created_at: new Date().toISOString(),
      };
      setCustomers((prev) => [newCust, ...prev]);
      setCurrentCustomerUser(newCust);
      try {
        localStorage.setItem("app_active_customer_session", JSON.stringify(newCust));
      } catch (e) {
        console.error(e);
      }
      notifySuccess(`Account created! Welcome, ${newCust.name}.`);
      return { success: true, customer: newCust };
    },
    [customers]
  );

  const logoutCustomer = useCallback(() => {
    setCurrentCustomerUser(null);
    try {
      localStorage.removeItem("app_active_customer_session");
    } catch (e) {
      console.error(e);
    }
    notifySuccess("Logged out of customer session.");
  }, []);

  // OWNER & FACTORY ADMIN AUTHENTICATION
  const loginOwner = useCallback(
    (identifier: string, pin: string) => {
      const rawId = identifier.trim();
      const cleanId = rawId.toLowerCase();
      const cleanPin = pin.trim();

      if (!cleanId) {
        return { success: false, error: "Please enter your Username." };
      }

      if (!cleanPin) {
        return { success: false, error: "Please enter your Password." };
      }

      if (cleanPin.length < 4) {
        return { success: false, error: "Password must be at least 4 characters." };
      }

      const displayName =
        cleanId === "admin" || cleanId === "owner" || cleanId === "manager@local"
          ? "Manager"
          : rawId.includes("@")
          ? rawId.split("@")[0]
          : rawId;

      const owner: OwnerUser = {
        id: "owner-1",
        name: displayName,
        role: "Factory Owner & General Manager",
        email: cleanId.includes("@") ? cleanId : "manager@local",
        phone: "+251 911 234567",
      };

      setCurrentOwnerUser(owner);
      try {
        localStorage.setItem("app_active_owner_session_v2", JSON.stringify(owner));
        localStorage.removeItem("app_owner_logged_out");
      } catch (e) {
        console.error(e);
      }
      notifySuccess(`Welcome, ${owner.name}! Factory management console active.`);
      addAuditLog("Owner Login", "Security", `Owner session authenticated for ${owner.name}`);
      return { success: true };
    },
    [addAuditLog]
  );

  const loginOwnerWithGoogle = useCallback(
    (user: { uid: string; displayName: string | null; email: string | null; photoURL?: string | null }) => {
      const owner: OwnerUser = {
        id: user.uid || "owner-google",
        name: user.displayName || (user.email ? user.email.split("@")[0] : "Manager"),
        role: "Factory Owner & General Manager",
        email: user.email || "manager@local",
        phone: "+251 911 234567",
      };

      setCurrentOwnerUser(owner);
      try {
        localStorage.setItem("app_active_owner_session_v2", JSON.stringify(owner));
        localStorage.removeItem("app_owner_logged_out");
      } catch (e) {
        console.error(e);
      }
      notifySuccess(`Signed in with Google as ${owner.name}!`);
      addAuditLog("Google Sign-In", "Security", `Authenticated via Google (${owner.email})`);
    },
    [addAuditLog]
  );

  const logoutOwner = useCallback(() => {
    setCurrentOwnerUser(null);
    try {
      localStorage.removeItem("app_active_owner_session_v2");
      localStorage.removeItem("app_active_owner_session");
      localStorage.setItem("app_owner_logged_out", "true");
    } catch (e) {
      console.error(e);
    }
    notifySuccess("Signed out safely.");
    addAuditLog("Owner Logout", "Security", "Owner session signed out");
  }, [addAuditLog]);

  // MATERIAL PURCHASES:
  const addMaterialPurchase = useCallback(
    (input: Omit<MaterialPurchase, "id" | "created_at">): boolean => {
      const qty = Number(input.quantity) || 0;
      const unitPrice = Number(input.unit_price) || 0;
      if (qty <= 0 || unitPrice <= 0) {
        notifyError("Quantity and unit price must be positive numbers.");
        return false;
      }
      const totalPrice = Number(input.total_price) || qty * unitPrice;
      const paymentStatus: "Paid" | "Partial" | "Credit" = input.payment_status || "Paid";
      let paidAmount = totalPrice;
      if (paymentStatus === "Credit") {
        paidAmount = 0;
      } else if (paymentStatus === "Partial") {
        paidAmount = Math.min(totalPrice, Math.max(0, Number(input.paid_amount) || 0));
      }

      const canonicalSupplier =
        canonicalizeEntityName(
          input.supplier_name,
          materialPurchases.map((mp) => mp.supplier_name)
        ) || normalizeEntityName(input.supplier_name);

      const targetLocation = input.machine_id && input.machine_id !== "other" ? input.machine_id : (machines[0]?.id || "m-1");
      const id = "mp-" + Math.random().toString(36).substring(2, 9);
      const payMethod: PaymentMethod = (input.payment_method || "").trim() || getDefaultBankPaymentMethod(company);
      const purchase: MaterialPurchase = {
        ...input,
        id,
        supplier_name: canonicalSupplier,
        machine_id: targetLocation,
        payment_method: payMethod,
        total_price: totalPrice,
        payment_status: paymentStatus,
        paid_amount: paidAmount,
        created_at: new Date().toISOString(),
      };

      // If material is Cement, automatically update cement transactions with target machine (M1, M2, M3, etc.)
      if (input.material_name === "Cement") {
        const bags = input.unit === "Quintals" ? quintalToBags(qty) : qty;
        const machineObj = machines.find((m) => m.id === targetLocation);
        const locLabel = machineObj ? machineObj.code : targetLocation.toUpperCase();
        const ctx: CementTransaction = {
          id: "ctx-" + Math.random().toString(36).substring(2, 9),
          date: input.date,
          machine_id: targetLocation,
          type: "Purchase",
          quantity_bags: bags,
          ref_id: id,
          notes: `Purchase from ${canonicalSupplier}${input.cement_type ? ` (${input.cement_type})` : ""} (${qty} ${input.unit} -> ${locLabel} Stock)`,
          created_at: new Date().toISOString(),
        };
        setCementTransactions((prev) => [ctx, ...prev]);
      }

      setMaterialPurchases((prev) => [purchase, ...prev]);

      if (paidAmount > 0) {
        const sp: SupplierPayment = {
          id: "sp-" + Math.random().toString(36).substring(2, 9),
          date: input.date,
          supplier_name: canonicalSupplier,
          purchase_id: id,
          material_name: input.material_name,
          amount: paidAmount,
          method: payMethod,
          reference_no: input.reference_no,
          notes: paymentStatus === "Paid" ? `Paid in full on purchase (${qty} ${input.unit})` : `Initial partial payment on purchase (${qty} ${input.unit})`,
          created_at: new Date().toISOString(),
        };
        setSupplierPayments((prev) => [sp, ...prev]);
      }

      addAuditLog(
        "Material Purchase",
        "Materials",
        `Purchased ${qty} ${input.unit} of ${input.material_name} from ${canonicalSupplier} (${paymentStatus}) for ${totalPrice} Br`
      );
      notifySuccess(`Purchase recorded for ${input.material_name} (${paymentStatus === "Paid" ? "Paid in Full" : paymentStatus}).`);
      return true;
    },
    [machines, materialPurchases, company, addAuditLog]
  );

  const updateMaterialPurchase = useCallback(
    (id: string, input: Omit<MaterialPurchase, "id" | "created_at">): boolean => {
      const existing = materialPurchases.find((p) => p.id === id);
      if (!existing) {
        notifyError("Material purchase record not found.");
        return false;
      }

      const qty = Number(input.quantity) || 0;
      const unitPrice = Number(input.unit_price) || 0;
      if (qty <= 0 || unitPrice <= 0) {
        notifyError("Quantity and unit price must be positive numbers.");
        return false;
      }

      const totalPrice = Number(input.total_price) || qty * unitPrice;
      const paymentStatus: "Paid" | "Partial" | "Credit" = input.payment_status || "Paid";
      let paidAmount = totalPrice;
      if (paymentStatus === "Credit") {
        paidAmount = 0;
      } else if (paymentStatus === "Partial") {
        paidAmount = Math.min(totalPrice, Math.max(0, Number(input.paid_amount) || 0));
      }

      const canonicalSupplier =
        canonicalizeEntityName(
          input.supplier_name,
          materialPurchases.filter((p) => p.id !== id).map((p) => p.supplier_name)
        ) || normalizeEntityName(input.supplier_name);

      const targetLocation =
        input.machine_id && input.machine_id !== "other" ? input.machine_id : machines[0]?.id || "m-1";
      const payMethod: PaymentMethod = (input.payment_method || existing.payment_method || "").trim() || getDefaultBankPaymentMethod(company);

      const updatedPurchase: MaterialPurchase = {
        ...existing,
        ...input,
        id,
        supplier_name: canonicalSupplier,
        machine_id: targetLocation,
        payment_method: payMethod,
        total_price: totalPrice,
        payment_status: paymentStatus,
        paid_amount: paidAmount,
      };

      // Sync cement warehouse stock transactions
      setCementTransactions((prev) => {
        const remaining = prev.filter((tx) => tx.ref_id !== id);
        if (input.material_name !== "Cement") return remaining;
        const bags = input.unit === "Quintals" ? quintalToBags(qty) : qty;
        const machineObj = machines.find((m) => m.id === targetLocation);
        const locLabel = machineObj ? machineObj.code : targetLocation.toUpperCase();
        const ctx: CementTransaction = {
          id: "ctx-" + Math.random().toString(36).substring(2, 9),
          date: input.date,
          machine_id: targetLocation,
          type: "Purchase",
          quantity_bags: bags,
          ref_id: id,
          notes: `Purchase from ${canonicalSupplier}${input.cement_type ? ` (${input.cement_type})` : ""} (${qty} ${input.unit} -> ${locLabel} Stock)`,
          created_at: new Date().toISOString(),
        };
        return [ctx, ...remaining];
      });

      // Reconcile supplier payment ledger for this purchase
      setSupplierPayments((prev) => {
        const remaining = prev.filter((sp) => sp.purchase_id !== id);
        if (paidAmount <= 0) return remaining;
        const sp: SupplierPayment = {
          id: "sp-" + Math.random().toString(36).substring(2, 9),
          date: input.date,
          supplier_name: canonicalSupplier,
          purchase_id: id,
          material_name: input.material_name,
          amount: paidAmount,
          method: payMethod,
          reference_no: input.reference_no,
          notes:
            paymentStatus === "Paid"
              ? `Paid in full on purchase (${qty} ${input.unit})`
              : `Updated partial payment on purchase (${qty} ${input.unit})`,
          created_at: new Date().toISOString(),
        };
        return [sp, ...remaining];
      });

      setMaterialPurchases((prev) => prev.map((p) => (p.id === id ? updatedPurchase : p)));

      addAuditLog(
        "Edit Material Purchase",
        "Materials",
        `Updated purchase ${input.material_name} from ${canonicalSupplier} (${qty} ${input.unit}, ${totalPrice} Br)`
      );
      notifySuccess(`Material purchase (${input.material_name}) updated.`);
      return true;
    },
    [materialPurchases, machines, company, addAuditLog]
  );

  const addPumicePurchase = useCallback(
    (input: Omit<PumicePurchase, "id" | "created_at">): boolean => {
      const qty = Number(input.quantity_trucks) || 0;
      const unitPrice = Number(input.unit_price) || 0;
      if (qty <= 0 || unitPrice <= 0) {
        notifyError("Trips quantity and price per trip must be positive numbers.");
        return false;
      }
      const totalPrice = Number(input.total_price) || qty * unitPrice;
      const paymentStatus: "Paid" | "Partial" | "Credit" = input.payment_status || "Paid";
      let paidAmount = totalPrice;
      if (paymentStatus === "Credit") {
        paidAmount = 0;
      } else if (paymentStatus === "Partial") {
        paidAmount = Math.min(totalPrice, Math.max(0, Number(input.paid_amount) || 0));
      }

      const canonOwner = canonicalizeEntityName(
        input.owner_name,
        pumicePurchases.map((p) => p.owner_name)
      );
      const canonDriver = canonicalizeEntityName(
        input.supplier_driver_name,
        pumicePurchases.map((p) => p.supplier_driver_name)
      );
      const canonPlace = canonicalizeEntityName(
        input.material_place,
        pumicePurchases.map((p) => p.material_place)
      );

      const id = "pp-" + Math.random().toString(36).substring(2, 9);
      const unit: "Truck" | "Trip" = input.unit || "Trip";
      const unitWord = qty === 1 ? unit : `${unit}s`;
      const machineId = input.machine_id || machines[0]?.id || "m-1";
      const payMethod: PaymentMethod = (input.payment_method || "").trim() || getDefaultBankPaymentMethod(company);
      const purchase: PumicePurchase = {
        ...input,
        id,
        machine_id: machineId,
        unit,
        payment_method: payMethod,
        owner_name: canonOwner,
        supplier_driver_name: canonDriver,
        truck_plate_number: (input.truck_plate_number || "").trim().toUpperCase(),
        material_place: canonPlace,
        quantity_trucks: qty,
        total_price: totalPrice,
        payment_status: paymentStatus,
        paid_amount: paidAmount,
        created_at: new Date().toISOString(),
      };

      setPumicePurchases((prev) => [purchase, ...prev]);

      const ptx: PumiceStockTransaction = {
        id: "ptx-" + Math.random().toString(36).substring(2, 9),
        date: input.date,
        type: "Purchase",
        quantity_trucks: qty,
        ref_id: id,
        notes: [canonOwner || canonDriver || "Vendor", canonPlace, purchase.truck_plate_number].filter(Boolean).join(" • "),
        created_at: new Date().toISOString(),
      };
      setPumiceTransactions((prev) => [ptx, ...prev]);

      const vendorName = purchase.owner_name || purchase.supplier_driver_name || "Pumice Vendor";
      if (paidAmount > 0) {
        const sp: SupplierPayment = {
          id: "sp-" + Math.random().toString(36).substring(2, 9),
          date: input.date,
          supplier_name: vendorName,
          purchase_id: id,
          material_name: "Pumice",
          amount: paidAmount,
          method: payMethod,
          reference_no: input.reference_no || purchase.truck_plate_number,
          notes: `Pumice delivery payment (${qty} ${unitWord}${purchase.material_place ? ` from ${purchase.material_place}` : ""}${purchase.supplier_driver_name ? `, Driver: ${purchase.supplier_driver_name}` : ""})`,
          created_at: new Date().toISOString(),
        };
        setSupplierPayments((prev) => [sp, ...prev]);
      }

      notifySuccess(`Pumice purchase recorded successfully (${qty} ${unitWord}).`);
      addAuditLog("Record Pumice Purchase", "Materials", `Recorded pumice purchase from ${vendorName} (${qty} ${unitWord})`);
      return true;
    },
    [machines, pumicePurchases, company, addAuditLog]
  );

  const addPumicePurchasesBatch = useCallback(
    (inputs: Omit<PumicePurchase, "id" | "created_at">[]): boolean => {
      if (!inputs || inputs.length === 0) return false;

      for (let i = 0; i < inputs.length; i++) {
        const qty = Number(inputs[i].quantity_trucks) || 0;
        const unitPrice = Number(inputs[i].unit_price) || 0;
        if (qty <= 0 || unitPrice <= 0) {
          notifyError(`Entry #${i + 1}: Trips quantity and price per trip must be positive numbers.`);
          return false;
        }
      }

      const knownOwners = pumicePurchases.map((p) => p.owner_name);
      const knownDrivers = pumicePurchases.map((p) => p.supplier_driver_name);
      const knownPlaces = pumicePurchases.map((p) => p.material_place);
      const nowIso = new Date().toISOString();

      const newPurchases: PumicePurchase[] = [];
      const newPayments: SupplierPayment[] = [];
      let totalTrips = 0;

      const batchPayId =
        inputs.length > 1
          ? `spbatch-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
          : undefined;
      inputs.forEach((input, idx) => {
        const qty = Number(input.quantity_trucks) || 0;
        const unitPrice = Number(input.unit_price) || 0;
        const totalPrice = Number(input.total_price) || qty * unitPrice;
        const paymentStatus: "Paid" | "Partial" | "Credit" = input.payment_status || "Paid";
        let paidAmount = totalPrice;
        if (paymentStatus === "Credit") {
          paidAmount = 0;
        } else if (paymentStatus === "Partial") {
          paidAmount = Math.min(totalPrice, Math.max(0, Number(input.paid_amount) || 0));
        }

        const canonOwner = canonicalizeEntityName(input.owner_name, knownOwners);
        if (canonOwner) knownOwners.push(canonOwner);
        const canonDriver = canonicalizeEntityName(input.supplier_driver_name, knownDrivers);
        if (canonDriver) knownDrivers.push(canonDriver);
        const canonPlace = canonicalizeEntityName(input.material_place, knownPlaces);
        if (canonPlace) knownPlaces.push(canonPlace);

        const id = `pp-${Math.random().toString(36).substring(2, 9)}-${idx}`;
        const unit: "Truck" | "Trip" = input.unit || "Trip";
        const unitWord = qty === 1 ? unit : `${unit}s`;
        const machineId = input.machine_id || machines[0]?.id || "m-1";
        const payMethod: PaymentMethod = (input.payment_method || "").trim() || getDefaultBankPaymentMethod(company);

        const purchase: PumicePurchase = {
          ...input,
          id,
          machine_id: machineId,
          unit,
          payment_method: payMethod,
          owner_name: canonOwner,
          supplier_driver_name: canonDriver,
          truck_plate_number: (input.truck_plate_number || "").trim().toUpperCase(),
          material_place: canonPlace,
          quantity_trucks: qty,
          total_price: totalPrice,
          payment_status: paymentStatus,
          paid_amount: paidAmount,
          created_at: nowIso,
        };
        newPurchases.push(purchase);
        totalTrips += qty;

        const vendorName = purchase.owner_name || purchase.supplier_driver_name || "Pumice Vendor";
        if (paidAmount > 0) {
          newPayments.push({
            id: `sp-${Math.random().toString(36).substring(2, 9)}-${idx}`,
            ...(batchPayId ? { batch_id: batchPayId } : {}),
            date: input.date,
            supplier_name: vendorName,
            purchase_id: id,
            material_name: "Pumice",
            amount: paidAmount,
            method: payMethod,
            reference_no: input.reference_no || purchase.truck_plate_number,
            notes: `Pumice delivery payment (${qty} ${unitWord}${purchase.material_place ? ` from ${purchase.material_place}` : ""}${purchase.supplier_driver_name ? `, Driver: ${purchase.supplier_driver_name}` : ""})`,
            created_at: nowIso,
          });
        }
      });

      if (newPayments.length === 1 && newPayments[0].batch_id) {
        delete newPayments[0].batch_id;
      }

      setPumicePurchases((prev) => [...newPurchases, ...prev]);
      setPumiceTransactions((prev) => [
        ...newPurchases.map((np, idx) => ({
          id: `ptx-${Math.random().toString(36).substring(2, 9)}-${idx}`,
          date: np.date,
          type: "Purchase" as const,
          quantity_trucks: np.quantity_trucks,
          ref_id: np.id,
          notes: [np.owner_name || np.supplier_driver_name || "Vendor", np.material_place, np.truck_plate_number].filter(Boolean).join(" • "),
          created_at: nowIso,
        })),
        ...prev,
      ]);
      if (newPayments.length > 0) {
        setSupplierPayments((prev) => [...newPayments, ...prev]);
      }

      const mainVendor =
        newPurchases[0]?.owner_name || newPurchases[0]?.supplier_driver_name || "Pumice Vendor";
      notifySuccess(
        `Recorded ${newPurchases.length} pumice purchase${newPurchases.length > 1 ? "s" : ""} (${totalTrips} ${
          totalTrips === 1 ? "Trip" : "Trips"
        }).`
      );
      addAuditLog(
        "Record Pumice Purchase",
        "Materials",
        `Recorded ${newPurchases.length} pumice purchase(s) from ${mainVendor} (${totalTrips} Trips)`
      );
      return true;
    },
    [machines, pumicePurchases, company, addAuditLog]
  );

  const updatePumicePurchase = useCallback(
    (id: string, input: Omit<PumicePurchase, "id" | "created_at">): boolean => {
      const existing = pumicePurchases.find((p) => p.id === id);
      if (!existing) {
        notifyError("Pumice purchase record not found.");
        return false;
      }

      const qty = Number(input.quantity_trucks) || 0;
      const unitPrice = Number(input.unit_price) || 0;
      if (qty <= 0 || unitPrice <= 0) {
        notifyError("Trips quantity and price per trip must be positive numbers.");
        return false;
      }

      const totalPrice = Number(input.total_price) || qty * unitPrice;
      const paymentStatus: "Paid" | "Partial" | "Credit" = input.payment_status || "Paid";
      let paidAmount = totalPrice;
      if (paymentStatus === "Credit") {
        paidAmount = 0;
      } else if (paymentStatus === "Partial") {
        paidAmount = Math.min(totalPrice, Math.max(0, Number(input.paid_amount) || 0));
      }

      const others = pumicePurchases.filter((p) => p.id !== id);
      const canonOwner = canonicalizeEntityName(
        input.owner_name,
        others.map((p) => p.owner_name)
      );
      const canonDriver = canonicalizeEntityName(
        input.supplier_driver_name,
        others.map((p) => p.supplier_driver_name)
      );
      const canonPlace = canonicalizeEntityName(
        input.material_place,
        others.map((p) => p.material_place)
      );

      const unit: "Truck" | "Trip" = input.unit || "Trip";
      const unitWord = qty === 1 ? unit : `${unit}s`;
      const machineId = input.machine_id || machines[0]?.id || "m-1";
      const payMethod: PaymentMethod = (input.payment_method || existing.payment_method || "").trim() || getDefaultBankPaymentMethod(company);

      const updatedPurchase: PumicePurchase = {
        ...existing,
        ...input,
        id,
        machine_id: machineId,
        unit,
        payment_method: payMethod,
        owner_name: canonOwner,
        supplier_driver_name: canonDriver,
        truck_plate_number: (input.truck_plate_number || "").trim().toUpperCase(),
        material_place: canonPlace,
        quantity_trucks: qty,
        total_price: totalPrice,
        payment_status: paymentStatus,
        paid_amount: paidAmount,
      };

      setPumicePurchases((prev) => prev.map((p) => (p.id === id ? updatedPurchase : p)));
      setPumiceTransactions((prev) => {
        const remaining = prev.filter((pt) => pt.ref_id !== id);
        const updatedTx: PumiceStockTransaction = {
          id: "ptx-" + Math.random().toString(36).substring(2, 9),
          date: input.date,
          type: "Purchase",
          quantity_trucks: qty,
          ref_id: id,
          notes: [canonOwner || canonDriver || "Vendor", canonPlace, updatedPurchase.truck_plate_number].filter(Boolean).join(" • "),
          created_at: new Date().toISOString(),
        };
        return [updatedTx, ...remaining];
      });

      const vendorName = updatedPurchase.owner_name || updatedPurchase.supplier_driver_name || "Pumice Vendor";
      setSupplierPayments((prev) => {
        const remaining = prev.filter((sp) => sp.purchase_id !== id);
        if (paidAmount <= 0) return remaining;
        const sp: SupplierPayment = {
          id: "sp-" + Math.random().toString(36).substring(2, 9),
          date: input.date,
          supplier_name: vendorName,
          purchase_id: id,
          material_name: "Pumice",
          amount: paidAmount,
          method: payMethod,
          reference_no: input.reference_no || updatedPurchase.truck_plate_number,
          notes: `Pumice delivery payment (${qty} ${unitWord}${updatedPurchase.material_place ? ` from ${updatedPurchase.material_place}` : ""}${updatedPurchase.supplier_driver_name ? `, Driver: ${updatedPurchase.supplier_driver_name}` : ""})`,
          created_at: new Date().toISOString(),
        };
        return [sp, ...remaining];
      });

      notifySuccess("Pumice purchase updated.");
      addAuditLog("Edit Pumice Purchase", "Materials", `Updated pumice purchase from ${vendorName} (${totalPrice} Br)`);
      return true;
    },
    [pumicePurchases, machines, company, addAuditLog]
  );

  const updatePumiceVendor = useCallback(
    (
      oldVendorName: string,
      updates: {
        owner_name: string;
        supplier_driver_name?: string;
        truck_plate_number?: string;
        material_place?: string;
        old_driver_name?: string;
        old_plate?: string;
        old_place?: string;
      }
    ): boolean => {
      const oldKey = normalizeEntityKey(oldVendorName);
      const cleanNewOwner = normalizeEntityName(updates.owner_name);
      if (!oldKey || !cleanNewOwner) {
        notifyError("Vendor / Owner name is required.");
        return false;
      }

      const newDriver = updates.supplier_driver_name !== undefined ? normalizeEntityName(updates.supplier_driver_name) : undefined;
      const oldDriverKey = normalizeEntityKey(updates.old_driver_name);
      const newPlate = updates.truck_plate_number !== undefined ? updates.truck_plate_number.trim().toUpperCase() : undefined;
      const oldPlate = (updates.old_plate || "").trim().toUpperCase();
      const newPlace = updates.material_place !== undefined ? normalizeEntityName(updates.material_place) : undefined;
      const oldPlaceKey = normalizeEntityKey(updates.old_place);

      let updatedCount = 0;
      setPumicePurchases((prev) =>
        prev.map((p) => {
          const pVendorKey = normalizeEntityKey(p.owner_name?.trim() || p.supplier_driver_name?.trim());
          if (pVendorKey !== oldKey) return p;
          updatedCount += 1;
          const nextDriver =
            newDriver !== undefined &&
            (!p.supplier_driver_name?.trim() || (oldDriverKey && normalizeEntityKey(p.supplier_driver_name) === oldDriverKey))
              ? newDriver || p.supplier_driver_name
              : p.supplier_driver_name;
          const nextPlate =
            newPlate !== undefined &&
            (!p.truck_plate_number?.trim() || (oldPlate && p.truck_plate_number.trim().toUpperCase() === oldPlate))
              ? newPlate
              : p.truck_plate_number;
          const nextPlace =
            newPlace !== undefined &&
            (!p.material_place?.trim() || (oldPlaceKey && normalizeEntityKey(p.material_place) === oldPlaceKey))
              ? newPlace || undefined
              : p.material_place;
          return {
            ...p,
            owner_name: cleanNewOwner,
            supplier_driver_name: nextDriver,
            truck_plate_number: nextPlate,
            material_place: nextPlace,
          };
        })
      );

      setSupplierPayments((prev) =>
        prev.map((sp) => {
          const isPumicePayment =
            sp.material_name === "Pumice" ||
            (!sp.material_name && (sp.notes || "").startsWith("Pumice delivery payment"));
          if (!isPumicePayment) return sp;
          const spKey = normalizeEntityKey(sp.supplier_name);
          if (spKey === oldKey || spKey.startsWith(oldKey + " / ")) {
            return { ...sp, supplier_name: cleanNewOwner };
          }
          return sp;
        })
      );

      addAuditLog(
        "Edit Pumice Vendor",
        "Materials",
        `Updated vendor "${oldVendorName}" to "${cleanNewOwner}" across ${updatedCount} pumice purchase record(s)`
      );
      notifySuccess(`Vendor "${cleanNewOwner}" updated across Pumice Purchases.`);
      return true;
    },
    [addAuditLog]
  );

  const updateMaterialSupplier = useCallback(
    (oldSupplierName: string, updates: { supplier_name: string }): boolean => {
      const oldKey = normalizeEntityKey(oldSupplierName);
      const cleanNewName = normalizeEntityName(updates.supplier_name);
      if (!oldKey || !cleanNewName) {
        notifyError("Supplier / Vendor name is required.");
        return false;
      }

      let updatedCount = 0;
      setMaterialPurchases((prev) =>
        prev.map((mp) => {
          if (normalizeEntityKey(mp.supplier_name) !== oldKey) return mp;
          updatedCount += 1;
          return { ...mp, supplier_name: cleanNewName };
        })
      );

      setSupplierPayments((prev) =>
        prev.map((sp) => {
          const isPumicePayment =
            sp.material_name === "Pumice" ||
            (!sp.material_name && (sp.notes || "").startsWith("Pumice delivery payment"));
          if (isPumicePayment) return sp;
          if (normalizeEntityKey(sp.supplier_name) === oldKey) {
            return { ...sp, supplier_name: cleanNewName };
          }
          return sp;
        })
      );

      addAuditLog(
        "Edit Material Supplier",
        "Materials",
        `Updated supplier "${oldSupplierName}" to "${cleanNewName}" across ${updatedCount} purchase record(s)`
      );
      notifySuccess(`Supplier "${cleanNewName}" updated across Material Purchases.`);
      return true;
    },
    [addAuditLog]
  );

  const payPumicePurchase = useCallback(
    (purchaseId: string, amount: number, method: PaymentMethod, referenceNo?: string): boolean => {
      const pp = pumicePurchases.find((p) => p.id === purchaseId);
      if (!pp) return false;
      const numAmt = Number(amount) || 0;
      if (numAmt <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }
      const currentPaid =
        pp.paid_amount !== undefined
          ? Number(pp.paid_amount)
          : pp.payment_status === "Credit"
          ? 0
          : pp.total_price;
      const balance = Math.max(0, pp.total_price - currentPaid);
      if (numAmt > balance + 0.01) {
        notifyError(`Payment (${numAmt} Br) exceeds remaining balance (${balance} Br).`);
        return false;
      }
      const newPaid = Math.min(pp.total_price, currentPaid + numAmt);
      const newStatus: "Paid" | "Partial" | "Credit" =
        pp.total_price - newPaid <= 0.01 ? "Paid" : newPaid > 0 ? "Partial" : "Credit";

      setPumicePurchases((prev) =>
        prev.map((item) =>
          item.id === purchaseId
            ? {
                ...item,
                paid_amount: newPaid,
                payment_status: newStatus,
                payment_method: method,
                reference_no: referenceNo || item.reference_no,
              }
            : item
        )
      );

      const vendorName = (pp.owner_name?.trim() || pp.supplier_driver_name?.trim() || "Pumice Vendor");
      const sp: SupplierPayment = {
        id: "sp-" + Math.random().toString(36).substring(2, 9),
        date: todayISO(),
        supplier_name: vendorName,
        purchase_id: pp.id,
        material_name: "Pumice",
        amount: numAmt,
        method,
        reference_no: referenceNo || pp.truck_plate_number,
        notes: `Pumice balance settlement (${pp.quantity_trucks} ${pp.unit}s${pp.material_place ? ` • ${pp.material_place}` : ""})`,
        created_at: new Date().toISOString(),
      };
      setSupplierPayments((prev) => [sp, ...prev]);

      addAuditLog(
        "Pumice Purchase Payment",
        "Materials",
        `Paid ${numAmt} Br (${method}) toward pumice purchase from ${vendorName}. Status: ${newStatus}`
      );
      notifySuccess(`Pumice vendor payment of ${numAmt.toLocaleString()} Br recorded.`);
      return true;
    },
    [pumicePurchases, addAuditLog]
  );

  const payPumiceVendorBalance = useCallback(
    (vendorName: string, amount: number, method: PaymentMethod, referenceNo?: string): boolean => {
      const cleanKey = normalizeEntityKey(vendorName);
      const displayVendor = normalizeEntityName(vendorName);
      const numAmt = Number(amount) || 0;
      if (numAmt <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }
      let remainingToAllocate = numAmt;
      setPumicePurchases((prev) => {
        const updated = [...prev];
        // Allocate oldest unpaid/partial first
        for (let i = updated.length - 1; i >= 0; i--) {
          if (remainingToAllocate <= 0) break;
          const pp = updated[i];
          const ppVendorKey = normalizeEntityKey(pp.owner_name || pp.supplier_driver_name || "");
          if (ppVendorKey !== cleanKey) continue;
          const currentPaid =
            pp.paid_amount !== undefined
              ? Number(pp.paid_amount)
              : pp.payment_status === "Credit"
              ? 0
              : pp.total_price;
          const bal = Math.max(0, pp.total_price - currentPaid);
          if (bal > 0) {
            const alloc = Math.min(remainingToAllocate, bal);
            const newPaid = currentPaid + alloc;
            const newStatus: "Paid" | "Partial" | "Credit" =
              pp.total_price - newPaid <= 0.01 ? "Paid" : newPaid > 0 ? "Partial" : "Credit";
            updated[i] = {
              ...pp,
              paid_amount: newPaid,
              payment_status: newStatus,
              payment_method: method,
              reference_no: referenceNo || pp.reference_no,
            };
            remainingToAllocate -= alloc;
          }
        }
        return updated;
      });

      const sp: SupplierPayment = {
        id: "sp-" + Math.random().toString(36).substring(2, 9),
        date: todayISO(),
        supplier_name: displayVendor,
        material_name: "Pumice",
        amount: numAmt,
        method,
        reference_no: referenceNo,
        notes: `Pumice vendor account balance payment`,
        created_at: new Date().toISOString(),
      };
      setSupplierPayments((prev) => [sp, ...prev]);

      addAuditLog(
        "Pumice Vendor Payment",
        "Materials",
        `Paid ${numAmt} Br (${method}) to pumice vendor ${vendorName}`
      );
      notifySuccess(`Payment of ${numAmt.toLocaleString()} Br recorded for pumice vendor ${vendorName}.`);
      return true;
    },
    [addAuditLog]
  );

  const deletePumicePurchase = useCallback(
    (id: string): boolean => {
      const p = pumicePurchases.find((item) => item.id === id);
      if (!p) return false;
      setPumicePurchases((prev) => prev.filter((item) => item.id !== id));
      setPumiceTransactions((prev) => prev.filter((pt) => pt.ref_id !== id));
      setSupplierPayments((prev) => prev.filter((sp) => sp.purchase_id !== id));
      notifySuccess("Pumice purchase record deleted.");
      addAuditLog("Delete Pumice Purchase", "Materials", `Deleted pumice purchase record (${p.owner_name || p.supplier_driver_name})`);
      return true;
    },
    [pumicePurchases, addAuditLog]
  );

  const deletePumicePurchasesBulk = useCallback(
    (ids: string[]): boolean => {
      const targetIds = Array.from(new Set(ids.filter(Boolean)));
      if (targetIds.length === 0) return false;
      const idSet = new Set(targetIds);
      const matched = pumicePurchases.filter((item) => idSet.has(item.id));
      if (matched.length === 0) return false;
      const matchedSet = new Set(matched.map((m) => m.id));

      setPumicePurchases((prev) => prev.filter((item) => !matchedSet.has(item.id)));
      setPumiceTransactions((prev) => prev.filter((pt) => !pt.ref_id || !matchedSet.has(pt.ref_id)));
      setSupplierPayments((prev) => prev.filter((sp) => !sp.purchase_id || !matchedSet.has(sp.purchase_id)));

      addAuditLog("Bulk Delete Pumice Purchases", "Materials", `Deleted ${matched.length} pumice purchase record(s)`);
      notifySuccess(`Deleted ${matched.length} pumice purchase${matched.length === 1 ? "" : "s"}.`);
      return true;
    },
    [pumicePurchases, addAuditLog]
  );

  const payMaterialPurchase = useCallback(
    (purchaseId: string, amount: number, method: PaymentMethod, referenceNo?: string): boolean => {
      const mp = materialPurchases.find((p) => p.id === purchaseId);
      if (!mp) return false;
      const numAmt = Number(amount) || 0;
      if (numAmt <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }
      const currentPaid =
        mp.paid_amount !== undefined
          ? Number(mp.paid_amount)
          : mp.payment_status === "Credit"
          ? 0
          : mp.total_price;
      const balance = Math.max(0, mp.total_price - currentPaid);
      if (numAmt > balance + 0.01) {
        notifyError(`Payment (${numAmt} Br) exceeds remaining credit balance (${balance} Br).`);
        return false;
      }
      const newPaid = Math.min(mp.total_price, currentPaid + numAmt);
      const newStatus: "Paid" | "Partial" | "Credit" =
        mp.total_price - newPaid <= 0.01 ? "Paid" : newPaid > 0 ? "Partial" : "Credit";

      setMaterialPurchases((prev) =>
        prev.map((item) =>
          item.id === purchaseId
            ? {
                ...item,
                paid_amount: newPaid,
                payment_status: newStatus,
                payment_method: method,
                reference_no: referenceNo || item.reference_no,
              }
            : item
        )
      );

      const sp: SupplierPayment = {
        id: "sp-" + Math.random().toString(36).substring(2, 9),
        date: todayISO(),
        supplier_name: mp.supplier_name.trim(),
        purchase_id: mp.id,
        material_name: mp.material_name,
        amount: numAmt,
        method,
        reference_no: referenceNo,
        notes: `Credit settlement toward ${mp.material_name} (${newStatus === "Paid" ? "Settled in Full" : "Partial Installment"})`,
        created_at: new Date().toISOString(),
      };
      setSupplierPayments((prev) => [sp, ...prev]);

      addAuditLog(
        "Supplier Purchase Payment",
        "Materials",
        `Paid ${numAmt} Br (${method}) toward ${mp.material_name} purchase from ${mp.supplier_name}. Status: ${newStatus}`
      );
      notifySuccess(`Supplier payment of ${numAmt.toLocaleString()} Br recorded.`);
      return true;
    },
    [materialPurchases, addAuditLog]
  );

  const paySupplierBalance = useCallback(
    (supplierName: string, amount: number, method: PaymentMethod, referenceNo?: string): boolean => {
      const cleanKey = normalizeEntityKey(supplierName);
      const displaySupplier = normalizeEntityName(supplierName);
      const numAmt = Number(amount) || 0;
      if (numAmt <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }
      let remainingToAllocate = numAmt;
      setMaterialPurchases((prev) => {
        const updated = [...prev];
        // Allocate oldest unpaid/partial first
        for (let i = updated.length - 1; i >= 0; i--) {
          if (remainingToAllocate <= 0) break;
          const mp = updated[i];
          if (normalizeEntityKey(mp.supplier_name) !== cleanKey) continue;
          const currentPaid =
            mp.paid_amount !== undefined
              ? Number(mp.paid_amount)
              : mp.payment_status === "Credit"
              ? 0
              : mp.total_price;
          const bal = Math.max(0, mp.total_price - currentPaid);
          if (bal > 0) {
            const alloc = Math.min(remainingToAllocate, bal);
            const newPaid = currentPaid + alloc;
            const newStatus: "Paid" | "Partial" | "Credit" =
              mp.total_price - newPaid <= 0.01 ? "Paid" : newPaid > 0 ? "Partial" : "Credit";
            updated[i] = {
              ...mp,
              paid_amount: newPaid,
              payment_status: newStatus,
              payment_method: method,
              reference_no: referenceNo || mp.reference_no,
            };
            remainingToAllocate -= alloc;
          }
        }
        return updated;
      });

      const sp: SupplierPayment = {
        id: "sp-" + Math.random().toString(36).substring(2, 9),
        date: todayISO(),
        supplier_name: displaySupplier,
        amount: numAmt,
        method,
        reference_no: referenceNo,
        notes: `Supplier account balance payment`,
        created_at: new Date().toISOString(),
      };
      setSupplierPayments((prev) => [sp, ...prev]);

      addAuditLog(
        "Supplier Account Payment",
        "Materials",
        `Paid ${numAmt} Br (${method}) to supplier ${supplierName}`
      );
      notifySuccess(`Payment of ${numAmt.toLocaleString()} Br recorded for supplier ${supplierName}.`);
      return true;
    },
    [addAuditLog]
  );

  const updateSupplierPayment = useCallback(
    (
      id: string,
      updates: {
        date: string;
        supplier_name: string;
        amount: number;
        method: PaymentMethod;
        reference_no?: string;
        notes?: string;
      }
    ): boolean => {
      const existing = supplierPayments.find((sp) => sp.id === id);
      if (!existing) {
        notifyError("Supplier payment record not found.");
        return false;
      }
      const nextAmount = Math.round((Number(updates.amount) || 0) * 100) / 100;
      if (nextAmount <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }
      const nextSupplier = normalizeEntityName(updates.supplier_name) || existing.supplier_name;
      if (!nextSupplier) {
        notifyError("Supplier / payee name is required.");
        return false;
      }
      const nextMethod = (updates.method || "").trim() || existing.method || "Cash";
      const nextRef = updates.reference_no?.trim() || undefined;
      const updatedSp: SupplierPayment = {
        ...existing,
        date: updates.date || existing.date,
        supplier_name: nextSupplier,
        amount: nextAmount,
        method: nextMethod,
        reference_no: nextRef,
        notes: updates.notes?.trim() || undefined,
      };

      const nextSupplierPayments = supplierPayments.map((sp) => (sp.id === id ? updatedSp : sp));
      setSupplierPayments(nextSupplierPayments);

      if (existing.purchase_id) {
        const sumForPurchase = Math.round(
          nextSupplierPayments
            .filter((sp) => sp.purchase_id === existing.purchase_id)
            .reduce((sum, sp) => sum + (Number(sp.amount) || 0), 0) * 100
        ) / 100;

        setMaterialPurchases((prev) =>
          prev.map((mp) => {
            if (mp.id !== existing.purchase_id) return mp;
            const status: "Paid" | "Partial" | "Credit" =
              mp.total_price - sumForPurchase <= 0.01
                ? "Paid"
                : sumForPurchase > 0
                ? "Partial"
                : "Credit";
            return {
              ...mp,
              paid_amount: sumForPurchase,
              payment_status: status,
              payment_method: nextMethod,
              reference_no: nextRef ?? mp.reference_no,
            };
          })
        );
        setPumicePurchases((prev) =>
          prev.map((pp) => {
            if (pp.id !== existing.purchase_id) return pp;
            const status: "Paid" | "Partial" | "Credit" =
              pp.total_price - sumForPurchase <= 0.01
                ? "Paid"
                : sumForPurchase > 0
                ? "Partial"
                : "Credit";
            return {
              ...pp,
              paid_amount: sumForPurchase,
              payment_status: status,
              payment_method: nextMethod,
              reference_no: nextRef ?? pp.reference_no,
            };
          })
        );
      }

      addAuditLog(
        "Edit Supplier Payment",
        "Materials",
        `Updated supplier payment to ${nextSupplier}: Br ${nextAmount.toLocaleString()} (${nextMethod})`
      );
      notifySuccess("Supplier payment updated.");
      return true;
    },
    [supplierPayments, addAuditLog]
  );

  const updateSupplierPaymentGroup = useCallback(
    (
      ids: string[],
      updates: {
        date: string;
        supplier_name: string;
        amount: number;
        method: PaymentMethod;
        reference_no?: string;
        notes?: string;
      }
    ): boolean => {
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      if (uniqueIds.length === 0) return false;
      if (uniqueIds.length === 1) {
        return updateSupplierPayment(uniqueIds[0], updates);
      }

      const idSet = new Set(uniqueIds);
      const targetPayments = supplierPayments.filter((sp) => idSet.has(sp.id));
      if (targetPayments.length === 0) {
        notifyError("Supplier payment records not found.");
        return false;
      }

      const nextAmount = round2(Number(updates.amount) || 0);
      if (nextAmount <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }

      const nextSupplier =
        normalizeEntityName(updates.supplier_name) || targetPayments[0].supplier_name;
      if (!nextSupplier) {
        notifyError("Supplier / payee name is required.");
        return false;
      }

      const nextMethod = (updates.method || "").trim() || targetPayments[0].method || "Cash";
      const nextRef = updates.reference_no?.trim() || undefined;
      const nextDate = updates.date || targetPayments[0].date;
      const nextNotes = updates.notes?.trim() || undefined;
      const sharedBatchId =
        targetPayments.find((sp) => sp.batch_id)?.batch_id ||
        `spbatch-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      const matById = new Map<string, MaterialPurchase>();
      for (const mp of materialPurchases) matById.set(mp.id, mp);
      const pumById = new Map<string, PumicePurchase>();
      for (const pp of pumicePurchases) pumById.set(pp.id, pp);

      const orderedTargets = [...targetPayments].sort((a, b) => a.id.localeCompare(b.id));
      const currentGroupTotal = round2(
        orderedTargets.reduce((sum, sp) => sum + (Number(sp.amount) || 0), 0)
      );

      const updatedById = new Map<string, SupplierPayment>();
      if (Math.abs(nextAmount - currentGroupTotal) <= 0.009) {
        for (const sp of orderedTargets) {
          updatedById.set(sp.id, {
            ...sp,
            batch_id: sharedBatchId,
            date: nextDate,
            supplier_name: nextSupplier,
            method: nextMethod,
            reference_no: nextRef,
            notes: nextNotes ?? sp.notes,
          });
        }
      } else {
        let remaining = nextAmount;
        for (let i = 0; i < orderedTargets.length; i++) {
          const sp = orderedTargets[i];
          if (remaining <= 0) continue;
          const isLast = i === orderedTargets.length - 1;
          let alloc = remaining;
          if (!isLast) {
            const linked = sp.purchase_id
              ? matById.get(sp.purchase_id) || pumById.get(sp.purchase_id)
              : undefined;
            const otherPaid = sp.purchase_id
              ? supplierPayments
                  .filter((op) => op.purchase_id === sp.purchase_id && !idSet.has(op.id))
                  .reduce((s, op) => s + (Number(op.amount) || 0), 0)
              : 0;
            const totalPrice = Number(linked?.total_price) || 0;
            const cap =
              totalPrice > 0
                ? Math.max(0, round2(totalPrice - otherPaid))
                : Number(sp.amount) || 0;
            alloc = Math.min(remaining, cap);
          }
          alloc = round2(alloc);
          if (alloc > 0) {
            updatedById.set(sp.id, {
              ...sp,
              batch_id: sharedBatchId,
              date: nextDate,
              supplier_name: nextSupplier,
              amount: alloc,
              method: nextMethod,
              reference_no: nextRef,
              notes: nextNotes ?? sp.notes,
            });
            remaining = round2(remaining - alloc);
          }
        }
      }

      const nextSupplierPayments: SupplierPayment[] = [];
      for (const sp of supplierPayments) {
        if (!idSet.has(sp.id)) {
          nextSupplierPayments.push(sp);
        } else {
          const replacement = updatedById.get(sp.id);
          if (replacement) nextSupplierPayments.push(replacement);
        }
      }
      setSupplierPayments(nextSupplierPayments);

      const affectedPurchaseIds = new Set(
        orderedTargets.map((sp) => sp.purchase_id).filter((pid): pid is string => Boolean(pid))
      );
      if (affectedPurchaseIds.size > 0) {
        const purchaseTotals = new Map<string, number>();
        affectedPurchaseIds.forEach((pid) => {
          const sum = round2(
            nextSupplierPayments
              .filter((sp) => sp.purchase_id === pid)
              .reduce((acc, sp) => acc + (Number(sp.amount) || 0), 0)
          );
          purchaseTotals.set(pid, sum);
        });

        setMaterialPurchases((prev) =>
          prev.map((mp) => {
            if (!affectedPurchaseIds.has(mp.id)) return mp;
            const sumForPurchase = purchaseTotals.get(mp.id) ?? 0;
            const status: "Paid" | "Partial" | "Credit" =
              mp.total_price - sumForPurchase <= 0.01
                ? "Paid"
                : sumForPurchase > 0
                ? "Partial"
                : "Credit";
            return {
              ...mp,
              paid_amount: sumForPurchase,
              payment_status: status,
              payment_method: nextMethod,
              reference_no: nextRef ?? mp.reference_no,
            };
          })
        );

        setPumicePurchases((prev) =>
          prev.map((pp) => {
            if (!affectedPurchaseIds.has(pp.id)) return pp;
            const sumForPurchase = purchaseTotals.get(pp.id) ?? 0;
            const status: "Paid" | "Partial" | "Credit" =
              pp.total_price - sumForPurchase <= 0.01
                ? "Paid"
                : sumForPurchase > 0
                ? "Partial"
                : "Credit";
            return {
              ...pp,
              paid_amount: sumForPurchase,
              payment_status: status,
              payment_method: nextMethod,
              reference_no: nextRef ?? pp.reference_no,
            };
          })
        );
      }

      addAuditLog(
        "Edit Bulk Supplier Payment",
        "Materials",
        `Updated combined supplier payment to ${nextSupplier} (${orderedTargets.length} items): Br ${nextAmount.toLocaleString()} (${nextMethod})`
      );
      notifySuccess("Combined supplier payment updated.");
      return true;
    },
    [supplierPayments, materialPurchases, pumicePurchases, updateSupplierPayment, addAuditLog]
  );

  const deleteSupplierPayment = useCallback(
    (id: string): boolean => {
      const existing = supplierPayments.find((sp) => sp.id === id);
      if (!existing) return false;

      const nextSupplierPayments = supplierPayments.filter((sp) => sp.id !== id);
      setSupplierPayments(nextSupplierPayments);

      if (existing.purchase_id) {
        const sumForPurchase = Math.round(
          nextSupplierPayments
            .filter((sp) => sp.purchase_id === existing.purchase_id)
            .reduce((sum, sp) => sum + (Number(sp.amount) || 0), 0) * 100
        ) / 100;

        setMaterialPurchases((prev) =>
          prev.map((mp) => {
            if (mp.id !== existing.purchase_id) return mp;
            const status: "Paid" | "Partial" | "Credit" =
              mp.total_price - sumForPurchase <= 0.01
                ? "Paid"
                : sumForPurchase > 0
                ? "Partial"
                : "Credit";
            return {
              ...mp,
              paid_amount: sumForPurchase,
              payment_status: status,
            };
          })
        );
        setPumicePurchases((prev) =>
          prev.map((pp) => {
            if (pp.id !== existing.purchase_id) return pp;
            const status: "Paid" | "Partial" | "Credit" =
              pp.total_price - sumForPurchase <= 0.01
                ? "Paid"
                : sumForPurchase > 0
                ? "Partial"
                : "Credit";
            return {
              ...pp,
              paid_amount: sumForPurchase,
              payment_status: status,
            };
          })
        );
      }

      addAuditLog(
        "Delete Supplier Payment",
        "Materials",
        `Deleted payment to ${existing.supplier_name} (Br ${existing.amount})`
      );
      notifySuccess("Supplier payment deleted.");
      return true;
    },
    [supplierPayments, addAuditLog]
  );

  const deleteMaterialPurchase = useCallback(
    (id: string): boolean => {
      const mp = materialPurchases.find((p) => p.id === id);
      if (!mp) return false;

      // If cement, reverse cement transactions
      if (mp.material_name === "Cement") {
        setCementTransactions((prev) => prev.filter((tx) => tx.ref_id !== id));
      }

      // Remove linked supplier payments
      setSupplierPayments((prev) => prev.filter((sp) => sp.purchase_id !== id));
      setMaterialPurchases((prev) => prev.filter((p) => p.id !== id));
      addAuditLog("Delete Material Purchase", "Materials", `Deleted purchase of ${mp.material_name} (${mp.total_price} ETB)`);
      notifySuccess(`Material purchase deleted.`);
      return true;
    },
    [materialPurchases, addAuditLog]
  );

  const deleteMaterialPurchasesBulk = useCallback(
    (ids: string[]): boolean => {
      const targetIds = Array.from(new Set(ids.filter(Boolean)));
      if (targetIds.length === 0) return false;
      const idSet = new Set(targetIds);
      const matched = materialPurchases.filter((p) => idSet.has(p.id));
      if (matched.length === 0) return false;

      const matchedSet = new Set(matched.map((p) => p.id));
      const cementIds = new Set(
        matched.filter((p) => p.material_name === "Cement").map((p) => p.id)
      );

      if (cementIds.size > 0) {
        setCementTransactions((prev) => prev.filter((tx) => !tx.ref_id || !cementIds.has(tx.ref_id)));
      }
      setSupplierPayments((prev) => prev.filter((sp) => !sp.purchase_id || !matchedSet.has(sp.purchase_id)));
      setMaterialPurchases((prev) => prev.filter((p) => !matchedSet.has(p.id)));

      addAuditLog(
        "Bulk Delete Material Purchases",
        "Materials",
        `Deleted ${matched.length} material purchase(s) and reversed linked stock & supplier payments`
      );
      notifySuccess(`Deleted ${matched.length} material purchase${matched.length === 1 ? "" : "s"}.`);
      return true;
    },
    [materialPurchases, addAuditLog]
  );

  // CEMENT OTHER USE:
  const addCementOtherUse = useCallback(
    (input: Omit<CementOtherUse, "id" | "created_at">): boolean => {
      const bags = Number(input.quantity_bags) || 0;
      if (bags <= 0) {
        notifyError("Bags used must be greater than 0.");
        return false;
      }
      const targetLocation = input.machine_id && input.machine_id !== "other" ? input.machine_id : (machines[0]?.id || "m-1");
      const availInTarget = getCementStock(targetLocation);
      if (bags > availInTarget && bags > cementStockBags) {
        notifyError(`Insufficient cement stock! Available: ${availInTarget} bags.`);
        return false;
      }

      const id = "cou-" + Math.random().toString(36).substring(2, 9);
      const record: CementOtherUse = {
        ...input,
        machine_id: targetLocation,
        id,
        created_at: new Date().toISOString(),
      };

      const ctx: CementTransaction = {
        id: "ctx-" + Math.random().toString(36).substring(2, 9),
        date: input.date,
        machine_id: targetLocation,
        type: "Other Usage",
        quantity_bags: -bags,
        ref_id: id,
        notes: `${input.purpose} (${input.responsible_person})`,
        created_at: new Date().toISOString(),
      };

      setCementOtherUses((prev) => [record, ...prev]);
      setCementTransactions((prev) => [ctx, ...prev]);

      addAuditLog("Cement Other Use", "Finance", `Logged ${bags} bags for ${input.purpose} by ${input.responsible_person}`);
      notifySuccess(`Deducted ${bags} bags from cement stock for ${input.purpose}.`);
      return true;
    },
    [cementStockBags, getCementStock, addAuditLog]
  );

  const deleteCementOtherUse = useCallback(
    (id: string): boolean => {
      const cou = cementOtherUses.find((c) => c.id === id);
      if (!cou) return false;
      setCementTransactions((prev) => prev.filter((tx) => tx.ref_id !== id));
      setCementOtherUses((prev) => prev.filter((c) => c.id !== id));
      addAuditLog("Delete Cement Other Use", "Finance", `Reversed ${cou.quantity_bags} bags back to cement stock`);
      notifySuccess("Record removed. Bags returned to cement inventory.");
      return true;
    },
    [cementOtherUses, addAuditLog]
  );

  // EXPENSES:
  const addExpense = useCallback(
    (input: Omit<ExpenseRecord, "id" | "created_at">): boolean => {
      const price = Number(input.price) || 0;
      if (price <= 0) {
        notifyError("Expense amount must be greater than 0.");
        return false;
      }
      const id = "exp-" + Math.random().toString(36).substring(2, 9);
      const record: ExpenseRecord = {
        ...input,
        id,
        created_at: new Date().toISOString(),
      };
      setExpenses((prev) => [record, ...prev]);
      addAuditLog("Add Expense", "Finance", `${input.expense_type}: ${input.title} (${price} ETB)`);
      notifySuccess("Expense recorded.");
      return true;
    },
    [addAuditLog]
  );

  const updateExpense = useCallback(
    (id: string, input: Omit<ExpenseRecord, "id" | "created_at">): boolean => {
      const existing = expenses.find((e) => e.id === id);
      if (!existing) {
        notifyError("Expense record not found.");
        return false;
      }
      const price = Number(input.price) || 0;
      if (price <= 0) {
        notifyError("Expense amount must be greater than 0.");
        return false;
      }
      const updatedRecord: ExpenseRecord = {
        ...existing,
        ...input,
        id: existing.id,
        price,
        linked_vat_purchase_id: existing.linked_vat_purchase_id,
        created_at: existing.created_at,
      };
      setExpenses((prev) => prev.map((e) => (e.id === id ? updatedRecord : e)));
      addAuditLog("Update Expense", "Finance", `${input.expense_type}: ${input.title} (${price} ETB)`);
      notifySuccess("Expense updated.");
      return true;
    },
    [expenses, addAuditLog]
  );

  const deleteExpense = useCallback(
    (id: string): boolean => {
      const exp = expenses.find((e) => e.id === id);
      if (!exp) return false;
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      if (exp.linked_vat_purchase_id) {
        setVatPurchases((prev) =>
          prev.map((vp) => {
            if (vp.id !== exp.linked_vat_purchase_id) return vp;
            const clearReturn = vp.linked_expense_id === exp.id;
            const clearPurchase = vp.linked_purchase_expense_id === exp.id;
            return {
              ...vp,
              ...(clearReturn || (!clearPurchase && vp.linked_expense_id)
                ? { linked_expense_id: undefined }
                : {}),
              ...(clearPurchase
                ? { linked_purchase_expense_id: undefined, is_expense: false }
                : {}),
            };
          })
        );
      }
      addAuditLog("Delete Expense", "Finance", `Deleted expense: ${exp.title} (${exp.price} ETB)`);
      notifySuccess("Expense deleted.");
      return true;
    },
    [expenses, addAuditLog]
  );

  // GOVERNMENT TAX & VAT LEDGER:
  const addVatPurchase = useCallback(
    (input: Omit<VatPurchaseRecord, "id" | "created_at">): boolean => {
      const beforeVat = Number(input.before_vat_amount) || 0;
      if (beforeVat <= 0) {
        notifyError("Before-VAT purchase amount must be greater than 0.");
        return false;
      }
      if (!input.supplier_name.trim() || !input.material_or_service.trim()) {
        notifyError("Supplier name and material/service description are required.");
        return false;
      }
      const id = "vatp-" + Math.random().toString(36).substring(2, 9);
      const vatAmount = Math.round((Number(input.vat_amount) || 0) * 100) / 100;
      const whtAmount = Math.round((Number(input.wht_amount) || 0) * 100) / 100;
      const totalAmount = Math.round((Number(input.total_amount) || 0) * 100) / 100;
      const withWht = Boolean(input.with_wht);
      const returnEnabled = Boolean(input.return_enabled);
      const vatPct = returnEnabled
        ? Math.max(0, Math.min(100, Number(input.vat_deduction_pct) || 0))
        : 0;
      const vatDeductionAmount = returnEnabled
        ? Math.round(vatAmount * (vatPct / 100) * 100) / 100
        : 0;
      const netPaid = Math.max(0, Math.round((totalAmount - (withWht ? whtAmount : 0)) * 100) / 100);
      const returnedAmount = returnEnabled
        ? Math.max(0, Math.round((netPaid - vatDeductionAmount) * 100) / 100)
        : 0;
      const returnAccount = returnEnabled
        ? input.return_account?.trim() || "Cash"
        : undefined;

      const isExpense = Boolean(input.is_expense);
      const rawExpenseType = input.expense_type;
      const purchaseExpenseType: ExpenseRecord["expense_type"] =
        rawExpenseType && rawExpenseType !== "% of VAT" ? rawExpenseType : "Other";
      const purchaseExpenseDesc =
        (input.expense_description || "").trim() || input.material_or_service.trim();

      let linkedExpenseId: string | undefined;
      let linkedPurchaseExpenseId: string | undefined;
      const nowIso = new Date().toISOString();
      const expensesToAdd: ExpenseRecord[] = [];

      if (returnEnabled && vatDeductionAmount > 0) {
        linkedExpenseId = "exp-" + Math.random().toString(36).substring(2, 9);
        const vatExpenseRecord: ExpenseRecord = {
          id: linkedExpenseId,
          date: input.date,
          expense_type: "% of VAT",
          title: `${vatPct}% of VAT — ${input.material_or_service.trim()}`,
          price: vatDeductionAmount,
          paid_to: input.supplier_name.trim(),
          payment_method: "Deducted from VAT Return",
          receipt_no: input.invoice_no.trim() || undefined,
          notes: `Deducted ${vatPct}% of Br ${vatAmount.toLocaleString()} VAT · Returned Br ${returnedAmount.toLocaleString()} to ${returnAccount}`,
          linked_vat_purchase_id: id,
          created_at: nowIso,
        };
        expensesToAdd.push(vatExpenseRecord);
      }

      if (isExpense && netPaid > 0) {
        linkedPurchaseExpenseId = "exp-" + Math.random().toString(36).substring(2, 9);
        const purchaseExpenseRecord: ExpenseRecord = {
          id: linkedPurchaseExpenseId,
          date: input.date,
          expense_type: purchaseExpenseType,
          title: purchaseExpenseDesc,
          price: netPaid,
          paid_to: input.supplier_name.trim(),
          payment_method: input.payment_method?.trim() || "Cash",
          receipt_no: input.invoice_no.trim() || undefined,
          notes: input.notes?.trim() || undefined,
          linked_vat_purchase_id: id,
          created_at: nowIso,
        };
        expensesToAdd.push(purchaseExpenseRecord);
      }

      if (expensesToAdd.length > 0) {
        setExpenses((prev) => [...expensesToAdd, ...prev]);
      }

      const record: VatPurchaseRecord = {
        ...input,
        id,
        supplier_name: input.supplier_name.trim(),
        supplier_tin: input.supplier_tin?.trim() || undefined,
        invoice_no: input.invoice_no.trim(),
        material_or_service: input.material_or_service.trim(),
        before_vat_amount: Math.round(beforeVat * 100) / 100,
        vat_amount: vatAmount,
        with_wht: withWht,
        wht_amount: whtAmount,
        total_amount: totalAmount,
        payment_method: input.payment_method?.trim() || "Cash",
        return_enabled: returnEnabled,
        return_account: returnAccount,
        vat_deduction_pct: returnEnabled ? vatPct : undefined,
        vat_deduction_amount: returnEnabled ? vatDeductionAmount : undefined,
        returned_amount: returnEnabled ? returnedAmount : undefined,
        linked_expense_id: linkedExpenseId,
        is_expense: isExpense,
        expense_type: isExpense ? purchaseExpenseType : undefined,
        expense_description: isExpense ? purchaseExpenseDesc : undefined,
        linked_purchase_expense_id: linkedPurchaseExpenseId,
        created_at: nowIso,
      };
      setVatPurchases((prev) => [record, ...prev]);
      addAuditLog(
        "Add VAT Purchase",
        "Tax Ledger",
        returnEnabled
          ? `${record.supplier_name} (${record.invoice_no}) — Input VAT: Br ${record.vat_amount} | Returned Br ${returnedAmount} to ${returnAccount} (${vatPct}% VAT Expense: Br ${vatDeductionAmount})`
          : isExpense
          ? `${record.supplier_name} (${record.invoice_no}) — Input VAT: Br ${record.vat_amount} · Expense (${purchaseExpenseType}): ${purchaseExpenseDesc}`
          : `${record.supplier_name} (${record.invoice_no}) — Input VAT: Br ${record.vat_amount}`
      );
      notifySuccess(
        returnEnabled && vatDeductionAmount > 0
          ? `VAT purchase recorded. Br ${returnedAmount.toLocaleString()} returned to ${returnAccount} and Br ${vatDeductionAmount.toLocaleString()} logged as % of VAT expense.`
          : isExpense
          ? `VAT purchase recorded and logged to Expenses (${purchaseExpenseType}: ${purchaseExpenseDesc}).`
          : "VAT purchase recorded."
      );
      return true;
    },
    [addAuditLog]
  );

  const deleteVatPurchase = useCallback(
    (id: string): boolean => {
      const found = vatPurchases.find((v) => v.id === id);
      if (!found) return false;
      setVatPurchases((prev) => prev.filter((v) => v.id !== id));
      setExpenses((prev) =>
        prev.filter(
          (e) =>
            e.linked_vat_purchase_id !== id &&
            (!found.linked_expense_id || e.id !== found.linked_expense_id) &&
            (!found.linked_purchase_expense_id || e.id !== found.linked_purchase_expense_id)
        )
      );
      addAuditLog("Delete VAT Purchase", "Tax Ledger", `Removed purchase ${found.invoice_no} (${found.supplier_name})`);
      notifySuccess("VAT purchase deleted.");
      return true;
    },
    [vatPurchases, addAuditLog]
  );

  const addPayrollTax = useCallback(
    (input: Omit<PayrollTaxRecord, "id" | "created_at">): boolean => {
      const payable = Number(input.total_payable) || 0;
      if (payable <= 0) {
        notifyError("Payroll tax payable amount must be greater than 0.");
        return false;
      }
      if (!input.period.trim()) {
        notifyError("Tax period is required.");
        return false;
      }
      const id = "ptax-" + Math.random().toString(36).substring(2, 9);
      const record: PayrollTaxRecord = {
        ...input,
        id,
        period: input.period.trim(),
        department_or_group: input.department_or_group.trim() || "All Staff",
        total_payable: Math.round(payable * 100) / 100,
        status: input.status || "Declared & Unpaid",
        created_at: new Date().toISOString(),
      };
      setPayrollTaxes((prev) => [record, ...prev]);
      addAuditLog("Record Payroll Tax", "Tax Ledger", `${record.period} — Br ${record.total_payable}`);
      notifySuccess("Payroll tax recorded.");
      return true;
    },
    [addAuditLog]
  );

  const togglePayrollTaxStatus = useCallback(
    (id: string): boolean => {
      const found = payrollTaxes.find((p) => p.id === id);
      if (!found) return false;
      const nextStatus: PayrollTaxRecord["status"] =
        found.status === "Declared & Unpaid" ? "Paid to Revenue Bureau" : "Declared & Unpaid";
      setPayrollTaxes((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status: nextStatus } : p))
      );
      addAuditLog("Update Payroll Tax Status", "Tax Ledger", `${found.period} marked as ${nextStatus}`);
      notifySuccess(`Payroll tax marked as ${nextStatus}.`);
      return true;
    },
    [payrollTaxes, addAuditLog]
  );

  const deletePayrollTax = useCallback(
    (id: string): boolean => {
      const found = payrollTaxes.find((p) => p.id === id);
      if (!found) return false;
      setPayrollTaxes((prev) => prev.filter((p) => p.id !== id));
      addAuditLog("Delete Payroll Tax", "Tax Ledger", `Removed payroll tax entry for ${found.period}`);
      notifySuccess("Payroll tax record deleted.");
      return true;
    },
    [payrollTaxes, addAuditLog]
  );

  const addTaxSettlement = useCallback(
    (input: Omit<TaxSettlementRecord, "id" | "created_at">): boolean => {
      const amount = Number(input.amount_paid) || 0;
      if (amount <= 0) {
        notifyError("Settlement amount paid must be greater than 0.");
        return false;
      }
      const id = "tset-" + Math.random().toString(36).substring(2, 9);
      const record: TaxSettlementRecord = {
        ...input,
        id,
        amount_paid: Math.round(amount * 100) / 100,
        tax_period: input.tax_period.trim() || "Current Period",
        reference_no: input.reference_no.trim() || "ERCA-RCPT",
        created_at: new Date().toISOString(),
      };
      setTaxSettlements((prev) => [record, ...prev]);
      addAuditLog(
        "Pay Tax Settlement",
        "Tax Ledger",
        `${record.tax_type} (${record.tax_period}) — Br ${record.amount_paid} via ${record.payment_method}`
      );
      notifySuccess("Tax settlement recorded.");
      return true;
    },
    [addAuditLog]
  );

  const updateTaxSettlement = useCallback(
    (
      id: string,
      updates: Partial<Omit<TaxSettlementRecord, "id" | "created_at">>
    ): boolean => {
      const existing = taxSettlements.find((s) => s.id === id);
      if (!existing) {
        notifyError("Tax settlement record not found.");
        return false;
      }
      const nextAmount =
        updates.amount_paid !== undefined
          ? Math.round((Number(updates.amount_paid) || 0) * 100) / 100
          : existing.amount_paid;
      if (nextAmount <= 0) {
        notifyError("Settlement amount paid must be greater than 0.");
        return false;
      }
      const updated: TaxSettlementRecord = {
        ...existing,
        ...updates,
        id: existing.id,
        created_at: existing.created_at,
        amount_paid: nextAmount,
        tax_period:
          updates.tax_period !== undefined
            ? updates.tax_period.trim() || existing.tax_period
            : existing.tax_period,
        reference_no:
          updates.reference_no !== undefined
            ? updates.reference_no.trim() || existing.reference_no
            : existing.reference_no,
      };
      setTaxSettlements((prev) => prev.map((s) => (s.id === id ? updated : s)));
      addAuditLog(
        "Edit Tax Settlement",
        "Tax Ledger",
        `Updated settlement ${updated.reference_no} (${updated.tax_type}): Br ${nextAmount.toLocaleString()}`
      );
      notifySuccess("Tax settlement updated.");
      return true;
    },
    [taxSettlements, addAuditLog]
  );

  const deleteTaxSettlement = useCallback(
    (id: string): boolean => {
      const found = taxSettlements.find((s) => s.id === id);
      if (!found) return false;
      setTaxSettlements((prev) => prev.filter((s) => s.id !== id));
      addAuditLog("Delete Tax Settlement", "Tax Ledger", `Removed settlement ${found.reference_no}`);
      notifySuccess("Tax settlement deleted.");
      return true;
    },
    [taxSettlements, addAuditLog]
  );

  const addManualVatSale = useCallback(
    (input: Omit<ManualVatSaleRecord, "id" | "created_at">): boolean => {
      const beforeVat = Number(input.before_vat_amount) || 0;
      if (beforeVat <= 0) {
        notifyError("Before-VAT sales amount must be greater than 0.");
        return false;
      }
      if (!input.customer_name.trim()) {
        notifyError("Customer name is required.");
        return false;
      }
      const id = "mvat-" + Math.random().toString(36).substring(2, 9);
      const record: ManualVatSaleRecord = {
        ...input,
        id,
        invoice_no: input.invoice_no.trim(),
        customer_name: input.customer_name.trim(),
        customer_tin: input.customer_tin?.trim() || undefined,
        before_vat_amount: Math.round(beforeVat * 100) / 100,
        with_vat: Boolean(input.with_vat),
        vat_amount: Math.round((Number(input.vat_amount) || 0) * 100) / 100,
        with_wht: Boolean(input.with_wht),
        wht_amount: Math.round((Number(input.wht_amount) || 0) * 100) / 100,
        total_amount: Math.round((Number(input.total_amount) || 0) * 100) / 100,
        deposit_account: input.deposit_account?.trim() || "Cash",
        created_at: new Date().toISOString(),
      };
      setManualVatSales((prev) => [record, ...prev]);
      addAuditLog(
        "Add Manual VAT Sale",
        "Tax Ledger",
        `${record.customer_name} (${record.invoice_no}) — VAT: Br ${record.vat_amount}`
      );
      notifySuccess("Manual VAT sale recorded.");
      return true;
    },
    [addAuditLog]
  );

  const deleteManualVatSale = useCallback(
    (id: string): boolean => {
      const found = manualVatSales.find((m) => m.id === id);
      if (!found) return false;
      setManualVatSales((prev) => prev.filter((m) => m.id !== id));
      addAuditLog("Delete Manual VAT Sale", "Tax Ledger", `Removed manual VAT sale ${found.invoice_no}`);
      notifySuccess("Manual VAT sale deleted.");
      return true;
    },
    [manualVatSales, addAuditLog]
  );

  const updateTaxLedgerFsNumbers = useCallback(
    (
      updates: Array<{
        targetKind: "sale" | "batch" | "order" | "manual" | "vat-purchase";
        targetIds: string[];
        field: "fs_no" | "wht_fs_no";
        value: string;
      }>
    ): boolean => {
      if (!updates || updates.length === 0) return false;

      const saleFieldPatch = new Map<string, { fs_no?: string; wht_fs_no?: string }>();
      const orderFieldPatch = new Map<string, { fs_no?: string; wht_fs_no?: string }>();
      const manualFieldPatch = new Map<string, { fs_no?: string; wht_fs_no?: string }>();
      const vatPurFieldPatch = new Map<string, { fs_no?: string; wht_fs_no?: string }>();

      for (const u of updates) {
        const trimmed = u.value.trim();
        const stored =
          u.field === "fs_no" && trimmed.toUpperCase() === "FS 000000"
            ? ""
            : trimmed;

        for (const tid of u.targetIds) {
          if (u.targetKind === "sale" || u.targetKind === "batch") {
            const cur = saleFieldPatch.get(tid) || {};
            cur[u.field] = stored;
            saleFieldPatch.set(tid, cur);
          } else if (u.targetKind === "order") {
            const cur = orderFieldPatch.get(tid) || {};
            cur[u.field] = stored;
            orderFieldPatch.set(tid, cur);
          } else if (u.targetKind === "manual") {
            const cur = manualFieldPatch.get(tid) || {};
            cur[u.field] = stored;
            manualFieldPatch.set(tid, cur);
          } else if (u.targetKind === "vat-purchase") {
            const cur = vatPurFieldPatch.get(tid) || {};
            cur[u.field] = stored;
            vatPurFieldPatch.set(tid, cur);
          }
        }
      }

      if (saleFieldPatch.size > 0) {
        setSales((prev) =>
          prev.map((s) => {
            const patch = saleFieldPatch.get(s.id);
            if (!patch) return s;
            return {
              ...s,
              ...(patch.fs_no !== undefined ? { fs_no: patch.fs_no || undefined } : {}),
              ...(patch.wht_fs_no !== undefined ? { wht_fs_no: patch.wht_fs_no || undefined } : {}),
            };
          })
        );
      }

      if (saleFieldPatch.size > 0 || orderFieldPatch.size > 0) {
        setOrders((prev) =>
          prev.map((ord) => {
            const ordPatch = orderFieldPatch.get(ord.id);
            let dispatchesChanged = false;
            const nextDispatches = (ord.dispatches || []).map((d) => {
              const sPatch = d.created_sale_id ? saleFieldPatch.get(d.created_sale_id) : undefined;
              if (!sPatch) return d;
              dispatchesChanged = true;
              return {
                ...d,
                ...(sPatch.fs_no !== undefined ? { fs_no: sPatch.fs_no || undefined } : {}),
                ...(sPatch.wht_fs_no !== undefined ? { wht_fs_no: sPatch.wht_fs_no || undefined } : {}),
              };
            });

            if (!ordPatch && !dispatchesChanged) return ord;
            return {
              ...ord,
              ...(ordPatch?.fs_no !== undefined ? { fs_no: ordPatch.fs_no || undefined } : {}),
              ...(ordPatch?.wht_fs_no !== undefined ? { wht_fs_no: ordPatch.wht_fs_no || undefined } : {}),
              ...(dispatchesChanged ? { dispatches: nextDispatches } : {}),
            };
          })
        );
      }

      if (manualFieldPatch.size > 0) {
        setManualVatSales((prev) =>
          prev.map((ms) => {
            const patch = manualFieldPatch.get(ms.id);
            if (!patch) return ms;
            return {
              ...ms,
              ...(patch.fs_no !== undefined ? { fs_no: patch.fs_no || undefined } : {}),
              ...(patch.wht_fs_no !== undefined ? { wht_fs_no: patch.wht_fs_no || undefined } : {}),
            };
          })
        );
      }

      if (vatPurFieldPatch.size > 0) {
        setVatPurchases((prev) =>
          prev.map((vp) => {
            const patch = vatPurFieldPatch.get(vp.id);
            if (!patch) return vp;
            return {
              ...vp,
              ...(patch.fs_no !== undefined ? { fs_no: patch.fs_no || undefined } : {}),
              ...(patch.wht_fs_no !== undefined ? { wht_fs_no: patch.wht_fs_no || undefined } : {}),
            };
          })
        );
      }

      const first = updates[0];
      addAuditLog(
        "Update Tax Ledger FS No",
        "Tax Ledger",
        `Updated ${updates.length} ${first.field === "wht_fs_no" ? "WHT" : "VAT"} FS number(s) (starting ${first.value || "empty"})`
      );
      return true;
    },
    [addAuditLog]
  );

  // INTERNAL CASH <-> BANK, BANK <-> BANK TRANSFERS & DIRECT ACCOUNT DEPOSITS:
  const addInternalTransfer = useCallback(
    (input: Omit<InternalTransferRecord, "id" | "created_at">): boolean => {
      const amount = Math.round((Number(input.amount) || 0) * 100) / 100;
      if (amount <= 0) {
        notifyError("Amount must be greater than 0.");
        return false;
      }
      const isDeposit = input.entry_type === "deposit";
      const toAccount = String(input.to_account || "").trim();
      const fromAccount = isDeposit
        ? String(input.from_account || "").trim() || EXTERNAL_DEPOSIT_SOURCE
        : String(input.from_account || "").trim();

      if (!toAccount) {
        notifyError("Destination account is required.");
        return false;
      }
      if (!isDeposit && !fromAccount) {
        notifyError("Both source and destination accounts are required.");
        return false;
      }
      if (!isDeposit && fromAccount.toLowerCase() === toAccount.toLowerCase()) {
        notifyError("Source and destination accounts cannot be identical.");
        return false;
      }

      const id = (isDeposit ? "dep-" : "itr-") + Math.random().toString(36).substring(2, 9);
      const record: InternalTransferRecord = {
        ...input,
        id,
        entry_type: isDeposit ? "deposit" : "transfer",
        from_account: fromAccount,
        to_account: toAccount,
        amount,
        reference_no: input.reference_no?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        created_at: new Date().toISOString(),
      };
      setInternalTransfers((prev) => [record, ...prev]);
      if (isDeposit) {
        addAuditLog(
          "Account Deposit",
          "Finance",
          `Deposited Br ${amount.toLocaleString()} to ${record.to_account} (${record.from_account})`
        );
        notifySuccess(`Deposit of Br ${amount.toLocaleString()} recorded to ${record.to_account}.`);
      } else {
        addAuditLog(
          "Internal Transfer",
          "Finance",
          `${record.from_account} -> ${record.to_account} (Br ${amount.toLocaleString()})`
        );
        notifySuccess(`Transfer of Br ${amount.toLocaleString()} recorded (${record.from_account} → ${record.to_account}).`);
      }
      return true;
    },
    [addAuditLog]
  );

  const updateInternalTransfer = useCallback(
    (
      id: string,
      updates: Partial<Omit<InternalTransferRecord, "id" | "created_at">>
    ): boolean => {
      const existing = internalTransfers.find((t) => t.id === id);
      if (!existing) {
        notifyError("Transfer record not found.");
        return false;
      }
      const nextAmount =
        updates.amount !== undefined
          ? Math.round((Number(updates.amount) || 0) * 100) / 100
          : existing.amount;
      if (nextAmount <= 0) {
        notifyError("Amount must be greater than 0.");
        return false;
      }
      const nextType = updates.entry_type ?? existing.entry_type;
      const isDeposit = nextType === "deposit";
      const toAccount = String(updates.to_account ?? existing.to_account ?? "").trim();
      const fromAccount = isDeposit
        ? String(updates.from_account ?? existing.from_account ?? "").trim() || EXTERNAL_DEPOSIT_SOURCE
        : String(updates.from_account ?? existing.from_account ?? "").trim();

      if (!toAccount) {
        notifyError("Destination account is required.");
        return false;
      }
      if (!isDeposit && !fromAccount) {
        notifyError("Both source and destination accounts are required.");
        return false;
      }
      if (!isDeposit && fromAccount.toLowerCase() === toAccount.toLowerCase()) {
        notifyError("Source and destination accounts cannot be identical.");
        return false;
      }

      const updated: InternalTransferRecord = {
        ...existing,
        ...updates,
        id: existing.id,
        created_at: existing.created_at,
        entry_type: nextType,
        from_account: fromAccount,
        to_account: toAccount,
        amount: nextAmount,
        reference_no:
          updates.reference_no !== undefined
            ? updates.reference_no?.trim() || undefined
            : existing.reference_no,
        notes:
          updates.notes !== undefined
            ? updates.notes?.trim() || undefined
            : existing.notes,
      };

      setInternalTransfers((prev) => prev.map((t) => (t.id === id ? updated : t)));
      addAuditLog(
        "Update Internal Transfer",
        "Finance",
        `${updated.from_account} -> ${updated.to_account} (Br ${nextAmount.toLocaleString()})`
      );
      notifySuccess(`Transfer updated (${updated.from_account} → ${updated.to_account}).`);
      return true;
    },
    [internalTransfers, addAuditLog]
  );

  const deleteInternalTransfer = useCallback(
    (id: string): boolean => {
      const found = internalTransfers.find((t) => t.id === id);
      if (!found) return false;
      setInternalTransfers((prev) => prev.filter((t) => t.id !== id));
      const isDeposit = found.entry_type === "deposit";
      addAuditLog(
        isDeposit ? "Delete Account Deposit" : "Delete Internal Transfer",
        "Finance",
        `Removed ${isDeposit ? "deposit" : "transfer"} ${found.from_account} -> ${found.to_account} (${found.amount} ETB)`
      );
      notifySuccess(isDeposit ? "Deposit deleted." : "Internal transfer deleted.");
      return true;
    },
    [internalTransfers, addAuditLog]
  );

  const hiddenBankStatementIds = useMemo(
    () =>
      Array.isArray(company.hidden_bank_statement_ids)
        ? company.hidden_bank_statement_ids
        : [],
    [company.hidden_bank_statement_ids]
  );

  const hideBankStatementEntry = useCallback(
    (entryId: string, summaryLabel?: string) => {
      const cleanId = String(entryId || "").trim();
      if (!cleanId) return;
      setCompany((prev) => {
        const existing = Array.isArray(prev.hidden_bank_statement_ids)
          ? prev.hidden_bank_statement_ids
          : [];
        if (existing.includes(cleanId)) return prev;
        const updated: CompanySettings = {
          ...prev,
          hidden_bank_statement_ids: [...existing, cleanId],
        };
        persistItem("company_settings", "default", updated);
        return updated;
      });
      addAuditLog(
        "Remove Bank Statement Entry",
        "Finance",
        `Removed bank statement line ${summaryLabel || cleanId} without changing paid status`
      );
      notifySuccess("Removed from Bank Statement without changing paid status.");
    },
    [persistItem, addAuditLog]
  );

  const hideBankStatementEntriesBulk = useCallback(
    (entryIds: string[], summaryLabel?: string) => {
      const cleanIds = Array.from(
        new Set(entryIds.map((id) => String(id || "").trim()).filter(Boolean))
      );
      if (cleanIds.length === 0) return;
      const existingSet = new Set(hiddenBankStatementIds);
      const newIds = cleanIds.filter((id) => !existingSet.has(id));
      if (newIds.length === 0) return;
      setCompany((prev) => {
        const existing = Array.isArray(prev.hidden_bank_statement_ids)
          ? prev.hidden_bank_statement_ids
          : [];
        const prevSet = new Set(existing);
        const toAdd = cleanIds.filter((id) => !prevSet.has(id));
        if (toAdd.length === 0) return prev;
        const updated: CompanySettings = {
          ...prev,
          hidden_bank_statement_ids: [...existing, ...toAdd],
        };
        persistItem("company_settings", "default", updated);
        return updated;
      });
      addAuditLog(
        "Bulk Remove Bank Statement Entries",
        "Finance",
        `Removed ${newIds.length} bank statement ${newIds.length === 1 ? "line" : "lines"}${
          summaryLabel ? ` (${summaryLabel})` : ""
        } without changing paid status`
      );
      notifySuccess(
        `Removed ${newIds.length} ${newIds.length === 1 ? "entry" : "entries"} from Bank Statement without changing paid status.`
      );
    },
    [hiddenBankStatementIds, persistItem, addAuditLog]
  );

  const restoreBankStatementEntry = useCallback(
    (entryId: string) => {
      const cleanId = String(entryId || "").trim();
      if (!cleanId) return;
      setCompany((prev) => {
        const existing = Array.isArray(prev.hidden_bank_statement_ids)
          ? prev.hidden_bank_statement_ids
          : [];
        if (!existing.includes(cleanId)) return prev;
        const updated: CompanySettings = {
          ...prev,
          hidden_bank_statement_ids: existing.filter((id) => id !== cleanId),
        };
        persistItem("company_settings", "default", updated);
        return updated;
      });
      notifySuccess("Bank statement entry restored.");
    },
    [persistItem]
  );

  const restoreAllBankStatementEntries = useCallback(() => {
    setCompany((prev) => {
      const updated: CompanySettings = {
        ...prev,
        hidden_bank_statement_ids: [],
      };
      persistItem("company_settings", "default", updated);
      return updated;
    });
    notifySuccess("All removed bank statement entries restored.");
  }, [persistItem]);

  // PUMICE STOCK LEDGER ENTRIES (Opening Stock, Production Usage, Manual Adjustment):
  const addPumiceStockEntry = useCallback(
    (entry: {
      date: string;
      type: "Opening Stock" | "Production Usage" | "Adjustment";
      quantity_trucks: number;
      notes?: string;
    }): boolean => {
      const rawQty = Number(entry.quantity_trucks) || 0;
      if (rawQty === 0) {
        notifyError("Trucks / trips quantity cannot be zero.");
        return false;
      }
      const signedQty =
        entry.type === "Production Usage"
          ? -Math.abs(rawQty)
          : entry.type === "Opening Stock"
          ? Math.abs(rawQty)
          : rawQty;
      const id = "ptx-" + Math.random().toString(36).substring(2, 9);
      const tx: PumiceStockTransaction = {
        id,
        date: entry.date,
        type: entry.type,
        quantity_trucks: signedQty,
        notes: entry.notes?.trim() || undefined,
        created_at: new Date().toISOString(),
      };
      setPumiceTransactions((prev) => [tx, ...prev]);
      addAuditLog(
        `Pumice ${entry.type}`,
        "Materials",
        `${signedQty >= 0 ? "+" : ""}${signedQty} trucks (${entry.notes || entry.type})`
      );
      notifySuccess(`Pumice ${entry.type.toLowerCase()} recorded (${signedQty >= 0 ? "+" : ""}${signedQty} trucks).`);
      return true;
    },
    [addAuditLog]
  );

  const deletePumiceStockEntry = useCallback(
    (id: string): boolean => {
      const found = pumiceTransactions.find((t) => t.id === id);
      if (!found) return false;
      if (found.type === "Purchase" && found.ref_id) {
        notifyError("Delete the linked Pumice Purchase record instead.");
        return false;
      }
      setPumiceTransactions((prev) => prev.filter((t) => t.id !== id));
      addAuditLog("Delete Pumice Entry", "Materials", `Removed pumice ${found.type} (${found.quantity_trucks} trucks)`);
      notifySuccess("Pumice stock entry deleted.");
      return true;
    },
    [pumiceTransactions, addAuditLog]
  );

  // LABOUR:
  const updateLabourRate = useCallback(
    (id: string, rate: Partial<LabourRate>) => {
      setLabourRates((prev) =>
        prev.map((r) => {
          if (r.id === id) {
            const updated = { ...r, ...rate };
            persistItem("labour_rates", id, updated);
            return updated;
          }
          return r;
        })
      );
      notifySuccess("Labour rate updated.");
    },
    [persistItem]
  );

  const addLabourRate = useCallback(
    (rate: Omit<LabourRate, "id">) => {
      const id = "lr-" + Math.random().toString(36).substring(2, 7);
      const newRate: LabourRate = { ...rate, id };
      setLabourRates((prev) => [...prev, newRate]);
      persistItem("labour_rates", id, newRate);
      notifySuccess(`Labour category "${rate.rate_type}" added.`);
    },
    [persistItem]
  );

  const deleteLabourRate = useCallback(
    (id: string) => {
      setLabourRates((prev) => prev.filter((r) => r.id !== id));
      removeItem("labour_rates", id);
      notifySuccess("Labour category removed.");
    },
    [removeItem]
  );

  const resetLabourRatesToDefault = useCallback(() => {
    setLabourRates(DEFAULT_LABOUR_RATES);
    DEFAULT_LABOUR_RATES.forEach((r) => {
      persistItem("labour_rates", r.id, r);
    });
    notifySuccess("Restored all standard labour rate categories.");
  }, [persistItem]);

  const addLabourPayment = useCallback(
    (input: Omit<LabourPayment, "id" | "created_at"> & { total_amount?: number }): boolean => {
      const units = Number(input.quantity_or_units) || 1;
      const rate = Number(input.unit_rate) || (input.total_amount ?? 0);
      const total = input.total_amount !== undefined && input.total_amount > 0 ? input.total_amount : units * rate;
      if (total <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }
      const id = "lp-" + Math.random().toString(36).substring(2, 9);
      const voucherNo = (input.voucher_no || "").trim() || getNextLabourVoucherCode(labourPayments);
      const record: LabourPayment = {
        ...input,
        id,
        voucher_no: voucherNo,
        quantity_or_units: units,
        unit_rate: rate,
        total_amount: total,
        created_at: new Date().toISOString(),
      };
      setLabourPayments((prev) => [record, ...prev]);
      addAuditLog("Labour Payment", "Finance", `Paid ${total} ETB (${voucherNo}) to ${input.worker_name} for ${input.labour_rate_type}`);
      notifySuccess(`Payment of ${total.toLocaleString()} ETB issued (${voucherNo}).`);
      return true;
    },
    [labourPayments, addAuditLog]
  );

  const updateLabourPayment = useCallback(
    (
      id: string,
      updates: Partial<Omit<LabourPayment, "id" | "created_at">>
    ): boolean => {
      const existing = labourPayments.find((lp) => lp.id === id);
      if (!existing) {
        notifyError("Labour payment record not found.");
        return false;
      }
      const nextTotal =
        updates.total_amount !== undefined
          ? Math.round((Number(updates.total_amount) || 0) * 100) / 100
          : existing.total_amount;
      if (nextTotal <= 0) {
        notifyError("Payment amount must be greater than 0.");
        return false;
      }
      const updated: LabourPayment = {
        ...existing,
        ...updates,
        id: existing.id,
        created_at: existing.created_at,
        total_amount: nextTotal,
        worker_name:
          updates.worker_name !== undefined
            ? updates.worker_name.trim() || existing.worker_name
            : existing.worker_name,
      };
      setLabourPayments((prev) => prev.map((lp) => (lp.id === id ? updated : lp)));
      addAuditLog(
        "Edit Labour Payment",
        "Finance",
        `Updated labour voucher ${updated.voucher_no || id} (${updated.worker_name}): Br ${nextTotal.toLocaleString()}`
      );
      notifySuccess("Labour payment updated.");
      return true;
    },
    [labourPayments, addAuditLog]
  );

  const deleteLabourPayment = useCallback(
    (id: string): boolean => {
      setLabourPayments((prev) => prev.filter((lp) => lp.id !== id));
      notifySuccess("Labour payment voucher deleted.");
      return true;
    },
    []
  );

  const deleteReceiptsAndPaymentsBulk = useCallback(
    (
      items: Array<{
        kind: "customer-receipt" | "supplier-payment" | "expense" | "labour-payment" | "tax-settlement";
        id: string;
      }>
    ): boolean => {
      if (!Array.isArray(items) || items.length === 0) return false;

      const customerIds = new Set<string>();
      const supplierIds = new Set<string>();
      const expenseIds = new Set<string>();
      const labourIds = new Set<string>();
      const taxIds = new Set<string>();

      for (const item of items) {
        if (!item?.id) continue;
        if (item.kind === "customer-receipt") customerIds.add(item.id);
        else if (item.kind === "supplier-payment") supplierIds.add(item.id);
        else if (item.kind === "expense") expenseIds.add(item.id);
        else if (item.kind === "labour-payment") labourIds.add(item.id);
        else if (item.kind === "tax-settlement") taxIds.add(item.id);
      }

      let deletedCount = 0;

      if (customerIds.size > 0) {
        const removedCustomer = payments.filter((p) => customerIds.has(p.id));
        if (removedCustomer.length > 0) {
          deletedCount += removedCustomer.length;
          const nextPayments = payments.filter((p) => !customerIds.has(p.id));
          setPayments(nextPayments);
          const affectedSaleIds = new Set(removedCustomer.map((p) => p.sale_id).filter(Boolean));
          if (affectedSaleIds.size > 0) {
            const saleTotals = new Map<string, number>();
            affectedSaleIds.forEach((sid) => {
              const total =
                Math.round(
                  nextPayments
                    .filter((p) => p.sale_id === sid)
                    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0) * 100
                ) / 100;
              saleTotals.set(sid, total);
            });
            setOrders((prev) =>
              prev.map((ord) => {
                if (!ord.dispatches?.some((d) => d.created_sale_id && affectedSaleIds.has(d.created_sale_id))) {
                  return ord;
                }
                return {
                  ...ord,
                  dispatches: ord.dispatches.map((d) =>
                    d.created_sale_id && affectedSaleIds.has(d.created_sale_id)
                      ? { ...d, paid_amount: saleTotals.get(d.created_sale_id) ?? 0 }
                      : d
                  ),
                };
              })
            );
          }
        }
      }

      if (supplierIds.size > 0) {
        const removedSupplier = supplierPayments.filter((sp) => supplierIds.has(sp.id));
        if (removedSupplier.length > 0) {
          deletedCount += removedSupplier.length;
          const nextSupplierPayments = supplierPayments.filter((sp) => !supplierIds.has(sp.id));
          setSupplierPayments(nextSupplierPayments);
          const affectedPurchaseIds = new Set(
            removedSupplier.map((sp) => sp.purchase_id).filter((pid): pid is string => Boolean(pid))
          );
          if (affectedPurchaseIds.size > 0) {
            const purchaseTotals = new Map<string, number>();
            affectedPurchaseIds.forEach((pid) => {
              const sum =
                Math.round(
                  nextSupplierPayments
                    .filter((sp) => sp.purchase_id === pid)
                    .reduce((s, sp) => s + (Number(sp.amount) || 0), 0) * 100
                ) / 100;
              purchaseTotals.set(pid, sum);
            });
            setMaterialPurchases((prev) =>
              prev.map((mp) => {
                if (!affectedPurchaseIds.has(mp.id)) return mp;
                const sumForPurchase = purchaseTotals.get(mp.id) ?? 0;
                const status: "Paid" | "Partial" | "Credit" =
                  mp.total_price - sumForPurchase <= 0.01
                    ? "Paid"
                    : sumForPurchase > 0
                    ? "Partial"
                    : "Credit";
                return { ...mp, paid_amount: sumForPurchase, payment_status: status };
              })
            );
            setPumicePurchases((prev) =>
              prev.map((pp) => {
                if (!affectedPurchaseIds.has(pp.id)) return pp;
                const sumForPurchase = purchaseTotals.get(pp.id) ?? 0;
                const status: "Paid" | "Partial" | "Credit" =
                  pp.total_price - sumForPurchase <= 0.01
                    ? "Paid"
                    : sumForPurchase > 0
                    ? "Partial"
                    : "Credit";
                return { ...pp, paid_amount: sumForPurchase, payment_status: status };
              })
            );
          }
        }
      }

      if (expenseIds.size > 0) {
        const removedExpenses = expenses.filter((e) => expenseIds.has(e.id));
        if (removedExpenses.length > 0) {
          deletedCount += removedExpenses.length;
          setExpenses((prev) => prev.filter((e) => !expenseIds.has(e.id)));
          const linkedVatIds = new Set(
            removedExpenses.map((e) => e.linked_vat_purchase_id).filter((id): id is string => Boolean(id))
          );
          if (linkedVatIds.size > 0) {
            setVatPurchases((prev) =>
              prev.map((vp) => {
                if (!linkedVatIds.has(vp.id)) return vp;
                const clearReturn =
                  Boolean(vp.linked_expense_id) && expenseIds.has(vp.linked_expense_id!);
                const clearPurchase =
                  Boolean(vp.linked_purchase_expense_id) &&
                  expenseIds.has(vp.linked_purchase_expense_id!);
                return {
                  ...vp,
                  ...(clearReturn ? { linked_expense_id: undefined } : {}),
                  ...(clearPurchase
                    ? { linked_purchase_expense_id: undefined, is_expense: false }
                    : {}),
                };
              })
            );
          }
        }
      }

      if (labourIds.size > 0) {
        const removedLabour = labourPayments.filter((lp) => labourIds.has(lp.id));
        if (removedLabour.length > 0) {
          deletedCount += removedLabour.length;
          setLabourPayments((prev) => prev.filter((lp) => !labourIds.has(lp.id)));
        }
      }

      if (taxIds.size > 0) {
        const removedTax = taxSettlements.filter((s) => taxIds.has(s.id));
        if (removedTax.length > 0) {
          deletedCount += removedTax.length;
          setTaxSettlements((prev) => prev.filter((s) => !taxIds.has(s.id)));
        }
      }

      if (deletedCount === 0) return false;

      addAuditLog(
        "Bulk Delete Receipts & Payments",
        "Finance",
        `Deleted ${deletedCount} receipt/payment entry${deletedCount === 1 ? "" : " entries"}`
      );
      notifySuccess(`Deleted ${deletedCount} entr${deletedCount === 1 ? "y" : "ies"}.`);
      return true;
    },
    [payments, supplierPayments, expenses, labourPayments, taxSettlements, addAuditLog]
  );

  // CUSTOMERS (case-insensitive & space-normalized deduplication):
  const addCustomer = useCallback(
    (input: Omit<Customer, "id" | "created_at">): Customer => {
      const cleanName = normalizeEntityName(input.name);
      const cleanKey = normalizeEntityKey(cleanName);
      const existing = customers.find((c) => normalizeEntityKey(c.name) === cleanKey);
      if (existing) {
        const patch: Partial<Customer> = {};
        if (!existing.phone && input.phone?.trim()) patch.phone = input.phone.trim();
        if (!existing.tin && input.tin?.trim()) patch.tin = input.tin.trim();
        if (!existing.address && input.address?.trim()) patch.address = input.address.trim();
        if (!existing.truck_plate && input.truck_plate?.trim()) patch.truck_plate = input.truck_plate.trim().toUpperCase();
        if (!existing.driver_name && normalizeEntityName(input.driver_name)) {
          patch.driver_name = normalizeEntityName(input.driver_name);
        }
        if (Object.keys(patch).length > 0) {
          const updated = { ...existing, ...patch };
          setCustomers((prev) => prev.map((c) => (c.id === existing.id ? updated : c)));
          persistItem("customers", existing.id, updated);
          notifySuccess(`Matched existing customer "${existing.name}" and updated missing details.`);
          return updated;
        }
        notifySuccess(`Matched existing customer "${existing.name}".`);
        return existing;
      }

      const id = "cust-" + Math.random().toString(36).substring(2, 9);
      const customer: Customer = {
        ...input,
        name: cleanName || input.name,
        driver_name: normalizeEntityName(input.driver_name) || undefined,
        truck_plate: input.truck_plate?.trim().toUpperCase() || undefined,
        id,
        created_at: new Date().toISOString(),
      };
      setCustomers((prev) => [customer, ...prev]);
      persistItem("customers", id, customer);
      notifySuccess(`Customer ${customer.name} registered.`);
      return customer;
    },
    [customers, persistItem]
  );

  const updateCustomer = useCallback(
    (id: string, c: Partial<Customer>) => {
      const existingCust = customers.find((item) => item.id === id);
      const oldNameKey = existingCust ? normalizeEntityKey(existingCust.name) : "";
      const oldAddressKey = normalizeEntityKey(existingCust?.address);
      const oldPlate = (existingCust?.truck_plate || "").trim().toUpperCase();
      const oldDriverKey = normalizeEntityKey(existingCust?.driver_name);

      const cleanName = c.name !== undefined ? normalizeEntityName(c.name) : undefined;
      const cleanPatch: Partial<Customer> = {
        ...c,
        ...(cleanName ? { name: cleanName } : {}),
        ...(c.phone !== undefined ? { phone: c.phone.trim() } : {}),
        ...(c.tin !== undefined ? { tin: c.tin.trim() || undefined } : {}),
        ...(c.address !== undefined ? { address: c.address.trim() || undefined } : {}),
        ...(c.driver_name !== undefined ? { driver_name: normalizeEntityName(c.driver_name) || undefined } : {}),
        ...(c.truck_plate !== undefined ? { truck_plate: c.truck_plate.trim().toUpperCase() || undefined } : {}),
      };

      const nextName = cleanName || existingCust?.name;
      const nextPhone = c.phone !== undefined ? c.phone.trim() : existingCust?.phone;
      const nextTin = c.tin !== undefined ? (c.tin.trim() || undefined) : existingCust?.tin;
      const nextAddress = c.address !== undefined ? (c.address.trim() || undefined) : existingCust?.address;
      const nextPlate = c.truck_plate !== undefined ? (c.truck_plate.trim().toUpperCase() || undefined) : existingCust?.truck_plate;
      const nextDriver = c.driver_name !== undefined ? (normalizeEntityName(c.driver_name) || undefined) : existingCust?.driver_name;

      setCustomers((prev) =>
        prev.map((item) => {
          if (item.id === id) {
            const updated = { ...item, ...cleanPatch };
            persistItem("customers", id, updated);
            return updated;
          }
          return item;
        })
      );

      setSales((prev) =>
        prev.map((s) => {
          const matchesCustomer =
            s.customer_id === id || (oldNameKey && normalizeEntityKey(s.customer_name) === oldNameKey);
          if (!matchesCustomer) return s;

          const shouldUpdateLocation =
            c.address !== undefined &&
            (!s.delivery_location?.trim() ||
              (oldAddressKey && normalizeEntityKey(s.delivery_location) === oldAddressKey));
          const shouldUpdatePlate =
            c.truck_plate !== undefined &&
            (!s.truck_plate?.trim() || (oldPlate && s.truck_plate.trim().toUpperCase() === oldPlate));
          const shouldUpdateDriver =
            c.driver_name !== undefined &&
            (!s.driver_name?.trim() || (oldDriverKey && normalizeEntityKey(s.driver_name) === oldDriverKey));

          const nextLoc = shouldUpdateLocation ? nextAddress : s.delivery_location;
          return {
            ...s,
            customer_id: id,
            ...(nextName ? { customer_name: nextName } : {}),
            ...(c.phone !== undefined ? { customer_phone: nextPhone || undefined } : {}),
            ...(c.tin !== undefined ? { customer_tin: nextTin } : {}),
            ...(shouldUpdateLocation ? { delivery_location: nextLoc, site_delivery: Boolean(nextLoc) } : {}),
            ...(shouldUpdatePlate ? { truck_plate: nextPlate } : {}),
            ...(shouldUpdateDriver ? { driver_name: nextDriver } : {}),
          };
        })
      );

      setOrders((prev) =>
        prev.map((o) => {
          const matchesCustomer =
            o.customer_id === id || (oldNameKey && normalizeEntityKey(o.customer_name) === oldNameKey);
          if (!matchesCustomer) return o;

          const shouldUpdateLocation =
            c.address !== undefined &&
            (!o.delivery_location?.trim() ||
              (oldAddressKey && normalizeEntityKey(o.delivery_location) === oldAddressKey));

          return {
            ...o,
            customer_id: id,
            ...(nextName ? { customer_name: nextName } : {}),
            ...(c.phone !== undefined ? { customer_phone: nextPhone || "" } : {}),
            ...(c.tin !== undefined ? { customer_tin: nextTin } : {}),
            ...(shouldUpdateLocation ? { delivery_location: nextAddress || "" } : {}),
          };
        })
      );

      // Sync centralized Proforma Invoices, Official Letters, and Supply Agreements state
      setProformaInvoices((prev) =>
        prev.map((p) => {
          const matches =
            p.customer_id === id || (oldNameKey && normalizeEntityKey(p.customer_name) === oldNameKey);
          if (!matches) return p;
          const shouldUpdateLoc =
            c.address !== undefined &&
            (!p.delivery_location?.trim() ||
              (oldAddressKey && normalizeEntityKey(p.delivery_location) === oldAddressKey));
          return {
            ...p,
            customer_id: id,
            ...(nextName ? { customer_name: nextName } : {}),
            ...(c.phone !== undefined ? { customer_phone: nextPhone || undefined } : {}),
            ...(c.tin !== undefined ? { customer_tin: nextTin } : {}),
            ...(shouldUpdateLoc ? { delivery_location: nextAddress } : {}),
          };
        })
      );

      setOfficialLetters((prev) =>
        prev.map((l) => {
          const matches =
            (l as any).customer_id === id ||
            (oldNameKey && normalizeEntityKey(l.recipient_name) === oldNameKey);
          if (!matches) return l;
          return {
            ...l,
            ...(nextName ? { recipient_name: nextName } : {}),
            ...(c.address !== undefined && nextAddress ? { recipient_address: nextAddress } : {}),
          };
        })
      );

      setSupplyAgreements((prev) =>
        prev.map((a) => {
          const matches =
            a.customer_id === id || (oldNameKey && normalizeEntityKey(a.customer_name) === oldNameKey);
          if (!matches) return a;
          return {
            ...a,
            customer_id: id,
            ...(nextName ? { customer_name: nextName } : {}),
            ...(c.phone !== undefined ? { customer_phone: nextPhone } : {}),
            ...(c.tin !== undefined ? { customer_tin: nextTin } : {}),
            ...(c.address !== undefined ? { customer_address: nextAddress } : {}),
          };
        })
      );

      addAuditLog(
        "Edit Customer",
        "Customers",
        `Updated customer "${nextName || id}" and synced linked sales, orders, and invoices.`
      );
      notifySuccess("Customer information updated across Customers, Sales, and Orders.");
    },
    [customers, persistItem, addAuditLog]
  );

  const deleteCustomer = useCallback(
    (id: string) => {
      const hasSales = sales.some((s) => s.customer_id === id);
      if (hasSales) {
        notifyError("Cannot delete customer with linked sales invoices.");
        return;
      }
      setCustomers((prev) => prev.filter((item) => item.id !== id));
      removeItem("customers", id);
      notifySuccess("Customer removed.");
    },
    [sales, removeItem]
  );

  // MACHINES & HCB TYPES:
  const addMachine = useCallback(
    (m: Omit<Machine, "id">) => {
      setMachines((prev) => {
        const normalized = m.code.trim().toLowerCase().replace(/^m-?/, "m-");
        const candidateId =
          normalized.startsWith("m-") && !prev.some((x) => x.id === normalized)
            ? normalized
            : `m-${prev.length + 1}`;
        const newMachine: Machine = { ...m, id: candidateId };
        persistItem("machines", candidateId, newMachine);
        return [...prev, newMachine];
      });
      notifySuccess(`Machine ${m.name} added.`);
    },
    [persistItem]
  );

  const updateMachine = useCallback(
    (id: string, m: Partial<Machine>) => {
      setMachines((prev) =>
        prev.map((item) => {
          if (item.id === id) {
            const updated = { ...item, ...m };
            persistItem("machines", id, updated);
            return updated;
          }
          return item;
        })
      );
      notifySuccess("Machine details updated.");
    },
    [persistItem]
  );

  const deleteMachine = useCallback(
    (id: string): boolean => {
      const target = machines.find((m) => m.id === id);
      if (!target) return false;
      if (machines.length <= 1) {
        notifyError("At least one block press machine must remain active.");
        return false;
      }
      setMachines((prev) => prev.filter((item) => item.id !== id));
      removeItem("machines", id);
      addAuditLog("Delete Machine", "Machines", `Deleted machine ${target.code} (${target.name})`);
      notifySuccess(`Machine ${target.code} (${target.name}) removed.`);
      return true;
    },
    [machines, removeItem, addAuditLog]
  );

  const addHcbType = useCallback(
    (t: Omit<HcbType, "id">) => {
      const id = "hcb-" + Math.random().toString(36).substring(2, 7);
      const newType: HcbType = { ...t, id };
      setHcbTypes((prev) => [...prev, newType]);
      persistItem("hcb_types", id, newType);
      notifySuccess(`HCB Type ${t.code} added.`);
    },
    [persistItem]
  );

  const updateHcbType = useCallback(
    (id: string, t: Partial<HcbType>) => {
      setHcbTypes((prev) =>
        prev.map((item) => {
          if (item.id === id) {
            const updated = { ...item, ...t };
            persistItem("hcb_types", id, updated);
            return updated;
          }
          return item;
        })
      );
      notifySuccess("HCB Type updated.");
    },
    [persistItem]
  );

  const deleteHcbType = useCallback(
    (id: string) => {
      setHcbTypes((prev) => prev.filter((t) => t.id !== id));
      notifySuccess("HCB block type removed.");
    },
    []
  );

  const updateCompany = useCallback(
    (settings: Partial<CompanySettings>) => {
      setCompany((prev) => {
        const updated: CompanySettings = {
          ...prev,
          ...settings,
          ...(settings.company_name !== undefined
            ? { app_name: settings.company_name.trim().toUpperCase() || prev.app_name }
            : {}),
        };
        persistItem("company_settings", "default", updated);
        return updated;
      });
      notifySuccess("Company settings updated.");
    },
    [persistItem]
  );

  // BACKUP & RESTORE
  const backupData = useCallback((): string => {
    const extras = collectBackupExtras();
    const bundle = {
      version: "1.2",
      timestamp: new Date().toISOString(),
      company,
      machines,
      hcbTypes,
      customers,
      orders,
      productions,
      sales,
      payments,
      materialPurchases,
      pumicePurchases,
      supplierPayments,
      cementTransactions,
      cementOtherUses,
      hcbTransactions,
      hcbValuationRates,
      expenses,
      labourRates,
      labourPayments,
      vatPurchases,
      payrollTaxes,
      taxSettlements,
      manualVatSales,
      internalTransfers,
      pumiceTransactions,
      proformaInvoices,
      officialLetters,
      supplyAgreements,
      auditLogs,
      extras,
    };
    return JSON.stringify(bundle, null, 2);
  }, [
    company,
    machines,
    hcbTypes,
    customers,
    orders,
    productions,
    sales,
    payments,
    materialPurchases,
    pumicePurchases,
    supplierPayments,
    cementTransactions,
    cementOtherUses,
    hcbTransactions,
    hcbValuationRates,
    expenses,
    labourRates,
    labourPayments,
    vatPurchases,
    payrollTaxes,
    taxSettlements,
    manualVatSales,
    internalTransfers,
    pumiceTransactions,
    proformaInvoices,
    officialLetters,
    supplyAgreements,
    auditLogs,
  ]);

  const restoreData = useCallback(
    (jsonStr: string): boolean => {
      try {
        const bundle = JSON.parse(jsonStr);
        if (!bundle || typeof bundle !== "object") throw new Error("Invalid JSON format");

        // Save automatic checkpoint before overwriting state
        if (latestDataRef.current) {
          saveAutoSnapshot("Before JSON restore", latestDataRef.current);
        }

        // Preserve existing Manager Security PIN if backup bundle has no PIN configured
        const existingPin = (company?.owner_security_pin || "").trim();
        if (existingPin) {
          const incomingCompany = (bundle as Record<string, any>).company || {};
          if (!String(incomingCompany.owner_security_pin || "").trim()) {
            (bundle as Record<string, any>).company = {
              ...incomingCompany,
              owner_security_pin: existingPin,
            };
          }
        }

        applyLoadedPayload(bundle);
        const restoredExtras = restoreBackupExtras(bundle as Record<string, unknown>);
        clearAllDrafts();
        if (restoredExtras.hcbValuationRates) {
          setHcbValuationRates(restoredExtras.hcbValuationRates as Record<string, number>);
        }

        const normalized = normalizeLoadedPayload(bundle);
        if (normalized) {
          const flushed = {
            ...normalized,
            hcbValuationRates:
              (restoredExtras.hcbValuationRates as Record<string, number> | undefined) ||
              normalized.hcbValuationRates ||
              hcbValuationRates,
          };
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(flushed));
          } catch {}
          if (desktopBridge.isDesktop()) {
            desktopBridge.saveAllData(flushed).catch(() => {});
          }
        }

        addAuditLog("Restore Backup", "System", "Restored database cleanly from JSON backup.");
        notifySuccess("Database restored successfully from backup.");
        return true;
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Failed to parse backup";
        notifyError("Restore failed: " + msg);
        return false;
      }
    },
    [applyLoadedPayload, hcbValuationRates, addAuditLog]
  );

  const resetToDemo = useCallback(() => {
    seedDemoData();
  }, [seedDemoData]);

  const resetDashboardNumbers = useCallback(() => {
    if (latestDataRef.current) {
      saveAutoSnapshot("Before dashboard reset", latestDataRef.current);
    }
    setProductions([]);
    setSales([]);
    setPayments([]);
    setMaterialPurchases([]);
    setPumicePurchases([]);
    setSupplierPayments([]);
    setCementTransactions([]);
    setCementOtherUses([]);
    setHcbTransactions([]);
    setExpenses([]);
    setLabourPayments([]);
    setVatPurchases([]);
    setPayrollTaxes([]);
    setTaxSettlements([]);
    setManualVatSales([]);
    setInternalTransfers([]);
    setPumiceTransactions([]);
    addAuditLog("Reset Dashboard", "System", "All dashboard figures, stock counts, and transactions reset to zero.");
    notifySuccess("All numbers in dashboard have been reset to 0.");
  }, [addAuditLog]);

  const clearAllData = useCallback(() => {
    // Prevent any debounced or unload auto-saves from re-writing wiped storage
    isLoadedRef.current = false;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    if (cloudSyncTimeoutRef.current) {
      clearTimeout(cloudSyncTimeoutRef.current);
      cloudSyncTimeoutRef.current = null;
    }
    cloudReadyWorkspaceRef.current = null;
    cloudSliceHashesRef.current = {};
    cloudSliceRevisionsRef.current = {};

    setCompany(COMPANY_DEFAULTS);
    setMachines(DEFAULT_MACHINES);
    setHcbTypes(DEFAULT_HCB_TYPES);
    setCustomers([]);
    setOrders([]);
    setCurrentCustomerUser(null);
    setCurrentOwnerUser(null);
    setProductions([]);
    setSales([]);
    setPayments([]);
    setMaterialPurchases([]);
    setPumicePurchases([]);
    setSupplierPayments([]);
    setCementTransactions([]);
    setCementOtherUses([]);
    setHcbTransactions([]);
    setHcbValuationRates({});
    setExpenses([]);
    setLabourPayments([]);
    setVatPurchases([]);
    setPayrollTaxes([]);
    setTaxSettlements([]);
    setManualVatSales([]);
    setInternalTransfers([]);
    setPumiceTransactions([]);
    setProformaInvoices([]);
    setOfficialLetters([]);
    setSupplyAgreements([]);
    setAuditLogs([]);

    clearAllBackupExtras();
    clearAllDrafts();

    // 1. Wipe localStorage & sessionStorage completely
    try {
      localStorage.clear();
    } catch {}
    try {
      sessionStorage.clear();
    } catch {}

    // 2. Expire and delete all accessible cookies across paths & domain variants
    try {
      const cookies = document.cookie ? document.cookie.split(";") : [];
      const hostname = window.location.hostname;
      const hostParts = hostname.split(".");
      const pathParts = window.location.pathname.split("/").filter(Boolean);
      const paths = ["/"];
      for (let i = 0; i < pathParts.length; i++) {
        paths.push("/" + pathParts.slice(0, i + 1).join("/"));
      }
      const domains = ["", hostname];
      if (hostParts.length >= 2) {
        domains.push("." + hostParts.slice(-2).join("."));
      }
      for (const rawCookie of cookies) {
        const eqIdx = rawCookie.indexOf("=");
        const name = (eqIdx >= 0 ? rawCookie.slice(0, eqIdx) : rawCookie).trim();
        if (!name) continue;
        for (const path of paths) {
          for (const domain of domains) {
            const domainAttr = domain ? `; domain=${domain}` : "";
            document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=${path}${domainAttr}`;
          }
        }
      }
    } catch {}

    const runAsyncWipe = async () => {
      // 3. Delete all IndexedDB databases
      try {
        if (typeof indexedDB !== "undefined") {
          if (typeof indexedDB.databases === "function") {
            const dbs = await indexedDB.databases();
            await Promise.all(
              dbs
                .map((db) => db.name)
                .filter((name): name is string => Boolean(name))
                .map(
                  (name) =>
                    new Promise<void>((resolve) => {
                      const req = indexedDB.deleteDatabase(name);
                      req.onsuccess = () => resolve();
                      req.onerror = () => resolve();
                      req.onblocked = () => resolve();
                    })
                )
            );
          }
        }
      } catch {}

      // 4. Delete all Cache Storage cached files
      try {
        if (typeof caches !== "undefined" && typeof caches.keys === "function") {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        }
      } catch {}

      // 5. Unregister all Service Workers
      try {
        if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((reg) => reg.unregister()));
        }
      } catch {}

      // 6. Clear Desktop SQLite store when running inside desktop shell
      if (desktopBridge.isDesktop()) {
        try {
          await desktopBridge.saveAllData({
            company: COMPANY_DEFAULTS,
            machines: DEFAULT_MACHINES,
            hcbTypes: DEFAULT_HCB_TYPES,
            customers: [],
            orders: [],
            productions: [],
            sales: [],
            payments: [],
            materialPurchases: [],
            pumicePurchases: [],
            supplierPayments: [],
            cementTransactions: [],
            cementOtherUses: [],
            hcbTransactions: [],
            hcbValuationRates: {},
            expenses: [],
            labourRates,
            labourPayments: [],
            vatPurchases: [],
            payrollTaxes: [],
            taxSettlements: [],
            manualVatSales: [],
            internalTransfers: [],
            pumiceTransactions: [],
            proformaInvoices: [],
            officialLetters: [],
            supplyAgreements: [],
            auditLogs: [],
          });
        } catch {}
      }

      // Final sweep right before clean reload
      try {
        localStorage.clear();
      } catch {}
      try {
        sessionStorage.clear();
      } catch {}

      window.location.replace(window.location.origin + window.location.pathname);
    };

    void runAsyncWipe();
  }, [labourRates]);

  return (
    <DataContext.Provider
      value={{
        isDataLoaded,
        company,
        updateCompany,
        theme,
        toggleTheme,
        machines,
        addMachine,
        updateMachine,
        deleteMachine,
        hcbTypes,
        addHcbType,
        updateHcbType,
        deleteHcbType,
        customers,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        productions,
        createProduction,
        updateProduction,
        deleteProduction,
        deleteProductionsBulk,
        sales,
        payments,
        createSale,
        updateSale,
        addPaymentToSale,
        updateCustomerPayment,
        updateCustomerPaymentGroup,
        deleteCustomerPayment,
        recordCustomerAccountPayment,
        convertDeliveryInvoicesToTaxSales,
        deleteSale,
        deleteSalesBulk,
        orders,
        createCustomerOrder,
        setOrderPrice,
        confirmCustomerOrder,
        dispatchOrderLoad,
        updateOrderDispatch,
        deleteOrderDispatch,
        updateCustomerOrder,
        deleteCustomerOrder,
        currentCustomerUser,
        loginCustomer,
        signupCustomer,
        logoutCustomer,
        currentOwnerUser,
        loginOwner,
        loginOwnerWithGoogle,
        logoutOwner,
        materialPurchases,
        pumicePurchases,
        supplierPayments,
        addMaterialPurchase,
        updateMaterialPurchase,
        addPumicePurchase,
        addPumicePurchasesBatch,
        updatePumicePurchase,
        updatePumiceVendor,
        updateMaterialSupplier,
        payMaterialPurchase,
        paySupplierBalance,
        payPumicePurchase,
        payPumiceVendorBalance,
        updateSupplierPayment,
        updateSupplierPaymentGroup,
        deleteSupplierPayment,
        deleteMaterialPurchase,
        deleteMaterialPurchasesBulk,
        deletePumicePurchase,
        deletePumicePurchasesBulk,
        cementTransactions,
        cementOtherUses,
        addCementOtherUse,
        deleteCementOtherUse,
        hcbTransactions,
        expenses,
        addExpense,
        updateExpense,
        deleteExpense,
        labourRates,
        updateLabourRate,
        addLabourRate,
        deleteLabourRate,
        resetLabourRatesToDefault,
        labourPayments,
        addLabourPayment,
        updateLabourPayment,
        deleteLabourPayment,
        deleteReceiptsAndPaymentsBulk,
        vatPurchases,
        addVatPurchase,
        updateVatPurchase,
        deleteVatPurchase,
        payrollTaxes,
        addPayrollTax,
        togglePayrollTaxStatus,
        deletePayrollTax,
        taxSettlements,
        addTaxSettlement,
        updateTaxSettlement,
        deleteTaxSettlement,
        manualVatSales,
        addManualVatSale,
        updateManualVatSale,
        deleteManualVatSale,
        updateTaxLedgerFsNumbers,
        internalTransfers,
        addInternalTransfer,
        updateInternalTransfer,
        deleteInternalTransfer,
        hiddenBankStatementIds,
        hideBankStatementEntry,
        hideBankStatementEntriesBulk,
        restoreBankStatementEntry,
        restoreAllBankStatementEntries,
        pumiceTransactions,
        pumiceStockTrucks,
        pumiceStockSummary,
        addPumiceStockEntry,
        deletePumiceStockEntry,
        proformaInvoices,
        setProformaInvoices,
        officialLetters,
        setOfficialLetters,
        supplyAgreements,
        setSupplyAgreements,
        auditLogs,
        addAuditLog,
        cementStockBags,
        cementStockByLocation,
        getCementStock,
        cementStatus,
        getHcbStock,
        hcbStockMatrix,
        getSalePaymentSummary,
        getCustomerStats,
        getCustomerLedgerEntries,
        machineAnalytics,
        systemAlerts,
        addHcbPreStock,
        deleteHcbPreStock,
        addCementPreStock,
        hcbValuationRates,
        setHcbValuationRate,
        totalHcbStockValue,
        revenueToday,
        cashToday,
        transferToday,
        expenseToday,
        purchaseCostToday,
        labourToday,
        profitToday,
        outstandingTotal,
        goodBlocksToday,
        sevenDayTrend,
        backupData,
        restoreData,
        resetToDemo,
        resetDashboardNumbers,
        clearAllData,
        syncState,
        triggerCloudSyncNow,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useData(): DataContextType {
  const ctx = useContext(DataContext);
  if (!ctx) {
    throw new Error("useData must be used within a DataProvider");
  }
  return ctx;
}
