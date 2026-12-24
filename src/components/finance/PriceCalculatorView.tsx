import React, { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import {
  formatCurrency,
  formatExactCurrency,
  formatNumber,
  formatDateWithDay,
  formatGregorianDateWithDay,
  copyReceiptText,
  todayISO,
} from "../../lib/format";
import { getCompanyPrintDetails } from "../../lib/constants";
import { notifySuccess } from "../../lib/notify";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
  saveKvMirror,
} from "../../lib/draftStorage";
import { sortByDateOrder } from "../../lib/dateSort";
import { APP_EXTRAS_RESTORED_EVENT } from "../../lib/backupExtras";

const WORKING_DAYS_PER_WEEK = 6;
const WORKING_DAYS_PER_MONTH = 26;

interface CustomCostItem {
  id: string;
  name: string;
  qty: number;
  unit: string;
  unitCost: number;
}

interface CustomMonthlyItem {
  id: string;
  name: string;
  monthly: number;
}

interface BulkDiscountTier {
  id: string;
  min: number;
  max: number | null;
  discountPct: number;
}

interface ScenarioMargins {
  conservative: number;
  moderate: number;
  aggressive: number;
}

interface SavedCalculation {
  id: string;
  date: string;
  hcbName: string;
  dailyProduction: number;
  costPerBlock: number;
  exWorksPrice: number;
  finalDeliveredPrice: number;
  monthlyProfit: number;
  data: any;
}

interface PriceCalculatorDraftData {
  activePage?: "calculator" | "analysis";
  quoteDate: string;
  selectedHcbId: string;
  dailyProduction: number;
  cementUsageBags: number;
  rawMaterials: {
    cement: { qty: number; unitCost: number };
    pumice: { qty: number; unitCost: number };
    gravel: { qty: number; unitCost: number };
    water: { qty: number; unitCost: number };
    additives: { qty: number; unitCost: number };
  };
  customRawMaterials: CustomCostItem[];
  prodCosts: {
    machineOperator: { qty: number; rate: number };
    helpers: { qty: number; rate: number };
    mixerOperator: { qty: number; rate: number };
    maintenance: { qty: number; rate: number };
    oilFuel: { qty: number; rate: number };
  };
  electricityPerBlock: number;
  customProdCosts: CustomCostItem[];
  overheads: {
    staffGuard: number;
    rent: number;
    other: number;
  };
  customOverheads: CustomMonthlyItem[];
  profitMarginPct: number;
  taxRatePct: number;
  loadingCostPerBlock: number;
  deliveryMode: "own" | "hired" | "onsite";
  ownTruck: {
    dieselPrice: number;
    kmPerLiter: number;
    distanceKm: number;
  };
  hiredTruck: {
    costPerTrip: number;
    blocksPerTrip: number;
  };
  scenarioMargins?: ScenarioMargins;
  quoteCustomerName?: string;
  quoteQty?: number;
  quotePriceBasis?: "delivered" | "exworks";
  bulkDiscountTiers?: BulkDiscountTier[];
  targetMonthlyProfit?: number;
}

const DEFAULT_RAW_MATERIALS = {
  cement: { qty: 0, unitCost: 0 },
  pumice: { qty: 0, unitCost: 0 },
  gravel: { qty: 0, unitCost: 0 },
  water: { qty: 0, unitCost: 0 },
  additives: { qty: 0, unitCost: 0 },
};

const DEFAULT_PROD_COSTS = {
  machineOperator: { qty: 0, rate: 0 },
  helpers: { qty: 0, rate: 0 },
  mixerOperator: { qty: 0, rate: 0 },
  maintenance: { qty: 0, rate: 0 },
  oilFuel: { qty: 0, rate: 0 },
};

const DEFAULT_OVERHEADS = {
  staffGuard: 0,
  rent: 0,
  other: 0,
};

const DEFAULT_OWN_TRUCK = {
  dieselPrice: 0,
  kmPerLiter: 0,
  distanceKm: 0,
};

const DEFAULT_HIRED_TRUCK = {
  costPerTrip: 0,
  blocksPerTrip: 0,
};

const DEFAULT_SCENARIO_MARGINS: ScenarioMargins = {
  conservative: 15,
  moderate: 25,
  aggressive: 35,
};

const DEFAULT_BULK_DISCOUNT_TIERS: BulkDiscountTier[] = [
  { id: "tier-1", min: 1, max: 500, discountPct: 0 },
  { id: "tier-2", min: 501, max: 1000, discountPct: 2 },
  { id: "tier-3", min: 1001, max: 2500, discountPct: 4 },
  { id: "tier-4", min: 2501, max: 5000, discountPct: 6 },
  { id: "tier-5", min: 5001, max: 10000, discountPct: 8 },
  { id: "tier-6", min: 10001, max: null, discountPct: 10 },
];

export function PriceCalculatorView() {
  const { hcbTypes = [], company, customers = [] } = useData();
  const { name: companyName, phone: companyPhone, address: companyAddress, tin: companyTin } =
    getCompanyPrintDetails(company);

  const initialDraft = useMemo(() => loadDraft<PriceCalculatorDraftData>("price_calculator")?.data, []);

  // Page Switcher (Page 1: Cost & Price Calculator | Page 2: Scenarios, Break-Even, Quote & Optimizer)
  const [activePage, setActivePage] = useState<"calculator" | "analysis">(
    initialDraft?.activePage || "calculator"
  );

  // 1. Selector & Quote Info
  const [quoteDate, setQuoteDate] = useState(initialDraft?.quoteDate || todayISO());
  const [selectedHcbId, setSelectedHcbId] = useState(
    initialDraft?.selectedHcbId || ""
  );
  const [dailyProduction, setDailyProduction] = useState<number>(initialDraft?.dailyProduction ?? 0);
  const [cementUsageBags, setCementUsageBags] = useState<number>(initialDraft?.cementUsageBags ?? 0);

  // Saved calculations history
  const [savedCalculations, setSavedCalculations] = useState<SavedCalculation[]>(() => {
    try {
      const saved = localStorage.getItem("app_price_calculator_history");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printSheetPage, setPrintSheetPage] = useState<"calculator" | "analysis">("calculator");

  useEffect(() => {
    try {
      localStorage.setItem("app_price_calculator_history", JSON.stringify(savedCalculations));
      saveKvMirror("app_price_calculator_history", savedCalculations);
    } catch (e) {
      console.error(e);
    }
  }, [savedCalculations]);

  // 2. Raw Materials (per day)
  const [rawMaterials, setRawMaterials] = useState(initialDraft?.rawMaterials || DEFAULT_RAW_MATERIALS);
  const [customRawMaterials, setCustomRawMaterials] = useState<CustomCostItem[]>(
    initialDraft?.customRawMaterials || []
  );

  const handleCementUsageChange = (value: number) => {
    setCementUsageBags(value);
    setRawMaterials((prev) => ({
      ...prev,
      cement: { ...prev.cement, qty: value },
    }));
  };

  // 3. Daily Production Costs + Electricity per block
  const [prodCosts, setProdCosts] = useState(initialDraft?.prodCosts || DEFAULT_PROD_COSTS);
  const [electricityPerBlock, setElectricityPerBlock] = useState<number>(
    initialDraft?.electricityPerBlock ?? 0
  );
  const [customProdCosts, setCustomProdCosts] = useState<CustomCostItem[]>(
    initialDraft?.customProdCosts || []
  );

  // 4. Overhead Costs (Monthly -> Daily)
  const [overheads, setOverheads] = useState(initialDraft?.overheads || DEFAULT_OVERHEADS);
  const [customOverheads, setCustomOverheads] = useState<CustomMonthlyItem[]>(
    initialDraft?.customOverheads || []
  );

  // 5. Selling Price Parameters
  const [profitMarginPct, setProfitMarginPct] = useState<number>(initialDraft?.profitMarginPct ?? 0);
  const [taxRatePct, setTaxRatePct] = useState<number>(initialDraft?.taxRatePct ?? 0);

  // 6. Loading Cost
  const [loadingCostPerBlock, setLoadingCostPerBlock] = useState<number>(
    initialDraft?.loadingCostPerBlock ?? 0
  );

  // 7. Delivery Method (own | hired | onsite)
  const [deliveryMode, setDeliveryMode] = useState<"own" | "hired" | "onsite">(
    initialDraft?.deliveryMode || "own"
  );
  const [ownTruck, setOwnTruck] = useState(initialDraft?.ownTruck || DEFAULT_OWN_TRUCK);
  const [hiredTruck, setHiredTruck] = useState(initialDraft?.hiredTruck || DEFAULT_HIRED_TRUCK);

  // Page 2 State (pulling live from Page 1)
  const [scenarioMargins, setScenarioMargins] = useState(
    initialDraft?.scenarioMargins || DEFAULT_SCENARIO_MARGINS
  );
  const [quoteCustomerName, setQuoteCustomerName] = useState<string>(
    initialDraft?.quoteCustomerName || ""
  );
  const [quoteQty, setQuoteQty] = useState<number>(initialDraft?.quoteQty ?? 1000);
  const [quotePriceBasis, setQuotePriceBasis] = useState<"delivered" | "exworks">(
    initialDraft?.quotePriceBasis || "delivered"
  );
  const [bulkDiscountTiers, setBulkDiscountTiers] = useState<BulkDiscountTier[]>(
    initialDraft?.bulkDiscountTiers?.length === 6
      ? initialDraft.bulkDiscountTiers
      : DEFAULT_BULK_DISCOUNT_TIERS
  );
  const [targetMonthlyProfit, setTargetMonthlyProfit] = useState<number>(
    initialDraft?.targetMonthlyProfit ?? 0
  );

  const applyCalculatorPayload = (data: Partial<PriceCalculatorDraftData>) => {
    if (!data || typeof data !== "object") return;
    if (data.activePage) setActivePage(data.activePage);
    if (data.quoteDate) setQuoteDate(data.quoteDate);
    if (data.selectedHcbId) setSelectedHcbId(data.selectedHcbId);
    if (data.dailyProduction !== undefined) setDailyProduction(data.dailyProduction);
    const loadedCementUsage =
      data.cementUsageBags !== undefined
        ? data.cementUsageBags
        : (data as any).cementUsageKgPerBlock;
    if (loadedCementUsage !== undefined) setCementUsageBags(loadedCementUsage);
    if (data.rawMaterials) setRawMaterials(data.rawMaterials);
    if (data.customRawMaterials) setCustomRawMaterials(data.customRawMaterials);
    if (data.prodCosts) setProdCosts(data.prodCosts);
    if (data.customProdCosts) setCustomProdCosts(data.customProdCosts);
    if (data.overheads) setOverheads(data.overheads);
    if (data.customOverheads) setCustomOverheads(data.customOverheads);
    if (data.electricityPerBlock !== undefined) setElectricityPerBlock(data.electricityPerBlock);
    if (data.profitMarginPct !== undefined) setProfitMarginPct(data.profitMarginPct);
    if (data.taxRatePct !== undefined) setTaxRatePct(data.taxRatePct);
    if (data.loadingCostPerBlock !== undefined) setLoadingCostPerBlock(data.loadingCostPerBlock);
    if (data.deliveryMode) setDeliveryMode(data.deliveryMode);
    if (data.ownTruck) setOwnTruck(data.ownTruck);
    if (data.hiredTruck) setHiredTruck(data.hiredTruck);
    if (data.scenarioMargins) setScenarioMargins(data.scenarioMargins);
    if (data.quoteCustomerName !== undefined) setQuoteCustomerName(data.quoteCustomerName);
    if (data.quoteQty !== undefined) setQuoteQty(data.quoteQty);
    if (data.quotePriceBasis) setQuotePriceBasis(data.quotePriceBasis);
    if (data.bulkDiscountTiers && data.bulkDiscountTiers.length > 0) {
      setBulkDiscountTiers(data.bulkDiscountTiers);
    }
    if (data.targetMonthlyProfit !== undefined) setTargetMonthlyProfit(data.targetMonthlyProfit);
  };

  // Pick up hydrated SQLite draft if it arrived right after initial mount
  const userEditedRef = useRef(false);
  useEffect(() => {
    const handleHydrated = () => {
      if (userEditedRef.current) return;
      const hydrated = loadDraft<PriceCalculatorDraftData>("price_calculator");
      if (hydrated?.data) {
        applyCalculatorPayload(hydrated.data);
      }
      try {
        const saved = localStorage.getItem("app_price_calculator_history");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setSavedCalculations(parsed);
        }
      } catch {
        // ignore
      }
    };
    const handleRestored = () => {
      try {
        const saved = localStorage.getItem("app_price_calculator_history");
        setSavedCalculations(saved ? JSON.parse(saved) : []);
      } catch {
        // ignore
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    window.addEventListener(APP_EXTRAS_RESTORED_EVENT, handleRestored);
    return () => {
      window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
      window.removeEventListener(APP_EXTRAS_RESTORED_EVENT, handleRestored);
    };
  }, []);

  // Auto-save draft immediately on any input change (survives unexpected PC shutdown)
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    userEditedRef.current = true;
    const payload: PriceCalculatorDraftData = {
      activePage,
      quoteDate,
      selectedHcbId,
      dailyProduction,
      cementUsageBags,
      rawMaterials,
      customRawMaterials,
      prodCosts,
      customProdCosts,
      overheads,
      customOverheads,
      electricityPerBlock,
      profitMarginPct,
      taxRatePct,
      loadingCostPerBlock,
      deliveryMode,
      ownTruck,
      hiredTruck,
      scenarioMargins,
      quoteCustomerName,
      quoteQty,
      quotePriceBasis,
      bulkDiscountTiers,
      targetMonthlyProfit,
    };
    const hcbCode = hcbTypes.find((t) => t.id === selectedHcbId)?.code || "HCB";
    saveDraft("price_calculator", payload, {
      isOpen: false,
      summary: `${hcbCode} · ${dailyProduction || 0} pcs`,
    });
  }, [
    activePage,
    quoteDate,
    selectedHcbId,
    dailyProduction,
    cementUsageBags,
    rawMaterials,
    customRawMaterials,
    prodCosts,
    customProdCosts,
    overheads,
    customOverheads,
    electricityPerBlock,
    profitMarginPct,
    taxRatePct,
    loadingCostPerBlock,
    deliveryMode,
    ownTruck,
    hiredTruck,
    scenarioMargins,
    quoteCustomerName,
    quoteQty,
    quotePriceBasis,
    bulkDiscountTiers,
    targetMonthlyProfit,
    hcbTypes,
  ]);

  // Isolate printable preview modal when open
  useEffect(() => {
    if (printModalOpen) {
      document.body.classList.add("modal-print-active");
    } else {
      document.body.classList.remove("modal-print-active");
    }
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, [printModalOpen]);

  // Calculations
  const selectedHcb = hcbTypes.find((t) => t.id === selectedHcbId) || null;
  const productionBlocks = Math.max(0, Number(dailyProduction) || 0);

  // Total Raw Materials Cost
  const rawMaterialTotals = useMemo(() => {
    const cementCost = rawMaterials.cement.qty * rawMaterials.cement.unitCost;
    const pumice = rawMaterials.pumice.qty * rawMaterials.pumice.unitCost;
    const gravel = rawMaterials.gravel.qty * rawMaterials.gravel.unitCost;
    const water = rawMaterials.water.qty * rawMaterials.water.unitCost;
    const additives = rawMaterials.additives.qty * rawMaterials.additives.unitCost;
    const customTotal = customRawMaterials.reduce((sum, item) => sum + item.qty * item.unitCost, 0);
    const total = cementCost + pumice + gravel + water + additives + customTotal;
    return { cementCost, pumice, gravel, water, additives, customTotal, total };
  }, [rawMaterials, customRawMaterials]);

  // Total Daily Production Costs
  const totalElectricityCostDaily = useMemo(() => {
    return electricityPerBlock * productionBlocks;
  }, [electricityPerBlock, productionBlocks]);

  const prodCostTotals = useMemo(() => {
    const machineOpDailyRate = prodCosts.machineOperator.rate / WORKING_DAYS_PER_WEEK;
    const machineOp = prodCosts.machineOperator.qty * machineOpDailyRate;
    const helpers = prodCosts.helpers.qty * prodCosts.helpers.rate;
    const mixerOpDailyRate = prodCosts.mixerOperator.rate / WORKING_DAYS_PER_WEEK;
    const mixerOp = prodCosts.mixerOperator.qty * mixerOpDailyRate;
    const maintenance = prodCosts.maintenance.qty * prodCosts.maintenance.rate;
    const oilFuel = prodCosts.oilFuel.qty * prodCosts.oilFuel.rate;
    const electricity = totalElectricityCostDaily;
    const customTotal = customProdCosts.reduce((sum, item) => sum + item.qty * item.unitCost, 0);
    const total = machineOp + helpers + mixerOp + maintenance + oilFuel + electricity + customTotal;
    return {
      machineOpDailyRate,
      machineOp,
      helpers,
      mixerOpDailyRate,
      mixerOp,
      maintenance,
      oilFuel,
      electricity,
      customTotal,
      total,
    };
  }, [prodCosts, totalElectricityCostDaily, customProdCosts]);

  // Total Daily Overhead (/ 26 working days per month)
  const overheadTotals = useMemo(() => {
    const totalMonthly =
      overheads.staffGuard +
      overheads.rent +
      overheads.other +
      customOverheads.reduce((sum, item) => sum + item.monthly, 0);
    const staffDaily = overheads.staffGuard / WORKING_DAYS_PER_MONTH;
    const rentDaily = overheads.rent / WORKING_DAYS_PER_MONTH;
    const otherDaily = overheads.other / WORKING_DAYS_PER_MONTH;
    const customDaily = customOverheads.reduce((sum, item) => sum + item.monthly / WORKING_DAYS_PER_MONTH, 0);
    const totalDaily = staffDaily + rentDaily + otherDaily + customDaily;
    const totalWeekly = totalDaily * WORKING_DAYS_PER_WEEK;
    return {
      totalMonthly,
      staffDaily,
      rentDaily,
      otherDaily,
      customDaily,
      totalDaily,
      totalWeekly,
    };
  }, [overheads, customOverheads]);

  // Cost Per Block Summary
  const totalDailyCost = rawMaterialTotals.total + prodCostTotals.total + overheadTotals.totalDaily;
  const costPerBlock = productionBlocks > 0 ? totalDailyCost / productionBlocks : 0;

  // Selling Price & Ex-Works
  const profitPerBlock = costPerBlock * (profitMarginPct / 100);
  const priceBeforeTax = costPerBlock + profitPerBlock;
  const taxAmount = priceBeforeTax * (taxRatePct / 100);
  const exWorksPrice = priceBeforeTax + taxAmount;

  // Delivery Cost Calculations (onsite = 0 delivery transport cost)
  const deliveryCostPerBlock = useMemo(() => {
    if (deliveryMode === "onsite") return 0;
    if (deliveryMode === "own") {
      const roundTripKm = ownTruck.distanceKm * 2;
      const totalFuelLiters = ownTruck.kmPerLiter > 0 ? roundTripKm / ownTruck.kmPerLiter : 0;
      const totalFuelCost = totalFuelLiters * ownTruck.dieselPrice;
      return productionBlocks > 0 ? totalFuelCost / productionBlocks : 0;
    } else {
      const tripCost = hiredTruck.costPerTrip;
      const cap = hiredTruck.blocksPerTrip > 0 ? hiredTruck.blocksPerTrip : 1;
      return cap > 0 ? tripCost / cap : 0;
    }
  }, [deliveryMode, ownTruck, hiredTruck, productionBlocks]);

  const deliveryTax = deliveryCostPerBlock * (taxRatePct / 100);
  const finalDeliveryCostWithTax = deliveryCostPerBlock + deliveryTax;

  // Effective Loading Cost (onsite = loading cost applies!)
  const effectiveLoadingCost = loadingCostPerBlock;

  // Final Delivered Price
  const finalDeliveredPrice = exWorksPrice + effectiveLoadingCost + finalDeliveryCostWithTax;

  // Profit Summary (26 working days per month, 6 days per week)
  const dailyProfit = profitPerBlock * productionBlocks;
  const weeklyProfit = dailyProfit * WORKING_DAYS_PER_WEEK;
  const monthlyProfit = dailyProfit * WORKING_DAYS_PER_MONTH;

  // Filtered non-empty, non-zero rows for Printable Sheet (hides empty or 0 rows)
  const printableRawMaterials = useMemo(() => {
    const rows = [
      {
        name: "Cement (From Usage)",
        qty: rawMaterials.cement.qty,
        unit: "bags (50kg)",
        unitCost: rawMaterials.cement.unitCost,
        total: rawMaterialTotals.cementCost,
        note: "50kg bag",
      },
      {
        name: "Pumice",
        qty: rawMaterials.pumice.qty,
        unit: "trips",
        unitCost: rawMaterials.pumice.unitCost,
        total: rawMaterialTotals.pumice,
        note: "Truck trip",
      },
      {
        name: "Gravel",
        qty: rawMaterials.gravel.qty,
        unit: "trips",
        unitCost: rawMaterials.gravel.unitCost,
        total: rawMaterialTotals.gravel,
        note: "Crushed stone",
      },
      {
        name: "Water",
        qty: rawMaterials.water.qty,
        unit: "liters",
        unitCost: rawMaterials.water.unitCost,
        total: rawMaterialTotals.water,
        note: "Curing & mixing",
      },
      {
        name: "Additives",
        qty: rawMaterials.additives.qty,
        unit: "units",
        unitCost: rawMaterials.additives.unitCost,
        total: rawMaterialTotals.additives,
        note: "Hardener / chemical",
      },
      ...customRawMaterials.map((item) => ({
        name: item.name.trim(),
        qty: item.qty,
        unit: item.unit.trim() || "units",
        unitCost: item.unitCost,
        total: item.qty * item.unitCost,
        note: "Custom item",
      })),
    ];
    return rows.filter(
      (r) => r.name !== "" && Number(r.qty) > 0 && Number(r.unitCost) > 0 && Number(r.total) > 0
    );
  }, [rawMaterials, rawMaterialTotals, customRawMaterials]);

  const printableProdCosts = useMemo(() => {
    const rows = [
      {
        name: "Electricity (Per Block)",
        qty: productionBlocks,
        unit: "blocks",
        rate: electricityPerBlock,
        total: totalElectricityCostDaily,
        basis: "Per block × daily output",
      },
      {
        name: "Machine Operator (Weekly ÷ 6)",
        qty: prodCosts.machineOperator.qty,
        unit: "person",
        rate: prodCostTotals.machineOpDailyRate,
        total: prodCostTotals.machineOp,
        basis: `Weekly ${formatExactCurrency(prodCosts.machineOperator.rate)} ÷ 6`,
      },
      {
        name: "Helpers",
        qty: prodCosts.helpers.qty,
        unit: "persons",
        rate: prodCosts.helpers.rate,
        total: prodCostTotals.helpers,
        basis: "Rate × qty",
      },
      {
        name: "Mixer Operator (Weekly ÷ 6)",
        qty: prodCosts.mixerOperator.qty,
        unit: "person",
        rate: prodCostTotals.mixerOpDailyRate,
        total: prodCostTotals.mixerOp,
        basis: `Weekly ${formatExactCurrency(prodCosts.mixerOperator.rate)} ÷ 6`,
      },
      {
        name: "Maintenance",
        qty: prodCosts.maintenance.qty,
        unit: "day",
        rate: prodCosts.maintenance.rate,
        total: prodCostTotals.maintenance,
        basis: "Daily allowance",
      },
      {
        name: "Oil / Fuel (Generator)",
        qty: prodCosts.oilFuel.qty,
        unit: "day",
        rate: prodCosts.oilFuel.rate,
        total: prodCostTotals.oilFuel,
        basis: "Backup generator",
      },
      ...customProdCosts.map((item) => ({
        name: item.name.trim(),
        qty: item.qty,
        unit: item.unit.trim() || "units",
        rate: item.unitCost,
        total: item.qty * item.unitCost,
        basis: "Custom cost",
      })),
    ];
    return rows.filter(
      (r) => r.name !== "" && Number(r.qty) > 0 && Number(r.rate) > 0 && Number(r.total) > 0
    );
  }, [prodCosts, prodCostTotals, electricityPerBlock, productionBlocks, totalElectricityCostDaily, customProdCosts]);

  const printableOverheads = useMemo(() => {
    const rows = [
      { name: "Staff / Guard", monthly: overheads.staffGuard, daily: overheadTotals.staffDaily },
      { name: "Rent", monthly: overheads.rent, daily: overheadTotals.rentDaily },
      { name: "Other", monthly: overheads.other, daily: overheadTotals.otherDaily },
      ...customOverheads.map((item) => ({
        name: item.name.trim(),
        monthly: item.monthly,
        daily: item.monthly / WORKING_DAYS_PER_MONTH,
      })),
    ];
    return rows.filter((r) => r.name !== "" && Number(r.monthly) > 0 && Number(r.daily) > 0);
  }, [overheads, overheadTotals, customOverheads]);

  // ============================================================================
  // PAGE 2 DERIVED ANALYTICS (Pulling live from Page 1)
  // ============================================================================
  const scenarioRows = useMemo(() => {
    const defs = [
      { key: "conservative" as const, label: "Conservative", marginPct: Number(scenarioMargins.conservative) || 0 },
      { key: "moderate" as const, label: "Moderate", marginPct: Number(scenarioMargins.moderate) || 0 },
      { key: "aggressive" as const, label: "Aggressive", marginPct: Number(scenarioMargins.aggressive) || 0 },
      { key: "current" as const, label: "Current", marginPct: Number(profitMarginPct) || 0 },
    ];
    const computed = defs.map((s) => {
      const pPerBlock = costPerBlock * (s.marginPct / 100);
      const beforeTax = costPerBlock + pPerBlock;
      const exWorks = beforeTax + beforeTax * (taxRatePct / 100);
      const dProfit = pPerBlock * productionBlocks;
      const mProfit = dProfit * WORKING_DAYS_PER_MONTH;
      return {
        ...s,
        dailyProduction: productionBlocks,
        costPerBlock,
        profitPerBlock: pPerBlock,
        exWorksPrice: exWorks,
        deliveredPrice: exWorks + effectiveLoadingCost + finalDeliveryCostWithTax,
        dailyProfit: dProfit,
        monthlyProfit: mProfit,
      };
    });
    const maxDailyProfit = Math.max(...computed.map((r) => r.dailyProfit));
    const hasPositiveBest = maxDailyProfit > 0;
    let bestKey: string | null = null;
    if (hasPositiveBest) {
      // Pick best daily profit; if Current ties for top, pick Current, else first highest
      const currentMatch = computed.find((r) => r.key === "current" && r.dailyProfit === maxDailyProfit);
      bestKey = currentMatch
        ? "current"
        : computed.find((r) => r.dailyProfit === maxDailyProfit)?.key || null;
    }
    return computed.map((r) => ({
      ...r,
      isBest: bestKey !== null && r.key === bestKey,
    }));
  }, [
    scenarioMargins,
    profitMarginPct,
    costPerBlock,
    taxRatePct,
    productionBlocks,
    effectiveLoadingCost,
    finalDeliveryCostWithTax,
  ]);

  const breakEvenAnalysis = useMemo(() => {
    const fixedMonthly = overheadTotals.totalMonthly;
    const fixedDaily = overheadTotals.totalDaily;
    const fixedWeekly = overheadTotals.totalWeekly;
    const unitProfit = profitPerBlock;

    const monthlyBEBlocks = unitProfit > 0 ? Math.ceil(fixedMonthly / unitProfit) : 0;
    const weeklyBEBlocks = unitProfit > 0 ? Math.ceil(fixedWeekly / unitProfit) : 0;
    const dailyBEBlocks = unitProfit > 0 ? Math.ceil(fixedDaily / unitProfit) : 0;

    return {
      fixedMonthly,
      fixedDaily,
      fixedWeekly,
      profitPerBlock: unitProfit,
      monthlyBEBlocks,
      weeklyBEBlocks,
      dailyBEBlocks,
      dailyGapBlocks: productionBlocks - dailyBEBlocks,
    };
  }, [overheadTotals, profitPerBlock, productionBlocks]);

  const customerQuoteSummary = useMemo(() => {
    const qty = Math.max(0, Number(quoteQty) || 0);
    const baseUnitPrice = quotePriceBasis === "exworks" ? exWorksPrice : finalDeliveredPrice;
    const subtotal = qty * baseUnitPrice;
    const matchedTier =
      qty <= 0
        ? null
        : bulkDiscountTiers.find(
            (t) => qty >= t.min && (t.max === null || qty <= t.max)
          ) || bulkDiscountTiers[bulkDiscountTiers.length - 1];
    const discountPct = matchedTier ? Math.max(0, Math.min(100, Number(matchedTier.discountPct) || 0)) : 0;
    const discountedUnitPrice = baseUnitPrice * (1 - discountPct / 100);
    const discountedTotal = qty * discountedUnitPrice;
    const discountAmount = Math.max(0, subtotal - discountedTotal);
    const netUnitAfterDiscountBeforeTax =
      taxRatePct > 0 ? discountedUnitPrice / (1 + taxRatePct / 100) : discountedUnitPrice;
    const unitCostWithDelivery =
      quotePriceBasis === "exworks"
        ? costPerBlock
        : costPerBlock + effectiveLoadingCost + deliveryCostPerBlock;
    const postDiscountProfitPerBlock = netUnitAfterDiscountBeforeTax - unitCostWithDelivery;

    return {
      qty,
      baseUnitPrice,
      subtotal,
      matchedTierId: matchedTier?.id || null,
      discountPct,
      discountedUnitPrice,
      discountedTotal,
      discountAmount,
      postDiscountProfitPerBlock,
    };
  }, [
    quoteQty,
    quotePriceBasis,
    exWorksPrice,
    finalDeliveredPrice,
    bulkDiscountTiers,
    taxRatePct,
    costPerBlock,
    effectiveLoadingCost,
    deliveryCostPerBlock,
  ]);

  const profitOptimizer = useMemo(() => {
    const variableDailyCost = rawMaterialTotals.total + prodCostTotals.total;
    const fixedDailyCost = overheadTotals.totalDaily;
    const variableCostPerBlock = productionBlocks > 0 ? variableDailyCost / productionBlocks : 0;

    const targetMonthly = Math.max(0, Number(targetMonthlyProfit) || 0);
    const targetDaily = targetMonthly / WORKING_DAYS_PER_MONTH;
    const reqBlocksAtCurrentMargin =
      profitPerBlock > 0 && targetDaily > 0 ? Math.ceil(targetDaily / profitPerBlock) : 0;
    const reqProfitPerBlockAtCurrentQty =
      productionBlocks > 0 && targetDaily > 0 ? targetDaily / productionBlocks : 0;
    const reqMarginAtCurrentQty =
      costPerBlock > 0 && reqProfitPerBlockAtCurrentQty > 0
        ? (reqProfitPerBlockAtCurrentQty / costPerBlock) * 100
        : 0;
    const reqPriceBeforeTax = costPerBlock + reqProfitPerBlockAtCurrentQty;
    const reqExWorksAtCurrentQty = reqPriceBeforeTax * (1 + taxRatePct / 100);

    const scaleProjections = [0, 10, 20, 30].map((incPct) => {
      const newBlocks = Math.round(productionBlocks * (1 + incPct / 100));
      const newDailyFixedPerBlock = newBlocks > 0 ? fixedDailyCost / newBlocks : 0;
      const newCostPerBlock = variableCostPerBlock + newDailyFixedPerBlock;
      const currentExWorksBeforeTax = priceBeforeTax;
      const newProfitPerBlock =
        currentExWorksBeforeTax > 0
          ? currentExWorksBeforeTax - newCostPerBlock
          : newCostPerBlock * (profitMarginPct / 100);
      const newDailyProfit = newProfitPerBlock * newBlocks;
      const newMonthlyProfit = newDailyProfit * WORKING_DAYS_PER_MONTH;
      return {
        incPct,
        newBlocks,
        newCostPerBlock,
        newProfitPerBlock,
        newDailyProfit,
        newMonthlyProfit,
        gainMonthly: newMonthlyProfit - monthlyProfit,
      };
    });

    return {
      variableCostPerBlock,
      targetDaily,
      reqBlocksAtCurrentMargin,
      reqProfitPerBlockAtCurrentQty,
      reqMarginAtCurrentQty,
      reqExWorksAtCurrentQty,
      scaleProjections,
    };
  }, [
    rawMaterialTotals.total,
    prodCostTotals.total,
    overheadTotals.totalDaily,
    productionBlocks,
    targetMonthlyProfit,
    profitPerBlock,
    costPerBlock,
    taxRatePct,
    priceBeforeTax,
    profitMarginPct,
    monthlyProfit,
  ]);

  const handleSaveToHistory = () => {
    const newItem: SavedCalculation = {
      id: `calc-${Date.now()}`,
      date: quoteDate,
      hcbName: selectedHcb?.code || "HCB",
      dailyProduction: productionBlocks,
      costPerBlock,
      exWorksPrice,
      finalDeliveredPrice,
      monthlyProfit,
      data: {
        activePage,
        quoteDate,
        selectedHcbId,
        dailyProduction,
        cementUsageBags,
        rawMaterials,
        customRawMaterials,
        prodCosts,
        customProdCosts,
        overheads,
        customOverheads,
        electricityPerBlock,
        profitMarginPct,
        taxRatePct,
        loadingCostPerBlock,
        deliveryMode,
        ownTruck,
        hiredTruck,
        scenarioMargins,
        quoteCustomerName,
        quoteQty,
        quotePriceBasis,
        bulkDiscountTiers,
        targetMonthlyProfit,
      },
    };
    setSavedCalculations([newItem, ...savedCalculations]);
    notifySuccess("Calculation quote saved to history.");
  };

  const handleLoadCalculation = (item: SavedCalculation) => {
    if (item.data) {
      applyCalculatorPayload(item.data);
    }
    setHistoryModalOpen(false);
  };

  const handleResetCalculator = () => {
    setQuoteDate(todayISO());
    setSelectedHcbId("");
    setDailyProduction(0);
    setCementUsageBags(0);
    setRawMaterials(DEFAULT_RAW_MATERIALS);
    setCustomRawMaterials([]);
    setProdCosts(DEFAULT_PROD_COSTS);
    setElectricityPerBlock(0);
    setCustomProdCosts([]);
    setOverheads(DEFAULT_OVERHEADS);
    setCustomOverheads([]);
    setProfitMarginPct(0);
    setTaxRatePct(0);
    setLoadingCostPerBlock(0);
    setDeliveryMode("own");
    setOwnTruck(DEFAULT_OWN_TRUCK);
    setHiredTruck(DEFAULT_HIRED_TRUCK);
    setScenarioMargins(DEFAULT_SCENARIO_MARGINS);
    setQuoteCustomerName("");
    setQuoteQty(1000);
    setQuotePriceBasis("delivered");
    setBulkDiscountTiers(DEFAULT_BULK_DISCOUNT_TIERS);
    setTargetMonthlyProfit(0);
    clearDraft("price_calculator");
    notifySuccess("Price calculator reset.");
  };

  const handleDeleteHistory = (id: string) => {
    setSavedCalculations(savedCalculations.filter((i) => i.id !== id));
  };

  const handleCopyPrintableSummary = () => {
    const lines: string[] = [
      `${companyName.toUpperCase()} — COST & PRICE CALCULATION`,
      `Date: ${formatGregorianDateWithDay(quoteDate)} (EC: ${formatDateWithDay(quoteDate)})`,
      `Product: ${selectedHcb?.code || "HCB"}${selectedHcb?.name ? ` (${selectedHcb.name})` : ""}`,
      productionBlocks > 0 ? `Daily Output: ${formatNumber(productionBlocks)} pcs` : "",
      cementUsageBags > 0 ? `Cement Usage: ${formatNumber(cementUsageBags)} bags/day` : "",
      "",
    ].filter(Boolean);

    if (printableRawMaterials.length > 0) {
      lines.push("RAW MATERIALS (PER DAY):");
      printableRawMaterials.forEach((r) => {
        lines.push(`- ${r.name}: ${formatNumber(r.qty)} ${r.unit} @ ${formatExactCurrency(r.unitCost)} = ${formatExactCurrency(r.total)}`);
      });
      lines.push(`Subtotal Raw Materials: ${formatExactCurrency(rawMaterialTotals.total)}`);
      lines.push("");
    }

    if (printableProdCosts.length > 0) {
      lines.push("DAILY PRODUCTION COSTS:");
      printableProdCosts.forEach((r) => {
        lines.push(`- ${r.name}: ${formatNumber(r.qty)} ${r.unit} @ ${formatExactCurrency(r.rate)} = ${formatExactCurrency(r.total)}`);
      });
      lines.push(`Subtotal Production Costs: ${formatExactCurrency(prodCostTotals.total)}`);
      lines.push("");
    }

    if (printableOverheads.length > 0) {
      lines.push("OVERHEAD COSTS (DAILY = MONTHLY / 26 WORKING DAYS):");
      printableOverheads.forEach((r) => {
        lines.push(`- ${r.name}: ${formatExactCurrency(r.monthly)}/mo -> ${formatExactCurrency(r.daily)}/day`);
      });
      lines.push(`Total Daily Overhead: ${formatExactCurrency(overheadTotals.totalDaily)}`);
      lines.push("");
    }

    lines.push("SUMMARY:");
    if (totalDailyCost > 0) lines.push(`Total Daily Cost: ${formatExactCurrency(totalDailyCost)}`);
    if (costPerBlock > 0) lines.push(`Cost Per Block: ${formatExactCurrency(costPerBlock)}`);
    if (profitPerBlock > 0) lines.push(`Profit Margin (${profitMarginPct}%): ${formatExactCurrency(profitPerBlock)}`);
    if (taxAmount > 0) lines.push(`Tax (${taxRatePct}%): ${formatExactCurrency(taxAmount)}`);
    if (exWorksPrice > 0) lines.push(`Ex-Works Price: ${formatExactCurrency(exWorksPrice)}`);
    if (effectiveLoadingCost > 0) lines.push(`Loading / Block: ${formatExactCurrency(effectiveLoadingCost)}`);
    if (finalDeliveryCostWithTax > 0) lines.push(`Delivery / Block (Inc. Tax): ${formatExactCurrency(finalDeliveryCostWithTax)}`);
    if (finalDeliveredPrice > 0) lines.push(`FINAL DELIVERED PRICE: ${formatExactCurrency(finalDeliveredPrice)}`);
    if (monthlyProfit > 0) lines.push(`Monthly Profit (26 Working Days): ${formatExactCurrency(monthlyProfit)}`);

    copyReceiptText(lines.join("\n"));
  };

  const handleCopyPage2PrintableSummary = () => {
    const lines: string[] = [
      `${companyName.toUpperCase()} — SCENARIOS, BREAK-EVEN, QUOTE & OPTIMIZER`,
      `Date: ${formatGregorianDateWithDay(quoteDate)} (EC: ${formatDateWithDay(quoteDate)})`,
      `Product: ${selectedHcb?.code || "HCB"}${selectedHcb?.name ? ` (${selectedHcb.name})` : ""}`,
      productionBlocks > 0 ? `Daily Output: ${formatNumber(productionBlocks)} pcs` : "",
      costPerBlock > 0 ? `Cost / Blk: ${formatExactCurrency(costPerBlock)}` : "",
      exWorksPrice > 0 ? `Ex-Works Price: ${formatExactCurrency(exWorksPrice)}` : "",
      finalDeliveredPrice > 0 ? `Delivered Price: ${formatExactCurrency(finalDeliveredPrice)}` : "",
      "",
      "1. SCENARIOS COMPARISON:",
      ...scenarioRows.map(
        (sc) =>
          `- ${sc.isBest ? "🏆 " : ""}${sc.label} (${sc.marginPct}%): Ex-Works ${formatExactCurrency(sc.exWorksPrice)} | Daily Profit ${formatExactCurrency(sc.dailyProfit)} | Monthly (${WORKING_DAYS_PER_MONTH}D) ${formatExactCurrency(sc.monthlyProfit)}`
      ),
      "",
      `2. BREAK-EVEN ANALYSIS (${WORKING_DAYS_PER_MONTH} Working Days/Mo, ${WORKING_DAYS_PER_WEEK} Days/Wk):`,
      `Fixed Costs / Month: ${formatExactCurrency(breakEvenAnalysis.fixedMonthly)}`,
      `Fixed Costs / Week: ${formatExactCurrency(breakEvenAnalysis.fixedWeekly)}`,
      `Fixed Costs / Day: ${formatExactCurrency(breakEvenAnalysis.fixedDaily)}`,
      `Profit / Block: ${formatExactCurrency(breakEvenAnalysis.profitPerBlock)}`,
      `Monthly BE: ${breakEvenAnalysis.monthlyBEBlocks > 0 ? `${formatNumber(breakEvenAnalysis.monthlyBEBlocks)} pcs` : "—"}`,
      `Weekly BE: ${breakEvenAnalysis.weeklyBEBlocks > 0 ? `${formatNumber(breakEvenAnalysis.weeklyBEBlocks)} pcs` : "—"}`,
      `Daily BE: ${breakEvenAnalysis.dailyBEBlocks > 0 ? `${formatNumber(breakEvenAnalysis.dailyBEBlocks)} pcs` : "—"}`,
    ].filter(Boolean);

    if (customerQuoteSummary.qty > 0) {
      lines.push("");
      lines.push("3. CUSTOMER QUOTE:");
      if (quoteCustomerName.trim()) lines.push(`Customer: ${quoteCustomerName.trim()}`);
      lines.push(`Your Qty = ${formatNumber(customerQuoteSummary.qty)} pcs`);
      lines.push(`Price / Blk (${quotePriceBasis === "exworks" ? "Ex-Works" : "Delivered"}): ${formatExactCurrency(customerQuoteSummary.baseUnitPrice)}`);
      lines.push(`Subtotal: ${formatExactCurrency(customerQuoteSummary.subtotal)}`);
      lines.push(`Discount = ${customerQuoteSummary.discountPct}% (-${formatExactCurrency(customerQuoteSummary.discountAmount)})`);
      lines.push(`Discounted Total = ${formatExactCurrency(customerQuoteSummary.discountedTotal)}`);
    }

    if (targetMonthlyProfit > 0 || productionBlocks > 0) {
      lines.push("");
      lines.push("4. PROFIT OPTIMIZER:");
      if (targetMonthlyProfit > 0) {
        lines.push(`Target Monthly Profit: ${formatExactCurrency(targetMonthlyProfit)}`);
        lines.push(`Required Daily Profit: ${formatExactCurrency(profitOptimizer.targetDaily)}`);
        if (profitOptimizer.reqBlocksAtCurrentMargin > 0) {
          lines.push(`Needed Output (at ${profitMarginPct}%): ${formatNumber(profitOptimizer.reqBlocksAtCurrentMargin)} pcs/day`);
        }
        if (profitOptimizer.reqMarginAtCurrentQty > 0) {
          lines.push(`Needed Margin (at ${formatNumber(productionBlocks)} pcs): ${profitOptimizer.reqMarginAtCurrentQty.toFixed(1)}% (Ex-Works ${formatExactCurrency(profitOptimizer.reqExWorksAtCurrentQty)})`);
        }
      }
      if (productionBlocks > 0) {
        profitOptimizer.scaleProjections.forEach((row) => {
          lines.push(
            `- ${row.incPct === 0 ? "Current" : `+${row.incPct}%`} (${formatNumber(row.newBlocks)} pcs): Cost ${formatExactCurrency(row.newCostPerBlock)}/blk | Monthly Profit ${formatExactCurrency(row.newMonthlyProfit)}`
          );
        });
      }
    }

    copyReceiptText(lines.join("\n"));
  };

  const deliveryLabel =
    deliveryMode === "own"
      ? "Own Truck"
      : deliveryMode === "hired"
      ? "Hired Truck"
      : "On-Site Pickup";

  const printableModal = printModalOpen
    ? createPortal(
        <div className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-6 bg-black/60 print:bg-white print:p-0">
          <div className="print-modal-content glass-popup w-full max-w-4xl my-auto max-h-[92vh] flex flex-col bg-white text-slate-900 rounded border border-slate-400 overflow-hidden print:max-h-none print:border-none print:shadow-none print:w-full">
            {/* Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4 border-b border-slate-300 bg-slate-100 shrink-0 print:hidden no-print">
              <div className="space-y-1">
                <h3 className="text-sm font-black uppercase text-slate-900 tracking-tight">
                  {printSheetPage === "calculator"
                    ? "Printable Cost & Price Calculation Sheet (Page 1)"
                    : "Printable Scenarios, Break-Even, Quote & Optimizer (Page 2)"}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPrintSheetPage("calculator")}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold border cursor-pointer ${
                      printSheetPage === "calculator"
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-200"
                    }`}
                  >
                    Page 1: Cost &amp; Price
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintSheetPage("analysis")}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold border cursor-pointer ${
                      printSheetPage === "analysis"
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-200"
                    }`}
                  >
                    Page 2: Scenarios &amp; Quote
                  </button>
                  <span className="text-[11px] text-slate-600 ml-1">
                    Empty and zero-value rows are excluded from print
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={
                    printSheetPage === "calculator"
                      ? handleCopyPrintableSummary
                      : handleCopyPage2PrintableSummary
                  }
                  className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer"
                >
                  Copy Summary
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold transition cursor-pointer"
                >
                  Print Sheet
                </button>
                <button
                  type="button"
                  onClick={() => setPrintModalOpen(false)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Printable Content */}
            <div className="p-4 sm:p-6 overflow-y-auto flex-1 print:p-2 print:overflow-visible">
              <div
                id="printable-document-sheet"
                className="printable-document printable-flow p-4 sm:p-6 bg-white text-slate-900 space-y-4 print:m-0"
              >
                {printSheetPage === "calculator" ? (
                  <>
                {/* Company Header */}
                <div className="border-b-2 border-slate-900 pb-3 text-center space-y-1">
                  {companyName && (
                    <h1 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight font-serif">
                      {companyName}
                    </h1>
                  )}
                  {(companyPhone || companyAddress) && (
                    <p className="text-xs sm:text-sm text-slate-900 font-bold">
                      {[companyPhone ? `Tel / ስልክ: ${companyPhone}` : "", companyAddress]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {companyTin && (
                    <p className="text-xs font-mono font-black text-slate-950">TIN / የግ.ከ.መ.ቁ: {companyTin}</p>
                  )}
                  <h2 className="text-sm font-black uppercase tracking-wider text-slate-950 pt-1">
                    HCB Production Cost &amp; Price Calculation Sheet / የብሎኬት ማምረቻ ወጪ እና ዋጋ ስሌት
                  </h2>
                </div>

                {/* Quote Info Strip (only shows non-zero metrics) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-slate-900 p-2.5 text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-600 block">Quote Date</span>
                    <span className="font-bold text-slate-950 block">{formatGregorianDateWithDay(quoteDate)}</span>
                    <span className="text-[10px] text-slate-700">EC: {formatDateWithDay(quoteDate)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-600 block">HCB Type</span>
                    <span className="font-black text-slate-950 block">
                      {selectedHcb?.code || "HCB"}
                    </span>
                    {selectedHcb?.name && (
                      <span className="text-[10px] text-slate-700">{selectedHcb.name}</span>
                    )}
                  </div>
                  {productionBlocks > 0 && (
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-600 block">
                        Daily Production
                      </span>
                      <span className="font-black font-mono text-sm text-slate-950">
                        {formatNumber(productionBlocks)} pcs
                      </span>
                    </div>
                  )}
                  {cementUsageBags > 0 && (
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-600 block">
                        Cement Usage
                      </span>
                      <span className="font-black font-mono text-sm text-slate-950">
                        {formatNumber(cementUsageBags)} bags/day
                      </span>
                    </div>
                  )}
                </div>

                {/* 1. Raw Materials (only non-zero rows) */}
                {printableRawMaterials.length > 0 && (
                  <div className="space-y-1.5 print-keep-together">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      1. Raw Materials (Per Day)
                    </h3>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 text-[10px] uppercase font-black">
                        <tr>
                          <th className="py-1.5 px-2 text-left border-r border-slate-300">Item</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-300">Qty / Day</th>
                          <th className="py-1.5 px-2 text-center border-r border-slate-300">Unit</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-300">Unit Cost</th>
                          <th className="py-1.5 px-2 text-right">Total (Br)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {printableRawMaterials.map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">{row.name}</td>
                            <td className="py-1.5 px-2 text-right font-mono font-bold border-r border-slate-300">
                              {formatNumber(row.qty)}
                            </td>
                            <td className="py-1.5 px-2 text-center border-r border-slate-300">{row.unit}</td>
                            <td className="py-1.5 px-2 text-right font-mono border-r border-slate-300">
                              {formatExactCurrency(row.unitCost)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-black tabular-nums">
                              {formatExactCurrency(row.total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-900 font-black">
                          <td colSpan={4} className="py-1.5 px-2 uppercase">
                            Total Raw Materials (Daily)
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums">
                            {formatExactCurrency(rawMaterialTotals.total)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}

                {/* 2. Daily Production Costs (only non-zero rows) */}
                {printableProdCosts.length > 0 && (
                  <div className="space-y-1.5 print-keep-together">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      2. Daily Production Costs
                    </h3>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 text-[10px] uppercase font-black">
                        <tr>
                          <th className="py-1.5 px-2 text-left border-r border-slate-300">Item</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-300">Qty</th>
                          <th className="py-1.5 px-2 text-center border-r border-slate-300">Unit</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-300">Rate / Cost</th>
                          <th className="py-1.5 px-2 text-right">Total / Day (Br)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {printableProdCosts.map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">{row.name}</td>
                            <td className="py-1.5 px-2 text-right font-mono font-bold border-r border-slate-300">
                              {formatNumber(row.qty)}
                            </td>
                            <td className="py-1.5 px-2 text-center border-r border-slate-300">{row.unit}</td>
                            <td className="py-1.5 px-2 text-right font-mono border-r border-slate-300">
                              {formatExactCurrency(row.rate)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-black tabular-nums">
                              {formatExactCurrency(row.total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-900 font-black">
                          <td colSpan={4} className="py-1.5 px-2 uppercase">
                            Total Production Costs (Daily)
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums">
                            {formatExactCurrency(prodCostTotals.total)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}

                {/* 3. Overhead Costs (only non-zero rows) */}
                {printableOverheads.length > 0 && (
                  <div className="space-y-1.5 print-keep-together">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      3. Overhead Costs (Monthly → Daily)
                    </h3>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 text-[10px] uppercase font-black">
                        <tr>
                          <th className="py-1.5 px-2 text-left border-r border-slate-300">Item</th>
                          <th className="py-1.5 px-2 text-right border-r border-slate-300">Monthly (Br)</th>
                          <th className="py-1.5 px-2 text-right">Daily (Br)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {printableOverheads.map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">{row.name}</td>
                            <td className="py-1.5 px-2 text-right font-mono border-r border-slate-300">
                              {formatExactCurrency(row.monthly)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-black tabular-nums">
                              {formatExactCurrency(row.daily)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-900 font-black">
                          <td colSpan={2} className="py-1.5 px-2 uppercase">
                            Total Daily Overhead (/ {WORKING_DAYS_PER_MONTH} working days)
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums">
                            {formatExactCurrency(overheadTotals.totalDaily)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}

                {printableRawMaterials.length === 0 &&
                  printableProdCosts.length === 0 &&
                  printableOverheads.length === 0 &&
                  totalDailyCost <= 0 && (
                    <div className="border border-slate-300 p-4 text-center text-xs text-slate-600 font-semibold">
                      No non-zero cost rows entered yet. Enter quantities and unit costs to populate the printable sheet.
                    </div>
                  )}

                {/* 4. Final Pricing & Cost Summary (Hides 0 lines) */}
                {(totalDailyCost > 0 || costPerBlock > 0 || finalDeliveredPrice > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 print-keep-together">
                    <div className="border border-slate-900 p-3 space-y-1.5 text-xs">
                      <h4 className="font-black uppercase text-[11px] border-b border-slate-400 pb-1">
                        Daily Cost &amp; Unit Cost Summary
                      </h4>
                      {rawMaterialTotals.total > 0 && (
                        <div className="flex justify-between">
                          <span>Raw Materials (Daily):</span>
                          <span className="font-bold font-mono">{formatExactCurrency(rawMaterialTotals.total)}</span>
                        </div>
                      )}
                      {prodCostTotals.total > 0 && (
                        <div className="flex justify-between">
                          <span>Production Costs (Daily):</span>
                          <span className="font-bold font-mono">{formatExactCurrency(prodCostTotals.total)}</span>
                        </div>
                      )}
                      {overheadTotals.totalDaily > 0 && (
                        <div className="flex justify-between">
                          <span>Overhead (Daily):</span>
                          <span className="font-bold font-mono">{formatExactCurrency(overheadTotals.totalDaily)}</span>
                        </div>
                      )}
                      {totalDailyCost > 0 && (
                        <div className="flex justify-between border-t border-slate-400 pt-1 font-black">
                          <span>TOTAL DAILY COST:</span>
                          <span className="font-mono">{formatExactCurrency(totalDailyCost)}</span>
                        </div>
                      )}
                      {productionBlocks > 0 && (
                        <div className="flex justify-between">
                          <span>Blocks Produced / Day:</span>
                          <span className="font-bold font-mono">{formatNumber(productionBlocks)} pcs</span>
                        </div>
                      )}
                      {costPerBlock > 0 && (
                        <div className="flex justify-between border-t-2 border-slate-900 pt-1.5 text-sm font-black">
                          <span>COST PER BLOCK:</span>
                          <span className="font-mono">{formatExactCurrency(costPerBlock)}</span>
                        </div>
                      )}
                    </div>

                    <div className="border border-slate-900 p-3 space-y-1.5 text-xs">
                      <h4 className="font-black uppercase text-[11px] border-b border-slate-400 pb-1">
                        Selling Price Breakdown ({selectedHcb?.code || "HCB"})
                      </h4>
                      {costPerBlock > 0 && (
                        <div className="flex justify-between">
                          <span>Base Cost / Block:</span>
                          <span className="font-bold font-mono">{formatExactCurrency(costPerBlock)}</span>
                        </div>
                      )}
                      {profitPerBlock > 0 && (
                        <div className="flex justify-between">
                          <span>Profit Margin ({profitMarginPct}%):</span>
                          <span className="font-bold font-mono">{formatExactCurrency(profitPerBlock)}</span>
                        </div>
                      )}
                      {priceBeforeTax > 0 && taxAmount > 0 && (
                        <div className="flex justify-between">
                          <span>Price Before Tax:</span>
                          <span className="font-bold font-mono">{formatExactCurrency(priceBeforeTax)}</span>
                        </div>
                      )}
                      {taxAmount > 0 && (
                        <div className="flex justify-between">
                          <span>VAT / Tax ({taxRatePct}%):</span>
                          <span className="font-bold font-mono">{formatExactCurrency(taxAmount)}</span>
                        </div>
                      )}
                      {exWorksPrice > 0 && (
                        <div className="flex justify-between border-t border-slate-400 pt-1 font-black">
                          <span>Ex-Works Price:</span>
                          <span className="font-mono">{formatExactCurrency(exWorksPrice)}</span>
                        </div>
                      )}
                      {effectiveLoadingCost > 0 && (
                        <div className="flex justify-between">
                          <span>Loading Cost / Block:</span>
                          <span className="font-bold font-mono">{formatExactCurrency(effectiveLoadingCost)}</span>
                        </div>
                      )}
                      {finalDeliveryCostWithTax > 0 && (
                        <div className="flex justify-between">
                          <span>Delivery ({deliveryLabel}):</span>
                          <span className="font-bold font-mono">{formatExactCurrency(finalDeliveryCostWithTax)}</span>
                        </div>
                      )}
                      {finalDeliveredPrice > 0 && (
                        <div className="flex justify-between border-t-2 border-slate-900 pt-1.5 text-sm font-black">
                          <span>FINAL DELIVERED PRICE / PC:</span>
                          <span className="font-mono">{formatExactCurrency(finalDeliveredPrice)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 5. Profit Projection (Only if non-zero) */}
                {(profitPerBlock > 0 || dailyProfit > 0 || monthlyProfit > 0) && (
                  <div className="border border-slate-900 p-3 text-xs grid grid-cols-3 gap-3 print-keep-together">
                    {profitPerBlock > 0 && (
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">Profit / Block</span>
                        <span className="font-black font-mono text-sm">{formatExactCurrency(profitPerBlock)}</span>
                      </div>
                    )}
                    {dailyProfit > 0 && (
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">
                          Daily Profit ({formatNumber(productionBlocks)} pcs)
                        </span>
                        <span className="font-black font-mono text-sm">{formatExactCurrency(dailyProfit)}</span>
                      </div>
                    )}
                    {monthlyProfit > 0 && (
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">
                          Monthly Profit ({WORKING_DAYS_PER_MONTH} Days)
                        </span>
                        <span className="font-black font-mono text-sm">{formatExactCurrency(monthlyProfit)}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Signature Footer */}
                <div className="pt-4 border-t border-slate-400 flex justify-between items-end text-[11px] text-slate-800 print-keep-together">
                  <div className="w-56">
                    <p className="font-bold uppercase text-slate-950">Prepared By ({companyName})</p>
                    <div className="h-8 border-b border-dashed border-slate-500 mt-1" />
                  </div>
                  <div className="text-right text-[10px] text-slate-600">
                    Printed on {formatGregorianDateWithDay(todayISO())}
                  </div>
                </div>
                  </>
                ) : (
                  <>
                    {/* PAGE 2 PRINTABLE SHEET */}
                    <div className="border-b-2 border-slate-900 pb-3 text-center space-y-1">
                      <h1 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight font-serif">
                        {companyName}
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-900 font-bold">
                        Tel: {companyPhone}
                        {companyAddress ? ` · ${companyAddress}` : ""}
                      </p>
                      {companyTin && (
                        <p className="text-xs font-mono font-black text-slate-950">TIN: {companyTin}</p>
                      )}
                      <h2 className="text-sm font-black uppercase tracking-wider text-slate-950 pt-1">
                        Scenarios Comparison, Break-Even, Customer Quote &amp; Profit Optimizer
                      </h2>
                    </div>

                    {/* Live Context Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 border border-slate-900 p-2.5 text-xs">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-600 block">Selected HCB</span>
                        <span className="font-black text-slate-950 block">{selectedHcb?.code || "HCB"}</span>
                        <span className="text-[10px] text-slate-700">{formatGregorianDateWithDay(quoteDate)}</span>
                      </div>
                      {productionBlocks > 0 && (
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Daily Production</span>
                          <span className="font-black font-mono text-sm text-slate-950">
                            {formatNumber(productionBlocks)} pcs
                          </span>
                        </div>
                      )}
                      {costPerBlock > 0 && (
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Cost / Blk</span>
                          <span className="font-black font-mono text-sm text-slate-950">
                            {formatExactCurrency(costPerBlock)}
                          </span>
                        </div>
                      )}
                      {exWorksPrice > 0 && (
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Ex-Works Price</span>
                          <span className="font-black font-mono text-sm text-slate-950">
                            {formatExactCurrency(exWorksPrice)}
                          </span>
                        </div>
                      )}
                      {finalDeliveredPrice > 0 && (
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Delivered Price</span>
                          <span className="font-black font-mono text-sm text-slate-950">
                            {formatExactCurrency(finalDeliveredPrice)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 1. Scenarios Comparison */}
                    <div className="space-y-1.5 print-keep-together">
                      <h3 className="text-xs font-black uppercase tracking-wider text-slate-950">
                        1. Scenarios Comparison (Profit Margin Modeling)
                      </h3>
                      <table className="w-full text-xs border border-slate-900">
                        <thead className="border-b-2 border-slate-900 text-[10px] uppercase font-black">
                          <tr>
                            <th className="py-1.5 px-2 text-left border-r border-slate-300">Metric</th>
                            {scenarioRows.map((sc) => (
                              <th key={sc.key} className="py-1.5 px-2 text-right border-r last:border-r-0 border-slate-300">
                                {sc.isBest ? "🏆 " : ""}
                                {sc.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-300">
                          <tr>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">Profit Margin (%)</td>
                            {scenarioRows.map((sc) => (
                              <td key={sc.key} className="py-1.5 px-2 text-right font-mono font-bold border-r last:border-r-0 border-slate-300">
                                {sc.marginPct}%
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">Daily Production</td>
                            {scenarioRows.map((sc) => (
                              <td key={sc.key} className="py-1.5 px-2 text-right font-mono border-r last:border-r-0 border-slate-300">
                                {formatNumber(sc.dailyProduction)} pcs
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">Cost / Blk</td>
                            {scenarioRows.map((sc) => (
                              <td key={sc.key} className="py-1.5 px-2 text-right font-mono border-r last:border-r-0 border-slate-300">
                                {formatExactCurrency(sc.costPerBlock)}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">Ex-Works Price</td>
                            {scenarioRows.map((sc) => (
                              <td key={sc.key} className="py-1.5 px-2 text-right font-mono font-black border-r last:border-r-0 border-slate-300">
                                {formatExactCurrency(sc.exWorksPrice)}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">Daily Profit</td>
                            {scenarioRows.map((sc) => (
                              <td key={sc.key} className="py-1.5 px-2 text-right font-mono font-black border-r last:border-r-0 border-slate-300">
                                {sc.isBest ? "🏆 " : ""}
                                {formatExactCurrency(sc.dailyProfit)}
                              </td>
                            ))}
                          </tr>
                          <tr>
                            <td className="py-1.5 px-2 font-bold border-r border-slate-300">Monthly Profit ({WORKING_DAYS_PER_MONTH} Days)</td>
                            {scenarioRows.map((sc) => (
                              <td key={sc.key} className="py-1.5 px-2 text-right font-mono font-bold border-r last:border-r-0 border-slate-300">
                                {formatExactCurrency(sc.monthlyProfit)}
                              </td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    {/* 2. Break-Even Analysis */}
                    <div className="space-y-1.5 print-keep-together">
                      <h3 className="text-xs font-black uppercase tracking-wider text-slate-950">
                        2. Break-Even Analysis ({WORKING_DAYS_PER_MONTH} Days/Mo · {WORKING_DAYS_PER_WEEK} Days/Wk)
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border border-slate-900 p-2.5 text-xs">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Fixed Costs / Month</span>
                          <span className="font-black font-mono">{formatExactCurrency(breakEvenAnalysis.fixedMonthly)}</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Fixed Costs / Week</span>
                          <span className="font-black font-mono">{formatExactCurrency(breakEvenAnalysis.fixedWeekly)}</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Fixed Costs / Day</span>
                          <span className="font-black font-mono">{formatExactCurrency(breakEvenAnalysis.fixedDaily)}</span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Profit / Block</span>
                          <span className="font-black font-mono">{formatExactCurrency(breakEvenAnalysis.profitPerBlock)}</span>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 border border-slate-900 p-2.5 text-xs">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Monthly BE ({WORKING_DAYS_PER_MONTH}D)</span>
                          <span className="font-black font-mono text-sm">
                            {breakEvenAnalysis.monthlyBEBlocks > 0
                              ? `${formatNumber(breakEvenAnalysis.monthlyBEBlocks)} pcs`
                              : "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Weekly BE ({WORKING_DAYS_PER_WEEK}D)</span>
                          <span className="font-black font-mono text-sm">
                            {breakEvenAnalysis.weeklyBEBlocks > 0
                              ? `${formatNumber(breakEvenAnalysis.weeklyBEBlocks)} pcs`
                              : "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-600 block">Daily BE</span>
                          <span className="font-black font-mono text-sm">
                            {breakEvenAnalysis.dailyBEBlocks > 0
                              ? `${formatNumber(breakEvenAnalysis.dailyBEBlocks)} pcs`
                              : "—"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 3. Customer Quote & Bulk Discount Table */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 print-keep-together">
                      <div className="border border-slate-900 p-3 space-y-1.5 text-xs">
                        <h4 className="font-black uppercase text-[11px] border-b border-slate-400 pb-1">
                          3. Customer Quote ({quotePriceBasis === "exworks" ? "Ex-Works" : "Delivered"})
                        </h4>
                        {quoteCustomerName.trim() !== "" && (
                          <div className="flex justify-between">
                            <span>Customer:</span>
                            <span className="font-bold">{quoteCustomerName.trim()}</span>
                          </div>
                        )}
                        {customerQuoteSummary.qty > 0 && (
                          <>
                            <div className="flex justify-between">
                              <span>Your Qty =</span>
                              <span className="font-bold font-mono">{formatNumber(customerQuoteSummary.qty)} pcs</span>
                            </div>
                            <div className="flex justify-between">
                              <span>Price / Blk:</span>
                              <span className="font-bold font-mono">{formatExactCurrency(customerQuoteSummary.baseUnitPrice)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span>Subtotal:</span>
                              <span className="font-bold font-mono">{formatExactCurrency(customerQuoteSummary.subtotal)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span>Discount =</span>
                              <span className="font-bold font-mono">
                                {customerQuoteSummary.discountPct}% (-{formatExactCurrency(customerQuoteSummary.discountAmount)})
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>Discounted Price / Blk:</span>
                              <span className="font-bold font-mono">{formatExactCurrency(customerQuoteSummary.discountedUnitPrice)}</span>
                            </div>
                            <div className="flex justify-between border-t-2 border-slate-900 pt-1 text-sm font-black">
                              <span>DISCOUNTED TOTAL =</span>
                              <span className="font-mono">{formatExactCurrency(customerQuoteSummary.discountedTotal)}</span>
                            </div>
                          </>
                        )}
                        {customerQuoteSummary.qty <= 0 && (
                          <p className="text-slate-600 italic">No customer quantity entered.</p>
                        )}
                      </div>

                      <div className="border border-slate-900 p-3 space-y-1.5 text-xs">
                        <h4 className="font-black uppercase text-[11px] border-b border-slate-400 pb-1">
                          4. Bulk Discount Schedule
                        </h4>
                        <table className="w-full text-xs">
                          <thead className="border-b border-slate-400 text-[10px] uppercase font-black">
                            <tr>
                              <th className="py-1 text-left">Min</th>
                              <th className="py-1 text-left">Max</th>
                              <th className="py-1 text-right">Discount</th>
                              <th className="py-1 text-right">Price / Blk</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {bulkDiscountTiers.map((tier) => {
                              const tierPrice =
                                customerQuoteSummary.baseUnitPrice *
                                (1 - Math.max(0, Math.min(100, Number(tier.discountPct) || 0)) / 100);
                              return (
                                <tr
                                  key={tier.id}
                                  className={customerQuoteSummary.matchedTierId === tier.id ? "font-black" : ""}
                                >
                                  <td className="py-1 font-mono">
                                    {formatNumber(
                                      tier.min === 501
                                        ? 500
                                        : tier.min === 1001
                                        ? 1000
                                        : tier.min === 2501
                                        ? 2500
                                        : tier.min === 5001
                                        ? 5000
                                        : tier.min === 10001
                                        ? 10000
                                        : tier.min
                                    )}
                                  </td>
                                  <td className="py-1 font-mono">
                                    {tier.max === null ? "Above 10,000" : formatNumber(tier.max)}
                                  </td>
                                  <td className="py-1 text-right font-mono">{tier.discountPct}%</td>
                                  <td className="py-1 text-right font-mono">{formatExactCurrency(tierPrice)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* 5. Profit Optimizer */}
                    {(targetMonthlyProfit > 0 || productionBlocks > 0) && (
                      <div className="space-y-1.5 print-keep-together">
                        <h3 className="text-xs font-black uppercase tracking-wider text-slate-950">
                          5. Profit Optimizer ({WORKING_DAYS_PER_MONTH} Working Days)
                        </h3>
                        {targetMonthlyProfit > 0 && (
                          <div className="grid grid-cols-3 gap-2 border border-slate-900 p-2.5 text-xs">
                            <div>
                              <span className="text-[10px] font-bold uppercase text-slate-600 block">
                                Target Monthly Profit
                              </span>
                              <span className="font-black font-mono">{formatExactCurrency(targetMonthlyProfit)}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase text-slate-600 block">
                                Needed Output (At {profitMarginPct}%)
                              </span>
                              <span className="font-black font-mono">
                                {profitOptimizer.reqBlocksAtCurrentMargin > 0
                                  ? `${formatNumber(profitOptimizer.reqBlocksAtCurrentMargin)} pcs/day`
                                  : "—"}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase text-slate-600 block">
                                Needed Margin / Ex-Works
                              </span>
                              <span className="font-black font-mono">
                                {profitOptimizer.reqMarginAtCurrentQty > 0
                                  ? `${profitOptimizer.reqMarginAtCurrentQty.toFixed(1)}% (${formatExactCurrency(profitOptimizer.reqExWorksAtCurrentQty)})`
                                  : "—"}
                              </span>
                            </div>
                          </div>
                        )}
                        {productionBlocks > 0 && (
                          <table className="w-full text-xs border border-slate-900">
                            <thead className="border-b-2 border-slate-900 text-[10px] uppercase font-black">
                              <tr>
                                <th className="py-1.5 px-2 text-left border-r border-slate-300">Production Boost</th>
                                <th className="py-1.5 px-2 text-right border-r border-slate-300">Daily Output</th>
                                <th className="py-1.5 px-2 text-right border-r border-slate-300">Cost / Blk</th>
                                <th className="py-1.5 px-2 text-right border-r border-slate-300">Daily Profit</th>
                                <th className="py-1.5 px-2 text-right">Monthly Profit ({WORKING_DAYS_PER_MONTH}D)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-300">
                              {profitOptimizer.scaleProjections.map((row) => (
                                <tr key={row.incPct}>
                                  <td className="py-1.5 px-2 font-bold border-r border-slate-300">
                                    {row.incPct === 0 ? "Current Baseline" : `+${row.incPct}% Daily Volume`}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono border-r border-slate-300">
                                    {formatNumber(row.newBlocks)} pcs
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono border-r border-slate-300">
                                    {formatExactCurrency(row.newCostPerBlock)}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono font-bold border-r border-slate-300">
                                    {formatExactCurrency(row.newDailyProfit)}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono font-black">
                                    {formatExactCurrency(row.newMonthlyProfit)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}

                    {/* Signature Footer */}
                    <div className="pt-4 border-t border-slate-400 flex justify-between items-end text-[11px] text-slate-800 print-keep-together">
                      <div className="w-56">
                        <p className="font-bold uppercase text-slate-950">Prepared By ({companyName})</p>
                        <div className="h-8 border-b border-dashed border-slate-500 mt-1" />
                      </div>
                      <div className="text-right text-[10px] text-slate-600">
                        Printed on {formatGregorianDateWithDay(todayISO())}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Price Calculator & Cost Estimator"
        subtitle="Detailed cost-per-block breakdown, raw materials, overhead apportionment, ex-works pricing, and delivery modeling"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-1 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold uppercase">
              Draft Auto-Saved
            </span>
            <Button
              variant="outline"
              onClick={handleResetCalculator}
              className="text-xs font-bold"
            >
              Reset / Clear
            </Button>
            <Button
              variant="outline"
              onClick={() => setHistoryModalOpen(true)}
              className="text-xs font-bold"
            >
              Saved History ({savedCalculations.length})
            </Button>
            <Button
              variant="outline"
              onClick={handleSaveToHistory}
              className="text-xs font-bold bg-slate-900 text-white hover:bg-black"
            >
              Save to History
            </Button>
            <Button
              onClick={() => {
                setPrintSheetPage(activePage);
                setPrintModalOpen(true);
              }}
              className="bg-slate-900 hover:bg-black text-white font-bold text-xs"
            >
              {activePage === "analysis" ? "Print Page 2 Sheet" : "Print Sheet"}
            </Button>
          </div>
        }
      />

      {/* Page Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2 print:hidden">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActivePage("calculator")}
            className={`px-3.5 py-2 rounded text-xs font-black uppercase tracking-wide border transition cursor-pointer ${
              activePage === "calculator"
                ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 border-slate-900 dark:border-slate-100"
                : "bg-white text-foreground border-border hover:bg-slate-100"
            }`}
          >
            Page 1 · Cost &amp; Price Calculator
          </button>
          <button
            type="button"
            onClick={() => setActivePage("analysis")}
            className={`px-3.5 py-2 rounded text-xs font-black uppercase tracking-wide border transition cursor-pointer ${
              activePage === "analysis"
                ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 border-slate-900 dark:border-slate-100"
                : "bg-white text-foreground border-border hover:bg-slate-100"
            }`}
          >
            Page 2 · Scenarios, Break-Even, Quote &amp; Optimizer
          </button>
        </div>
        <div className="text-[11px] font-mono text-muted-foreground">
          Work Calendar: <strong className="text-foreground">{WORKING_DAYS_PER_WEEK} days/wk</strong> ·{" "}
          <strong className="text-foreground">{WORKING_DAYS_PER_MONTH} days/mo</strong>
        </div>
      </div>

      {/* On-screen Page 1 wrapper (print modal uses .printable-document) */}
      <div
        id="printable-document-sheet"
        className={`printable-flow space-y-6 print:bg-white print:text-black ${
          activePage !== "calculator" ? "hidden" : ""
        }`}
      >
        {/* Print-only header */}
        <div className="hidden print:block border-b-2 border-slate-900 pb-3 text-center space-y-1">
          <h1 className="text-2xl font-black uppercase tracking-tight font-serif">{companyName}</h1>
          <p className="text-xs font-bold">Tel: {companyPhone} · {companyAddress}</p>
          {companyTin && <p className="text-xs font-mono font-bold">TIN: {companyTin}</p>}
          <h2 className="text-sm font-black uppercase pt-1">HCB Production Cost &amp; Price Calculation Sheet</h2>
        </div>

        {/* 1. PRODUCT SELECTOR & QUOTE INFO */}
        <div className="app-card p-5 space-y-4">
          <h3 className="text-sm font-black uppercase text-foreground border-b border-border pb-2">
            Product Selector &amp; Quote Info
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="app-label">Quote Date</label>
              <EthiopianDateInput value={quoteDate} onChange={setQuoteDate} compact />
            </div>
            <div>
              <label className="app-label">Select HCB Type</label>
              <select
                value={selectedHcbId}
                onChange={(e) => setSelectedHcbId(e.target.value)}
                className="app-input h-10 sm:h-9 font-bold text-base sm:text-sm"
              >
                <option value="">-- Select HCB Type --</option>
                {hcbTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name} ({t.blocks_per_panel} blk/pnl)
                  </option>
                ))}
              </select>
            </div>
            <div className={productionBlocks <= 0 ? "print:hidden" : ""}>
              <label className="app-label">Daily Production Target (pcs)</label>
              <input
                type="number"
                min="0"
                step="50"
                value={dailyProduction || ""}
                onChange={(e) => setDailyProduction(Number(e.target.value) || 0)}
                placeholder="0"
                className="app-input h-10 sm:h-9 font-bold font-mono text-base"
              />
            </div>
            <div className={cementUsageBags <= 0 ? "print:hidden" : ""}>
              <label className="app-label">Cement Usage (Bags / Day)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={cementUsageBags || ""}
                onChange={(e) => handleCementUsageChange(Number(e.target.value) || 0)}
                placeholder="0"
                className="app-input h-10 sm:h-9 font-bold font-mono text-base"
              />
            </div>
          </div>
        </div>

        {/* 2. RAW MATERIALS (per day) */}
        <div className={`app-card p-5 space-y-4 ${printableRawMaterials.length === 0 ? "print:hidden" : ""}`}>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-black uppercase text-foreground">
              1. Raw Materials (per day)
            </h3>
            <div className="flex items-center gap-3">
              <span className="text-xs font-black uppercase text-foreground bg-slate-200 px-2 py-0.5 rounded">
                Subtotal: {formatCurrency(rawMaterialTotals.total)}
              </span>
              <button
                type="button"
                onClick={() =>
                  setCustomRawMaterials([
                    ...customRawMaterials,
                    { id: `rm-${Date.now()}`, name: "", qty: 0, unit: "units", unitCost: 0 },
                  ])
                }
                className="px-2.5 py-1 rounded border border-border bg-slate-100 hover:bg-slate-200 text-xs font-bold text-foreground cursor-pointer print:hidden"
              >
                + Add Custom Item
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-border rounded">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-foreground font-bold border-b border-border text-[10px] uppercase">
                <tr>
                  <th className="p-2.5 text-left">Item</th>
                  <th className="p-2.5 text-right">Qty / Day</th>
                  <th className="p-2.5 text-center">Unit</th>
                  <th className="p-2.5 text-right">Unit Cost (Br)</th>
                  <th className="p-2.5 text-right">Total (Br)</th>
                  <th className="p-2.5 text-left print:hidden">Notes / Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr className={`bg-blue-50/50 ${rawMaterialTotals.cementCost <= 0 ? "print:hidden" : ""}`}>
                  <td className="p-2.5 font-bold text-blue-950">Cement (From Usage)</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.cement.qty || ""}
                      onChange={(e) => handleCementUsageChange(Number(e.target.value) || 0)}
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">bags (50kg)</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.cement.unitCost || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          cement: { ...rawMaterials.cement, unitCost: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums text-blue-950">
                    {formatCurrency(rawMaterialTotals.cementCost)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">
                    50kg bag
                  </td>
                </tr>

                <tr className={rawMaterialTotals.pumice <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Pumice</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.pumice.qty || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          pumice: { ...rawMaterials.pumice, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">trips</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.pumice.unitCost || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          pumice: { ...rawMaterials.pumice, unitCost: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(rawMaterialTotals.pumice)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">Truck trip</td>
                </tr>

                <tr className={rawMaterialTotals.gravel <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Gravel</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.gravel.qty || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          gravel: { ...rawMaterials.gravel, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">trips</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.gravel.unitCost || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          gravel: { ...rawMaterials.gravel, unitCost: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(rawMaterialTotals.gravel)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">Crushed stone</td>
                </tr>

                <tr className={rawMaterialTotals.water <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Water</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.water.qty || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          water: { ...rawMaterials.water, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">liters</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.water.unitCost || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          water: { ...rawMaterials.water, unitCost: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(rawMaterialTotals.water)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">Curing &amp; mixing</td>
                </tr>

                <tr className={rawMaterialTotals.additives <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Additives</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.additives.qty || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          additives: { ...rawMaterials.additives, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">—</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={rawMaterials.additives.unitCost || ""}
                      onChange={(e) =>
                        setRawMaterials({
                          ...rawMaterials,
                          additives: { ...rawMaterials.additives, unitCost: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(rawMaterialTotals.additives)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">Hardener / chemical</td>
                </tr>

                {customRawMaterials.map((item, idx) => {
                  const rowTotal = item.qty * item.unitCost;
                  const hideInPrint = !item.name.trim() || rowTotal <= 0;
                  return (
                    <tr key={item.id} className={`bg-slate-50 ${hideInPrint ? "print:hidden" : ""}`}>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => {
                            const updated = [...customRawMaterials];
                            updated[idx].name = e.target.value;
                            setCustomRawMaterials(updated);
                          }}
                          placeholder="Custom material name"
                          className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold w-full min-w-[160px]"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.qty || ""}
                          onChange={(e) => {
                            const updated = [...customRawMaterials];
                            updated[idx].qty = Number(e.target.value) || 0;
                            setCustomRawMaterials(updated);
                          }}
                          placeholder="0"
                          className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="text"
                          value={item.unit}
                          onChange={(e) => {
                            const updated = [...customRawMaterials];
                            updated[idx].unit = e.target.value;
                            setCustomRawMaterials(updated);
                          }}
                          placeholder="unit"
                          className="app-input h-10 sm:h-8 text-center text-base sm:text-xs w-24 min-w-[96px] mx-auto font-bold"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.unitCost || ""}
                          onChange={(e) => {
                            const updated = [...customRawMaterials];
                            updated[idx].unitCost = Number(e.target.value) || 0;
                            setCustomRawMaterials(updated);
                          }}
                          placeholder="0.00"
                          className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                        />
                      </td>
                      <td className="p-2.5 text-right font-black tabular-nums">
                        {formatCurrency(rowTotal)}
                      </td>
                      <td className="p-2.5 print:hidden">
                        <button
                          type="button"
                          onClick={() => setCustomRawMaterials(customRawMaterials.filter((i) => i.id !== item.id))}
                          className="text-red-600 font-bold text-xs hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-black">
                  <td colSpan={4} className="p-3 uppercase tracking-wider">TOTAL RAW MATERIALS (Daily)</td>
                  <td colSpan={2} className="p-3 text-right text-sm tabular-nums">
                    {formatCurrency(rawMaterialTotals.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* 3. DAILY PRODUCTION COSTS */}
        <div className={`app-card p-5 space-y-4 ${printableProdCosts.length === 0 ? "print:hidden" : ""}`}>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-black uppercase text-foreground">
              2. Daily Production Costs
            </h3>
            <div className="flex items-center gap-3">
              <span className="text-xs font-black uppercase text-foreground bg-slate-200 px-2 py-0.5 rounded">
                Subtotal: {formatCurrency(prodCostTotals.total)}
              </span>
              <button
                type="button"
                onClick={() =>
                  setCustomProdCosts([
                    ...customProdCosts,
                    { id: `pc-${Date.now()}`, name: "", qty: 0, unit: "persons", unitCost: 0 },
                  ])
                }
                className="px-2.5 py-1 rounded border border-border bg-slate-100 hover:bg-slate-200 text-xs font-bold text-foreground cursor-pointer print:hidden"
              >
                + Add Custom Cost
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-border rounded">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-foreground font-bold border-b border-border text-[10px] uppercase">
                <tr>
                  <th className="p-2.5 text-left">Item</th>
                  <th className="p-2.5 text-right">Qty</th>
                  <th className="p-2.5 text-center">Unit</th>
                  <th className="p-2.5 text-right">Rate / Cost (Br)</th>
                  <th className="p-2.5 text-right">Total / Day (Br)</th>
                  <th className="p-2.5 text-left print:hidden">Basis / Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr className={`bg-amber-50/50 ${totalElectricityCostDaily <= 0 ? "print:hidden" : ""}`}>
                  <td className="p-2.5 font-bold text-amber-950 dark:text-amber-200">Electricity (Per Block)</td>
                  <td className="p-2.5 text-right font-mono font-bold text-foreground">
                    {formatNumber(productionBlocks)}
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">blocks</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={electricityPerBlock || ""}
                      onChange={(e) => setElectricityPerBlock(Number(e.target.value) || 0)}
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums text-amber-950 dark:text-amber-200">
                    {formatCurrency(totalElectricityCostDaily)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">Input per block × daily output</td>
                </tr>

                <tr className={prodCostTotals.machineOp <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">
                    Machine Operator
                    <span className="block text-[10px] font-normal text-muted-foreground">Weekly rate input (÷ 6 days)</span>
                  </td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      value={prodCosts.machineOperator.qty || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          machineOperator: { ...prodCosts.machineOperator, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">person</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={prodCosts.machineOperator.rate || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          machineOperator: { ...prodCosts.machineOperator, rate: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="Weekly Br"
                      title="Weekly rate (automatically divided by 6 working days)"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(prodCostTotals.machineOp)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">
                    Weekly ÷ 6 ({formatCurrency(prodCostTotals.machineOpDailyRate)}/day)
                  </td>
                </tr>

                <tr className={prodCostTotals.helpers <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Helpers</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      value={prodCosts.helpers.qty || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          helpers: { ...prodCosts.helpers, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">persons</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={prodCosts.helpers.rate || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          helpers: { ...prodCosts.helpers, rate: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(prodCostTotals.helpers)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">rate × qty</td>
                </tr>

                <tr className={prodCostTotals.mixerOp <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">
                    Mixer Operator
                    <span className="block text-[10px] font-normal text-muted-foreground">Weekly rate input (÷ 6 days)</span>
                  </td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      value={prodCosts.mixerOperator.qty || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          mixerOperator: { ...prodCosts.mixerOperator, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">person</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={prodCosts.mixerOperator.rate || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          mixerOperator: { ...prodCosts.mixerOperator, rate: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="Weekly Br"
                      title="Weekly rate (automatically divided by 6 working days)"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(prodCostTotals.mixerOp)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">
                    Weekly ÷ 6 ({formatCurrency(prodCostTotals.mixerOpDailyRate)}/day)
                  </td>
                </tr>

                <tr className={prodCostTotals.maintenance <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Maintenance</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      value={prodCosts.maintenance.qty || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          maintenance: { ...prodCosts.maintenance, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">day</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={prodCosts.maintenance.rate || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          maintenance: { ...prodCosts.maintenance, rate: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(prodCostTotals.maintenance)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">Daily allowance</td>
                </tr>

                <tr className={prodCostTotals.oilFuel <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Oil / Fuel (Generator)</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      value={prodCosts.oilFuel.qty || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          oilFuel: { ...prodCosts.oilFuel, qty: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0"
                      className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-center text-muted-foreground">day</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={prodCosts.oilFuel.rate || ""}
                      onChange={(e) =>
                        setProdCosts({
                          ...prodCosts,
                          oilFuel: { ...prodCosts.oilFuel, rate: Number(e.target.value) || 0 },
                        })
                      }
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-black tabular-nums">
                    {formatCurrency(prodCostTotals.oilFuel)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">Backup generator</td>
                </tr>

                {customProdCosts.map((item, idx) => {
                  const rowTotal = item.qty * item.unitCost;
                  const hideInPrint = !item.name.trim() || rowTotal <= 0;
                  return (
                    <tr key={item.id} className={`bg-slate-50 ${hideInPrint ? "print:hidden" : ""}`}>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => {
                            const updated = [...customProdCosts];
                            updated[idx].name = e.target.value;
                            setCustomProdCosts(updated);
                          }}
                          placeholder="Custom cost item"
                          className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold w-full min-w-[160px]"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.qty || ""}
                          onChange={(e) => {
                            const updated = [...customProdCosts];
                            updated[idx].qty = Number(e.target.value) || 0;
                            setCustomProdCosts(updated);
                          }}
                          placeholder="0"
                          className="app-input h-10 sm:h-8 w-28 min-w-[116px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="text"
                          value={item.unit}
                          onChange={(e) => {
                            const updated = [...customProdCosts];
                            updated[idx].unit = e.target.value;
                            setCustomProdCosts(updated);
                          }}
                          placeholder="unit"
                          className="app-input h-10 sm:h-8 text-center text-base sm:text-xs w-24 min-w-[96px] mx-auto font-bold"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.unitCost || ""}
                          onChange={(e) => {
                            const updated = [...customProdCosts];
                            updated[idx].unitCost = Number(e.target.value) || 0;
                            setCustomProdCosts(updated);
                          }}
                          placeholder="0.00"
                          className="app-input h-10 sm:h-8 w-32 min-w-[132px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                        />
                      </td>
                      <td className="p-2.5 text-right font-black tabular-nums">
                        {formatCurrency(rowTotal)}
                      </td>
                      <td className="p-2.5 print:hidden">
                        <button
                          type="button"
                          onClick={() => setCustomProdCosts(customProdCosts.filter((i) => i.id !== item.id))}
                          className="text-red-600 font-bold text-xs hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-black">
                  <td colSpan={4} className="p-3 uppercase tracking-wider">TOTAL PRODUCTION COSTS (Daily)</td>
                  <td colSpan={2} className="p-3 text-right text-sm tabular-nums">
                    {formatCurrency(prodCostTotals.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* 4. OVERHEAD COSTS (Monthly -> Daily) */}
        <div className={`app-card p-5 space-y-4 ${printableOverheads.length === 0 ? "print:hidden" : ""}`}>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-black uppercase text-foreground">
              3. Overhead Costs (Monthly → Daily)
            </h3>
            <div className="flex items-center gap-3">
              <span className="text-xs font-black uppercase text-foreground bg-slate-200 px-2 py-0.5 rounded">
                Subtotal: {formatCurrency(overheadTotals.totalDaily)}
              </span>
              <button
                type="button"
                onClick={() =>
                  setCustomOverheads([
                    ...customOverheads,
                    { id: `oh-${Date.now()}`, name: "", monthly: 0 },
                  ])
                }
                className="px-2.5 py-1 rounded border border-border bg-slate-100 hover:bg-slate-200 text-xs font-bold text-foreground cursor-pointer print:hidden"
              >
                + Add Custom Overhead
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-border rounded">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-foreground font-bold border-b border-border text-[10px] uppercase">
                <tr>
                  <th className="p-2.5 text-left">Item</th>
                  <th className="p-2.5 text-right">Monthly (Br)</th>
                  <th className="p-2.5 text-right">Daily (Br)</th>
                  <th className="p-2.5 text-left print:hidden">Formula / Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr className={overheads.staffGuard <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Staff / Guard</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={overheads.staffGuard || ""}
                      onChange={(e) => setOverheads({ ...overheads, staffGuard: Number(e.target.value) || 0 })}
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-36 min-w-[140px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-bold tabular-nums">
                    {formatCurrency(overheadTotals.staffDaily)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">/ 26 working days</td>
                </tr>

                <tr className={overheads.rent <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Rent</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={overheads.rent || ""}
                      onChange={(e) => setOverheads({ ...overheads, rent: Number(e.target.value) || 0 })}
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-36 min-w-[140px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-bold tabular-nums">
                    {formatCurrency(overheadTotals.rentDaily)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">/ 26 working days</td>
                </tr>

                <tr className={overheads.other <= 0 ? "print:hidden" : ""}>
                  <td className="p-2.5 font-bold">Other</td>
                  <td className="p-2.5 text-right">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={overheads.other || ""}
                      onChange={(e) => setOverheads({ ...overheads, other: Number(e.target.value) || 0 })}
                      placeholder="0.00"
                      className="app-input h-10 sm:h-8 w-36 min-w-[140px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                    />
                  </td>
                  <td className="p-2.5 text-right font-bold tabular-nums">
                    {formatCurrency(overheadTotals.otherDaily)}
                  </td>
                  <td className="p-2.5 text-muted-foreground text-[11px] print:hidden">/ 26 working days</td>
                </tr>

                {customOverheads.map((item, idx) => {
                  const hideInPrint = !item.name.trim() || item.monthly <= 0;
                  return (
                    <tr key={item.id} className={`bg-slate-50 ${hideInPrint ? "print:hidden" : ""}`}>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => {
                            const updated = [...customOverheads];
                            updated[idx].name = e.target.value;
                            setCustomOverheads(updated);
                          }}
                          placeholder="Custom overhead name"
                          className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold w-full min-w-[160px]"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.monthly || ""}
                          onChange={(e) => {
                            const updated = [...customOverheads];
                            updated[idx].monthly = Number(e.target.value) || 0;
                            setCustomOverheads(updated);
                          }}
                          placeholder="0.00"
                          className="app-input h-10 sm:h-8 w-36 min-w-[140px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                        />
                      </td>
                      <td className="p-2.5 text-right font-bold tabular-nums">
                        {formatCurrency(item.monthly / WORKING_DAYS_PER_MONTH)}
                      </td>
                      <td className="p-2.5 print:hidden">
                        <button
                          type="button"
                          onClick={() => setCustomOverheads(customOverheads.filter((i) => i.id !== item.id))}
                          className="text-red-600 font-bold text-xs hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-900 text-white font-black">
                  <td colSpan={2} className="p-3 uppercase tracking-wider">TOTAL DAILY OVERHEAD</td>
                  <td colSpan={2} className="p-3 text-right text-sm tabular-nums">
                    {formatCurrency(overheadTotals.totalDaily)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* 5. COST PER BLOCK SUMMARY */}
        <div className={`app-card p-5 space-y-4 ${totalDailyCost <= 0 && costPerBlock <= 0 ? "print:hidden" : ""}`}>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-black uppercase text-foreground">
              4. Cost Per Block Summary
            </h3>
            <span className="text-xs font-black uppercase text-foreground bg-slate-200 px-2 py-0.5 rounded">
              Cost / Block: {formatCurrency(costPerBlock)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2 text-xs border border-border rounded p-4 bg-slate-50">
              <div className={`flex justify-between py-1 border-b border-slate-200 ${rawMaterialTotals.total <= 0 ? "print:hidden" : ""}`}>
                <span className="text-muted-foreground font-semibold">Total Raw Materials:</span>
                <span className="font-bold font-mono">{formatCurrency(rawMaterialTotals.total)}</span>
              </div>
              <div className={`flex justify-between py-1 border-b border-slate-200 ${prodCostTotals.total <= 0 ? "print:hidden" : ""}`}>
                <span className="text-muted-foreground font-semibold">Total Production Costs:</span>
                <span className="font-bold font-mono">{formatCurrency(prodCostTotals.total)}</span>
              </div>
              <div className={`flex justify-between py-1 border-b border-slate-200 ${overheadTotals.totalDaily <= 0 ? "print:hidden" : ""}`}>
                <span className="text-muted-foreground font-semibold">Total Overhead:</span>
                <span className="font-bold font-mono">{formatCurrency(overheadTotals.totalDaily)}</span>
              </div>
              <div className="flex justify-between py-1 text-sm font-black text-foreground pt-1">
                <span>TOTAL DAILY COST:</span>
                <span className="font-mono">{formatCurrency(totalDailyCost)}</span>
              </div>
            </div>

            <div className="space-y-3 p-4 rounded border border-slate-900 bg-slate-900 text-white flex flex-col justify-center">
              <div className="flex justify-between items-center text-xs">
                <span>Blocks Produced per Day:</span>
                <span className="font-bold font-mono text-sm">{formatNumber(productionBlocks)} pcs</span>
              </div>
              <div className="border-t border-slate-700 pt-2 flex justify-between items-center">
                <span className="text-sm font-black uppercase">COST PER BLOCK:</span>
                <span className="text-xl font-black font-mono text-amber-400">{formatCurrency(costPerBlock)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* 6. SELLING PRICE */}
        <div className={`app-card p-5 space-y-4 ${exWorksPrice <= 0 ? "print:hidden" : ""}`}>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-black uppercase text-foreground">
              5. Selling Price &amp; Margin
            </h3>
            <span className="text-xs font-black uppercase text-emerald-900 dark:text-emerald-200 bg-emerald-100 px-2 py-0.5 rounded">
              Ex-Works: {formatCurrency(exWorksPrice)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 print:hidden">
                <div>
                  <label className="app-label">Profit Margin (%)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={profitMarginPct || ""}
                    onChange={(e) => setProfitMarginPct(Number(e.target.value) || 0)}
                    placeholder="0"
                    className="app-input h-10 sm:h-9 font-bold text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label className="app-label">Tax Rate (%) [VAT]</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={taxRatePct || ""}
                    onChange={(e) => setTaxRatePct(Number(e.target.value) || 0)}
                    placeholder="0"
                    className="app-input h-10 sm:h-9 font-bold text-base sm:text-sm"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded border border-border bg-slate-50 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Cost Per Block:</span>
                  <span className="font-bold font-mono">{formatCurrency(costPerBlock)}</span>
                </div>
                <div className={`flex justify-between ${profitPerBlock <= 0 ? "print:hidden" : ""}`}>
                  <span className="text-muted-foreground">Profit ({profitMarginPct}%):</span>
                  <span className="font-bold font-mono">{formatCurrency(profitPerBlock)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1">
                  <span className="font-bold text-foreground">Price Before Tax:</span>
                  <span className="font-bold font-mono">{formatCurrency(priceBeforeTax)}</span>
                </div>
                <div className={`flex justify-between ${taxAmount <= 0 ? "print:hidden" : ""}`}>
                  <span className="text-muted-foreground">Tax Amount ({taxRatePct}%):</span>
                  <span className="font-bold font-mono">{formatCurrency(taxAmount)}</span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded border border-emerald-700 dark:border-emerald-500/50 bg-emerald-50 text-emerald-950 dark:text-emerald-200 flex flex-col justify-center space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                EX-WORKS PRICE (Inc. Tax)
              </span>
              <p className="text-2xl sm:text-3xl font-black font-mono text-emerald-900 dark:text-emerald-200">
                {formatCurrency(exWorksPrice)}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                Recommended factory yard pickup price per piece ({selectedHcb?.code || "HCB"}).
              </p>
            </div>
          </div>
        </div>

        {/* LOADING COST & DELIVERY METHOD */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 gap-5 ${
            effectiveLoadingCost <= 0 && deliveryCostPerBlock <= 0 ? "print:hidden" : ""
          }`}
        >
          {/* 6. Loading Cost (Always enabled / applies for On-Site too) */}
          <div className={`app-card p-5 space-y-4 ${effectiveLoadingCost <= 0 ? "print:hidden" : ""}`}>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-black uppercase text-foreground">
                6. Loading Cost
              </h3>
              <span className="text-xs font-black uppercase text-foreground bg-slate-200 px-2 py-0.5 rounded">
                Cost: {formatCurrency(effectiveLoadingCost)}
              </span>
            </div>
            <div>
              <label className="app-label">Loading Cost / Block (Br)</label>
              <input
                type="number"
                min="0"
                step="0.05"
                value={loadingCostPerBlock || ""}
                onChange={(e) => setLoadingCostPerBlock(Number(e.target.value) || 0)}
                placeholder="0.00"
                className="app-input font-bold font-mono text-sm"
              />
              <p className="text-[11px] text-muted-foreground mt-1">Paid to loading crew per block loaded onto truck.</p>
            </div>
          </div>

          {/* 7. Delivery Method */}
          <div className={`app-card p-5 space-y-4 ${deliveryCostPerBlock <= 0 ? "print:hidden" : ""}`}>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-black uppercase text-foreground">
                7. Delivery Method
              </h3>
              <span className="text-xs font-black uppercase text-foreground bg-slate-200 px-2 py-0.5 rounded">
                Delivery: {formatCurrency(deliveryCostPerBlock)}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-4 flex-wrap">
                <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                  <input
                    type="radio"
                    name="deliveryMode"
                    checked={deliveryMode === "own"}
                    onChange={() => setDeliveryMode("own")}
                  />
                  Own Truck
                </label>
                <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                  <input
                    type="radio"
                    name="deliveryMode"
                    checked={deliveryMode === "hired"}
                    onChange={() => setDeliveryMode("hired")}
                  />
                  Hired Truck
                </label>
                <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                  <input
                    type="radio"
                    name="deliveryMode"
                    checked={deliveryMode === "onsite"}
                    onChange={() => setDeliveryMode("onsite")}
                  />
                  On-Site
                </label>
              </div>

              {deliveryMode === "own" ? (
                <div className="space-y-2.5 p-3 rounded border border-border bg-slate-50">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="app-label">Diesel (Br/L)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={ownTruck.dieselPrice || ""}
                        onChange={(e) => setOwnTruck({ ...ownTruck, dieselPrice: Number(e.target.value) || 0 })}
                        placeholder="0.00"
                        className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="app-label">Km / Liter</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={ownTruck.kmPerLiter || ""}
                        onChange={(e) => setOwnTruck({ ...ownTruck, kmPerLiter: Number(e.target.value) || 0 })}
                        placeholder="0.0"
                        className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="app-label">Distance (km)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={ownTruck.distanceKm || ""}
                        onChange={(e) => setOwnTruck({ ...ownTruck, distanceKm: Number(e.target.value) || 0 })}
                        placeholder="0"
                        className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-muted-foreground flex flex-wrap justify-between gap-2 pt-1">
                    <span>Fuel Cost (Round Trip): <strong className="text-foreground">{formatCurrency(deliveryCostPerBlock * productionBlocks)}</strong></span>
                    <span>Transport / pc: <strong className="text-foreground">{formatCurrency(deliveryCostPerBlock)}</strong></span>
                  </div>
                </div>
              ) : deliveryMode === "hired" ? (
                <div className="space-y-2.5 p-3 rounded border border-border bg-slate-50">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="app-label">Cost / Trip (Br)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={hiredTruck.costPerTrip || ""}
                        onChange={(e) => setHiredTruck({ ...hiredTruck, costPerTrip: Number(e.target.value) || 0 })}
                        placeholder="0.00"
                        className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="app-label">Blocks / Trip</label>
                      <input
                        type="number"
                        min="0"
                        value={hiredTruck.blocksPerTrip || ""}
                        onChange={(e) => setHiredTruck({ ...hiredTruck, blocksPerTrip: Number(e.target.value) || 0 })}
                        placeholder="0"
                        className="app-input h-10 sm:h-8 text-base sm:text-xs font-bold"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-muted-foreground pt-1">
                    Transport / pc: <strong className="text-foreground">{formatCurrency(deliveryCostPerBlock)}</strong>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded border border-amber-300 dark:border-amber-500/40 bg-amber-50 text-amber-950 dark:text-amber-200 text-xs font-medium">
                  On-Site delivery selected. Transport cost is 0; loading cost applies.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 8, 9 & 10. FINAL PRICING & PROFIT SUMMARY */}
        <div className={`app-card p-5 space-y-5 ${finalDeliveredPrice <= 0 && monthlyProfit <= 0 ? "print:hidden" : ""}`}>
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-black uppercase text-foreground">
              8, 9 &amp; 10. Final Pricing &amp; Profit Summary
            </h3>
            <span className="text-xs font-black uppercase text-amber-900 dark:text-amber-200 bg-amber-100 px-2 py-0.5 rounded">
              Monthly Profit: {formatCurrency(monthlyProfit)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* 8. Final Delivery Cost */}
            <div className={`p-4 rounded border border-border bg-slate-50 space-y-2 ${finalDeliveryCostWithTax <= 0 ? "print:hidden" : ""}`}>
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                8. Final Delivery Cost (with Tax)
              </span>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>Delivery / pc:</span>
                  <span className="font-bold font-mono">{formatCurrency(deliveryCostPerBlock)}</span>
                </div>
                <div className={`flex justify-between ${deliveryTax <= 0 ? "print:hidden" : ""}`}>
                  <span>Tax on Delivery ({taxRatePct}%):</span>
                  <span className="font-bold font-mono">{formatCurrency(deliveryTax)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5 text-sm font-black text-foreground">
                  <span>Total Delivery / pc:</span>
                  <span className="font-mono">{formatCurrency(finalDeliveryCostWithTax)}</span>
                </div>
              </div>
            </div>

            {/* 9. Final Delivered Price */}
            <div className="p-4 rounded border border-indigo-700 bg-indigo-50 text-indigo-950 space-y-2 flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                  9. Final Delivered Price
                </span>
                <div className="space-y-1 text-xs mt-1.5">
                  <div className="flex justify-between">
                    <span>Ex-Works:</span>
                    <span className="font-bold font-mono">{formatCurrency(exWorksPrice)}</span>
                  </div>
                  <div className={`flex justify-between ${effectiveLoadingCost <= 0 ? "print:hidden" : ""}`}>
                    <span>Loading:</span>
                    <span className="font-bold font-mono">{formatCurrency(effectiveLoadingCost)}</span>
                  </div>
                  <div className={`flex justify-between ${finalDeliveryCostWithTax <= 0 ? "print:hidden" : ""}`}>
                    <span>Delivery:</span>
                    <span className="font-bold font-mono">{formatCurrency(finalDeliveryCostWithTax)}</span>
                  </div>
                </div>
              </div>
              <div className="border-t border-indigo-300 pt-2 flex justify-between items-center">
                <span className="text-xs font-black uppercase text-indigo-950">FINAL PRICE / BLOCK:</span>
                <span className="text-lg font-black font-mono text-indigo-900">{formatCurrency(finalDeliveredPrice)}</span>
              </div>
            </div>

            {/* 10. Profit Summary (26 working days) */}
            <div className={`p-4 rounded border border-slate-900 bg-slate-900 text-white space-y-2 flex flex-col justify-between ${monthlyProfit <= 0 && profitPerBlock <= 0 ? "print:hidden" : ""}`}>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  10. Profit Summary ({WORKING_DAYS_PER_MONTH} working days)
                </span>
                <div className="space-y-1 text-xs mt-1.5">
                  <div className="flex justify-between text-slate-300">
                    <span>Cost / Block:</span>
                    <span className="font-bold font-mono">{formatCurrency(costPerBlock)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Ex-Works Price:</span>
                    <span className="font-bold font-mono">{formatCurrency(exWorksPrice)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-400 font-bold">
                    <span>Profit / Block:</span>
                    <span className="font-mono">{formatCurrency(profitPerBlock)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Daily Profit ({formatNumber(productionBlocks)} pcs):</span>
                    <span className="font-bold font-mono">{formatCurrency(dailyProfit)}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Weekly Profit ({WORKING_DAYS_PER_WEEK} days):</span>
                    <span className="font-bold font-mono">{formatCurrency(weeklyProfit)}</span>
                  </div>
                </div>
              </div>
              <div className="border-t border-slate-700 pt-2 flex justify-between items-center">
                <span className="text-xs font-black uppercase text-amber-400">MONTHLY PROFIT ({WORKING_DAYS_PER_MONTH}D):</span>
                <span className="text-base font-black font-mono text-amber-400">{formatCurrency(monthlyProfit)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* PAGE 2: SCENARIOS, BREAK-EVEN ANALYSIS, CUSTOMER QUOTE & OPTIMIZER    */}
      {/* ===================================================================== */}
      {activePage === "analysis" && (
        <div className="printable-flow space-y-6 print:bg-white print:text-black">
          {/* Print-only header for direct Page 2 browser printing */}
          <div className="hidden print:block border-b-2 border-slate-900 pb-3 text-center space-y-1">
            <h1 className="text-2xl font-black uppercase tracking-tight font-serif">{companyName}</h1>
            <p className="text-xs font-bold">Tel: {companyPhone} · {companyAddress}</p>
            {companyTin && <p className="text-xs font-mono font-bold">TIN: {companyTin}</p>}
            <h2 className="text-sm font-black uppercase pt-1">
              Scenarios, Break-Even, Customer Quote &amp; Profit Optimizer
            </h2>
          </div>

          {/* Live Pulled Context Banner from Page 1 */}
          <div className="app-card p-4 text-foreground flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">Selected HCB</span>
                <span className="font-black text-sm text-foreground">{selectedHcb?.code || "HCB"}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">Daily Output</span>
                <span className="font-black font-mono text-sm text-foreground">{formatNumber(productionBlocks)} pcs</span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">Cost / Blk</span>
                <span className="font-black font-mono text-sm text-amber-700 dark:text-amber-400">{formatCurrency(costPerBlock)}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">Current Ex-Works</span>
                <span className="font-black font-mono text-sm text-emerald-700 dark:text-emerald-400">{formatCurrency(exWorksPrice)}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">Delivered Price</span>
                <span className="font-black font-mono text-sm text-foreground">{formatCurrency(finalDeliveredPrice)}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={() => {
                  setPrintSheetPage("analysis");
                  setPrintModalOpen(true);
                }}
                className="px-3 py-1.5 rounded bg-slate-900 dark:bg-slate-100 text-xs font-bold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer"
              >
                Print Page 2
              </button>
              <button
                type="button"
                onClick={() => setActivePage("calculator")}
                className="px-3 py-1.5 rounded border border-border bg-slate-100 text-xs font-bold text-foreground hover:bg-slate-200 cursor-pointer"
              >
                ← Edit Inputs on Page 1
              </button>
            </div>
          </div>

          {/* 1. SCENARIOS COMPARISON */}
          <div className="app-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2.5">
              <div>
                <h3 className="text-sm font-black uppercase text-foreground">
                  1. Scenarios Comparison (Profit Margin Modeling)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Auto-pulled from Page 1 ({formatNumber(productionBlocks)} pcs/day · Base Cost {formatCurrency(costPerBlock)}/blk). <span className="lg:hidden print:inline">Highest daily profit receives the 🏆 badge.</span><span className="hidden lg:inline print:hidden">Highest daily profit is highlighted.</span>
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full sm:w-auto text-xs">
                <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 font-bold text-foreground">
                  <span>Conservative %</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={scenarioMargins.conservative}
                    onChange={(e) =>
                      setScenarioMargins({ ...scenarioMargins, conservative: Number(e.target.value) || 0 })
                    }
                    className="app-input h-10 sm:h-8 w-full sm:w-20 min-w-[84px] text-base sm:text-xs text-right font-mono font-bold"
                  />
                </label>
                <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 font-bold text-foreground">
                  <span>Moderate %</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={scenarioMargins.moderate}
                    onChange={(e) =>
                      setScenarioMargins({ ...scenarioMargins, moderate: Number(e.target.value) || 0 })
                    }
                    className="app-input h-10 sm:h-8 w-full sm:w-20 min-w-[84px] text-base sm:text-xs text-right font-mono font-bold"
                  />
                </label>
                <label className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5 font-bold text-foreground">
                  <span>Aggressive %</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={scenarioMargins.aggressive}
                    onChange={(e) =>
                      setScenarioMargins({ ...scenarioMargins, aggressive: Number(e.target.value) || 0 })
                    }
                    className="app-input h-10 sm:h-8 w-full sm:w-20 min-w-[84px] text-base sm:text-xs text-right font-mono font-bold"
                  />
                </label>
              </div>
            </div>

            <div className="overflow-x-auto border border-border rounded">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-foreground font-bold border-b border-border text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-left">Metric</th>
                    {scenarioRows.map((sc) => (
                      <th
                        key={sc.key}
                        className={`p-2.5 text-right ${
                          sc.isBest ? "bg-amber-100 text-amber-950 dark:text-amber-200 font-black" : ""
                        }`}
                      >
                        <div className="flex items-center justify-end gap-1">
                          {sc.isBest && <span title="Best option by daily profit" className="lg:hidden print:inline">🏆</span>}
                          <span>{sc.label}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="p-2.5 font-bold">Profit Margin (%)</td>
                    {scenarioRows.map((sc) => (
                      <td
                        key={sc.key}
                        className={`p-2.5 text-right font-mono font-bold ${sc.isBest ? "bg-amber-50/70" : ""}`}
                      >
                        {sc.marginPct}%
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2.5 font-bold">Daily Production</td>
                    {scenarioRows.map((sc) => (
                      <td
                        key={sc.key}
                        className={`p-2.5 text-right font-mono ${sc.isBest ? "bg-amber-50/70" : ""}`}
                      >
                        {formatNumber(sc.dailyProduction)} pcs
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2.5 font-bold">Cost / Blk</td>
                    {scenarioRows.map((sc) => (
                      <td
                        key={sc.key}
                        className={`p-2.5 text-right font-mono ${sc.isBest ? "bg-amber-50/70" : ""}`}
                      >
                        {formatCurrency(sc.costPerBlock)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2.5 font-bold">Ex-Works Price</td>
                    {scenarioRows.map((sc) => (
                      <td
                        key={sc.key}
                        className={`p-2.5 text-right font-mono font-black text-foreground ${
                          sc.isBest ? "bg-amber-50/70" : ""
                        }`}
                      >
                        {formatCurrency(sc.exWorksPrice)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2.5 font-bold">Daily Profit</td>
                    {scenarioRows.map((sc) => (
                      <td
                        key={sc.key}
                        className={`p-2.5 text-right font-mono font-black ${
                          sc.isBest ? "bg-amber-100/80 text-emerald-800 dark:text-emerald-300" : "text-emerald-700"
                        }`}
                      >
                        {sc.isBest && <span className="lg:hidden print:inline">🏆 </span>}
                        {formatCurrency(sc.dailyProfit)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2.5 font-bold">Monthly Profit ({WORKING_DAYS_PER_MONTH} Days)</td>
                    {scenarioRows.map((sc) => (
                      <td
                        key={sc.key}
                        className={`p-2.5 text-right font-mono font-bold ${sc.isBest ? "bg-amber-50/70" : ""}`}
                      >
                        {formatCurrency(sc.monthlyProfit)}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-slate-50">
                    <td className="p-2.5 font-bold text-muted-foreground">Action</td>
                    {scenarioRows.map((sc) => (
                      <td key={sc.key} className="p-2.5 text-right">
                        {sc.key === "current" ? (
                          <span className="text-[11px] font-bold text-slate-500">Active on Page 1</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setProfitMarginPct(sc.marginPct);
                              notifySuccess(`Applied ${sc.label} (${sc.marginPct}%) margin to Page 1.`);
                            }}
                            className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-900 hover:text-white text-[11px] font-bold cursor-pointer transition"
                          >
                            Use {sc.marginPct}%
                          </button>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. BREAK-EVEN ANALYSIS */}
          <div className="app-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <div>
                <h3 className="text-sm font-black uppercase text-foreground">
                  2. Break-Even Analysis
                </h3>
                <p className="text-xs text-muted-foreground">
                  Calculated using {WORKING_DAYS_PER_MONTH} working days/month and {WORKING_DAYS_PER_WEEK} working days/week
                </p>
              </div>
              {breakEvenAnalysis.dailyBEBlocks > 0 && (
                <span
                  className={`text-xs font-black px-2.5 py-1 rounded border ${
                    breakEvenAnalysis.dailyGapBlocks >= 0
                      ? "bg-emerald-50 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40"
                      : "bg-rose-50 text-rose-800 border-rose-300"
                  }`}
                >
                  {breakEvenAnalysis.dailyGapBlocks >= 0
                    ? `Above Daily BE by +${formatNumber(breakEvenAnalysis.dailyGapBlocks)} pcs/day`
                    : `Below Daily BE by ${formatNumber(Math.abs(breakEvenAnalysis.dailyGapBlocks))} pcs/day`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded border border-border bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Fixed Costs / Month
                </span>
                <p className="text-lg font-black font-mono text-foreground mt-0.5">
                  {formatCurrency(breakEvenAnalysis.fixedMonthly)}
                </p>
                <span className="text-[10px] text-muted-foreground">Total monthly overhead</span>
              </div>
              <div className="p-3.5 rounded border border-border bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Fixed Costs / Week
                </span>
                <p className="text-lg font-black font-mono text-foreground mt-0.5">
                  {formatCurrency(breakEvenAnalysis.fixedWeekly)}
                </p>
                <span className="text-[10px] text-muted-foreground">Daily × {WORKING_DAYS_PER_WEEK} days</span>
              </div>
              <div className="p-3.5 rounded border border-border bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Fixed Costs / Day
                </span>
                <p className="text-lg font-black font-mono text-foreground mt-0.5">
                  {formatCurrency(breakEvenAnalysis.fixedDaily)}
                </p>
                <span className="text-[10px] text-muted-foreground">Monthly ÷ {WORKING_DAYS_PER_MONTH} days</span>
              </div>
              <div className="p-3.5 rounded border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50">
                <span className="text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300 block">
                  Profit Per Block
                </span>
                <p className="text-lg font-black font-mono text-emerald-950 dark:text-emerald-200 mt-0.5">
                  {formatCurrency(breakEvenAnalysis.profitPerBlock)}
                </p>
                <span className="text-[10px] text-emerald-700 dark:text-emerald-400">At {profitMarginPct}% margin</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded border border-slate-900 bg-slate-900 text-white">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  Monthly BE ({WORKING_DAYS_PER_MONTH} Days)
                </span>
                <p className="text-2xl font-black font-mono text-amber-400 mt-1">
                  {breakEvenAnalysis.profitPerBlock > 0
                    ? `${formatNumber(breakEvenAnalysis.monthlyBEBlocks)} pcs`
                    : "—"}
                </p>
                <span className="text-[11px] text-slate-300">
                  Sales Value: {formatCurrency(breakEvenAnalysis.monthlyBEBlocks * exWorksPrice)}
                </span>
              </div>
              <div className="p-4 rounded border border-slate-900 bg-slate-900 text-white">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  Weekly BE ({WORKING_DAYS_PER_WEEK} Days)
                </span>
                <p className="text-2xl font-black font-mono text-amber-400 mt-1">
                  {breakEvenAnalysis.profitPerBlock > 0
                    ? `${formatNumber(breakEvenAnalysis.weeklyBEBlocks)} pcs`
                    : "—"}
                </p>
                <span className="text-[11px] text-slate-300">
                  Sales Value: {formatCurrency(breakEvenAnalysis.weeklyBEBlocks * exWorksPrice)}
                </span>
              </div>
              <div className="p-4 rounded border border-slate-900 bg-slate-900 text-white">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  Daily BE
                </span>
                <p className="text-2xl font-black font-mono text-amber-400 mt-1">
                  {breakEvenAnalysis.profitPerBlock > 0
                    ? `${formatNumber(breakEvenAnalysis.dailyBEBlocks)} pcs`
                    : "—"}
                </p>
                <span className="text-[11px] text-slate-300">
                  Sales Value: {formatCurrency(breakEvenAnalysis.dailyBEBlocks * exWorksPrice)}
                </span>
              </div>
            </div>
          </div>

          {/* 3. CUSTOMER QUOTE & BULK DISCOUNT */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Customer Quote Card */}
            <div className="app-card p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <h3 className="text-sm font-black uppercase text-foreground">
                  3. Customer Quote
                </h3>
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setQuotePriceBasis("delivered")}
                    className={`px-2 py-1 rounded border font-bold cursor-pointer ${
                      quotePriceBasis === "delivered"
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-foreground border-border"
                    }`}
                  >
                    Delivered
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuotePriceBasis("exworks")}
                    className={`px-2 py-1 rounded border font-bold cursor-pointer ${
                      quotePriceBasis === "exworks"
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-foreground border-border"
                    }`}
                  >
                    Ex-Works
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Customer</label>
                  <input
                    type="text"
                    list="calc-quote-customers"
                    placeholder="Customer name..."
                    value={quoteCustomerName}
                    onChange={(e) => setQuoteCustomerName(e.target.value)}
                    className="app-input font-bold"
                  />
                  <datalist id="calc-quote-customers">
                    {customers.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="app-label">Quantity (pcs)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={quoteQty || ""}
                    onChange={(e) => setQuoteQty(Number(e.target.value) || 0)}
                    placeholder="0"
                    className="app-input font-mono font-black text-base"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded border border-border bg-slate-50 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-semibold">Price / Blk ({quotePriceBasis === "exworks" ? "Ex-Works" : "Delivered"}):</span>
                  <span className="font-mono font-bold">{formatCurrency(customerQuoteSummary.baseUnitPrice)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-semibold">Subtotal ({formatNumber(customerQuoteSummary.qty)} × {formatCurrency(customerQuoteSummary.baseUnitPrice)}):</span>
                  <span className="font-mono font-bold">{formatCurrency(customerQuoteSummary.subtotal)}</span>
                </div>
              </div>

              <div className="p-4 rounded border border-indigo-700 bg-indigo-50 text-indigo-950 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-bold">Your Qty =</span>
                  <span className="font-mono font-black">{formatNumber(customerQuoteSummary.qty)} pcs</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold">Discount =</span>
                  <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">
                    {customerQuoteSummary.discountPct}% (-{formatCurrency(customerQuoteSummary.discountAmount)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold">Discounted Price / Blk =</span>
                  <span className="font-mono font-black">{formatCurrency(customerQuoteSummary.discountedUnitPrice)}</span>
                </div>
                <div className="flex justify-between border-t border-indigo-300 pt-2 text-sm font-black">
                  <span>DISCOUNTED TOTAL =</span>
                  <span className="font-mono text-base">{formatCurrency(customerQuoteSummary.discountedTotal)}</span>
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const text = [
                      `${companyName} — CUSTOMER PRICE QUOTE`,
                      `Date: ${formatGregorianDateWithDay(quoteDate)} (EC: ${formatDateWithDay(quoteDate)})`,
                      quoteCustomerName.trim() ? `Customer: ${quoteCustomerName.trim()}` : "",
                      `Product: ${selectedHcb?.code || "HCB"} (${quotePriceBasis === "exworks" ? "Ex-Works" : "Delivered"})`,
                      `Your Qty = ${formatNumber(customerQuoteSummary.qty)} pcs`,
                      `Base Price / Blk: ${formatExactCurrency(customerQuoteSummary.baseUnitPrice)}`,
                      `Subtotal: ${formatExactCurrency(customerQuoteSummary.subtotal)}`,
                      `Bulk Discount = ${customerQuoteSummary.discountPct}% (-${formatExactCurrency(customerQuoteSummary.discountAmount)})`,
                      `Discounted Price / Blk: ${formatExactCurrency(customerQuoteSummary.discountedUnitPrice)}`,
                      `Discounted Total = ${formatExactCurrency(customerQuoteSummary.discountedTotal)}`,
                    ]
                      .filter(Boolean)
                      .join("\n");
                    copyReceiptText(text);
                  }}
                  className="text-xs font-bold"
                >
                  Copy Customer Quote
                </Button>
              </div>
            </div>

            {/* Editable Bulk Discount Table */}
            <div className="app-card p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div>
                  <h3 className="text-sm font-black uppercase text-foreground">
                    4. Bulk Discount Tiers
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Discount % values are editable and apply live to Customer Quote
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBulkDiscountTiers(DEFAULT_BULK_DISCOUNT_TIERS)}
                  className="px-2 py-1 rounded border border-border text-[11px] font-bold hover:bg-slate-100 cursor-pointer"
                >
                  Reset %
                </button>
              </div>

              <div className="overflow-x-auto border border-border rounded">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-foreground font-bold border-b border-border text-[10px] uppercase">
                    <tr>
                      <th className="p-2.5 text-left">Min</th>
                      <th className="p-2.5 text-left">Max</th>
                      <th className="p-2.5 text-right">Discount (%)</th>
                      <th className="p-2.5 text-right">Price / Blk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {bulkDiscountTiers.map((tier, idx) => {
                      const isActive = customerQuoteSummary.matchedTierId === tier.id;
                      const tierPrice =
                        customerQuoteSummary.baseUnitPrice *
                        (1 - (Math.max(0, Math.min(100, Number(tier.discountPct) || 0)) / 100));
                      return (
                        <tr
                          key={tier.id}
                          className={isActive ? "bg-indigo-50 font-bold" : ""}
                        >
                          <td className="p-2 font-mono">{formatNumber(tier.min === 501 ? 500 : tier.min === 1001 ? 1000 : tier.min === 2501 ? 2500 : tier.min === 5001 ? 5000 : tier.min === 10001 ? 10000 : tier.min)}</td>
                          <td className="p-2 font-mono">
                            {tier.max === null ? "Above 10,000" : formatNumber(tier.max)}
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="any"
                              value={tier.discountPct}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setBulkDiscountTiers((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, discountPct: val } : item))
                                );
                              }}
                              className="app-input h-10 sm:h-8 w-24 min-w-[100px] text-base sm:text-xs text-right font-mono font-bold ml-auto"
                            />
                          </td>
                          <td className="p-2 text-right font-mono font-black">
                            {formatCurrency(tierPrice)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 5. PROFIT OPTIMIZER */}
          <div className="app-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2.5">
              <div>
                <h3 className="text-sm font-black uppercase text-foreground">
                  5. Profit Optimizer
                </h3>
                <p className="text-xs text-muted-foreground">
                  Set a monthly profit target ({WORKING_DAYS_PER_MONTH} working days) and compare production volume efficiency gains
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                <label className="text-xs font-bold text-foreground">Target Monthly Profit (Br):</label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  placeholder="e.g. 500000"
                  value={targetMonthlyProfit || ""}
                  onChange={(e) => setTargetMonthlyProfit(Number(e.target.value) || 0)}
                  className="app-input h-10 sm:h-8 w-full sm:w-44 text-base sm:text-xs text-right font-mono font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded border border-border bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Required Daily Profit
                </span>
                <p className="text-base font-black font-mono mt-0.5">
                  {formatCurrency(profitOptimizer.targetDaily)}
                </p>
                <span className="text-[10px] text-muted-foreground">Target ÷ {WORKING_DAYS_PER_MONTH} days</span>
              </div>
              <div className="p-3.5 rounded border border-border bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Needed Output (At {profitMarginPct}%)
                </span>
                <p className="text-base font-black font-mono mt-0.5">
                  {profitOptimizer.reqBlocksAtCurrentMargin > 0
                    ? `${formatNumber(profitOptimizer.reqBlocksAtCurrentMargin)} pcs/day`
                    : "—"}
                </p>
                <span className="text-[10px] text-muted-foreground">To reach monthly target</span>
              </div>
              <div className="p-3.5 rounded border border-border bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Needed Margin (At {formatNumber(productionBlocks)} pcs)
                </span>
                <p className="text-base font-black font-mono mt-0.5">
                  {profitOptimizer.reqMarginAtCurrentQty > 0
                    ? `${profitOptimizer.reqMarginAtCurrentQty.toFixed(1)}%`
                    : "—"}
                </p>
                <span className="text-[10px] text-muted-foreground">
                  Ex-Works: {formatCurrency(profitOptimizer.reqExWorksAtCurrentQty)}
                </span>
              </div>
              <div
                className={`p-3.5 rounded border ${
                  customerQuoteSummary.postDiscountProfitPerBlock >= 0
                    ? "border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 text-emerald-950 dark:text-emerald-200"
                    : "border-rose-300 bg-rose-50 text-rose-950"
                }`}
              >
                <span className="text-[10px] font-bold uppercase block">
                  Quote Discount Margin Check
                </span>
                <p className="text-base font-black font-mono mt-0.5">
                  {formatCurrency(customerQuoteSummary.postDiscountProfitPerBlock)} / blk
                </p>
                <span className="text-[10px]">
                  After {customerQuoteSummary.discountPct}% bulk discount
                </span>
              </div>
            </div>

            <div className="overflow-x-auto border border-border rounded">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-foreground font-bold border-b border-border text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-left">Production Boost</th>
                    <th className="p-2.5 text-right">Daily Output</th>
                    <th className="p-2.5 text-right">Optimized Cost / Blk</th>
                    <th className="p-2.5 text-right">Profit / Blk</th>
                    <th className="p-2.5 text-right">Daily Profit</th>
                    <th className="p-2.5 text-right">Monthly Profit ({WORKING_DAYS_PER_MONTH}D)</th>
                    <th className="p-2.5 text-right">Extra Profit / Mo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {profitOptimizer.scaleProjections.map((row) => (
                    <tr key={row.incPct} className={row.incPct === 0 ? "bg-slate-50 font-semibold" : ""}>
                      <td className="p-2.5 font-bold">
                        {row.incPct === 0 ? "Current Baseline" : `+${row.incPct}% Daily Volume`}
                      </td>
                      <td className="p-2.5 text-right font-mono">{formatNumber(row.newBlocks)} pcs</td>
                      <td className="p-2.5 text-right font-mono">{formatCurrency(row.newCostPerBlock)}</td>
                      <td className="p-2.5 text-right font-mono font-bold">{formatCurrency(row.newProfitPerBlock)}</td>
                      <td className="p-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(row.newDailyProfit)}
                      </td>
                      <td className="p-2.5 text-right font-mono font-black">
                        {formatCurrency(row.newMonthlyProfit)}
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {row.incPct === 0 ? "—" : `+${formatCurrency(row.gainMonthly)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {printableModal}

      {/* History Modal */}
      {historyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 print:hidden">
          <div className="app-card glass-popup rounded border border-border max-w-2xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-black uppercase text-foreground">Saved Calculation History</h2>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                className="px-2.5 py-1 rounded border border-border bg-slate-100 text-xs font-bold text-foreground hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            {savedCalculations.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-sm font-bold text-foreground">No saved calculations found.</p>
                <p className="text-xs text-muted-foreground">Click "Save to History" to store calculation quotes here.</p>
              </div>
            ) : (
              <div className="space-y-3 divide-y divide-border">
                {sortByDateOrder(savedCalculations, (c) => c.date, "desc").map((item) => (
                  <div key={item.id} className="pt-3 first:pt-0 flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black uppercase text-foreground">{item.hcbName}</span>
                        <span className="text-[11px] text-muted-foreground">Date: {item.date}</span>
                      </div>
                      <div className="text-xs text-muted-foreground flex flex-wrap gap-x-4">
                        <span>Output: <strong className="text-foreground">{formatNumber(item.dailyProduction)} pcs</strong></span>
                        <span>Cost/Block: <strong className="text-foreground">{formatCurrency(item.costPerBlock)}</strong></span>
                        <span>Ex-Works: <strong className="text-foreground">{formatCurrency(item.exWorksPrice)}</strong></span>
                        <span>Monthly Profit: <strong className="text-emerald-700 dark:text-emerald-400">{formatCurrency(item.monthlyProfit)}</strong></span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        onClick={() => handleLoadCalculation(item)}
                        className="text-xs font-bold h-8"
                      >
                        Load
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => handleDeleteHistory(item.id)}
                        className="text-xs font-bold h-8 text-red-600 hover:bg-red-50 border-red-300"
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
