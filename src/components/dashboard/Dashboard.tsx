import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Factory,
  FileText,
  HandCoins,
  Package,
  Receipt,
  Truck,
  Users,
  AlertTriangle,
} from "lucide-react";
import { useData } from "../../context/DataContext";
import { RoleAvatar, useRole } from "../../context/RoleContext";
import type { Customer, SaleRecord } from "../../types";
import {
  formatCurrency,
  formatDateWithDay,
  formatNumber,
  formatTime,
  getSaleNetRevenue,
  getSundayToSaturdayWeek,
  inRange,
  isoDate,
  normalizeEntityKey,
} from "../../lib/format";
import { ETHIOPIAN_MONTHS, formatEthiopianDate, toEthiopianDate } from "../../lib/ethiopianCalendar";
import { getEthiopianTaxPeriodRange } from "../../lib/taxLedger";
import { compareByDate } from "../../lib/dateSort";
import { isBankPaymentMethod, isCashPaymentMethod } from "../../lib/bankAccounts";
import { DESKTOP_MEDIA_QUERY } from "../../lib/theme";
import { desktopBridge } from "../../lib/desktopBridge";
const DashboardCharts = lazy(() =>
  import("./DashboardCharts").then((m) => ({ default: m.DashboardCharts }))
);
import { DashboardDispatchModal } from "./DashboardDispatchModal";
import { DeliveryInvoiceModal, type DeliveryInvoiceData } from "../operations/DeliveryInvoiceModal";
import { ProductionFormModal } from "../operations/ProductionFormModal";
import { SaleFormModal } from "../operations/SaleFormModal";
import { QuickPaymentModal } from "../operations/QuickPaymentModal";

export function Dashboard() {
  const navigate = useNavigate();
  const { role, roleMeta, can, openSwitcher } = useRole();
  const {
    company,
    customers = [],
    sales,
    expenseToday,
    outstandingTotal,
    goodBlocksToday,
    cementStockBags,
    cementStatus,
    sevenDayTrend,
    hcbTypes,
    machines,
    getHcbStock,
    hcbStockMatrix,
    productions,
    expenses,
    payments,
    orders,
    labourPayments = [],
  } = useData();

  const [dashboardDispatchOpen, setDashboardDispatchOpen] = useState(false);
  const [productionModalOpen, setProductionModalOpen] = useState(false);
  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [quickPaymentOpen, setQuickPaymentOpen] = useState(false);
  const [paymentInitialCustomer, setPaymentInitialCustomer] = useState<Customer | null>(null);
  const [paymentInitialSale, setPaymentInitialSale] = useState<SaleRecord | null>(null);
  const [activeInvoice, setActiveInvoice] = useState<DeliveryInvoiceData | null>(null);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() => {
    if (desktopBridge.isDesktop()) return true;
    return typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia(DESKTOP_MEDIA_QUERY).matches
      : false;
  });

  useEffect(() => {
    if (desktopBridge.isDesktop()) {
      setIsDesktopViewport(true);
      return;
    }
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const onChange = (e: MediaQueryListEvent) => setIsDesktopViewport(e.matches);
    setIsDesktopViewport(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const openQuickPayment = (cust?: Customer | null, sale?: SaleRecord | null) => {
    setPaymentInitialCustomer(cust || null);
    setPaymentInitialSale(sale || null);
    setQuickPaymentOpen(true);
  };

  const { currentDateDisplay, timeGreeting } = useMemo(() => {
    const now = new Date();
    const hour = now.getHours();
    const greeting =
      hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const weekday = now.toLocaleDateString("en-US", { weekday: "long" });
    return {
      currentDateDisplay: `${weekday}, ${formatEthiopianDate(now, "en")}`,
      timeGreeting: greeting,
    };
  }, []);

  const activeStaffName = (
    role === "manager" ? company?.manager_name : company?.cashier_name
  )?.trim();
  const companyDisplayName = (company?.company_name || "").trim();

  // 1. MONTH'S REVENUE (Ethiopian Calendar Month)
  const { monthRevenue, ecMonthLabel, prevEcMonthLabel, revenueChange } = useMemo(() => {
    const ecNow = toEthiopianDate(new Date());
    const currRange = getEthiopianTaxPeriodRange(ecNow.year, ecNow.month);
    const currMonthName = ETHIOPIAN_MONTHS[ecNow.month - 1]?.nameEn || `Month ${ecNow.month}`;

    const prevEcYear = ecNow.month === 1 ? ecNow.year - 1 : ecNow.year;
    const prevEcMonth = ecNow.month === 1 ? 12 : ecNow.month - 1;
    const prevRange = getEthiopianTaxPeriodRange(prevEcYear, prevEcMonth);
    const prevMonthName = ETHIOPIAN_MONTHS[prevEcMonth - 1]?.nameEn || `Month ${prevEcMonth}`;

    const mSales = sales.filter(
      (s) => s.date && inRange(s.date.split("T")[0], currRange.startISO, currRange.endISO)
    );
    const total = mSales.reduce((sum, s) => sum + getSaleNetRevenue(s), 0);

    const prevSales = sales.filter(
      (s) => s.date && inRange(s.date.split("T")[0], prevRange.startISO, prevRange.endISO)
    );
    const prevTotal = prevSales.reduce((sum, s) => sum + getSaleNetRevenue(s), 0);

    let changePct = 0;
    if (prevTotal > 0) changePct = Number((((total - prevTotal) / prevTotal) * 100).toFixed(1));
    else if (total > 0) changePct = 100;

    return {
      monthRevenue: total,
      ecMonthLabel: `${currMonthName} ${ecNow.year}`,
      prevEcMonthLabel: `${prevMonthName} ${prevEcYear}`,
      revenueChange: {
        pct: `${changePct > 0 ? "+" : ""}${changePct}%`,
        isUp: changePct >= 0,
        isNeutral: changePct === 0,
      },
    };
  }, [sales]);

  // 2. GOOD BLOCKS TODAY
  const blocksChange = useMemo(() => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yStr = isoDate(yesterday);
    const yesterdayBlocks = productions
      .filter((p) => p.date === yStr)
      .reduce((acc, p) => acc + (Number(p.good_blocks) || 0), 0);
    let pct = 0;
    if (yesterdayBlocks > 0) pct = Number((((goodBlocksToday - yesterdayBlocks) / yesterdayBlocks) * 100).toFixed(1));
    else if (goodBlocksToday > 0) pct = 100;
    return {
      pct: `${pct > 0 ? "+" : ""}${pct}%`,
      isUp: pct >= 0,
      isNeutral: pct === 0,
    };
  }, [goodBlocksToday, productions]);

  // 3A. CASH RECEIVED THIS WEEK
  const { cashWeekDisplay, cashChange } = useMemo(() => {
    const currentWeek = getSundayToSaturdayWeek(new Date());
    const prevAnchor = new Date(currentWeek.sunday);
    prevAnchor.setDate(prevAnchor.getDate() - 7);
    const prevWeek = getSundayToSaturdayWeek(prevAnchor);

    const weekTotal = payments
      .filter((p) => isCashPaymentMethod(p.method) && inRange(p.date, currentWeek.sundayISO, currentWeek.saturdayISO))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const prevTotal = payments
      .filter((p) => isCashPaymentMethod(p.method) && inRange(p.date, prevWeek.sundayISO, prevWeek.saturdayISO))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    let pct = 0;
    if (prevTotal > 0) pct = Number((((weekTotal - prevTotal) / prevTotal) * 100).toFixed(1));
    else if (weekTotal > 0) pct = 100;

    return {
      cashWeekDisplay: weekTotal,
      cashChange: { pct: `${pct > 0 ? "+" : ""}${pct}%`, isUp: pct >= 0, isNeutral: pct === 0 },
    };
  }, [payments]);

  // 3B. TRANSFER RECEIVED THIS WEEK
  const { transferWeekDisplay, transferChange } = useMemo(() => {
    const currentWeek = getSundayToSaturdayWeek(new Date());
    const prevAnchor = new Date(currentWeek.sunday);
    prevAnchor.setDate(prevAnchor.getDate() - 7);
    const prevWeek = getSundayToSaturdayWeek(prevAnchor);

    const weekTotal = payments
      .filter((p) => isBankPaymentMethod(p.method) && inRange(p.date, currentWeek.sundayISO, currentWeek.saturdayISO))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const prevTotal = payments
      .filter((p) => isBankPaymentMethod(p.method) && inRange(p.date, prevWeek.sundayISO, prevWeek.saturdayISO))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    let pct = 0;
    if (prevTotal > 0) pct = Number((((weekTotal - prevTotal) / prevTotal) * 100).toFixed(1));
    else if (weekTotal > 0) pct = 100;

    return {
      transferWeekDisplay: weekTotal,
      transferChange: { pct: `${pct > 0 ? "+" : ""}${pct}%`, isUp: pct >= 0, isNeutral: pct === 0 },
    };
  }, [payments]);

  // 4. EXPENSES TODAY
  const expenseChange = useMemo(() => {
    const trend = (sevenDayTrend && sevenDayTrend.length > 0 ? sevenDayTrend : []).map((d) =>
      expenses.filter((e) => e.date === d.date).reduce((sum, e) => sum + (Number(e.price) || 0), 0)
    );
    const first = trend[0] || 0;
    const last = trend[trend.length - 1] || 0;
    let pct = 0;
    if (first > 0) pct = Number((((last - first) / first) * 100).toFixed(1));
    else if (last > 0) pct = 100;
    return { pct: `${pct > 0 ? "+" : ""}${pct}%`, isUp: pct >= 0, isNeutral: pct === 0 };
  }, [expenses, sevenDayTrend]);

  // 5. OUTSTANDING ORDERS & RECEIVABLES
  const { activeOrdersCount, remainingOrderBlocks, customersWithDebtCount } = useMemo(() => {
    const activeOrders = orders.filter(
      (o) => o.status !== "delivered" && o.status !== "cancelled" && o.quantity > (o.dispatched_quantity || 0)
    );
    const remBlocks = activeOrders.reduce(
      (sum, o) => sum + Math.max(0, o.quantity - (o.dispatched_quantity || 0)),
      0
    );
    const custBals = new Map<string, number>();
    sales.forEach((s) => {
      const key = s.customer_id || s.customer_name || s.invoice_no;
      const paid = payments
        .filter((p) => p.sale_id === s.id)
        .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
      const bal = Math.max(0, (Number(s.total_price) || 0) - paid);
      if (bal > 0) custBals.set(key, (custBals.get(key) || 0) + bal);
    });
    return {
      activeOrdersCount: activeOrders.length,
      remainingOrderBlocks: remBlocks,
      customersWithDebtCount: custBals.size,
    };
  }, [orders, sales, payments]);

  const recentSalesList = useMemo(() => {
    const dispatchSaleIds = new Set<string>();
    const dispatchInvoiceNos = new Set<string>();
    orders.forEach((o) => {
      if (o.created_sale_id) dispatchSaleIds.add(o.created_sale_id);
      (o.dispatches || []).forEach((d) => {
        if (d.created_sale_id) dispatchSaleIds.add(d.created_sale_id);
        if (d.sale_invoice_no) dispatchInvoiceNos.add(d.sale_invoice_no);
      });
    });

    return [...sales]
      .sort((a, b) => compareByDate(a.date, b.date, "desc", a.created_at, b.created_at))
      .slice(0, 8)
      .map((s) => {
        const paidAmount = payments
          .filter((p) => p.sale_id === s.id)
          .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
        const total = Number(s.total_price) || 0;
        const balance = Math.max(0, total - paidAmount);
        const status: "Paid" | "Partial" | "Unpaid" =
          balance <= 0.01 ? "Paid" : paidAmount > 0 ? "Partial" : "Unpaid";

        const lineItems =
          s.items && s.items.length > 0
            ? s.items.map((it) => {
                const t = hcbTypes.find((h) => h.id === it.hcb_type_id);
                return { code: t?.code || it.hcb_type_id, quantity: Number(it.quantity) || 0 };
              })
            : [
                {
                  code: hcbTypes.find((h) => h.id === s.hcb_type_id)?.code || s.hcb_type_id || "HCB",
                  quantity: Number(s.quantity) || 0,
                },
              ];

        const matchedCustomer =
          customers.find(
            (c) =>
              (s.customer_id && c.id === s.customer_id) ||
              (s.customer_name &&
                normalizeEntityKey(c.name) === normalizeEntityKey(s.customer_name))
          ) || null;

        return {
          id: s.id,
          invoiceNo: s.invoice_no,
          date: s.date,
          createdAt: s.created_at,
          customerName: s.customer_name || "Walk-in Customer",
          isDispatch: dispatchSaleIds.has(s.id) || dispatchInvoiceNos.has(s.invoice_no),
          lineItems,
          totalQty: Number(s.quantity) || 0,
          totalAmount: total,
          balance,
          status,
          rawSale: s,
          matchedCustomer,
        };
      });
  }, [sales, payments, hcbTypes, orders, customers]);

  const quickActions = [
    { label: "New Production", icon: Factory, onClick: () => setProductionModalOpen(true) },
    { label: "New Sale", icon: Receipt, onClick: () => setSaleModalOpen(true) },
    { label: "Collect Payment", icon: HandCoins, onClick: () => openQuickPayment() },
    { label: "Quick Dispatch", icon: Truck, onClick: () => setDashboardDispatchOpen(true) },
    { label: "Orders Queue", icon: Package, route: "/orders" },
    { label: "Proforma", icon: FileText, route: "/proforma" },
    { label: "Customers", icon: Users, route: "/customers" },
  ];

  const kpiCards = [
    {
      name: "Cash Received (Week)",
      value: formatCurrency(cashWeekDisplay),
      delta: cashChange.pct,
      deltaTone: cashChange.isNeutral ? "text-slate-500" : cashChange.isUp ? "text-emerald-700" : "text-rose-700",
      sub: "vs previous Sun–Sat week",
    },
    {
      name: "Bank Transfers (Week)",
      value: formatCurrency(transferWeekDisplay),
      delta: transferChange.pct,
      deltaTone: transferChange.isNeutral
        ? "text-slate-500"
        : transferChange.isUp
        ? "text-emerald-700"
        : "text-rose-700",
      sub: "vs previous Sun–Sat week",
    },
    {
      name: "Expenses Today",
      value: formatCurrency(expenseToday),
      delta: expenseChange.pct,
      deltaTone: expenseChange.isNeutral ? "text-slate-500" : "text-slate-700",
      sub: "7-day trend delta",
    },
    {
      name: "Customer Receivables",
      value: formatCurrency(outstandingTotal),
      delta: `${customersWithDebtCount} account${customersWithDebtCount === 1 ? "" : "s"}`,
      deltaTone: outstandingTotal > 0 ? "text-amber-700" : "text-emerald-700",
      sub: "open credit balances",
    },
  ];

  const totalYardBlocks = getHcbStock();

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Welcoming Header with Active Logged-in Person */}
      <div className="app-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
        <div className="flex items-center gap-3.5 min-w-0">
          <RoleAvatar
            role={role}
            name={activeStaffName || companyDisplayName}
            className="w-12 h-12 border border-white/90 shadow-sm"
          />
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 truncate">
              {currentDateDisplay}
              {companyDisplayName ? ` · ${companyDisplayName}` : ""}
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 mt-0.5 truncate">
              Welcome, {activeStaffName || roleMeta.label}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 truncate">
              {timeGreeting} · Signed in as{" "}
              <span className="font-semibold text-slate-800">{roleMeta.label}</span>
              {" · "}
              <button
                type="button"
                onClick={openSwitcher}
                className="font-semibold text-slate-800 underline underline-offset-2 hover:text-slate-950 cursor-pointer"
              >
                Switch profile
              </button>
            </p>
          </div>
        </div>
      </div>

      {/* Low Cement Alert Notice */}
      {cementStatus !== "normal" && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 bg-amber-50/75 backdrop-blur-md px-4 py-3 rounded-xl border border-amber-200/80 shadow-sm">
          <div className="flex items-center gap-2.5 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>Cement yard stock is low ({formatNumber(cementStockBags)} bags remaining).</span>
          </div>
          {can("materials_purchase") && (
            <Link
              to="/material-purchase"
              className="font-bold text-amber-900 hover:underline whitespace-nowrap"
            >
              Restock Cement &rarr;
            </Link>
          )}
        </div>
      )}

      {/* Primary KPI Grid — Responsive: stacks cleanly on mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Smoked Obsidian Glass Hero Revenue & Output Card */}
        <div className="lg:col-span-5 glass-hero-card p-5 flex flex-col justify-between gap-4">
          <div className="relative z-10">
            <p className="text-xs font-medium text-slate-300">
              {ecMonthLabel} Revenue (Ethiopian Calendar)
            </p>
            <p className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
              {formatCurrency(monthRevenue)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`font-semibold tabular-nums ${
                  revenueChange.isNeutral
                    ? "text-slate-300"
                    : revenueChange.isUp
                    ? "text-amber-300"
                    : "text-rose-300"
                }`}
              >
                {revenueChange.pct}
              </span>
              <span className="text-white/30">·</span>
              <span className="text-slate-300/90">vs {prevEcMonthLabel}</span>
            </div>
          </div>

          <div className="relative z-10 pt-3.5 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium text-slate-300/90">Good Blocks Produced Today</p>
              <p className="text-base font-bold text-white tabular-nums">
                {formatNumber(goodBlocksToday)}{" "}
                <span
                  className={`text-xs font-medium ml-1 ${
                    blocksChange.isNeutral
                      ? "text-slate-300"
                      : blocksChange.isUp
                      ? "text-emerald-300"
                      : "text-rose-300"
                  }`}
                >
                  {blocksChange.pct} vs yesterday
                </span>
              </p>
            </div>
            <Link
              to="/sales"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/12 hover:bg-white/22 border border-white/20 text-xs font-semibold text-white whitespace-nowrap transition-colors"
            >
              <span>Sales Invoices</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* 2x2 Secondary KPI Grid */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {kpiCards.map((st) => (
            <div
              key={st.name}
              className="app-card p-4 flex flex-col justify-between gap-2 min-w-0"
            >
              <div>
                <p className="text-xs font-medium text-slate-500">{st.name}</p>
                <p className="mt-1 text-xl font-bold tracking-tight text-slate-900 tabular-nums truncate">
                  {st.value}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className={`font-semibold tabular-nums ${st.deltaTone}`}>{st.delta}</span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-500 truncate">{st.sub}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Quick Actions Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {quickActions.map((a) => {
          const Icon = a.icon;
          return (
            <button
              key={a.label}
              type="button"
              onClick={() => (a.onClick ? a.onClick() : navigate(a.route!))}
              className="app-card glass-interactive px-3 py-3 flex items-center justify-center sm:justify-start gap-2.5 text-left cursor-pointer min-h-[48px]"
            >
              <Icon className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
              <span className="text-xs font-semibold text-slate-900 whitespace-nowrap truncate">
                {a.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Outstanding Orders & Receivables Action Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="app-card p-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate("/customers")}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500">Customer Ledger &amp; Receivables</p>
            <p className="text-base font-bold text-slate-900 tabular-nums mt-0.5 truncate">
              {formatCurrency(outstandingTotal)}
              <span className="text-xs font-normal text-slate-500 ml-2">
                {customersWithDebtCount} active credit account{customersWithDebtCount === 1 ? "" : "s"}
              </span>
            </p>
          </button>
          <div className="flex items-center gap-2 shrink-0">
            {outstandingTotal > 0 && (
              <button
                type="button"
                onClick={() => openQuickPayment()}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer transition-colors"
              >
                Collect Payment
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate("/customers")}
              className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <span>Open Ledger</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate("/orders")}
          className="app-card glass-interactive p-4 text-left flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Outstanding Orders Queue</p>
            <p className="text-base font-bold text-slate-900 tabular-nums mt-0.5 truncate">
              {formatNumber(remainingOrderBlocks)} blocks
              <span className="text-xs font-normal text-slate-500 ml-2">
                {activeOrdersCount} open order{activeOrdersCount === 1 ? "" : "s"} to dispatch
              </span>
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
            <span>Fulfill Orders</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* Interactive Production & Profit Trend Charts (mobile/tablet only — never loaded on desktop) */}
      {!isDesktopViewport && (
        <Suspense fallback={null}>
          <DashboardCharts
            data={sevenDayTrend}
            productions={productions}
            sales={sales}
            expenses={expenses}
            labourPayments={labourPayments}
            hcbTypes={hcbTypes}
          />
        </Suspense>
      )}

      {/* Recent Sales Activity (Responsive: Card list on mobile, Data table on desktop) */}
      <section className="app-card p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">Recent Sales</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest {recentSalesList.length} of {sales.length} invoices
            </p>
          </div>
          <Link
            to="/sales"
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:text-amber-700 whitespace-nowrap"
          >
            <span>View All Sales</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {recentSalesList.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
            No sales recorded yet. Record a direct sale or dispatch an order to see activity here.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="sm:hidden divide-y divide-slate-900/8 -mx-1">
              {recentSalesList.map((row) => (
                <div
                  key={row.id}
                  className="py-3 px-2 rounded-lg flex flex-col gap-1.5 hover:bg-white/55 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => navigate("/sales")}
                    className="w-full text-left flex flex-col gap-1 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{row.customerName}</p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {row.invoiceNo} · {formatDateWithDay(row.date)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-slate-900 tabular-nums">
                          {formatCurrency(row.totalAmount)}
                        </p>
                        <p
                          className={`text-[11px] font-semibold ${
                            row.status === "Paid"
                              ? "text-emerald-700"
                              : row.status === "Partial"
                              ? "text-amber-700"
                              : "text-rose-700"
                          }`}
                        >
                          {row.status}
                          {row.balance > 0.01 ? ` · Due ${formatCurrency(row.balance)}` : ""}
                        </p>
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-600 tabular-nums truncate">
                      {row.lineItems.map((li) => `${li.code}: ${formatNumber(li.quantity)}`).join(" · ")}
                      {row.isDispatch ? " · Dispatch" : ""}
                    </p>
                    {row.balance > 0.01 && (
                      <button
                        type="button"
                        onClick={() => openQuickPayment(row.matchedCustomer, row.rawSale)}
                        className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                      >
                        Collect
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-900/10 text-[11px] text-slate-500 font-semibold">
                    <th className="px-3 py-2.5">Date &amp; Invoice</th>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Items</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-3 py-2.5 text-right">Balance</th>
                    <th className="px-3 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/6">
                  {recentSalesList.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => navigate("/sales")}
                      className="hover:bg-white/55 cursor-pointer transition-colors"
                    >
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{formatDateWithDay(row.date)}</div>
                        <span className="text-[11px] font-mono text-slate-500">
                          {row.invoiceNo}
                          {formatTime(row.createdAt) ? ` · ${formatTime(row.createdAt)}` : ""}
                          {row.isDispatch ? " · Dispatch" : ""}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-900">{row.customerName}</td>
                      <td className="px-3 py-3 text-slate-600 tabular-nums">
                        {row.lineItems.map((li) => `${li.code}: ${formatNumber(li.quantity)}`).join(" · ")}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {formatNumber(row.totalQty)}
                      </td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums text-slate-900">
                        {formatCurrency(row.totalAmount)}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">
                        {row.balance > 0.01 ? (
                          <span className="text-rose-700">{formatCurrency(row.balance)}</span>
                        ) : (
                          <span className="text-emerald-700">Settled</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            row.status === "Paid"
                              ? "text-emerald-700"
                              : row.status === "Partial"
                              ? "text-amber-700"
                              : "text-rose-700"
                          }`}
                        >
                          {row.status}
                        </span>
                        {row.balance > 0.01 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openQuickPayment(row.matchedCustomer, row.rawSale);
                            }}
                            className="ml-2 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer transition-colors"
                          >
                            Collect
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Finished Goods Stock Matrix */}
      <section className="app-card p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">Finished Goods Stock Matrix</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Low &lt; 500 blocks · Healthy &ge; 500 blocks
            </p>
          </div>
          <Link
            to="/hcb-stock"
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 hover:text-amber-700 whitespace-nowrap"
          >
            <span>Full Stock Ledger</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-900/10 text-[11px] text-slate-500 font-semibold">
                <th className="px-3 py-2.5 text-left">HCB Type</th>
                <th className="px-3 py-2.5 text-left">Specs</th>
                {machines.map((m) => (
                  <th key={m.id} className="px-3 py-2.5 text-right">
                    {m.code}
                  </th>
                ))}
                <th className="px-3 py-2.5 text-right font-bold text-slate-700">Total Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/6">
              {hcbTypes.map((t) => {
                const totalTypeStock = getHcbStock(undefined, t.id);
                const isTypeHealthy = totalTypeStock >= 500;
                return (
                  <tr key={t.id} className="hover:bg-white/55 transition-colors">
                    <td className="px-3 py-3 font-semibold text-slate-900 whitespace-nowrap">{t.code}</td>
                    <td className="px-3 py-3 text-slate-500 whitespace-nowrap">
                      {t.blocks_per_panel} blk/pnl
                    </td>
                    {machines.map((m) => {
                      const qty = hcbStockMatrix[`${m.id}|${t.id}`] || 0;
                      return (
                        <td
                          key={m.id}
                          className={`px-3 py-3 text-right font-semibold tabular-nums ${
                            qty === 0
                              ? "text-slate-400"
                              : qty >= 250
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {formatNumber(qty)}
                        </td>
                      );
                    })}
                    <td
                      className={`px-3 py-3 text-right font-bold tabular-nums ${
                        isTypeHealthy ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatNumber(totalTypeStock)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-900/12 bg-white/45 font-bold">
                <td className="px-3 py-3 text-slate-900" colSpan={2}>
                  Total Blocks in Yard
                </td>
                {machines.map((m) => {
                  const mTotal = getHcbStock(m.id, undefined);
                  return (
                    <td
                      key={m.id}
                      className={`px-3 py-3 text-right tabular-nums ${
                        mTotal >= 500 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatNumber(mTotal)}
                    </td>
                  );
                })}
                <td className="px-3 py-3 text-right tabular-nums text-slate-900 text-sm font-bold">
                  {formatNumber(totalYardBlocks)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Modals */}
      {dashboardDispatchOpen && (
        <DashboardDispatchModal
          open={dashboardDispatchOpen}
          onClose={() => setDashboardDispatchOpen(false)}
          onGeneratedInvoice={(inv) => setActiveInvoice(inv)}
        />
      )}

      <ProductionFormModal
        open={productionModalOpen}
        onClose={() => setProductionModalOpen(false)}
      />

      <SaleFormModal
        open={saleModalOpen}
        onClose={() => setSaleModalOpen(false)}
        onGeneratedInvoice={(inv) => setActiveInvoice(inv)}
      />

      <QuickPaymentModal
        open={quickPaymentOpen}
        onClose={() => {
          setQuickPaymentOpen(false);
          setPaymentInitialCustomer(null);
          setPaymentInitialSale(null);
        }}
        initialCustomer={paymentInitialCustomer}
        initialSale={paymentInitialSale}
      />

      {activeInvoice && (
        <DeliveryInvoiceModal data={activeInvoice} onClose={() => setActiveInvoice(null)} />
      )}
    </div>
  );
}
