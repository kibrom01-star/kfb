import { useState, useMemo, useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useData } from "../../context/DataContext";
import { useLanguage, LanguageSwitcher } from "../../context/LanguageContext";
import { formatCurrency, formatNumber, isoDate, todayISO } from "../../lib/format";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import type { ReportPeriodMode } from "../../lib/weeklyReport";
import { isCashPaymentMethod, isBankPaymentMethod } from "../../lib/bankAccounts";
import { WeeklyReportView } from "./WeeklyReportView";
import { BankStatementView } from "./BankStatementView";

export type UnifiedReportTab = "overview" | ReportPeriodMode | "bank-statement";

const VALID_TABS: UnifiedReportTab[] = ["overview", "weekly", "monthly", "term", "yearly", "bank-statement"];

export function FinancialSummaryView({ defaultTab }: { defaultTab?: UnifiedReportTab }) {
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramPeriod = searchParams.get("period") as UnifiedReportTab | null;
  const initialTab: UnifiedReportTab =
    paramPeriod && VALID_TABS.includes(paramPeriod)
      ? paramPeriod
      : defaultTab && VALID_TABS.includes(defaultTab)
      ? defaultTab
      : "overview";
  const [activeReportTab, setActiveReportTab] = useState<UnifiedReportTab>(initialTab);

  useEffect(() => {
    if (location.pathname === "/bank-statement") {
      setActiveReportTab("bank-statement");
    } else if (paramPeriod && VALID_TABS.includes(paramPeriod)) {
      setActiveReportTab(paramPeriod);
    } else {
      setActiveReportTab(defaultTab && VALID_TABS.includes(defaultTab) ? defaultTab : "overview");
    }
  }, [location.pathname, paramPeriod, defaultTab]);

  const handleSwitchReportTab = (nextTab: UnifiedReportTab) => {
    setActiveReportTab(nextTab);
    if (nextTab === "bank-statement") {
      navigate("/bank-statement");
      return;
    }
    if (nextTab === "overview") {
      navigate("/reports");
    } else {
      navigate(`/reports?period=${nextTab}`);
    }
  };
  const {
    payments,
    materialPurchases,
    pumicePurchases = [],
    productions,
    labourPayments,
    expenses,
    cementOtherUses = [],
    taxSettlements = [],
    manualVatSales = [],
    vatPurchases = [],
    machines,
    hcbTypes,
  } = useData();

  // Range preset helpers for Totals
  const getPresetRange = (preset: "week" | "month" | "year") => {
    const now = new Date();
    const to = todayISO();
    if (preset === "week") {
      const sunday = new Date(now);
      sunday.setDate(now.getDate() - now.getDay());
      return {
        from: isoDate(sunday),
        to,
      };
    }
    if (preset === "month") {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      return {
        from: isoDate(firstDay),
        to,
      };
    }
    const firstDayYear = new Date(now.getFullYear(), 0, 1);
    return {
      from: isoDate(firstDayYear),
      to,
    };
  };

  const [activePreset, setActivePreset] = useState<"week" | "month" | "year">("month");
  const [dateRange, setDateRange] = useState(() => getPresetRange("month"));

  const handleSelectPreset = (preset: "week" | "month" | "year") => {
    setActivePreset(preset);
    setDateRange(getPresetRange(preset));
  };

  // Date filtering logic
  const isInRange = (dStr?: string) => {
    if (!dStr) return false;
    return dStr >= dateRange.from && dStr <= dateRange.to;
  };

  const filteredPayments = useMemo(() => payments.filter((p) => isInRange(p.date)), [payments, dateRange]);
  const filteredPurchases = useMemo(
    () => materialPurchases.filter((m) => isInRange(m.date)),
    [materialPurchases, dateRange]
  );
  const filteredPumice = useMemo(
    () => (pumicePurchases || []).filter((p) => isInRange(p.date)),
    [pumicePurchases, dateRange]
  );
  const filteredProductions = useMemo(
    () => productions.filter((p) => isInRange(p.date)),
    [productions, dateRange]
  );
  const filteredLabour = useMemo(
    () => labourPayments.filter((l) => isInRange(l.date)),
    [labourPayments, dateRange]
  );
  const filteredExpenses = useMemo(
    () => expenses.filter((e) => isInRange(e.date)),
    [expenses, dateRange]
  );
  const filteredCementOther = useMemo(
    () => (cementOtherUses || []).filter((c) => isInRange(c.date)),
    [cementOtherUses, dateRange]
  );
  const filteredTaxSettlements = useMemo(
    () => (taxSettlements || []).filter((ts) => isInRange(ts.date)),
    [taxSettlements, dateRange]
  );
  const filteredManualVatSales = useMemo(
    () => (manualVatSales || []).filter((ms) => isInRange(ms.date)),
    [manualVatSales, dateRange]
  );
  const filteredVatPurchases = useMemo(
    () => (vatPurchases || []).filter((vp) => isInRange(vp.date)),
    [vatPurchases, dateRange]
  );

  // Labour Summary Breakdown
  const labourSummaryDetailed = useMemo(() => {
    let totalProducePanel = 0;
    let totalOperators = 0;
    let totalLoading = 0;
    let totalUnloading = 0;
    let totalOfficeAdminSalary = 0;
    let totalOthers = 0;
    let grandTotalLabour = 0;

    filteredLabour.forEach((p) => {
      const amt = Number(p.total_amount) || 0;
      grandTotalLabour += amt;

      if (p.items && p.items.length > 0) {
        p.items.forEach((item) => {
          const itemTotal = Number(item.total) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
          const typeLower = (item.type || "").toLowerCase();
          if (typeLower.includes("produce") || (typeLower.includes("panel") && !typeLower.includes("guy"))) {
            totalProducePanel += itemTotal;
          } else if (typeLower.includes("operator") || typeLower.includes("mixer")) {
            totalOperators += itemTotal;
          } else if (typeLower.includes("loading") && !typeLower.includes("unloading")) {
            totalLoading += itemTotal;
          } else if (typeLower.includes("unloading")) {
            totalUnloading += itemTotal;
          } else if (
            typeLower.includes("office administration") ||
            typeLower.includes("office admin") ||
            typeLower.includes("admin salary")
          ) {
            totalOfficeAdminSalary += itemTotal;
          } else {
            totalOthers += itemTotal;
          }
        });
      } else {
        const typeLower = (p.labour_rate_type || "").toLowerCase();
        if (typeLower.includes("produce") || (typeLower.includes("panel") && !typeLower.includes("guy"))) {
          totalProducePanel += amt;
        } else if (typeLower.includes("operator") || typeLower.includes("mixer")) {
          totalOperators += amt;
        } else if (typeLower.includes("loading") && !typeLower.includes("unloading")) {
          totalLoading += amt;
        } else if (typeLower.includes("unloading")) {
          totalUnloading += amt;
        } else if (
          typeLower.includes("office administration") ||
          typeLower.includes("office admin") ||
          typeLower.includes("admin salary")
        ) {
          totalOfficeAdminSalary += amt;
        } else {
          totalOthers += amt;
        }
      }
    });

    return {
      grandTotalLabour,
      totalProducePanel,
      totalOperators,
      totalLoading,
      totalUnloading,
      totalOfficeAdminSalary,
      totalOthers,
    };
  }, [filteredLabour]);

  const totalPurchasedSummary = useMemo(() => {
    const regCost = filteredPurchases.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
    const regPaid = filteredPurchases.reduce(
      (sum, m) =>
        sum +
        (m.paid_amount !== undefined
          ? Number(m.paid_amount)
          : m.payment_status === "Paid"
          ? Number(m.total_price) || 0
          : 0),
      0
    );
    const regBalance = Math.max(0, regCost - regPaid);

    const pumCost = filteredPumice.reduce((sum, p) => sum + (Number(p.total_price) || 0), 0);
    const pumPaid = filteredPumice.reduce(
      (sum, p) =>
        sum +
        (p.paid_amount !== undefined
          ? Number(p.paid_amount)
          : p.payment_status === "Paid"
          ? Number(p.total_price) || 0
          : 0),
      0
    );
    const pumBalance = Math.max(0, pumCost - pumPaid);
    const pumiceTrucks = filteredPumice.reduce((sum, p) => sum + (Number(p.quantity_trucks) || 1), 0);

    const totalCost = regCost + pumCost;
    const totalPaid = regPaid + pumPaid;
    const totalBalance = regBalance + pumBalance;
    const totalDeliveries = filteredPurchases.length + filteredPumice.length;

    const cementPurchases = filteredPurchases.filter((m) => (m.material_name || "").toLowerCase().includes("cement"));
    const cementBags = cementPurchases.reduce((sum, m) => {
      const q = Number(m.quantity) || 0;
      return sum + (m.unit === "Quintals" ? q * 2 : q);
    }, 0);
    const cementCost = cementPurchases.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
    const cementPaid = cementPurchases.reduce((sum, m) => sum + (Number(m.paid_amount) || (m.payment_status === "Paid" ? Number(m.total_price) || 0 : 0)), 0);

    const aggregatePurchases = filteredPurchases.filter((m) => {
      const n = (m.material_name || "").toLowerCase();
      return n.includes("aggregate") || n.includes("01") || n.includes("02") || n.includes("sand");
    });
    const aggCost = aggregatePurchases.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
    const aggPaid = aggregatePurchases.reduce((sum, m) => sum + (Number(m.paid_amount) || (m.payment_status === "Paid" ? Number(m.total_price) || 0 : 0)), 0);

    const chemicalPurchases = filteredPurchases.filter((m) => {
      const n = (m.material_name || "").toLowerCase();
      return n.includes("chemical") || n.includes("additive");
    });
    const chemCost = chemicalPurchases.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
    const chemPaid = chemicalPurchases.reduce((sum, m) => sum + (Number(m.paid_amount) || (m.payment_status === "Paid" ? Number(m.total_price) || 0 : 0)), 0);

    const otherPurchases = filteredPurchases.filter((m) => {
      const n = (m.material_name || "").toLowerCase();
      return (
        !n.includes("cement") &&
        !n.includes("aggregate") &&
        !n.includes("01") &&
        !n.includes("02") &&
        !n.includes("sand") &&
        !n.includes("chemical") &&
        !n.includes("additive")
      );
    });
    const otherCost = otherPurchases.reduce((sum, m) => sum + (Number(m.total_price) || 0), 0);
    const otherPaid = otherPurchases.reduce((sum, m) => sum + (Number(m.paid_amount) || (m.payment_status === "Paid" ? Number(m.total_price) || 0 : 0)), 0);

    return {
      regCost,
      regPaid,
      regBalance,
      pumCost,
      pumPaid,
      pumBalance,
      pumiceTrucks,
      totalCost,
      totalPaid,
      totalBalance,
      totalDeliveries,
      materials: [
        {
          name: t("Cement", "ሲሚንቶ"),
          qtyLabel: `${formatNumber(cementBags)} Bags (${(cementBags / 2).toFixed(1)} Qtl)`,
          records: cementPurchases.length,
          cost: cementCost,
          paid: cementPaid,
          balance: Math.max(0, cementCost - cementPaid),
        },
        {
          name: t("Pumice", "ፑምሚስ"),
          qtyLabel: `${formatNumber(pumiceTrucks)} ${pumiceTrucks === 1 ? t("Trip", "ጉዞ") : t("Trips", "ጉዞዎች")}`,
          records: filteredPumice.length,
          cost: pumCost,
          paid: pumPaid,
          balance: pumBalance,
        },
        {
          name: t("Aggregates & Sand", "አሸዋ እና ጠጠር"),
          qtyLabel: `${formatNumber(aggregatePurchases.reduce((s, m) => s + (Number(m.quantity) || 0), 0))} units`,
          records: aggregatePurchases.length,
          cost: aggCost,
          paid: aggPaid,
          balance: Math.max(0, aggCost - aggPaid),
        },
        {
          name: t("Chemicals & Additives", "ኬሚካሎች እና ተጨማሪዎች"),
          qtyLabel: `${formatNumber(chemicalPurchases.reduce((s, m) => s + (Number(m.quantity) || 0), 0))} units`,
          records: chemicalPurchases.length,
          cost: chemCost,
          paid: chemPaid,
          balance: Math.max(0, chemCost - chemPaid),
        },
        ...(otherPurchases.length > 0
          ? [
              {
                name: t("Other Raw Materials", "ሌሎች ጥሬ ዕቃዎች"),
                qtyLabel: `${otherPurchases.length} deliveries`,
                records: otherPurchases.length,
                cost: otherCost,
                paid: otherPaid,
                balance: Math.max(0, otherCost - otherPaid),
              },
            ]
          : []),
      ],
    };
  }, [filteredPurchases, filteredPumice, t]);

  const totalProducedSummary = useMemo(() => {
    const totalGood = filteredProductions.reduce((sum, p) => sum + (Number(p.good_blocks) || 0), 0);
    const totalBroken = filteredProductions.reduce((sum, p) => sum + (Number(p.broken_blocks) || 0), 0);
    const totalBlocksCount = filteredProductions.reduce((sum, p) => sum + (Number(p.total_blocks) || 0), 0);
    const totalPanelsCount = filteredProductions.reduce((sum, p) => sum + (Number(p.total_panels) || 0), 0);
    const cementBagsCount = filteredProductions.reduce((sum, p) => sum + (Number(p.cement_bags_used) || 0), 0);

    const breakageRate = totalBlocksCount > 0 ? ((totalBroken / totalBlocksCount) * 100).toFixed(1) : "0.0";
    const avgBlocksPerBag = cementBagsCount > 0 ? (totalGood / cementBagsCount).toFixed(1) : "0.0";

    const byType = hcbTypes.map((t) => {
      const typeProds = filteredProductions.filter((p) => p.hcb_type_id === t.id);
      const good = typeProds.reduce((sum, p) => sum + (Number(p.good_blocks) || 0), 0);
      const broken = typeProds.reduce((sum, p) => sum + (Number(p.broken_blocks) || 0), 0);
      const panels = typeProds.reduce((sum, p) => sum + (Number(p.total_panels) || 0), 0);
      const cement = typeProds.reduce((sum, p) => sum + (Number(p.cement_bags_used) || 0), 0);
      const estValue = good * (t.default_price || 34);
      const sharePct = totalGood > 0 ? ((good / totalGood) * 100).toFixed(1) : "0.0";
      const blkPerBag = cement > 0 ? (good / cement).toFixed(1) : "0.0";

      return {
        type: t,
        good,
        broken,
        panels,
        cement,
        estValue,
        sharePct,
        blkPerBag,
        batches: typeProds.length,
      };
    });

    const byMachine = machines.map((m) => {
      const machProds = filteredProductions.filter((p) => p.machine_id === m.id);
      const good = machProds.reduce((sum, p) => sum + (Number(p.good_blocks) || 0), 0);
      const broken = machProds.reduce((sum, p) => sum + (Number(p.broken_blocks) || 0), 0);
      const panels = machProds.reduce((sum, p) => sum + (Number(p.total_panels) || 0), 0);
      const cement = machProds.reduce((sum, p) => sum + (Number(p.cement_bags_used) || 0), 0);
      const sharePct = totalGood > 0 ? ((good / totalGood) * 100).toFixed(1) : "0.0";

      return {
        machine: m,
        good,
        broken,
        panels,
        cement,
        sharePct,
        batches: machProds.length,
      };
    });

    const totalEstValue = byType.reduce((sum, item) => sum + item.estValue, 0);

    return {
      totalGood,
      totalBroken,
      totalBlocksCount,
      totalPanelsCount,
      cementBagsCount,
      breakageRate,
      avgBlocksPerBag,
      totalEstValue,
      byType,
      byMachine,
      batchesCount: filteredProductions.length,
    };
  }, [filteredProductions, hcbTypes, machines]);

  const totalExpenseSummary = useMemo(() => {
    const totalAmount = filteredExpenses.reduce((sum, e) => sum + (Number(e.price) || 0), 0);
    const count = filteredExpenses.length;
    const avg = count > 0 ? totalAmount / count : 0;

    const map = new Map<string, { count: number; total: number }>();
    filteredExpenses.forEach((e) => {
      const cat = e.expense_type || "Other";
      const cur = map.get(cat) || { count: 0, total: 0 };
      map.set(cat, {
        count: cur.count + 1,
        total: cur.total + (Number(e.price) || 0),
      });
    });

    const categories = Array.from(map.entries())
      .map(([name, data]) => ({
        name,
        count: data.count,
        total: data.total,
        sharePct: totalAmount > 0 ? ((data.total / totalAmount) * 100).toFixed(1) : "0.0",
      }))
      .sort((a, b) => b.total - a.total);

    const topExpenses = [...filteredExpenses]
      .sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0))
      .slice(0, 5);

    return {
      totalAmount,
      count,
      avg,
      categories,
      topExpenses,
    };
  }, [filteredExpenses]);

  const totalOtherSummary = useMemo(() => {
    const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
    const labourTotal = labourSummaryDetailed.grandTotalLabour;
    const cementOtherBags = filteredCementOther.reduce((sum, c) => sum + (Number(c.quantity_bags) || 0), 0);
    const estCementBagCost = 1100;
    const cementOtherEstCost = cementOtherBags * estCementBagCost;

    const materialPaid = totalPurchasedSummary.totalPaid;
    const expensesCashPaid = filteredExpenses
      .filter((e) => !e.linked_vat_purchase_id && e.payment_method !== "Deducted from VAT Return")
      .reduce((sum, e) => sum + (Number(e.price) || 0), 0);
    const taxPaidTotal = filteredTaxSettlements.reduce(
      (sum, ts) => sum + (Number(ts.amount_paid) || 0),
      0
    );
    const taxPerBlock =
      totalProducedSummary.totalGood > 0 ? taxPaidTotal / totalProducedSummary.totalGood : null;

    const manualVatInflow = round2(
      filteredManualVatSales.reduce((sum, ms) => {
        const wht = ms.with_wht ? Number(ms.wht_amount) || 0 : 0;
        const net = Math.max(0, round2((Number(ms.total_amount) || 0) - wht));
        return sum + net;
      }, 0)
    );

    let vatPurchasesPaidOut = 0;
    let vatPurchaseReturnsInflow = 0;
    filteredVatPurchases.forEach((vp) => {
      if (vp.payment_status === "Unpaid") return;
      const wht = vp.with_wht ? Number(vp.wht_amount) || 0 : 0;
      const netPaid = Math.max(0, round2((Number(vp.total_amount) || 0) - wht));
      if (netPaid <= 0) return;
      vatPurchasesPaidOut += netPaid;

      if (vp.return_enabled) {
        const vatDeduction =
          vp.vat_deduction_amount !== undefined
            ? Number(vp.vat_deduction_amount) || 0
            : round2((Number(vp.vat_amount) || 0) * ((Number(vp.vat_deduction_pct) || 0) / 100));
        const returnedAmt =
          vp.returned_amount !== undefined
            ? Number(vp.returned_amount) || 0
            : Math.max(0, round2(netPaid - vatDeduction));
        vatPurchaseReturnsInflow += returnedAmt;
      }
    });
    vatPurchasesPaidOut = round2(vatPurchasesPaidOut);
    vatPurchaseReturnsInflow = round2(vatPurchaseReturnsInflow);

    const salesCash = filteredPayments
      .filter((p) => isCashPaymentMethod(p.method))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const salesTransfer = filteredPayments
      .filter((p) => isBankPaymentMethod(p.method))
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const salesInflow = round2(salesCash + salesTransfer);

    const totalInflow = round2(salesInflow + manualVatInflow + vatPurchaseReturnsInflow);
    const totalOutflows = round2(
      materialPaid + expensesCashPaid + vatPurchasesPaidOut + labourTotal + taxPaidTotal
    );

    const netOperatingBalance = round2(totalInflow - totalOutflows);

    return {
      labourTotal,
      labourProducePanel: labourSummaryDetailed.totalProducePanel,
      labourOperators: labourSummaryDetailed.totalOperators,
      labourLoading: labourSummaryDetailed.totalLoading,
      labourUnloading: labourSummaryDetailed.totalUnloading,
      labourOfficeAdminSalary: labourSummaryDetailed.totalOfficeAdminSalary,
      labourOthers: labourSummaryDetailed.totalOthers,
      cementOtherRecords: filteredCementOther.length,
      cementOtherBags,
      cementOtherEstCost,
      salesInflow,
      manualVatInflow,
      vatPurchaseReturnsInflow,
      totalInflow,
      totalOutflows,
      materialPaid,
      expensesPaid: expensesCashPaid,
      vatPurchasesPaidOut,
      taxPaidTotal,
      taxCount: filteredTaxSettlements.length,
      taxPerBlock,
      netOperatingBalance,
    };
  }, [
    labourSummaryDetailed,
    filteredCementOther,
    filteredExpenses,
    filteredTaxSettlements,
    filteredManualVatSales,
    filteredVatPurchases,
    totalPurchasedSummary.totalPaid,
    totalProducedSummary.totalGood,
    filteredPayments,
  ]);

  return (
    <div className="space-y-4 sm:space-y-5 printable-document printable-flow">
      {/* Top Header Row */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
            {t("Factory & Financial Reports", "የፋብሪካ እና የፋይናንስ ሪፖርቶች")}
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher />
        </div>
      </div>

      {/* Unified Report View Switcher Bar (Overview + Weekly / Monthly / Term / Yearly / Bank Statement / Tax in Expense) */}
      {activeReportTab !== "bank-statement" && (
        <div className="app-card p-2.5 bg-white border border-slate-300 flex flex-wrap items-center gap-1.5 print:hidden">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1.5">
            {t("Report View:", "የሪፖርት ዓይነት:")}
          </span>
          {(
            [
              { id: "overview", en: "Summary (Custom Dates)", am: "አጠቃላይ ማጠቃለያ (በቀን)" },
              { id: "weekly", en: "Weekly", am: "ሳምንታዊ" },
              { id: "monthly", en: "Monthly", am: "ወርሃዊ" },
              { id: "term", en: "Term (4 Months)", am: "ተርም (4 ወር)" },
              { id: "yearly", en: "Yearly", am: "ዓመታዊ" },
              { id: "bank-statement", en: "Bank Statement", am: "የባንክ መግለጫ" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSwitchReportTab(tab.id as UnifiedReportTab)}
              className={`px-3 py-1.5 rounded text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                activeReportTab === tab.id
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100"
              }`}
            >
              {t(tab.en, tab.am)}
            </button>
          ))}
        </div>
      )}

      {activeReportTab === "bank-statement" ? (
        <BankStatementView />
      ) : activeReportTab !== "overview" ? (
        <WeeklyReportView
          initialMode={activeReportTab}
          embedded
          onModeChange={(nextMode) => handleSwitchReportTab(nextMode)}
        />
      ) : (
        <>
          {/* Shared Date Filter Card (FROM / TO) */}
          <div className="app-card p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-white border border-slate-300 print:hidden">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 flex-1">
          <div className="flex-1 sm:max-w-xs">
            <EthiopianDateInput
              label={t("FROM", "ከ")}
              compact
              value={dateRange.from}
              onChange={(d) => setDateRange((prev) => ({ ...prev, from: d }))}
            />
          </div>
          <div className="flex-1 sm:max-w-xs">
            <EthiopianDateInput
              label={t("TO", "እስከ")}
              compact
              value={dateRange.to}
              onChange={(d) => setDateRange((prev) => ({ ...prev, to: d }))}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => handleSelectPreset("week")}
            className={`px-3 py-1.5 text-xs font-bold rounded transition cursor-pointer ${
              activePreset === "week"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 hover:bg-slate-200 text-slate-700"
            }`}
          >
            {t("This Week", "ይህ ሳምንት")}
          </button>
          <button
            onClick={() => handleSelectPreset("month")}
            className={`px-3 py-1.5 text-xs font-bold rounded transition cursor-pointer ${
              activePreset === "month"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 hover:bg-slate-200 text-slate-700"
            }`}
          >
            {t("This Month", "ይህ ወር")}
          </button>
          <button
            onClick={() => handleSelectPreset("year")}
            className={`px-3 py-1.5 text-xs font-bold rounded transition cursor-pointer ${
              activePreset === "year"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 hover:bg-slate-200 text-slate-700"
            }`}
          >
            {t("This Year", "ይህ ዓመት")}
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TOTAL PURCHASED, PRODUCED, EXPENSE & OTHER                                */}
      {/* ========================================================================= */}
      <div className="space-y-6">
        {/* 1. TOTAL PURCHASED SECTION */}
        <div className="app-card p-5 space-y-4 bg-white border border-slate-300 print:break-inside-avoid print:break-after-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/40 pb-3">
            <div>
              <h3 className="text-base font-black text-foreground uppercase tracking-wide">
                {t("1. Total Purchased (Raw Materials & Pumice)", "1. አጠቃላይ ግዢ (ጥሬ ዕቃዎች እና ፑምሚስ)")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("Cement, pumice deliveries, aggregates, sand, and chemical purchases within the selected date range.", "በተመረጠው የቀን ገደብ ውስጥ የሲሚንቶ፣ የፑምሚስ፣ የአሸዋ፣ የጠጠር እና የኬሚካል ግዢዎች።")}
              </p>
            </div>
            <div className="text-xs font-mono font-bold text-muted-foreground">
              {totalPurchasedSummary.totalDeliveries} {t("Total Deliveries Recorded", "አጠቃላይ የተመዘገቡ ማድረሻዎች")}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-muted-foreground">{t("Total Purchased Value", "አጠቃላይ የግዢ ዋጋ")}</span>
              <p className="text-xl font-mono font-black text-foreground mt-1">
                {formatCurrency(totalPurchasedSummary.totalCost)}
              </p>
              <span className="text-[10px] text-muted-foreground">{t("All raw materials combined", "ሁሉም ጥሬ ዕቃዎች ተጠቃለዋል")}</span>
            </div>

            <div className="p-3.5 rounded bg-emerald-50 border border-emerald-200">
              <span className="text-[10px] uppercase font-bold text-emerald-800">{t("Total Paid (Bank Transfer)", "የተከፈለ (በባንክ ዝውውር)")}</span>
              <p className="text-xl font-mono font-black text-emerald-700 mt-1">
                {formatCurrency(totalPurchasedSummary.totalPaid)}
              </p>
              <span className="text-[10px] text-emerald-700">{t("Settled supplier payments", "የተከፈሉ የአቅራቢ ክፍያዎች")}</span>
            </div>

            <div className="p-3.5 rounded bg-rose-50 border border-rose-200">
              <span className="text-[10px] uppercase font-bold text-rose-800">{t("Outstanding Balance Due", "ያልተከፈለ ቀሪ ዕዳ")}</span>
              <p className="text-xl font-mono font-black text-rose-700 mt-1">
                {formatCurrency(totalPurchasedSummary.totalBalance)}
              </p>
              <span className="text-[10px] text-rose-700">{t("Pending vendor / supplier credit", "በአቅራቢዎች ላይ ያለ ዕዳ")}</span>
            </div>

            <div className="p-3.5 rounded bg-blue-50 border border-blue-200">
              <span className="text-[10px] uppercase font-bold text-blue-800">{t("Pumice Trip Deliveries", "የፑምሚስ ጉዞ ማድረሻዎች")}</span>
              <p className="text-xl font-mono font-black text-blue-700 mt-1">
                {formatNumber(totalPurchasedSummary.pumiceTrucks)} {totalPurchasedSummary.pumiceTrucks === 1 ? t("Trip", "ጉዞ") : t("Trips", "ጉዞዎች")}
              </p>
              <span className="text-[10px] text-blue-700">{t("Measured in Trip units", "በጉዞዎች የተለካ")}</span>
            </div>
          </div>

          <div className="overflow-x-auto border rounded border-slate-300">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-muted-foreground border-b border-border">
                <tr>
                  <th className="p-3">{t("Material Category", "የጥሬ ዕቃ ዓይነት")}</th>
                  <th className="p-3">{t("Quantity & Deliveries", "ብዛት እና ማድረሻዎች")}</th>
                  <th className="p-3 text-right">{t("Total Cost (ETB)", "ጠቅላላ ወጪ (ብር)")}</th>
                  <th className="p-3 text-right">{t("Amount Paid (ETB)", "የተከፈለ መጠን (ብር)")}</th>
                  <th className="p-3 text-right">{t("Balance Due (ETB)", "ቀሪ ሒሳብ (ብር)")}</th>
                  <th className="p-3 text-center">{t("Payment Status", "የክፍያ ሁኔታ")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 font-medium">
                {totalPurchasedSummary.materials.map((mat) => {
                  const status = mat.balance <= 0 ? t("Fully Paid", "ሙሉ በሙሉ ተከፍሏል") : mat.paid > 0 ? t("Partial", "ከፊል") : t("Credit", "በዕዳ");
                  return (
                    <tr key={mat.name} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-foreground">{mat.name}</td>
                      <td className="p-3 text-muted-foreground font-mono">
                        {mat.qtyLabel} ({mat.records} {t("orders", "ትዕዛዞች")})
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-foreground">
                        {formatCurrency(mat.cost)}
                      </td>
                      <td className="p-3 text-right font-mono text-emerald-600 font-bold">
                        {formatCurrency(mat.paid)}
                      </td>
                      <td className="p-3 text-right font-mono text-rose-600 font-bold">
                        {formatCurrency(mat.balance)}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            mat.balance <= 0
                              ? "bg-emerald-100 text-emerald-800"
                              : mat.paid > 0
                              ? "bg-amber-100 text-amber-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-100 font-bold border-t border-border">
                <tr>
                  <td className="p-3 font-black text-foreground">{t("PURCHASE TOTALS", "አጠቃላይ ግዢዎች")}</td>
                  <td className="p-3 font-mono text-muted-foreground">
                    {totalPurchasedSummary.totalDeliveries} {t("total records", "አጠቃላይ መዝገቦች")}
                  </td>
                  <td className="p-3 text-right font-mono font-black text-foreground">
                    {formatCurrency(totalPurchasedSummary.totalCost)}
                  </td>
                  <td className="p-3 text-right font-mono font-black text-emerald-700">
                    {formatCurrency(totalPurchasedSummary.totalPaid)}
                  </td>
                  <td className="p-3 text-right font-mono font-black text-rose-700">
                    {formatCurrency(totalPurchasedSummary.totalBalance)}
                  </td>
                  <td className="p-3 text-center text-[10px] font-bold text-muted-foreground">
                    {t("Bank Transfer Only", "በባንክ ዝውውር ብቻ")}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* 2. TOTAL PRODUCED SECTION */}
        <div className="app-card p-5 space-y-4 bg-white border border-slate-300 print:break-inside-avoid print:break-after-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/40 pb-3">
            <div>
              <h3 className="text-base font-black text-foreground uppercase tracking-wide">
                {t("2. Total Produced (Manufacturing & Machine Output)", "2. አጠቃላይ ምርት (ማምረቻ እና ማሽን ውጤት)")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("Solid output breakdown across all HCB block types, panels pressed, and cement efficiency.", "በሁሉም የብሎክ ዓይነቶች፣ በተጫኑ ፓነሎች እና በሲሚንቶ አጠቃቀም ውጤታማነት ላይ የተደረገ ማጠቃለያ።")}
              </p>
            </div>
            <div className="text-xs font-mono font-bold text-muted-foreground">
              {totalProducedSummary.batchesCount} {t("Production Batches Run", "የተከናወኑ የምርት ሂደቶች")}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded bg-slate-900 text-white">
              <span className="text-[10px] uppercase font-bold text-slate-300">{t("Total Good Blocks", "አጠቃላይ ጥሩ ብሎኮች")}</span>
              <p className="text-2xl font-mono font-black text-white mt-1">
                {formatNumber(totalProducedSummary.totalGood)}
              </p>
              <span className="text-[10px] text-slate-300">{t("Available for curing & sales", "ለሽያጭ ዝግጁ")}</span>
            </div>

            <div className="p-3.5 rounded bg-rose-50 border border-rose-200">
              <span className="text-[10px] uppercase font-bold text-rose-800">{t("Broken / Damaged Blocks", "የተሰበሩ ብሎኮች")}</span>
              <p className="text-2xl font-mono font-black text-rose-700 mt-1">
                {formatNumber(totalProducedSummary.totalBroken)}
              </p>
              <span className="text-[10px] text-rose-700 font-bold">{totalProducedSummary.breakageRate}% {t("breakage rate", "የብልሽት መጠን")}</span>
            </div>

            <div className="p-3.5 rounded bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-muted-foreground">{t("Total Panels Pressed", "አጠቃላይ የተጫኑ ፓነሎች")}</span>
              <p className="text-2xl font-mono font-black text-foreground mt-1">
                {formatNumber(totalProducedSummary.totalPanelsCount)}
              </p>
              <span className="text-[10px] text-muted-foreground">{t("Machine board cycles", "የማሽን ዑደቶች")}</span>
            </div>

            <div className="p-3.5 rounded bg-amber-50 border border-amber-200">
              <span className="text-[10px] uppercase font-bold text-amber-800">{t("Cement Consumed", "የተቃጠለ/ያለቀ ሲሚንቶ")}</span>
              <p className="text-2xl font-mono font-black text-amber-800 mt-1">
                {formatNumber(totalProducedSummary.cementBagsCount)} {t("Bags", "ጆንያ")}
              </p>
              <span className="text-[10px] text-amber-800">
                {(totalProducedSummary.cementBagsCount / 2).toFixed(1)} {t("Qtl", "ኩንታል")} • {totalProducedSummary.avgBlocksPerBag} blk/bag
              </span>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wide mb-2">
              {t("Production Output by HCB Type", "በብሎክ ዓይነት የምርት ውጤት")}
            </h4>
            <div className="overflow-x-auto border rounded border-slate-300">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-muted-foreground border-b border-border">
                  <tr>
                    <th className="p-3">{t("HCB Type", "የብሎክ ዓይነት")}</th>
                    <th className="p-3 text-right">{t("Good Blocks", "ጥሩ ብሎኮች")}</th>
                    <th className="p-3 text-right">{t("Broken Blocks", "የተሰበሩ ብሎኮች")}</th>
                    <th className="p-3 text-right">{t("Panels", "ፓነሎች")}</th>
                    <th className="p-3 text-right">{t("Cement Bags", "ሲሚንቶ (ጆንያ)")}</th>
                    <th className="p-3 text-right">{t("Blocks / Bag", "ብሎክ / ጆንያ")}</th>
                    <th className="p-3 text-right">{t("Factory Share", "የድርሻ መጠን")}</th>
                    <th className="p-3 text-right">{t("Est. Output Value (ETB)", "ግምታዊ የምርት ዋጋ (ብር)")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-medium">
                  {totalProducedSummary.byType.map((row) => (
                    <tr key={row.type.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <span className="font-bold text-foreground block">{row.type.name}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {row.type.code} • {row.type.blocks_per_panel} blk/panel
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono font-black text-foreground">
                        {formatNumber(row.good)}
                      </td>
                      <td className="p-3 text-right font-mono text-rose-600 font-bold">
                        {formatNumber(row.broken)}
                      </td>
                      <td className="p-3 text-right font-mono text-muted-foreground">
                        {formatNumber(row.panels)}
                      </td>
                      <td className="p-3 text-right font-mono text-muted-foreground">
                        {formatNumber(row.cement)}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-foreground">
                        {row.blkPerBag}
                      </td>
                      <td className="p-3 text-right font-mono text-muted-foreground">
                        {row.sharePct}%
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-700">
                        {formatCurrency(row.estValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold border-t border-border">
                  <tr>
                    <td className="p-3 font-black text-foreground">{t("PRODUCTION TOTALS", "አጠቃላይ ምርቶች")}</td>
                    <td className="p-3 text-right font-mono font-black text-foreground">
                      {formatNumber(totalProducedSummary.totalGood)}
                    </td>
                    <td className="p-3 text-right font-mono font-black text-rose-700">
                      {formatNumber(totalProducedSummary.totalBroken)}
                    </td>
                    <td className="p-3 text-right font-mono font-black text-muted-foreground">
                      {formatNumber(totalProducedSummary.totalPanelsCount)}
                    </td>
                    <td className="p-3 text-right font-mono font-black text-muted-foreground">
                      {formatNumber(totalProducedSummary.cementBagsCount)}
                    </td>
                    <td className="p-3 text-right font-mono font-black text-foreground">
                      {totalProducedSummary.avgBlocksPerBag}
                    </td>
                    <td className="p-3 text-right font-mono font-black text-muted-foreground">
                      100%
                    </td>
                    <td className="p-3 text-right font-mono font-black text-emerald-700">
                      {formatCurrency(totalProducedSummary.totalEstValue)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        {/* 3. TOTAL EXPENSE SECTION */}
        <div className="app-card p-5 space-y-4 bg-white border border-slate-300 print:break-inside-avoid print:break-after-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/40 pb-3">
            <div>
              <h3 className="text-base font-black text-foreground uppercase tracking-wide">
                {t("3. Total Expense (Factory Overhead & Operations)", "3. አጠቃላይ ወጪዎች (የፋብሪካ እና የስራ ክንውን ወጪዎች)")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("Generator fuel, machinery maintenance, utility bills, factory supplies, and general administrative overheads.", "የጄነሬተር ነዳጅ፣ የማሽን ጥገና፣ የኤሌክትሪክ/ውሃ ክፍያዎች እና የፋብሪካ አጠቃላይ ወጪዎች።")}
              </p>
            </div>
            <div className="text-xs font-mono font-bold text-muted-foreground">
              {totalExpenseSummary.count} {t("Total Expense Entries", "አጠቃላይ የወጪ መዝገቦች")}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded bg-rose-50 border border-rose-200">
              <span className="text-[10px] uppercase font-bold text-rose-800">{t("Total Factory Expenses", "አጠቃላይ የፋብሪካ ወጪዎች")}</span>
              <p className="text-2xl font-mono font-black text-rose-700 mt-1 tabular-nums">
                {formatCurrency(totalExpenseSummary.totalAmount)}
              </p>
              <span className="text-[10px] text-rose-700">{t("Combined operational costs", "የተጠቃለሉ የስራ ወጪዎች")}</span>
            </div>

            <div className="p-3.5 rounded bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-muted-foreground">{t("Expense Entries", "የወጪ መዝገቦች")}</span>
              <p className="text-2xl font-mono font-black text-foreground mt-1 tabular-nums">
                {totalExpenseSummary.count}
              </p>
              <span className="text-[10px] text-muted-foreground">{t("Categorized transactions", "የተመደቡ ግብይቶች")}</span>
            </div>

            <div className="p-3.5 rounded bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-muted-foreground">{t("Average Expense / Entry", "አማካኝ ወጪ / መዝገብ")}</span>
              <p className="text-2xl font-mono font-black text-foreground mt-1 tabular-nums">
                {formatCurrency(totalExpenseSummary.avg)}
              </p>
              <span className="text-[10px] text-muted-foreground">{t("Mean cost per voucher", "በእያንዳንዱ ወጪ ሰነድ አማካኝ")}</span>
            </div>

            <div className="p-3.5 rounded bg-amber-50 border border-amber-200">
              <span className="text-[10px] uppercase font-bold text-amber-900">{t("Government Tax Paid", "የተከፈለ የመንግስት ታክስ")}</span>
              <p className="text-2xl font-mono font-black text-amber-900 mt-1 tabular-nums">
                {formatCurrency(totalOtherSummary.taxPaidTotal)}
              </p>
              <span className="text-[10px] text-amber-800 font-mono tabular-nums">
                {t("Tax / Block", "ታክስ / ብሎክ")}:{" "}
                {totalOtherSummary.taxPerBlock !== null
                  ? formatCurrency(totalOtherSummary.taxPerBlock)
                  : "—"}
              </span>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wide mb-2">
              {t("Factory Expenses by Category", "የፋብሪካ ወጪዎች በምድብ")}
            </h4>
            <div className="overflow-x-auto border rounded border-slate-300">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-muted-foreground border-b border-border">
                  <tr>
                    <th className="p-3">{t("Expense Category", "የወጪ ምድብ")}</th>
                    <th className="p-3 text-right">{t("Transactions", "ግብይቶች")}</th>
                    <th className="p-3 text-right">{t("Total Amount (ETB)", "ጠቅላላ መጠን (ብር)")}</th>
                    <th className="p-3 text-right">{t("Share of Total (%)", "የድርሻ መጠን (%)")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-medium">
                  {totalExpenseSummary.categories.map((cat) => (
                    <tr key={cat.name} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-foreground">{cat.name}</td>
                      <td className="p-3 text-right font-mono text-muted-foreground">{cat.count}</td>
                      <td className="p-3 text-right font-mono font-black text-rose-700">
                        {formatCurrency(cat.total)}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-foreground">{cat.sharePct}%</td>
                    </tr>
                  ))}
                  {totalExpenseSummary.categories.length === 0 && (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-muted-foreground">
                        {t("No factory expenses recorded in the selected date range.", "በተመረጠው የቀን ገደብ ውስጥ ምንም ወጪ አልተመዘገበም።")}
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="bg-slate-100 font-bold border-t border-border">
                  <tr>
                    <td className="p-3 font-black text-foreground">{t("TOTAL EXPENSES", "አጠቃላይ ወጪዎች")}</td>
                    <td className="p-3 text-right font-mono font-black text-foreground">
                      {totalExpenseSummary.count}
                    </td>
                    <td className="p-3 text-right font-mono font-black text-rose-700">
                      {formatCurrency(totalExpenseSummary.totalAmount)}
                    </td>
                    <td className="p-3 text-right font-mono font-black text-foreground">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        {/* 4. OTHER SECTION */}
        <div className="app-card p-5 space-y-4 bg-white border border-slate-300 print:break-inside-avoid print:break-after-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/40 pb-3">
            <div>
              <h3 className="text-base font-black text-foreground uppercase tracking-wide">
                {t("4. Other (Labour Payroll, Cement Other Use & Factory Position)", "4. ሌሎች (የጉልበት ደመወዝ፣ የሲሚንቶ ልዩ አጠቃቀም እና የፋብሪካ የገንዘብ ሒሳብ አቋም)")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("Detailed labour allocations, cement used for non-production purposes, and total factory financial cash position.", "ዝርዝር የጉልበት ክፍያዎች፣ ለሌላ አገልግሎት የዋለ ሲሚንቶ እና አጠቃላይ የፋብሪካ የገንዘብ ሒሳብ አቋም።")}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-4 rounded border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-xs font-black uppercase text-foreground">{t("Labour & Payroll Paid", "የተከፈለ የጉልበት ደመወዝ")}</span>
                <span className="text-sm font-mono font-black text-amber-700">
                  {formatCurrency(totalOtherSummary.labourTotal)}
                </span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Produce / Press Panels", "ፓነል መጫን / ማምረት")}:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatCurrency(totalOtherSummary.labourProducePanel)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Operators & Mixers", "ኦፕሬተሮች እና ማክሰር")}:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatCurrency(totalOtherSummary.labourOperators)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Block Loading", "ብሎክ መጫን")}:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatCurrency(totalOtherSummary.labourLoading)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Material Unloading", "ጥሬ ዕቃ ማራገፍ")}:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatCurrency(totalOtherSummary.labourUnloading)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Office Administration Salary", "የቢሮ አስተዳደር ደመወዝ")}:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatCurrency(totalOtherSummary.labourOfficeAdminSalary)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Other Factory Labour", "ሌሎች የፋብሪካ ሰራተኞች")}:</span>
                  <span className="font-mono font-bold text-foreground">
                    {formatCurrency(totalOtherSummary.labourOthers)}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-xs font-black uppercase text-foreground">{t("Cement Other Usage", "የሲሚንቶ ልዩ አጠቃቀም")}</span>
                <span className="text-sm font-mono font-black text-foreground">
                  {formatNumber(totalOtherSummary.cementOtherBags)} {t("Bags", "ጆንያ")}
                </span>
              </div>
              <div className="space-y-1.5 text-xs text-muted-foreground">
                <div className="flex justify-between">
                  <span>{t("Total Bags Used", "አጠቃላይ ጥቅም ላይ የዋለ")}:</span>
                  <span className="font-mono font-bold text-foreground">{formatNumber(totalOtherSummary.cementOtherBags)} Bags</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("Equivalent in Quintals", "በኩንታል ሲሰላ")}:</span>
                  <span className="font-mono font-bold text-foreground">{(totalOtherSummary.cementOtherBags / 2).toFixed(1)} Qtl</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("Est. Cost Equivalent", "ግምታዊ ዋጋ")}:</span>
                  <span className="font-mono font-bold text-amber-700">{formatCurrency(totalOtherSummary.cementOtherEstCost)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("Records Logged", "የመዝገብ ብዛት")}:</span>
                  <span className="font-mono font-bold text-foreground">{totalOtherSummary.cementOtherRecords} events</span>
                </div>
                <p className="text-[10px] text-muted-foreground pt-1 border-t border-slate-200">
                  {t("Includes curing pool plastering, repairs, test cubes, and non-manufacturing use.", "የኩሪንግ ገንዳ ልስን፣ ጥገናዎችን እና ከምርት ውጭ የሲሚንቶ አጠቃቀሞችን ይጨምራል።")}
                </p>
              </div>
            </div>

            <div className="p-4 rounded border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-xs font-black uppercase text-foreground">{t("Net Factory Position", "የፋብሪካው የተጣራ የገንዘብ አቋም")}</span>
                <span
                  className={`text-sm font-mono font-black ${
                    totalOtherSummary.netOperatingBalance >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {formatCurrency(totalOtherSummary.netOperatingBalance)}
                </span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Sales Receipts Collected", "የሽያጭ ገቢ (የተሰበሰበ)")}:</span>
                  <span className="font-mono font-bold text-emerald-700">
                    +{formatCurrency(totalOtherSummary.salesInflow)}
                  </span>
                </div>
                {totalOtherSummary.manualVatInflow > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("Manual VAT Sales", "ማኑዋል የቫት ሽያጭ")}:</span>
                    <span className="font-mono font-bold text-emerald-700">
                      +{formatCurrency(totalOtherSummary.manualVatInflow)}
                    </span>
                  </div>
                )}
                {totalOtherSummary.vatPurchaseReturnsInflow > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("VAT Purchase Returns", "የቫት ግዢ ተመላሽ")}:</span>
                    <span className="font-mono font-bold text-emerald-700">
                      +{formatCurrency(totalOtherSummary.vatPurchaseReturnsInflow)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Materials Settled", "የተከፈሉ ጥሬ ዕቃዎች")}:</span>
                  <span className="font-mono font-bold text-rose-600">
                    -{formatCurrency(totalOtherSummary.materialPaid)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Factory Expenses", "የፋብሪካ ወጪዎች")}:</span>
                  <span className="font-mono font-bold text-rose-600">
                    -{formatCurrency(totalOtherSummary.expensesPaid)}
                  </span>
                </div>
                {totalOtherSummary.vatPurchasesPaidOut > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("VAT Purchases Paid", "የተከፈለ የቫት ግዢ")}:</span>
                    <span className="font-mono font-bold text-rose-600">
                      -{formatCurrency(totalOtherSummary.vatPurchasesPaidOut)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Labour Payroll", "የጉልበት ደመወዝ")}:</span>
                  <span className="font-mono font-bold text-rose-600">
                    -{formatCurrency(totalOtherSummary.labourTotal)}
                  </span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>{t("Government Tax Paid", "የተከፈለ የመንግስት ታክስ")}:</span>
                  <span className="font-mono font-bold text-rose-600 tabular-nums">
                    -{formatCurrency(totalOtherSummary.taxPaidTotal)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                  <span>{t("Total Cash Outflows", "አጠቃላይ የወጣ ገንዘብ")}:</span>
                  <span className="font-mono text-rose-700">
                    -{formatCurrency(totalOtherSummary.totalOutflows)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
