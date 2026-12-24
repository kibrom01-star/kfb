import { useEffect, useMemo, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { useData } from "../../context/DataContext";
import { useLanguage, LanguageSwitcher } from "../../context/LanguageContext";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import {
  copyReceiptText,
  formatCurrency,
  formatExactCurrency,
  formatDate,
  formatDateWithDay,
  formatGregorianDate,
  formatNumber,
  todayISO,
  normalizeEntityKey,
} from "../../lib/format";
import { getCompanyPrintDetails } from "../../lib/constants";
import { notifySuccess } from "../../lib/notify";
import {
  buildWeeklyReportCsv,
  collectAvailablePeriods,
  computeWeekOverWeekComparison,
  computeWeeklyReport,
  getPeriodRangeForDate,
  shiftPeriodRange,
  type ComparisonDirection,
  type ReportPeriodMode,
  type ReportPeriodRange,
  type WeeklyComparisonMetric,
} from "../../lib/weeklyReport";

const MODE_ROUTES: Record<ReportPeriodMode, string> = {
  weekly: "/reports?period=weekly",
  monthly: "/reports?period=monthly",
  term: "/reports?period=term",
  yearly: "/reports?period=yearly",
};

export function WeeklyReportView({
  initialMode = "weekly",
  embedded = false,
  onModeChange,
}: {
  initialMode?: ReportPeriodMode;
  embedded?: boolean;
  onModeChange?: (mode: ReportPeriodMode) => void;
}) {
  const {
    company,
    outstandingTotal,
    productions = [],
    sales = [],
    payments = [],
    expenses = [],
    materialPurchases = [],
    labourPayments = [],
    pumicePurchases = [],
    taxSettlements = [],
    manualVatSales = [],
    vatPurchases = [],
    hcbTypes = [],
    machines = [],
    customers = [],
  } = useData();

  const {
    name: companyName,
    phone: companyPhone,
    address: companyAddress,
    tin: companyTin,
  } = getCompanyPrintDetails(company);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const { lang, t } = useLanguage();
  const navigate = useNavigate();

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

  const [periodMode, setPeriodMode] = useState<ReportPeriodMode>(initialMode);
  const [periodRange, setPeriodRange] = useState<ReportPeriodRange>(() =>
    getPeriodRangeForDate(initialMode)
  );
  const [periodDropdownKey, setPeriodDropdownKey] = useState<string>("");

  useEffect(() => {
    setPeriodMode(initialMode);
    setPeriodRange(getPeriodRangeForDate(initialMode));
    setPeriodDropdownKey("");
  }, [initialMode]);

  const currentPeriodDefault = useMemo(
    () => getPeriodRangeForDate(periodMode),
    [periodMode]
  );

  const availablePeriods = useMemo(
    () =>
      collectAvailablePeriods(periodMode, {
        productions,
        sales,
        expenses,
        materialPurchases,
        labourPayments,
        pumicePurchases,
        taxSettlements,
        manualVatSales,
        vatPurchases,
      }),
    [
      periodMode,
      productions,
      sales,
      expenses,
      materialPurchases,
      labourPayments,
      pumicePurchases,
      taxSettlements,
      manualVatSales,
      vatPurchases,
    ]
  );

  const report = useMemo(
    () =>
      computeWeeklyReport({
        weekStart: periodRange.start,
        weekEnd: periodRange.end,
        periodMode,
        productions,
        sales,
        payments,
        expenses,
        materialPurchases,
        labourPayments,
        pumicePurchases,
        taxSettlements,
        manualVatSales,
        vatPurchases,
        hcbTypes,
        machines,
      }),
    [
      periodRange.start,
      periodRange.end,
      periodMode,
      productions,
      sales,
      payments,
      expenses,
      materialPurchases,
      labourPayments,
      pumicePurchases,
      taxSettlements,
      manualVatSales,
      vatPurchases,
      hcbTypes,
      machines,
    ]
  );

  const previousPeriodRange = useMemo(
    () => shiftPeriodRange(periodMode, periodRange.start, -1),
    [periodMode, periodRange.start]
  );

  const previousReport = useMemo(
    () =>
      computeWeeklyReport({
        weekStart: previousPeriodRange.start,
        weekEnd: previousPeriodRange.end,
        periodMode,
        productions,
        sales,
        payments,
        expenses,
        materialPurchases,
        labourPayments,
        pumicePurchases,
        taxSettlements,
        manualVatSales,
        vatPurchases,
        hcbTypes,
        machines,
      }),
    [
      previousPeriodRange.start,
      previousPeriodRange.end,
      periodMode,
      productions,
      sales,
      payments,
      expenses,
      materialPurchases,
      labourPayments,
      pumicePurchases,
      taxSettlements,
      manualVatSales,
      vatPurchases,
      hcbTypes,
      machines,
    ]
  );

  const comparison = useMemo(
    () => computeWeekOverWeekComparison(report, previousReport, periodMode),
    [report, previousReport, periodMode]
  );

  const customerOutstandingList = useMemo(() => {
    const result: Array<{
      id: string;
      name: string;
      balance: number;
    }> = [];

    customers.forEach((cust) => {
      const custSales = sales.filter(
        (s) =>
          s.customer_id === cust.id ||
          (s.customer_name &&
            cust.name &&
            normalizeEntityKey(s.customer_name) === normalizeEntityKey(cust.name))
      );
      if (custSales.length === 0) return;

      let totalPurchases = 0;
      let totalPaid = 0;

      custSales.forEach((s) => {
        totalPurchases += Number(s.total_price) || 0;
        const salePayments = payments.filter((p) => p.sale_id === s.id);
        salePayments.forEach((p) => {
          totalPaid += Number(p.amount) || 0;
        });
      });

      const balance = Math.max(0, totalPurchases - totalPaid);
      if (balance > 1) {
        result.push({
          id: cust.id,
          name: cust.name,
          balance,
        });
      }
    });

    return result.sort((a, b) => b.balance - a.balance);
  }, [customers, sales, payments]);

  const vendorOutstandingList = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        balance: number;
      }
    >();

    materialPurchases.forEach((mp) => {
      const sup = mp.supplier_name?.trim() || "Unknown Supplier";
      const totalCost = Number(mp.total_price) || 0;
      const paid = Number(mp.paid_amount) || 0;
      const balance = Math.max(0, totalCost - paid);
      if (balance <= 0) return;

      const key = normalizeEntityKey(sup);
      let entry = map.get(key);
      if (!entry) {
        entry = { name: sup, balance: 0 };
        map.set(key, entry);
      }
      entry.balance += balance;
    });

    pumicePurchases.forEach((pp) => {
      const sup = pp.owner_name?.trim() || pp.supplier_driver_name?.trim() || "Pumice Vendor";
      const totalCost = Number(pp.total_price) || 0;
      const paid = Number(pp.paid_amount) || 0;
      const balance = Math.max(0, totalCost - paid);
      if (balance <= 0) return;

      const key = normalizeEntityKey(sup);
      let entry = map.get(key);
      if (!entry) {
        entry = { name: sup, balance: 0 };
        map.set(key, entry);
      }
      entry.balance += balance;
    });

    return Array.from(map.values()).sort((a, b) => b.balance - a.balance);
  }, [materialPurchases, pumicePurchases]);

  const totalSupplierPayablesAllTime = useMemo(
    () => vendorOutstandingList.reduce((sum, v) => sum + v.balance, 0),
    [vendorOutstandingList]
  );

  // Worker-by-worker / Operator-name breakdown for Labour Payments
  const labourByWorker = useMemo(() => {
    const map = new Map<string, { workerName: string; role: string; totalAmount: number; entries: number }>();
    report.labourPayments.records.forEach((rec) => {
      const name = (rec.worker_name || "").trim() || t("Unnamed Worker", "ስም ያልተገለጸ ሰራተኛ");
      const role = rec.labour_rate_type || t("Labour", "ጉልበት");
      const key = `${normalizeEntityKey(name)}::${normalizeEntityKey(role)}`;
      const cur = map.get(key) || { workerName: name, role, totalAmount: 0, entries: 0 };
      cur.totalAmount += Number(rec.total_amount) || 0;
      cur.entries += 1;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  }, [report.labourPayments.records, t]);

  const operatorNamesLabel = useMemo(() => {
    const names: string[] = [];
    machines.forEach((m) => {
      if (m.operator_name?.trim()) names.push(`${m.code}: ${m.operator_name.trim()}`);
      if (m.mixer_operator_name?.trim()) names.push(`${m.code} Mixer: ${m.mixer_operator_name.trim()}`);
    });
    return names.join(" · ");
  }, [machines]);

  const handleSelectMode = (nextMode: ReportPeriodMode) => {
    if (nextMode === periodMode) return;
    setPeriodMode(nextMode);
    setPeriodRange(getPeriodRangeForDate(nextMode));
    setPeriodDropdownKey("");
    if (onModeChange) {
      onModeChange(nextMode);
    } else {
      navigate(MODE_ROUTES[nextMode]);
    }
  };

  const handleShiftPeriod = (delta: -1 | 1) => {
    setPeriodRange((prev) => shiftPeriodRange(periodMode, prev.start, delta));
    setPeriodDropdownKey("");
  };

  const handleResetCurrentPeriod = () => {
    setPeriodRange(getPeriodRangeForDate(periodMode));
    setPeriodDropdownKey("");
  };

  const handleJumpDate = (pickedISO: string) => {
    if (!pickedISO) return;
    setPeriodRange(getPeriodRangeForDate(periodMode, pickedISO));
    setPeriodDropdownKey("");
  };

  const handleSelectPeriodDropdown = (startISO: string) => {
    setPeriodDropdownKey(startISO);
    if (!startISO) return;
    setPeriodRange(getPeriodRangeForDate(periodMode, startISO));
  };

  const { profitLoss, unitEconomics } = report;
  const isCurrentPeriod = periodRange.start === currentPeriodDefault.start;
  const blkUnit = t("blk", "ብሎክ");

  const periodLabels = useMemo(() => {
    if (periodMode === "monthly") {
      return {
        pageTitle: t("Monthly Report", "ወርሃዊ ሪፖርት"),
        printBtn: t("Print Monthly Report", "ወርሃዊ ሪፖርት አትም"),
        reportingHeading: t(
          "Reporting Month (Ethiopian Calendar)",
          "የሪፖርት ወር (በኢትዮጵያ ዘመን አቆጣጠር)"
        ),
        prevBtn: t("Prev Month", "ቀዳሚ ወር"),
        currentBtn: t("This Month", "የዚህ ወር"),
        nextBtn: t("Next Month", "ቀጣይ ወር"),
        selectLabel: t("Select Recorded Month", "የተመዘገበ ወር ይምረጡ"),
        selectPlaceholder: t(
          "Choose a month from recorded data...",
          "ከተመዘገቡት ወራት አንዱን ይምረጡ..."
        ),
        jumpLabel: t(
          "Or Pick Any Date (Snaps to Ethiopian Month)",
          "ወይም ማንኛውንም ቀን ይምረጡ (የኢትዮጵያን ወር ይመርጣል)"
        ),
        s1Title: t("1. Monthly Profit or Loss", "1. የወሩ ትርፍ ወይም ኪሳራ"),
        s1Desc: t(
          "Sales revenue compared against cement purchases, pumice purchases, labour payments, and expenses for the selected month.",
          "የተመረጠው ወር የሽያጭ ገቢ ከሲሚንቶ ግዢ፣ ፑምሚስ ግዢ፣ የጉልበት ክፍያ እና ሌሎች ወጪዎች ጋር ሲነጻጸር።"
        ),
        revLabel: t("Total Monthly Sales Revenue", "አጠቃላይ የወሩ የሽያጭ ገቢ"),
        costLabel: t("Total Monthly Costs", "አጠቃላይ የወሩ ወጪ"),
        netProfitLabel: t("Monthly Net Profit", "የወሩ ንጹህ ትርፍ"),
        netLossLabel: t("Monthly Net Loss", "የወሩ ንጹህ ኪሳራ"),
        activityCol: t("Monthly Activity", "ወርሃዊ እንቅስቃሴ"),
        tfootProfit: t("Net Monthly Profit", "የወሩ ንጹህ ትርፍ"),
        tfootLoss: t("Net Monthly Loss", "የወሩ ንጹህ ኪሳራ"),
        tfootDesc: t(
          "Revenue minus total monthly costs",
          "ጠቅላላ ገቢ ሲቀነስ ጠቅላላ ወርሃዊ ወጪ"
        ),
        s2Title: t(
          "2. Company Outstanding Balances & Cash/Transfer Received",
          "2. የድርጅቱ የቀሪ ሒሳብ እና በወሩ የተሰበሰበ ገቢ (በጥሬ ገንዘብ እና ባንክ)"
        ),
        s2DescPeriod: t("this month", "በዚህ ወር"),
        cashCard: t("Cash Received This Month", "በጥሬ ገንዘብ የተሰበሰበ (ወር)"),
        transferCard: t("Transfer Received This Month", "በባንክ ዝውውር የተሰበሰበ (ወር)"),
        totalCollectedCard: t("Total Collected This Month", "አጠቃላይ የተሰበሰበ ገቢ (ወር)"),
        s4Title: t("4. Month-over-Month Comparison", "4. ከቀዳሚው ወር ጋር ንጽጽር"),
        s4Desc: t(
          "Comparing this month against previous month",
          "ይህን ወር ከቀዳሚው ወር ጋር ማነጻጸር"
        ),
        priorBadge: t("Prior Month", "ቀዳሚ ወር"),
        noPriorMsg: t(
          "No records logged in previous month",
          "በቀዳሚው ወር ምንም መረጃ አልተመዘገበም"
        ),
        thisCol: t("This Month", "የዚህ ወር"),
        prevCol: t("Previous Month", "ቀዳሚ ወር"),
        prevShort: t("Prev Month", "ቀዳሚ ወር"),
        s5Desc: t(
          "Specific levers calculated from this month's production, breakage, material, and overhead figures to reduce cost per block.",
          "የአንድ ብሎክ ወጪን ለመቀነስ ከዚህ ወር ምርት፣ ስብራት፣ ጥሬ ዕቃ እና አጠቃላይ ወጪ የተሰሉ የማሻሻያ ዘዴዎች።"
        ),
        s5Empty: t(
          "Record production, material purchases, or expenses for this month to calculate cost-minimization targets.",
          "ወጪን የመቀነሻ ዕቅዶችን ለማስላት የዚህን ወር ምርት፣ የጥሬ ዕቃ ግዢ ወይም ወጪ ይመዝግቡ።"
        ),
        inThisPeriodPhrase: t("in this month", "በዚህ ወር"),
        thisPeriodPhrase: t("this month", "በዚህ ወር"),
        printModalTitle: t(
          "Printable Monthly Report (PDF)",
          "ለህትመት የተዘጋጀ ወርሃዊ ሪፖርት (PDF)"
        ),
        printReportUpper: t("MONTHLY FACTORY REPORT", "ወርሃዊ የፋብሪካ ሪፖርት"),
        periodWord: t("Month", "ወር"),
        summaryCopied: t(
          "Monthly report summary copied.",
          "የወሩ ሪፖርት ማጠቃለያ ተቀድቷል።"
        ),
        csvExported: t(
          "Monthly report exported to CSV.",
          "ወርሃዊ ሪፖርቱ ወደ CSV ተቀይሯል።"
        ),
        vsPrevShort: t("MoM vs", "ከቀዳሚው ወር ጋር"),
      };
    }
    if (periodMode === "term") {
      return {
        pageTitle: t("Term Report", "የተርም (4 ወር) ሪፖርት"),
        printBtn: t("Print Term Report", "የተርም ሪፖርት አትም"),
        reportingHeading: t(
          "Reporting Term (4 Ethiopian Months / Term)",
          "የሪፖርት ተርም (በዓመት 3 ተርሞች)"
        ),
        prevBtn: t("Prev Term", "ቀዳሚ ተርም"),
        currentBtn: t("This Term", "የዚህ ተርም"),
        nextBtn: t("Next Term", "ቀጣይ ተርም"),
        selectLabel: t("Select Recorded Term", "የተመዘገበ ተርም ይምረጡ"),
        selectPlaceholder: t(
          "Choose a term from recorded data...",
          "ከተመዘገቡት ተርሞች አንዱን ይምረጡ..."
        ),
        jumpLabel: t(
          "Or Pick Any Date (Snaps to 4-Month Term)",
          "ወይም ማንኛውንም ቀን ይምረጡ (የ4-ወር ተርም ይመርጣል)"
        ),
        s1Title: t("1. Term Profit or Loss", "1. የተርሙ ትርፍ ወይም ኪሳራ"),
        s1Desc: t(
          "Sales revenue compared against cement purchases, pumice purchases, labour payments, and expenses for the selected 4-month term.",
          "የተመረጠው ተርም የሽያጭ ገቢ ከሲሚንቶ ግዢ፣ ፑምሚስ ግዢ፣ የጉልበት ክፍያ እና ሌሎች ወጪዎች ጋር ሲነጻጸር።"
        ),
        revLabel: t("Total Term Sales Revenue", "አጠቃላይ የተርሙ የሽያጭ ገቢ"),
        costLabel: t("Total Term Costs", "አጠቃላይ የተርሙ ወጪ"),
        netProfitLabel: t("Term Net Profit", "የተርሙ ንጹህ ትርፍ"),
        netLossLabel: t("Term Net Loss", "የተርሙ ንጹህ ኪሳራ"),
        activityCol: t("Term Activity", "የተርም እንቅስቃሴ"),
        tfootProfit: t("Net Term Profit", "የተርሙ ንጹህ ትርፍ"),
        tfootLoss: t("Net Term Loss", "የተርሙ ንጹህ ኪሳራ"),
        tfootDesc: t(
          "Revenue minus total term costs",
          "ጠቅላላ ገቢ ሲቀነስ ጠቅላላ የተርም ወጪ"
        ),
        s2Title: t(
          "2. Company Outstanding Balances & Cash/Transfer Received",
          "2. የድርጅቱ የቀሪ ሒሳብ እና በተርሙ የተሰበሰበ ገቢ (በጥሬ ገንዘብ እና ባንክ)"
        ),
        s2DescPeriod: t("this term", "በዚህ ተርም"),
        cashCard: t("Cash Received This Term", "በጥሬ ገንዘብ የተሰበሰበ (ተርም)"),
        transferCard: t("Transfer Received This Term", "በባንክ ዝውውር የተሰበሰበ (ተርም)"),
        totalCollectedCard: t("Total Collected This Term", "አጠቃላይ የተሰበሰበ ገቢ (ተርም)"),
        s4Title: t("4. Term-over-Term Comparison", "4. ከቀዳሚው ተርም ጋር ንጽጽር"),
        s4Desc: t(
          "Comparing this term against previous term",
          "ይህን ተርም ከቀዳሚው ተርም ጋር ማነጻጸር"
        ),
        priorBadge: t("Prior Term", "ቀዳሚ ተርም"),
        noPriorMsg: t(
          "No records logged in previous term",
          "በቀዳሚው ተርም ምንም መረጃ አልተመዘገበም"
        ),
        thisCol: t("This Term", "የዚህ ተርም"),
        prevCol: t("Previous Term", "ቀዳሚ ተርም"),
        prevShort: t("Prev Term", "ቀዳሚ ተርም"),
        s5Desc: t(
          "Specific levers calculated from this term's production, breakage, material, and overhead figures to reduce cost per block.",
          "የአንድ ብሎክ ወጪን ለመቀነስ ከዚህ ተርም ምርት፣ ስብራት፣ ጥሬ ዕቃ እና አጠቃላይ ወጪ የተሰሉ የማሻሻያ ዘዴዎች።"
        ),
        s5Empty: t(
          "Record production, material purchases, or expenses for this term to calculate cost-minimization targets.",
          "ወጪን የመቀነሻ ዕቅዶችን ለማስላት የዚህን ተርም ምርት፣ የጥሬ ዕቃ ግዢ ወይም ወጪ ይመዝግቡ።"
        ),
        inThisPeriodPhrase: t("in this term", "በዚህ ተርም"),
        thisPeriodPhrase: t("this term", "በዚህ ተርም"),
        printModalTitle: t(
          "Printable Term Report (PDF)",
          "ለህትመት የተዘጋጀ የተርም ሪፖርት (PDF)"
        ),
        printReportUpper: t("TERM FACTORY REPORT", "የተርም (4 ወር) የፋብሪካ ሪፖርት"),
        periodWord: t("Term", "ተርም"),
        summaryCopied: t(
          "Term report summary copied.",
          "የተርሙ ሪፖርት ማጠቃለያ ተቀድቷል።"
        ),
        csvExported: t(
          "Term report exported to CSV.",
          "የተርሙ ሪፖርቱ ወደ CSV ተቀይሯል።"
        ),
        vsPrevShort: t("ToT vs", "ከቀዳሚው ተርም ጋር"),
      };
    }
    if (periodMode === "yearly") {
      return {
        pageTitle: t("Yearly Report", "ዓመታዊ ሪፖርት"),
        printBtn: t("Print Yearly Report", "ዓመታዊ ሪፖርት አትም"),
        reportingHeading: t(
          "Reporting Year (Ethiopian Calendar)",
          "የሪፖርት ዓመት (በኢትዮጵያ ዘመን አቆጣጠር)"
        ),
        prevBtn: t("Prev Year", "ቀዳሚ ዓመት"),
        currentBtn: t("This Year", "የዚህ ዓመት"),
        nextBtn: t("Next Year", "ቀጣይ ዓመት"),
        selectLabel: t("Select Recorded Year", "የተመዘገበ ዓመት ይምረጡ"),
        selectPlaceholder: t(
          "Choose a year from recorded data...",
          "ከተመዘገቡት ዓመታት አንዱን ይምረጡ..."
        ),
        jumpLabel: t(
          "Or Pick Any Date (Snaps to Ethiopian Year)",
          "ወይም ማንኛውንም ቀን ይምረጡ (የኢትዮጵያን ዓመት ይመርጣል)"
        ),
        s1Title: t("1. Yearly Profit or Loss", "1. የዓመቱ ትርፍ ወይም ኪሳራ"),
        s1Desc: t(
          "Sales revenue compared against cement purchases, pumice purchases, labour payments, and expenses for the selected year.",
          "የተመረጠው ዓመት የሽያጭ ገቢ ከሲሚንቶ ግዢ፣ ፑምሚስ ግዢ፣ የጉልበት ክፍያ እና ሌሎች ወጪዎች ጋር ሲነጻጸር።"
        ),
        revLabel: t("Total Yearly Sales Revenue", "አጠቃላይ የዓመቱ የሽያጭ ገቢ"),
        costLabel: t("Total Yearly Costs", "አጠቃላይ የዓመቱ ወጪ"),
        netProfitLabel: t("Yearly Net Profit", "የዓመቱ ንጹህ ትርፍ"),
        netLossLabel: t("Yearly Net Loss", "የዓመቱ ንጹህ ኪሳራ"),
        activityCol: t("Yearly Activity", "ዓመታዊ እንቅስቃሴ"),
        tfootProfit: t("Net Yearly Profit", "የዓመቱ ንጹህ ትርፍ"),
        tfootLoss: t("Net Yearly Loss", "የዓመቱ ንጹህ ኪሳራ"),
        tfootDesc: t(
          "Revenue minus total yearly costs",
          "ጠቅላላ ገቢ ሲቀነስ ጠቅላላ ዓመታዊ ወጪ"
        ),
        s2Title: t(
          "2. Company Outstanding Balances & Cash/Transfer Received",
          "2. የድርጅቱ የቀሪ ሒሳብ እና በዓመቱ የተሰበሰበ ገቢ (በጥሬ ገንዘብ እና ባንክ)"
        ),
        s2DescPeriod: t("this year", "በዚህ ዓመት"),
        cashCard: t("Cash Received This Year", "በጥሬ ገንዘብ የተሰበሰበ (ዓመት)"),
        transferCard: t("Transfer Received This Year", "በባንክ ዝውውር የተሰበሰበ (ዓመት)"),
        totalCollectedCard: t("Total Collected This Year", "አጠቃላይ የተሰበሰበ ገቢ (ዓመት)"),
        s4Title: t("4. Year-over-Year Comparison", "4. ከቀዳሚው ዓመት ጋር ንጽጽር"),
        s4Desc: t(
          "Comparing this year against previous year",
          "ይህን ዓመት ከቀዳሚው ዓመት ጋር ማነጻጸር"
        ),
        priorBadge: t("Prior Year", "ቀዳሚ ዓመት"),
        noPriorMsg: t(
          "No records logged in previous year",
          "በቀዳሚው ዓመት ምንም መረጃ አልተመዘገበም"
        ),
        thisCol: t("This Year", "የዚህ ዓመት"),
        prevCol: t("Previous Year", "ቀዳሚ ዓመት"),
        prevShort: t("Prev Year", "ቀዳሚ ዓመት"),
        s5Desc: t(
          "Specific levers calculated from this year's production, breakage, material, and overhead figures to reduce cost per block.",
          "የአንድ ብሎክ ወጪን ለመቀነስ ከዚህ ዓመት ምርት፣ ስብራት፣ ጥሬ ዕቃ እና አጠቃላይ ወጪ የተሰሉ የማሻሻያ ዘዴዎች።"
        ),
        s5Empty: t(
          "Record production, material purchases, or expenses for this year to calculate cost-minimization targets.",
          "ወጪን የመቀነሻ ዕቅዶችን ለማስላት የዚህን ዓመት ምርት፣ የጥሬ ዕቃ ግዢ ወይም ወጪ ይመዝግቡ።"
        ),
        inThisPeriodPhrase: t("in this year", "በዚህ ዓመት"),
        thisPeriodPhrase: t("this year", "በዚህ ዓመት"),
        printModalTitle: t(
          "Printable Yearly Report (PDF)",
          "ለህትመት የተዘጋጀ ዓመታዊ ሪፖርት (PDF)"
        ),
        printReportUpper: t("YEARLY FACTORY REPORT", "ዓመታዊ የፋብሪካ ሪፖርት"),
        periodWord: t("Year", "ዓመት"),
        summaryCopied: t(
          "Yearly report summary copied.",
          "የዓመቱ ሪፖርት ማጠቃለያ ተቀድቷል።"
        ),
        csvExported: t(
          "Yearly report exported to CSV.",
          "ዓመታዊ ሪፖርቱ ወደ CSV ተቀይሯል።"
        ),
        vsPrevShort: t("YoY vs", "ከቀዳሚው ዓመት ጋር"),
      };
    }
    return {
      pageTitle: t("Weekly Report", "ሳምንታዊ ሪፖርት"),
      printBtn: t("Print Weekly Report", "ሳምንታዊ ሪፖርት አትም"),
      reportingHeading: t(
        "Reporting Week (Sunday to Saturday)",
        "የሪፖርት ሳምንት (ከእሁድ እስከ ቅዳሜ)"
      ),
      prevBtn: t("Prev Week", "ቀዳሚ ሳምንት"),
      currentBtn: t("This Week", "የዚህ ሳምንት"),
      nextBtn: t("Next Week", "ቀጣይ ሳምንት"),
      selectLabel: t("Select Recorded Week", "የተመዘገበ ሳምንት ይምረጡ"),
      selectPlaceholder: t(
        "Choose a week from recorded data...",
        "ከተመዘገቡት ሳምንታት አንዱን ይምረጡ..."
      ),
      jumpLabel: t(
        "Or Pick Any Date (Snaps to Sun–Sat Week)",
        "ወይም ማንኛውንም ቀን ይምረጡ (ከእሁድ–ቅዳሜ ሳምንት ይመርጣል)"
      ),
      s1Title: t("1. Weekly Profit or Loss", "1. የሳምንቱ ትርፍ ወይም ኪሳራ"),
      s1Desc: t(
        "Sales revenue compared against cement purchases, pumice purchases, labour payments, and expenses for the selected week.",
        "የተመረጠው ሳምንት የሽያጭ ገቢ ከሲሚንቶ ግዢ፣ ፑምሚስ ግዢ፣ የጉልበት ክፍያ እና ሌሎች ወጪዎች ጋር ሲነጻጸር።"
      ),
      revLabel: t("Total Weekly Sales Revenue", "አጠቃላይ የሳምንቱ የሽያጭ ገቢ"),
      costLabel: t("Total Weekly Costs", "አጠቃላይ የሳምንቱ ወጪ"),
      netProfitLabel: t("Weekly Net Profit", "የሳምንቱ ንጹህ ትርፍ"),
      netLossLabel: t("Weekly Net Loss", "የሳምንቱ ንጹህ ኪሳራ"),
      activityCol: t("Weekly Activity", "ሳምንታዊ እንቅስቃሴ"),
      tfootProfit: t("Net Weekly Profit", "የሳምንቱ ንጹህ ትርፍ"),
      tfootLoss: t("Net Weekly Loss", "የሳምንቱ ንጹህ ኪሳራ"),
      tfootDesc: t(
        "Revenue minus total weekly costs",
        "ጠቅላላ ገቢ ሲቀነስ ጠቅላላ ሳምንታዊ ወጪ"
      ),
      s2Title: t(
        "2. Company Outstanding Balances & Cash/Transfer Received",
        "2. የድርጅቱ የቀሪ ሒሳብ እና በሳምንቱ የተሰበሰበ ገቢ (በጥሬ ገንዘብ እና ባንክ)"
      ),
      s2DescPeriod: t("this week", "በዚህ ሳምንት"),
      cashCard: t("Cash Received This Week", "በጥሬ ገንዘብ የተሰበሰበ"),
      transferCard: t("Transfer Received This Week", "በባንክ ዝውውር የተሰበሰበ"),
      totalCollectedCard: t("Total Collected This Week", "አጠቃላይ የተሰበሰበ ገቢ"),
      s4Title: t("4. Week-over-Week Comparison", "4. ከቀዳሚው ሳምንት ጋር ንጽጽር"),
      s4Desc: t(
        "Comparing this week against previous week",
        "ይህን ሳምንት ከቀዳሚው ሳምንት ጋር ማነጻጸር"
      ),
      priorBadge: t("Prior Week", "ቀዳሚ ሳምንት"),
      noPriorMsg: t(
        "No records logged in previous week",
        "በቀዳሚው ሳምንት ምንም መረጃ አልተመዘገበም"
      ),
      thisCol: t("This Week", "የዚህ ሳምንት"),
      prevCol: t("Previous Week", "ቀዳሚ ሳምንት"),
      prevShort: t("Prev Week", "ቀዳሚ ሳምንት"),
      s5Desc: t(
        "Specific levers calculated from this week's production, breakage, material, and overhead figures to reduce cost per block.",
        "የአንድ ብሎክ ወጪን ለመቀነስ ከዚህ ሳምንት ምርት፣ ስብራት፣ ጥሬ ዕቃ እና አጠቃላይ ወጪ የተሰሉ የማሻሻያ ዘዴዎች።"
      ),
      s5Empty: t(
        "Record production, material purchases, or expenses for this week to calculate cost-minimization targets.",
        "ወጪን የመቀነሻ ዕቅዶችን ለማስላት የዚህን ሳምንት ምርት፣ የጥሬ ዕቃ ግዢ ወይም ወጪ ይመዝግቡ።"
      ),
      inThisPeriodPhrase: t("in this week", "በዚህ ሳምንት"),
      thisPeriodPhrase: t("this week", "በዚህ ሳምንት"),
      printModalTitle: t(
        "Printable Weekly Report (PDF)",
        "ለህትመት የተዘጋጀ ሳምንታዊ ሪፖርት (PDF)"
      ),
      printReportUpper: t("WEEKLY FACTORY REPORT", "ሳምንታዊ የፋብሪካ ሪፖርት"),
      periodWord: t("Week", "ሳምንት"),
      summaryCopied: t(
        "Weekly report summary copied.",
        "የሳምንቱ ሪፖርት ማጠቃለያ ተቀድቷል።"
      ),
      csvExported: t(
        "Weekly report exported to CSV.",
        "ሳምንታዊ ሪፖርቱ ወደ CSV ተቀይሯል።"
      ),
      vsPrevShort: t("WoW vs", "ከቀዳሚው ሳምንት ጋር"),
    };
  }, [periodMode, t]);

  const activePeriodHeadline =
    periodMode === "weekly"
      ? `${formatDateWithDay(periodRange.start)} — ${formatDateWithDay(periodRange.end)}`
      : `${lang === "am" ? periodRange.labelAm : periodRange.labelEn} (${formatDate(periodRange.start)} — ${formatDate(periodRange.end)})`;

  const formatMetricValue = (
    val: number | null,
    unitKind: WeeklyComparisonMetric["unitKind"]
  ): string => {
    if (val === null) return "—";
    if (unitKind === "blocks") return `${formatNumber(Math.round(val))} ${blkUnit}`;
    if (unitKind === "percent") return `${val.toFixed(1)}%`;
    return formatCurrency(val);
  };

  const formatMetricDelta = (m: WeeklyComparisonMetric): string => {
    if (m.delta === null) return t("No prior data", "ቀዳሚ መረጃ የለም");
    const sign = m.delta > 0 ? "+" : m.delta < 0 ? "-" : "";
    const abs = Math.abs(m.delta);
    let formattedAbs = "";
    if (m.unitKind === "blocks") formattedAbs = `${formatNumber(Math.round(abs))} ${blkUnit}`;
    else if (m.unitKind === "percent") formattedAbs = `${abs.toFixed(1)} ${t("pts", "ነጥብ")}`;
    else formattedAbs = formatCurrency(abs);
    const pctText =
      m.pctChange !== null
        ? ` (${m.pctChange > 0 ? "+" : ""}${m.pctChange.toFixed(1)}%)`
        : "";
    return `${sign}${formattedAbs}${pctText}`;
  };

  const statusBadgeLabel = (status: ComparisonDirection): string => {
    if (status === "improved") return t("IMPROVED", "ተሻሽሏል");
    if (status === "worsened") return t("WORSENED", "ቀንሷል / ተባብሷል");
    if (status === "unchanged") return t("UNCHANGED", "ተመሳሳይ");
    return t("NO PRIOR DATA", "ቀዳሚ መረጃ የለም");
  };

  const statusBadgeClass = (status: ComparisonDirection): string => {
    if (status === "improved") return "bg-emerald-50 text-emerald-800 border-emerald-300";
    if (status === "worsened") return "bg-rose-50 text-rose-800 border-rose-300";
    return "bg-slate-100 text-slate-700 border-slate-300";
  };

  const handleExportCsv = () => {
    const csv = buildWeeklyReportCsv(
      report,
      comparison,
      companyName,
      periodMode,
      lang === "am" ? periodRange.labelAm : periodRange.labelEn
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `app_${periodMode}_report_${periodRange.start}_to_${periodRange.end}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notifySuccess(periodLabels.csvExported);
  };

  const handleOpenAndPrint = () => {
    flushSync(() => {
      setPrintModalOpen(true);
    });
    document.body.classList.add("modal-print-active");
    window.focus();
    window.print();
  };

  const buildWeeklyReportText = () => {
    const wowTrip = comparison.byKey.blocksPerPumiceTrip;
    const wowCost = comparison.byKey.totalCostPerBlock;
    const wowProfit = comparison.byKey.netProfitLoss;
    const lines = [
      `${companyName.toUpperCase()} — ${periodLabels.printReportUpper}`,
      `${periodLabels.periodWord}: ${activePeriodHeadline}`,
      `${t("Status", "ሁኔታ")}: ${profitLoss.isProfit ? t("NET PROFIT", "ንጹህ ትርፍ") : t("NET LOSS", "ንጹህ ኪሳራ")} (${profitLoss.netProfitLoss >= 0 ? "+" : "-"}${formatExactCurrency(Math.abs(profitLoss.netProfitLoss))})`,
      `${t("Revenue", "ገቢ")}: ${formatExactCurrency(profitLoss.revenue)} | ${t("Total Costs", "ጠቅላላ ወጪ")}: ${formatExactCurrency(profitLoss.totalCosts)}`,
      `${t("Customer Receivables", "የደንበኞች ቀሪ")}: ${formatExactCurrency(outstandingTotal)} | ${t("Supplier Payables", "የአቅራቢዎች ዕዳ")}: ${formatExactCurrency(totalSupplierPayablesAllTime)}`,
      `${t("Cash + Transfer Collected", "በጥሬ ገንዘብ እና ባንክ የተሰበሰበ")}: ${formatExactCurrency(report.sales.totalCollected)} (${t("Cash", "ጥሬ ገንዘብ")}: ${formatExactCurrency(report.sales.cashCollected)} | ${t("Transfer", "ባንክ")}: ${formatExactCurrency(report.sales.transferCollected)})`,
      `${t("Total Cost/Block", "ጠቅላላ ወጪ/ብሎክ")}: ${unitEconomics.totalCostPerBlock !== null ? formatExactCurrency(unitEconomics.totalCostPerBlock) : "—"} | ${t("Cement Cost/Block", "የሲሚንቶ ወጪ/ብሎክ")}: ${unitEconomics.cementCostPerBlock !== null ? formatExactCurrency(unitEconomics.cementCostPerBlock) : "—"} | ${t("Pumice Cost/Block", "የፑምሚስ ወጪ/ብሎክ")}: ${unitEconomics.pumiceCostPerBlock !== null ? formatExactCurrency(unitEconomics.pumiceCostPerBlock) : "—"} | ${t("Avg Selling Price", "አማካይ የሽያጭ ዋጋ")}: ${unitEconomics.avgSellingPrice !== null ? formatExactCurrency(unitEconomics.avgSellingPrice) : "—"}`,
      `${t("Selling Price Check", "የሽያጭ ዋጋ ትርፋማነት")}: ${
        unitEconomics.isSellingPriceProfitable === true
          ? t("PROFITABLE", "አትራፊ ነው")
          : unitEconomics.isSellingPriceProfitable === false
          ? t("NOT PROFITABLE", "አትራፊ አይደለም")
          : t("PENDING DATA", "መረጃ በመጠበቅ ላይ")
      }`,
      `${t("1 Trip Pumice Produces", "1 መኪና ፑምሚስ የሚያመርተው")}: ${unitEconomics.blocksPerPumiceTrip !== null ? `${formatNumber(Math.round(unitEconomics.blocksPerPumiceTrip))} ${blkUnit}` : "—"}`,
      `${t("Cement/Block", "ሲሚንቶ/ብሎክ")}: ${unitEconomics.cementBagsPerBlock !== null ? `${unitEconomics.cementBagsPerBlock.toFixed(3)} ${t("bags", "ከረጢት")}` : "—"}`,
      `${t("Labour/Block", "ጉልበት/ብሎክ")}: ${unitEconomics.labourPerBlock !== null ? formatExactCurrency(unitEconomics.labourPerBlock) : "—"}`,
      `${t("Salary/Block", "ደመወዝ/ብሎክ")}: ${unitEconomics.officeAdminSalaryPerBlock !== null ? formatExactCurrency(unitEconomics.officeAdminSalaryPerBlock) : "—"}`,
      `${t("Electricity/Block", "ኤሌክትሪክ/ብሎክ")}: ${unitEconomics.electricityPerBlock !== null ? formatExactCurrency(unitEconomics.electricityPerBlock) : "—"}`,
      `${t("Land Rent/Block", "የመሬት ኪራይ/ብሎክ")}: ${unitEconomics.landRentPerBlock !== null ? formatExactCurrency(unitEconomics.landRentPerBlock) : "—"}`,
      `${t("Expense/Block", "ወጪ/ብሎክ")}: ${unitEconomics.expensePerBlock !== null ? formatExactCurrency(unitEconomics.expensePerBlock) : "—"}`,
      `${t("Tax/Block", "ታክስ/ብሎክ")}: ${unitEconomics.taxPerBlock !== null ? formatExactCurrency(unitEconomics.taxPerBlock) : "—"}`,
      `${periodLabels.vsPrevShort} ${formatDate(comparison.previousWeekStart)}–${formatDate(comparison.previousWeekEnd)}:`,
      `  • ${t("Blocks/Trip", "ብሎክ/መኪና")}: ${statusBadgeLabel(wowTrip.status)} (${formatMetricDelta(wowTrip)})`,
      `  • ${t("Cost/Block", "ወጪ/ብሎክ")}: ${statusBadgeLabel(wowCost.status)} (${formatMetricDelta(wowCost)})`,
      `  • ${t("Net Profit", "ንጹህ ትርፍ")}: ${statusBadgeLabel(wowProfit.status)} (${formatMetricDelta(wowProfit)})`,
    ];
    return lines.join("\n");
  };

  return (
    <div className="space-y-4 print:space-y-2.5 printable-document printable-flow">
      {!embedded && (
        <div className="print:hidden">
          <PageHeader
            title={periodLabels.pageTitle}
            actions={
              <>
                <Link
                  to="/reports"
                  className="inline-flex items-center justify-center rounded border border-slate-300 bg-white hover:bg-slate-100 px-3 h-8 text-xs font-semibold text-slate-900 whitespace-nowrap shrink-0"
                >
                  {t("Financial Reports", "የፋይናንስ ሪፖርቶች")}
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                  onClick={handleExportCsv}
                >
                  {t("Export CSV", "CSV አውርድ")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                  onClick={() => setPrintModalOpen(true)}
                >
                  {t("Preview PDF", "PDF ቅድመ-ዕይታ")}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                  onClick={handleOpenAndPrint}
                >
                  {periodLabels.printBtn}
                </Button>
                <LanguageSwitcher />
              </>
            }
          />
        </div>
      )}

      {/* Period Mode Switcher & Selector Banner */}
      <div className="app-card p-4 space-y-3 print:break-inside-avoid print:break-after-auto print:p-2.5">
        {embedded ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 print:hidden">
            <span className="text-xs font-black uppercase tracking-wide text-slate-900">
              {periodLabels.pageTitle}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="whitespace-nowrap shrink-0"
                onClick={handleExportCsv}
              >
                {t("Export CSV", "CSV አውርድ")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="whitespace-nowrap shrink-0"
                onClick={() => setPrintModalOpen(true)}
              >
                {t("Preview PDF", "PDF ቅድመ-ዕይታ")}
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                className="whitespace-nowrap shrink-0"
                onClick={handleOpenAndPrint}
              >
                {periodLabels.printBtn}
              </Button>
            </div>
          </div>
        ) : (
          /* 4-Tab Report Period Selector (standalone view fallback) */
          <div className="flex flex-wrap items-center gap-1.5 pb-2.5 border-b border-slate-200 print:hidden">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
              {t("Report Period:", "የሪፖርት ጊዜ:")}
            </span>
            {(
              [
                { id: "weekly", en: "Weekly", am: "ሳምንታዊ" },
                { id: "monthly", en: "Monthly", am: "ወርሃዊ" },
                { id: "term", en: "Term (4 Months)", am: "ተርም (4 ወር)" },
                { id: "yearly", en: "Yearly", am: "ዓመታዊ" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectMode(tab.id)}
                className={`px-3 py-1.5 rounded text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                  periodMode === tab.id
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                }`}
              >
                {t(tab.en, tab.am)}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {periodLabels.reportingHeading}
            </p>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mt-0.5">
              <h2 className="text-base sm:text-lg font-black text-slate-900 font-mono tabular-nums">
                {activePeriodHeadline}
              </h2>
              <span className="text-xs font-medium text-slate-500 font-mono">
                ({formatGregorianDate(periodRange.start)} – {formatGregorianDate(periodRange.end)})
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 print:hidden">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => handleShiftPeriod(-1)}
            >
              &lt; {periodLabels.prevBtn}
            </Button>
            <Button
              type="button"
              variant={isCurrentPeriod ? "default" : "outline"}
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={handleResetCurrentPeriod}
            >
              {periodLabels.currentBtn}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => handleShiftPeriod(1)}
            >
              {periodLabels.nextBtn} &gt;
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 print:hidden">
          <div>
            <label className="app-label" htmlFor="weekly-report-week-select">
              {periodLabels.selectLabel}
            </label>
            <select
              id="weekly-report-week-select"
              value={periodDropdownKey}
              onChange={(e) => handleSelectPeriodDropdown(e.target.value)}
              className="app-input"
            >
              <option value="">{periodLabels.selectPlaceholder}</option>
              {availablePeriods.map((pr) => (
                <option key={pr.start} value={pr.start}>
                  {periodMode === "weekly"
                    ? `${formatDateWithDay(pr.start)} ${t("to", "እስከ")} ${formatDateWithDay(pr.end)} (${formatGregorianDate(pr.start)})`
                    : `${lang === "am" ? pr.labelAm : pr.labelEn} — ${formatDate(pr.start)} ${t("to", "እስከ")} ${formatDate(pr.end)}`}
                </option>
              ))}
            </select>
          </div>
          <div>
            <EthiopianDateInput
              label={periodLabels.jumpLabel}
              compact
              value={periodRange.start}
              onChange={handleJumpDate}
            />
          </div>
        </div>
      </div>

      {/* 1. PERIOD PROFIT OR LOSS */}
      <section className="app-card p-4 sm:p-5 space-y-4 print:break-inside-avoid print:break-after-auto print:p-3 print:space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <h2 className="text-sm sm:text-base font-black uppercase tracking-wide text-slate-900">
              {periodLabels.s1Title}
            </h2>
            <p className="text-xs text-slate-600">{periodLabels.s1Desc}</p>
          </div>
          <div className="text-xs font-mono font-bold text-slate-900">
            {t("Status", "ሁኔታ")}:{" "}
            {profitLoss.isProfit ? t("NET PROFIT", "ንጹህ ትርፍ") : t("NET LOSS", "ንጹህ ኪሳራ")}
            {profitLoss.marginPct !== null &&
              ` (${profitLoss.marginPct.toFixed(1)}% ${t("margin", "የትርፍ መጠን")})`}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-3">
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              {periodLabels.revLabel}
            </span>
            <p className="text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
              {formatCurrency(profitLoss.revenue)}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
              {formatNumber(report.sales.blocksSold)} {t("blocks across", "ብሎኬቶች በ")}{" "}
              {report.sales.invoicesCount} {t("sales", "ሽያጮች")}
              {report.manualVatSales.count > 0
                ? ` + ${report.manualVatSales.count} ${t("manual VAT", "ማኑዋል ቫት")}`
                : ""}
            </p>
          </div>

          <div className="p-3.5 rounded border border-slate-300 bg-slate-50">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              {periodLabels.costLabel}
            </span>
            <p className="text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
              {formatCurrency(profitLoss.totalCosts)}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {t("Materials, pumice, labour, expenses & tax", "ጥሬ ዕቃ፣ ፑምሚስ፣ ጉልበት፣ ወጪዎች እና ታክስ")}
            </p>
          </div>

          <div
            className={`p-3.5 rounded border ${
              profitLoss.isProfit
                ? "border-emerald-300 bg-emerald-50"
                : "border-rose-300 bg-rose-50"
            }`}
          >
            <span
              className={`text-[10px] font-bold uppercase tracking-wider ${
                profitLoss.isProfit ? "text-emerald-800" : "text-rose-800"
              }`}
            >
              {profitLoss.isProfit ? periodLabels.netProfitLabel : periodLabels.netLossLabel}
            </span>
            <p
              className={`text-xl font-mono font-black tabular-nums mt-1 ${
                profitLoss.isProfit ? "text-emerald-800" : "text-rose-800"
              }`}
            >
              {profitLoss.netProfitLoss >= 0 ? "+" : "-"}
              {formatCurrency(Math.abs(profitLoss.netProfitLoss))}
            </p>
            <p
              className={`text-[11px] font-semibold mt-0.5 tabular-nums ${
                profitLoss.isProfit ? "text-emerald-800" : "text-rose-800"
              }`}
            >
              {profitLoss.marginPct !== null
                ? `${profitLoss.marginPct.toFixed(1)}% ${t("of sales revenue", "ከጠቅላላ የሽያጭ ገቢ")}`
                : t("No sales revenue recorded", "ምንም የሽያጭ ገቢ አልተመዘገበም")}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-300 rounded">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
              <tr>
                <th className="p-2.5">{t("Income / Cost Component", "የገቢ / የወጪ ዝርዝር")}</th>
                <th className="p-2.5">{periodLabels.activityCol}</th>
                <th className="p-2.5 text-right">{t("Amount (ETB)", "መጠን (ብር)")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              <tr className="hover:bg-slate-50">
                <td className="p-2.5 font-bold text-slate-900">
                  {t("Sales Revenue (+)", "የሽያጭ ገቢ (+)")}
                </td>
                <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                  {formatNumber(report.sales.blocksSold)} {t("blocks sold", "ብሎኬቶች ተሽጠዋል")} (
                  {report.sales.invoicesCount} {t("invoices", "ደረሰኞች")})
                </td>
                <td className="p-2.5 text-right font-mono font-black tabular-nums text-emerald-700">
                  +{formatCurrency(profitLoss.blockSalesRevenue)}
                </td>
              </tr>
              {profitLoss.manualVatRevenue > 0 && (
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-bold text-slate-900">
                    {t("Manual VAT Sales (+)", "ማኑዋል የቫት ሽያጭ (+)")}
                  </td>
                  <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                    {report.manualVatSales.count} {t("VAT entries", "የቫት መዝገቦች")}
                  </td>
                  <td className="p-2.5 text-right font-mono font-black tabular-nums text-emerald-700">
                    +{formatCurrency(profitLoss.manualVatRevenue)}
                  </td>
                </tr>
              )}
              <tr className="hover:bg-slate-50">
                <td className="p-2.5 font-semibold text-slate-900">
                  {t("Cement Purchases (-)", "የሲሚንቶ ግዢ (-)")}
                </td>
                <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                  {formatNumber(report.cementPurchases.totalBags)} {t("bags", "ከረጢት")} (
                  {report.cementPurchases.totalQuintals.toFixed(1)} {t("Qtl", "ኩንታል")})
                </td>
                <td className="p-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                  -{formatCurrency(profitLoss.cementPurchaseCost)}
                </td>
              </tr>
              <tr className="hover:bg-slate-50">
                <td className="p-2.5 font-semibold text-slate-900">
                  {t("Pumice Purchases (-)", "የፑምሚስ ግዢ (-)")}
                </td>
                <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                  {formatNumber(report.pumicePurchases.totalTrips)}{" "}
                  {report.pumicePurchases.totalTrips === 1
                    ? t("trip", "መኪና")
                    : t("trips", "መኪናዎች")}
                </td>
                <td className="p-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                  -{formatCurrency(profitLoss.pumicePurchaseCost)}
                </td>
              </tr>
              {profitLoss.otherMaterialPurchaseCost > 0 && (
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-semibold text-slate-900">
                    {t("Other Material Purchases (-)", "የሌሎች ጥሬ ዕቃዎች ግዢ (-)")}
                  </td>
                  <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                    {report.otherMaterialPurchases.deliveriesCount}{" "}
                    {t("deliveries", "ማድረሻዎች")}
                  </td>
                  <td className="p-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                    -{formatCurrency(profitLoss.otherMaterialPurchaseCost)}
                  </td>
                </tr>
              )}
              <tr className="hover:bg-slate-50">
                <td className="p-2.5 font-semibold text-slate-900">
                  {t("Labour Payments (-)", "የጉልበት ክፍያ (-)")}
                </td>
                <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                  {report.labourPayments.paymentsCount} {t("payroll entries", "የክፍያ መዝገቦች")}
                </td>
                <td className="p-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                  -{formatCurrency(profitLoss.labourCost)}
                </td>
              </tr>
              <tr className="hover:bg-slate-50">
                <td className="p-2.5 font-semibold text-slate-900">
                  {t("Factory Expenses (-)", "የፋብሪካ ወጪዎች (-)")}
                </td>
                <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                  {report.expenses.count} {t("expense entries", "የወጪ መዝገቦች")}
                </td>
                <td className="p-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                  -{formatCurrency(profitLoss.expenseCost)}
                </td>
              </tr>
              {profitLoss.vatPurchaseCost > 0 && (
                <tr className="hover:bg-slate-50">
                  <td className="p-2.5 font-semibold text-slate-900">
                    {t("VAT Purchases (-)", "የቫት ግዢዎች (-)")}
                  </td>
                  <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                    {report.vatPurchases.paidCount} {t("paid VAT purchases", "የተከፈሉ የቫት ግዢዎች")}
                  </td>
                  <td className="p-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                    -{formatCurrency(profitLoss.vatPurchaseCost)}
                  </td>
                </tr>
              )}
              <tr className="hover:bg-slate-50">
                <td className="p-2.5 font-semibold text-slate-900">
                  {t("Government Tax (-)", "የመንግስት ታክስ (-)")}
                </td>
                <td className="p-2.5 text-slate-600 font-mono tabular-nums">
                  {report.taxSettlements.count} {t("tax payments", "የታክስ ክፍያዎች")}
                </td>
                <td className="p-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                  -{formatCurrency(profitLoss.taxCost)}
                </td>
              </tr>
            </tbody>
            <tfoot className="bg-slate-100 border-t border-slate-300 font-black">
              <tr>
                <td className="p-2.5 text-slate-900 uppercase">
                  {profitLoss.isProfit ? periodLabels.tfootProfit : periodLabels.tfootLoss}
                </td>
                <td className="p-2.5 text-slate-600 font-mono text-[11px]">
                  {periodLabels.tfootDesc}
                </td>
                <td
                  className={`p-2.5 text-right font-mono tabular-nums ${
                    profitLoss.isProfit ? "text-emerald-800" : "text-rose-800"
                  }`}
                >
                  {profitLoss.netProfitLoss >= 0 ? "+" : "-"}
                  {formatCurrency(Math.abs(profitLoss.netProfitLoss))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* 2. OUTSTANDING BALANCES & PERIOD CASH/TRANSFER RECEIVED */}
      <section className="app-card p-4 sm:p-5 space-y-4 print:break-inside-avoid print:break-after-auto print:p-3 print:space-y-2.5">
        <div className="border-b border-slate-200 pb-2.5">
          <h2 className="text-sm sm:text-base font-black text-slate-900 uppercase tracking-wide">
            {periodLabels.s2Title}
          </h2>
          <p className="text-xs text-slate-600">
            {t(
              `Summary of total customer credit receivables by HCB type, supplier credit payables by vendor, and cash/transfer collections for ${periodLabels.s2DescPeriod}.`,
              `የደንበኞች ያልተከፈለ ቀሪ በብሎክ ዓይነት፣ የአቅራቢዎች ዕዳ በአቅራቢ፣ እና ${periodLabels.s2DescPeriod} በጥሬ ገንዘብና በባንክ ዝውውር የተሰበሰበ ገቢ ማጠቃለያ።`
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 print:grid-cols-5 gap-3 print:gap-2">
          <div className="p-3 rounded border border-rose-300 bg-rose-50/40">
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-800 block">
              {t("Customer Receivables", "የደንበኞች ቀሪ")}
            </span>
            <p className="text-base font-mono font-black tabular-nums text-rose-900 mt-0.5">
              {formatCurrency(outstandingTotal)}
            </p>
            <p className="text-[10px] text-rose-700 mt-0.5">
              {t("Total unpaid customer balance", "አጠቃላይ ያልተከፈለ የደንበኞች ሒሳብ")}
            </p>
          </div>

          <div className="p-3 rounded border border-amber-300 bg-amber-50/40">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 block">
              {t("Supplier Payables", "የአቅራቢዎች ዕዳ")}
            </span>
            <p className="text-base font-mono font-black tabular-nums text-amber-950 mt-0.5">
              {formatCurrency(totalSupplierPayablesAllTime)}
            </p>
            <p className="text-[10px] text-amber-800 mt-0.5">
              {t("Unpaid cement, pumice & material credit", "ያልተከፈለ የሲሚንቶ፣ ፑምሚስ እና ጥሬ ዕቃ ዕዳ")}
            </p>
          </div>

          <div className="p-3 rounded border border-slate-300 bg-slate-50">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 block">
              {periodLabels.cashCard}
            </span>
            <p className="text-base font-mono font-black tabular-nums text-slate-900 mt-0.5">
              {formatCurrency(report.sales.cashCollected)}
            </p>
            <p className="text-[10px] text-slate-600 mt-0.5">
              {t("Cash collections logged", "በጥሬ ገንዘብ የተሰበሰበ ገቢ")}
            </p>
          </div>

          <div className="p-3 rounded border border-slate-300 bg-slate-50">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 block">
              {periodLabels.transferCard}
            </span>
            <p className="text-base font-mono font-black tabular-nums text-slate-900 mt-0.5">
              {formatCurrency(report.sales.transferCollected)}
            </p>
            <p className="text-[10px] text-slate-600 mt-0.5">
              {t("Bank transfer receipts logged", "በባንክ ዝውውር የተሰበሰበ ገቢ")}
            </p>
          </div>

          <div className="p-3 rounded border border-emerald-300 bg-emerald-50/40">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
              {periodLabels.totalCollectedCard}
            </span>
            <p className="text-base font-mono font-black tabular-nums text-emerald-900 mt-0.5">
              {formatCurrency(report.sales.totalCollected)}
            </p>
            <p className="text-[10px] text-emerald-700 mt-0.5">
              {t("Cash + Transfer collections", "ጥሬ ገንዘብ + ባንክ ዝውውር ድምር")}
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-4">
          {/* Customer Outstanding Balances — Name & Total Balance Only */}
          <div className="space-y-2">
            <h3 className="text-xs font-black uppercase text-slate-900">
              {t("Customer Outstanding Balances", "የደንበኞች ቀሪ ሒሳብ")}
            </h3>
            {customerOutstandingList.length === 0 ? (
              <p className="text-[11px] text-slate-500 italic">
                {t("No customer outstanding balances found.", "ምንም ያልተከፈለ የደንበኛ ቀሪ ሒሳብ የለም።")}
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-300 rounded">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 border-b border-slate-300 text-[10px] font-black uppercase text-slate-700">
                    <tr>
                      <th className="py-2 px-3">{t("Customer Name", "የደንበኛ ስም")}</th>
                      <th className="py-2 px-3 text-right">{t("Total Balance", "ጠቅላላ ቀሪ ሒሳብ")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {customerOutstandingList.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-bold text-slate-900">{c.name}</td>
                        <td className="py-2 px-3 text-right font-mono font-black text-rose-900 tabular-nums">
                          {formatCurrency(c.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 border-t border-slate-300 font-black">
                    <tr>
                      <td className="py-2 px-3 text-slate-900">{t("Total", "ድምር")}</td>
                      <td className="py-2 px-3 text-right font-mono text-rose-950 tabular-nums">
                        {formatCurrency(
                          customerOutstandingList.reduce((sum, c) => sum + c.balance, 0)
                        )}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Supplier Payables — Name & Total Balance Only */}
          <div className="space-y-2">
            <h3 className="text-xs font-black uppercase text-slate-900">
              {t("Supplier Payables", "የአቅራቢዎች ዕዳ")}
            </h3>
            {vendorOutstandingList.length === 0 ? (
              <p className="text-[11px] text-slate-500 italic">
                {t("No supplier payable balances found.", "ምንም ያልተከፈለ የአቅራቢ ዕዳ የለም።")}
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-300 rounded">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 border-b border-slate-300 text-[10px] font-black uppercase text-slate-700">
                    <tr>
                      <th className="py-2 px-3">{t("Supplier Name", "የአቅራቢ ስም")}</th>
                      <th className="py-2 px-3 text-right">{t("Total Balance", "ጠቅላላ ቀሪ ዕዳ")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {vendorOutstandingList.map((v, i) => (
                      <tr key={i} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-bold text-slate-900">{v.name}</td>
                        <td className="py-2 px-3 text-right font-mono font-black text-amber-950 tabular-nums">
                          {formatCurrency(v.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 border-t border-slate-300 font-black">
                    <tr>
                      <td className="py-2 px-3 text-slate-900">{t("Total", "ድምር")}</td>
                      <td className="py-2 px-3 text-right font-mono text-amber-950 tabular-nums">
                        {formatCurrency(totalSupplierPayablesAllTime)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. UNIT ECONOMICS, TOTAL COST PER BLOCK & SELLING PRICE PROFITABILITY */}
      <section className="app-card p-4 sm:p-5 space-y-4 print:break-inside-avoid print:break-after-auto print:p-3 print:space-y-2.5">
        <div className="border-b border-slate-200 pb-2.5">
          <h2 className="text-sm sm:text-base font-black uppercase tracking-wide text-slate-900">
            {t(
              "3. Unit Economics, Total Cost / Block & Selling Price Check",
              "3. የአንድ ብሎክ ወጪ እና የሽያጭ ዋጋ ትርፋማነት"
            )}
          </h2>
          <p className="text-xs text-slate-600">
            {t(
              "Per-trip pumice yield, pumice cost per block, per-block cement usage, total production cost per block, and whether the selling price is profitable.",
              "የአንድ መኪና ፑምሚስ ምርታማነት፣ የአንድ ብሎክ የፑምሚስና የሲሚንቶ ወጪ፣ ጠቅላላ የአንድ ብሎክ ማምረቻ ወጪ እና የሽያጭ ዋጋ ትርፋማነት።"
            )}
          </p>
        </div>

        {/* Selling Price Profitability Verdict Banner */}
        <div
          className={`p-3.5 rounded border flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
            unitEconomics.isSellingPriceProfitable === true
              ? "border-emerald-300 bg-emerald-50"
              : unitEconomics.isSellingPriceProfitable === false
              ? "border-rose-300 bg-rose-50"
              : "border-slate-300 bg-slate-50"
          }`}
        >
          <div className="space-y-0.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 block">
              {t("Selling Price Profitability Verdict", "የሽያጭ ዋጋ ትርፋማነት ውጤት")}
            </span>
            <p
              className={`text-sm sm:text-base font-black uppercase tracking-tight ${
                unitEconomics.isSellingPriceProfitable === true
                  ? "text-emerald-900"
                  : unitEconomics.isSellingPriceProfitable === false
                  ? "text-rose-900"
                  : "text-slate-800"
              }`}
            >
              {unitEconomics.isSellingPriceProfitable === true
                ? `${t("PROFITABLE", "አትራፊ ነው")} — ${t("Earning", "ትርፍ")} +${formatCurrency(unitEconomics.profitPerBlock || 0)} ${t("per block", "በአንድ ብሎክ")} (${unitEconomics.sellingPriceMarginPct?.toFixed(1)}% ${t("margin", "የትርፍ መጠን")})`
                : unitEconomics.isSellingPriceProfitable === false
                ? `${t("NOT PROFITABLE", "አትራፊ አይደለም")} — ${t("Losing", "ኪሳራ")} ${formatCurrency(Math.abs(unitEconomics.profitPerBlock || 0))} ${t("per block below cost", "በአንድ ብሎክ ከወጪ በታች")}`
                : t(
                    `PENDING DATA — Record both production and sales ${periodLabels.inThisPeriodPhrase} to evaluate selling price profitability`,
                    `መረጃ በመጠበቅ ላይ — የሽያጭ ዋጋ ትርፋማነትን ለመገምገም ${periodLabels.inThisPeriodPhrase} ምርት እና ሽያጭ ይመዝግቡ`
                  )}
            </p>
            <p className="text-xs font-mono text-slate-700 tabular-nums">
              {t("Avg Selling Price", "አማካይ የሽያጭ ዋጋ")}:{" "}
              <strong>
                {unitEconomics.avgSellingPrice !== null
                  ? formatCurrency(unitEconomics.avgSellingPrice)
                  : "—"}
              </strong>{" "}
              {t("vs Total Cost / Block", "ከጠቅላላ ወጪ / ብሎክ ጋር")}:{" "}
              <strong>
                {unitEconomics.totalCostPerBlock !== null
                  ? formatCurrency(unitEconomics.totalCostPerBlock)
                  : "—"}
              </strong>
              {unitEconomics.targetPrice20PctMargin !== null && (
                <>
                  {" "}
                  · {t("Target (20% Margin)", "የ20% ትርፍ ዒላማ ዋጋ")}:{" "}
                  <strong>{formatCurrency(unitEconomics.targetPrice20PctMargin)}</strong>
                </>
              )}
            </p>
          </div>
          {unitEconomics.breakEvenSellingPrice !== null && (
            <div className="shrink-0 text-left lg:text-right font-mono">
              <span className="text-[10px] font-bold uppercase text-slate-600 block">
                {t("Break-Even Price", "ያለኪሳራ መሸጫ ዋጋ")}
              </span>
              <span className="text-base font-black tabular-nums text-slate-950">
                {formatCurrency(unitEconomics.breakEvenSellingPrice)} / {blkUnit}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-3 print:gap-2">
          {/* Pumice yield per 1 trip */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("1 Trip of Pumice Produces", "1 መኪና ፑምሚስ የሚያመርተው")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.blocksPerPumiceTrip !== null
                  ? `${formatNumber(Math.round(unitEconomics.blocksPerPumiceTrip))} ${blkUnit}`
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.blocksPerPumiceTrip !== null ? (
                <>
                  <span>
                    {formatNumber(report.production.goodBlocks)} {t("good", "ጤናማ")} ÷{" "}
                    {formatNumber(report.pumicePurchases.totalTrips)}{" "}
                    {report.pumicePurchases.totalTrips === 1
                      ? t("trip", "መኪና")
                      : t("trips", "መኪናዎች")}
                  </span>
                  {report.production.brokenBlocks > 0 &&
                    unitEconomics.totalBlocksPerPumiceTrip !== null && (
                      <span className="block text-[10px] text-slate-500">
                        ({formatNumber(Math.round(unitEconomics.totalBlocksPerPumiceTrip))}{" "}
                        {t("total pressed/trip", "ጠቅላላ የተመረተ/መኪና")})
                      </span>
                    )}
                </>
              ) : (
                <span>{t(`No pumice trips ${periodLabels.thisPeriodPhrase}`, `${periodLabels.thisPeriodPhrase} የፑምሚስ ግዢ የለም`)}</span>
              )}
            </div>
          </div>

          {/* Pumice Cost per Block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Pumice Cost / Block", "የፑምሚስ ወጪ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.pumiceCostPerBlock !== null
                  ? formatCurrency(unitEconomics.pumiceCostPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.pumiceCostPerBlock !== null ? (
                <span>
                  {formatCurrency(report.pumicePurchases.totalCost)} ÷{" "}
                  {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Cement usage per block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Cement Usage / Block", "የሲሚንቶ አጠቃቀም / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.cementBagsPerBlock !== null
                  ? `${unitEconomics.cementBagsPerBlock.toFixed(3)} ${t("bags", "ከረጢት")}`
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.cementKgPerBlock !== null &&
              unitEconomics.blocksPerCementBag !== null ? (
                <>
                  <span>
                    {unitEconomics.cementKgPerBlock.toFixed(2)} {t("kg/blk", "ኪ.ግ/ብሎክ")} ·{" "}
                    {unitEconomics.blocksPerCementBag.toFixed(1)} {t("blk/bag", "ብሎክ/ከረጢት")}
                  </span>
                  <span className="block text-[10px] text-slate-500">
                    {t("Cement cost", "የሲሚንቶ ወጪ")}:{" "}
                    {unitEconomics.cementCostPerBlock !== null
                      ? formatCurrency(unitEconomics.cementCostPerBlock)
                      : "—"}
                    /{blkUnit}
                  </span>
                </>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Cement Cost per Block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Cement Cost / Block", "የሲሚንቶ ወጪ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.cementCostPerBlock !== null
                  ? formatCurrency(unitEconomics.cementCostPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.cementCostPerBlock !== null ? (
                unitEconomics.effectiveCementCostPerBag !== null ? (
                  <span>
                    {formatNumber(report.production.cementBagsUsed)} {t("bags", "ከረጢት")} ×{" "}
                    {formatCurrency(unitEconomics.effectiveCementCostPerBag)} ÷{" "}
                    {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                  </span>
                ) : (
                  <span>
                    {formatCurrency(report.cementPurchases.totalCost)} ÷{" "}
                    {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                  </span>
                )
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Labour per block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Labour / Block", "የጉልበት ወጪ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.labourPerBlock !== null
                  ? formatCurrency(unitEconomics.labourPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.labourPerBlock !== null ? (
                <span>
                  {formatCurrency(report.labourPayments.factoryLabourAmount)} ÷{" "}
                  {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Office Admin Salary per block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Salary / Block", "የቢሮ ደመወዝ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.officeAdminSalaryPerBlock !== null
                  ? formatCurrency(unitEconomics.officeAdminSalaryPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.officeAdminSalaryPerBlock !== null ? (
                <span>
                  {formatCurrency(report.labourPayments.officeAdminSalaryAmount)} ÷{" "}
                  {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Electricity per block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Electricity / Block", "የኤሌክትሪክ ወጪ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.electricityPerBlock !== null
                  ? formatCurrency(unitEconomics.electricityPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.electricityPerBlock !== null ? (
                <span>
                  {formatCurrency(report.expenses.electricityAmount)} ÷{" "}
                  {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Land Rent per block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Land Rent / Block", "የመሬት ኪራይ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.landRentPerBlock !== null
                  ? formatCurrency(unitEconomics.landRentPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.landRentPerBlock !== null ? (
                <span>
                  {formatCurrency(report.expenses.landRentAmount)} ÷{" "}
                  {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Remaining Expense per block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Expense / Block", "ሌላ ወጪ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.expensePerBlock !== null
                  ? formatCurrency(unitEconomics.expensePerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.expensePerBlock !== null ? (
                <span>
                  {formatCurrency(report.expenses.remainingAmount)} ÷{" "}
                  {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Tax per block */}
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Tax / Block", "ታክስ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-900 mt-1">
                {unitEconomics.taxPerBlock !== null
                  ? formatCurrency(unitEconomics.taxPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.taxPerBlock !== null ? (
                <span>
                  {formatCurrency(report.taxSettlements.totalAmount)} ÷{" "}
                  {formatNumber(report.production.goodBlocks)} {t("good blk", "ጤናማ ብሎክ")}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Total Cost per Block */}
          <div className="p-3.5 rounded border border-slate-900 bg-white flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                {t("Total Cost / Block", "ጠቅላላ ወጪ / ብሎክ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-slate-950 mt-1">
                {unitEconomics.totalCostPerBlock !== null
                  ? formatCurrency(unitEconomics.totalCostPerBlock)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-200 text-[10px] text-slate-600 font-mono tabular-nums">
              {unitEconomics.totalCostPerBlock !== null ? (
                <span>
                  {t("Cem", "ሲሚ")} {formatCurrency(unitEconomics.cementCostPerBlock || 0)} +{" "}
                  {t("Pum", "ፑም")} {formatCurrency(unitEconomics.pumiceCostPerBlock || 0)} +{" "}
                  {t("Lab", "ጉል")} {formatCurrency(unitEconomics.labourPerBlock || 0)} +{" "}
                  {t("Sal", "ደመ")} {formatCurrency(unitEconomics.officeAdminSalaryPerBlock || 0)} +{" "}
                  {t("Elec", "ኤሌ")} {formatCurrency(unitEconomics.electricityPerBlock || 0)} +{" "}
                  {t("Rent", "ኪራ")} {formatCurrency(unitEconomics.landRentPerBlock || 0)} +{" "}
                  {t("Exp", "ወጪ")} {formatCurrency(unitEconomics.expensePerBlock || 0)} +{" "}
                  {(unitEconomics.vatPurchasePerBlock || 0) > 0
                    ? `${t("VAT Pur", "ቫት ግዢ")} ${formatCurrency(unitEconomics.vatPurchasePerBlock || 0)} + `
                    : ""}
                  {t("Tax", "ታክስ")} {formatCurrency(unitEconomics.taxPerBlock || 0)}
                </span>
              ) : (
                <span>{t("No production blocks recorded", "የተመረተ ብሎክ አልተመዘገበም")}</span>
              )}
            </div>
          </div>

          {/* Average selling price from sales */}
          <div className="p-3.5 rounded border border-slate-900 bg-slate-900 text-white print:bg-white print:text-slate-950 flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 print:text-slate-700">
                {t("Avg Selling Price (Sales)", "አማካይ የሽያጭ ዋጋ")}
              </span>
              <p className="text-lg sm:text-xl font-mono font-black tabular-nums text-white print:text-slate-950 mt-1">
                {unitEconomics.avgSellingPrice !== null
                  ? formatCurrency(unitEconomics.avgSellingPrice)
                  : "—"}
              </p>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-700 print:border-slate-300 text-[11px] text-slate-300 print:text-slate-700 font-mono tabular-nums">
              {unitEconomics.avgSellingPrice !== null ? (
                <span>
                  {formatCurrency(report.sales.totalRevenue)} ÷{" "}
                  {formatNumber(report.sales.blocksSold)} {t("sold blk", "የተሸጠ ብሎክ")}
                </span>
              ) : (
                <span>{t(`No sales blocks ${periodLabels.thisPeriodPhrase}`, `${periodLabels.thisPeriodPhrase} የተሸጠ ብሎክ የለም`)}</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 4. PERIOD-OVER-PERIOD COMPARISON */}
      <section className="app-card p-4 sm:p-5 space-y-4 print:break-inside-avoid print:break-after-auto print:p-3 print:space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <h2 className="text-sm sm:text-base font-black uppercase tracking-wide text-slate-900">
              {periodLabels.s4Title}
            </h2>
            <p className="text-xs text-slate-600">
              {periodLabels.s4Desc} ({formatDateWithDay(comparison.previousWeekStart)} —{" "}
              {formatDateWithDay(comparison.previousWeekEnd)})
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-slate-700">
            {comparison.hasPreviousData
              ? `${periodLabels.priorBadge}: ${formatGregorianDate(comparison.previousWeekStart)} – ${formatGregorianDate(comparison.previousWeekEnd)}`
              : periodLabels.noPriorMsg}
          </span>
        </div>

        {/* 3 Core Highlighted Cards: Blocks/Trip, Total Cost/Block, Net Profit */}
        <div className="grid grid-cols-1 md:grid-cols-3 print:grid-cols-3 gap-3 print:gap-2">
          {(["blocksPerPumiceTrip", "totalCostPerBlock", "netProfitLoss"] as const).map((key) => {
            const m = comparison.byKey[key];
            return (
              <div
                key={m.key}
                className={`p-3.5 rounded border space-y-2 ${
                  m.status === "improved"
                    ? "border-emerald-300 bg-emerald-50/70"
                    : m.status === "worsened"
                    ? "border-rose-300 bg-rose-50/70"
                    : "border-slate-300 bg-slate-50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
                    {lang === "am" ? m.labelAm || m.label : m.label}
                  </span>
                  <span
                    className={`inline-block px-2 py-0.5 rounded border text-[10px] font-black uppercase shrink-0 ${statusBadgeClass(
                      m.status
                    )}`}
                  >
                    {statusBadgeLabel(m.status)}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2 font-mono">
                  <div>
                    <span className="text-[10px] text-slate-500 block">
                      {periodLabels.thisCol}
                    </span>
                    <span className="text-lg font-black tabular-nums text-slate-950">
                      {formatMetricValue(m.currentValue, m.unitKind)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 block">
                      {periodLabels.prevShort}
                    </span>
                    <span className="text-sm font-bold tabular-nums text-slate-700">
                      {formatMetricValue(m.previousValue, m.unitKind)}
                    </span>
                  </div>
                </div>

                <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between text-[11px] font-mono">
                  <span className="text-slate-600">
                    {m.higherIsBetter
                      ? t("Higher is better", "ከፍ ያለው የተሻለ ነው")
                      : t("Lower is better", "ዝቅ ያለው የተሻለ ነው")}
                  </span>
                  <span
                    className={`font-black tabular-nums ${
                      m.status === "improved"
                        ? "text-emerald-800"
                        : m.status === "worsened"
                        ? "text-rose-800"
                        : "text-slate-700"
                    }`}
                  >
                    {formatMetricDelta(m)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Full Comparison Table */}
        <div className="overflow-x-auto border border-slate-300 rounded">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
              <tr>
                <th className="p-2.5">{t("Performance Metric", "የአፈጻጸም መለኪያ")}</th>
                <th className="p-2.5 text-right">{periodLabels.thisCol}</th>
                <th className="p-2.5 text-right">{periodLabels.prevCol}</th>
                <th className="p-2.5 text-right">{t("Difference", "ልዩነት")}</th>
                <th className="p-2.5 text-center">{t("Trend", "አዝማሚያ")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {comparison.metrics.map((m) => (
                <tr key={m.key} className="hover:bg-slate-50">
                  <td className="p-2.5 font-bold text-slate-900">
                    {lang === "am" ? m.labelAm || m.label : m.label}
                    <span className="block text-[10px] font-normal text-slate-500">
                      {m.higherIsBetter
                        ? t("Higher is better", "ከፍ ያለው የተሻለ ነው")
                        : t("Lower is better", "ዝቅ ያለው የተሻለ ነው")}
                    </span>
                  </td>
                  <td className="p-2.5 text-right font-mono font-black tabular-nums text-slate-900">
                    {formatMetricValue(m.currentValue, m.unitKind)}
                  </td>
                  <td className="p-2.5 text-right font-mono tabular-nums text-slate-600">
                    {formatMetricValue(m.previousValue, m.unitKind)}
                  </td>
                  <td
                    className={`p-2.5 text-right font-mono font-bold tabular-nums ${
                      m.status === "improved"
                        ? "text-emerald-700"
                        : m.status === "worsened"
                        ? "text-rose-700"
                        : "text-slate-600"
                    }`}
                  >
                    {formatMetricDelta(m)}
                  </td>
                  <td className="p-2.5 text-center">
                    <span
                      className={`inline-block px-2 py-0.5 rounded border text-[10px] font-black uppercase ${statusBadgeClass(
                        m.status
                      )}`}
                    >
                      {statusBadgeLabel(m.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. COST MINIMIZATION METHODS */}
      <section className="app-card p-4 sm:p-5 space-y-3 print:break-inside-avoid print:break-after-auto print:p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <h2 className="text-sm sm:text-base font-black uppercase tracking-wide text-slate-900">
              {t("5. Cost Minimization Methods", "5. ወጪን የመቀነሻ ዘዴዎች")}
            </h2>
            <p className="text-xs text-slate-600">{periodLabels.s5Desc}</p>
          </div>
          {report.costMinimization.topCostDriver && (
            <span className="text-xs font-mono font-bold text-slate-900">
              {t("Top Cost Driver", "ዋናው የወጪ ምንጭ")}:{" "}
              {lang === "am"
                ? report.costMinimization.topCostDriver.labelAm ||
                  report.costMinimization.topCostDriver.label
                : report.costMinimization.topCostDriver.label}{" "}
              ({report.costMinimization.topCostDriver.sharePct.toFixed(1)}%)
            </span>
          )}
        </div>

        {report.costMinimization.tips.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">{periodLabels.s5Empty}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-3">
            {report.costMinimization.tips.map((tip, idx) => (
              <div
                key={`${tip.title}-${idx}`}
                className="p-3.5 rounded border border-slate-300 bg-slate-50 space-y-1.5 print:break-inside-avoid"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xs font-black uppercase text-slate-900">
                    {lang === "am" ? tip.titleAm || tip.title : tip.title}
                  </h3>
                  <span className="text-[11px] font-mono font-bold text-slate-800">
                    {lang === "am" ? tip.impactAm || tip.impact : tip.impact}
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {lang === "am" ? tip.actionAm || tip.action : tip.action}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 6 & 7. PRODUCTION & SALES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-4 print:gap-3">
        {/* 6. Production Section */}
        <section className="app-card p-4 sm:p-5 space-y-3 print:break-inside-avoid print:break-after-auto print:p-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-900">
              {t("6. Production", "6. ምርት")}
            </h3>
            <span className="text-xs font-mono font-semibold text-slate-600">
              {report.production.batchesCount} {t("batches", "ዙሮች")}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Good Blocks", "ጤናማ ብሎኬቶች")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatNumber(report.production.goodBlocks)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Broken", "የተሰበሩ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-rose-700 mt-0.5">
                {formatNumber(report.production.brokenBlocks)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Panels", "ፓኔሎች")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatNumber(report.production.totalPanels)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Cement Used", "ጥቅም ላይ የዋለ ሲሚንቶ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatNumber(report.production.cementBagsUsed)} {t("bags", "ከረጢት")}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
                <tr>
                  <th className="p-2">{t("HCB Type", "የብሎኬት ዓይነት")}</th>
                  <th className="p-2 text-right">{t("Panels", "ፓኔል")}</th>
                  <th className="p-2 text-right">{t("Good", "ጤናማ")}</th>
                  <th className="p-2 text-right">{t("Broken", "የተሰበረ")}</th>
                  <th className="p-2 text-right">{t("Cement", "ሲሚንቶ")}</th>
                  <th className="p-2 text-right">{t("Blk/Bag", "ብሎክ/ከረጢት")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.production.byType.map((row) => (
                  <tr key={row.hcbTypeId} className="hover:bg-slate-50">
                    <td className="p-2 font-bold text-slate-900">{row.code}</td>
                    <td className="p-2 text-right font-mono tabular-nums text-slate-600">
                      {formatNumber(row.panels)}
                    </td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                      {formatNumber(row.goodBlocks)}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-rose-700">
                      {formatNumber(row.brokenBlocks)}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-slate-600">
                      {formatNumber(row.cementBagsUsed)}
                    </td>
                    <td className="p-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {row.blocksPerBag.toFixed(1)}
                    </td>
                  </tr>
                ))}
                {report.production.byType.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-slate-500">
                      {t(`No production batches recorded ${periodLabels.inThisPeriodPhrase}.`, `${periodLabels.thisPeriodPhrase} ምንም ምርት አልተመዘገበም።`)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {report.production.byMachine.length > 0 && (
            <div className="flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 pt-1">
              {report.production.byMachine.map((m) => (
                <span key={m.machineId} className="px-2 py-1 rounded border border-slate-200 bg-slate-50">
                  <strong>{m.code}:</strong> {formatNumber(m.goodBlocks)} {t("good", "ጤናማ")} (
                  {m.batches} {t("batches", "ዙሮች")})
                </span>
              ))}
            </div>
          )}
        </section>

        {/* 7. Sales Section */}
        <section className="app-card p-4 sm:p-5 space-y-3 print:break-inside-avoid print:break-after-auto print:p-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-900">
              {t("7. Sales & Collections", "7. ሽያጭ እና የተሰበሰበ ገቢ")}
            </h3>
            <span className="text-xs font-mono font-semibold text-slate-600">
              {report.sales.invoicesCount} {t("invoices", "ደረሰኞች")}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Blocks Sold", "የተሸጠ ብሎኬት")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatNumber(report.sales.blocksSold)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Total Sales", "ጠቅላላ ሽያጭ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatCurrency(report.sales.totalRevenue)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Avg Price", "አማካይ ዋጋ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {report.sales.avgSellingPrice !== null
                  ? formatCurrency(report.sales.avgSellingPrice)
                  : "—"}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Collected", "የተሰበሰበ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-emerald-700 mt-0.5">
                {formatCurrency(report.sales.totalCollected)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
                <tr>
                  <th className="p-2">{t("HCB Type", "የብሎኬት ዓይነት")}</th>
                  <th className="p-2 text-right">{t("Blocks Sold", "የተሸጠ ብሎኬት")}</th>
                  <th className="p-2 text-right">{t("Total Revenue", "ጠቅላላ ገቢ")}</th>
                  <th className="p-2 text-right">{t("Avg Price / Blk", "አማካይ ዋጋ / ብሎክ")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.sales.byType.map((row) => (
                  <tr key={row.hcbTypeId} className="hover:bg-slate-50">
                    <td className="p-2 font-bold text-slate-900">{row.code}</td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                      {formatNumber(row.blocksSold)}
                    </td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                      {formatCurrency(row.revenue)}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(row.avgSellingPrice)}
                    </td>
                  </tr>
                ))}
                {report.sales.byType.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-slate-500">
                      {t(`No sales recorded ${periodLabels.inThisPeriodPhrase}.`, `${periodLabels.thisPeriodPhrase} ምንም ሽያጭ አልተመዘገበም።`)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap justify-between gap-2 text-[11px] font-mono text-slate-600 pt-1">
            <span>
              {t("Cash Collected", "በጥሬ ገንዘብ የተሰበሰበ")}: {formatCurrency(report.sales.cashCollected)}
            </span>
            <span>
              {t("Transfer Collected", "በባንክ ዝውውር የተሰበሰበ")}:{" "}
              {formatCurrency(report.sales.transferCollected)}
            </span>
          </div>
        </section>
      </div>

      {/* 8 & 9. CEMENT PURCHASES & PUMICE PURCHASES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-4 print:gap-3">
        {/* 8. Cement Purchases */}
        <section className="app-card p-4 sm:p-5 space-y-3 print:break-inside-avoid print:break-after-auto print:p-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-900">
              {t("8. Cement Purchases", "8. የሲሚንቶ ግዢ")}
            </h3>
            <span className="text-xs font-mono font-semibold text-slate-600">
              {report.cementPurchases.deliveriesCount} {t("deliveries", "ማድረሻዎች")}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Qty (Bags)", "መጠን (ከረጢት)")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatNumber(report.cementPurchases.totalBags)}
              </p>
              <span className="text-[10px] text-slate-500 font-mono">
                {report.cementPurchases.totalQuintals.toFixed(1)} {t("Qtl", "ኩንታል")}
              </span>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Total Cost", "ጠቅላላ ወጪ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatCurrency(report.cementPurchases.totalCost)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Paid", "የተከፈለ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-emerald-700 mt-0.5">
                {formatCurrency(report.cementPurchases.paidAmount)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Balance Due", "ቀሪ ዕዳ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-rose-700 mt-0.5">
                {formatCurrency(report.cementPurchases.balanceDue)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
                <tr>
                  <th className="p-2">{t("Date", "ቀን")}</th>
                  <th className="p-2">{t("Supplier", "አቅራቢ")}</th>
                  <th className="p-2 text-right">{t("Quantity", "መጠን")}</th>
                  <th className="p-2 text-right">{t("Cost", "ወጪ")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.cementPurchases.records.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="p-2 font-mono text-slate-600 whitespace-nowrap">
                      {formatDateWithDay(m.date)}
                    </td>
                    <td className="p-2 font-semibold text-slate-900">{m.supplier_name}</td>
                    <td className="p-2 text-right font-mono tabular-nums text-slate-700">
                      {formatNumber(m.quantity)} {m.unit}
                    </td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                      {formatCurrency(m.total_price)}
                    </td>
                  </tr>
                ))}
                {report.cementPurchases.records.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-slate-500">
                      {t(`No cement purchases recorded ${periodLabels.inThisPeriodPhrase}.`, `${periodLabels.thisPeriodPhrase} ምንም የሲሚንቶ ግዢ አልተመዘገበም።`)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 9. Pumice Purchases */}
        <section className="app-card p-4 sm:p-5 space-y-3 print:break-inside-avoid print:break-after-auto print:p-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-900">
              {t("9. Pumice Purchases", "9. የፑምሚስ ግዢ")}
            </h3>
            <span className="text-xs font-mono font-semibold text-slate-600">
              {formatNumber(report.pumicePurchases.totalTrips)}{" "}
              {report.pumicePurchases.totalTrips === 1 ? t("trip", "መኪና") : t("trips", "መኪናዎች")}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Total Trips", "ጠቅላላ መኪና")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatNumber(report.pumicePurchases.totalTrips)}
              </p>
              <span className="text-[10px] text-slate-500 font-mono">
                {report.pumicePurchases.deliveriesCount} {t("logs", "መዝገቦች")}
              </span>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Total Cost", "ጠቅላላ ወጪ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-slate-900 mt-0.5">
                {formatCurrency(report.pumicePurchases.totalCost)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Paid", "የተከፈለ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-emerald-700 mt-0.5">
                {formatCurrency(report.pumicePurchases.paidAmount)}
              </p>
            </div>
            <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {t("Balance Due", "ቀሪ ዕዳ")}
              </span>
              <p className="font-mono font-black tabular-nums text-sm text-rose-700 mt-0.5">
                {formatCurrency(report.pumicePurchases.balanceDue)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
                <tr>
                  <th className="p-2">{t("Machine / Destination", "ማሽን / መድረሻ")}</th>
                  <th className="p-2 text-right">{t("Trips", "መኪና")}</th>
                  <th className="p-2 text-right">{t("Total Cost", "ጠቅላላ ወጪ")}</th>
                  <th className="p-2 text-right">{t("Balance", "ቀሪ")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.pumicePurchases.byMachine.map((row) => (
                  <tr key={row.machineId} className="hover:bg-slate-50">
                    <td className="p-2 font-semibold text-slate-900">{row.label}</td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                      {formatNumber(row.trips)}
                    </td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                      {formatCurrency(row.totalCost)}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-rose-700">
                      {formatCurrency(row.balanceDue)}
                    </td>
                  </tr>
                ))}
                {report.pumicePurchases.byMachine.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-slate-500">
                      {t(`No pumice purchases recorded ${periodLabels.inThisPeriodPhrase}.`, `${periodLabels.thisPeriodPhrase} ምንም የፑምሚስ ግዢ አልተመዘገበም።`)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* 10 & 11. LABOUR PAYMENTS & EXPENSES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-4 print:gap-3">
        {/* 10. Labour Payments */}
        <section className="app-card p-4 sm:p-5 space-y-3 print:break-inside-avoid print:break-after-auto print:p-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-900">
              {t("10. Labour Payments", "10. የጉልበት ክፍያ")}
            </h3>
            <span className="text-sm font-mono font-black tabular-nums text-slate-900">
              {formatCurrency(report.labourPayments.totalAmount)}
            </span>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
                <tr>
                  <th className="p-2">{t("Labour Category", "የስራ መደብ")}</th>
                  <th className="p-2 text-right">{t("Amount (ETB)", "መጠን (ብር)")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr className="hover:bg-slate-50">
                  <td className="p-2 font-semibold text-slate-900">
                    {t("Produce / Press Panels", "ብሎኬት ማምረት (ፓኔል)")}
                  </td>
                  <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                    {formatCurrency(report.labourPayments.producePanelAmount)}
                  </td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="p-2 font-semibold text-slate-900">
                    {t("Operators (Machine & Mixer)", "ኦፕሬተሮች (ማሽን እና ሚክሰር)")}
                    {operatorNamesLabel && (
                      <span className="block text-[10px] font-normal text-slate-500">
                        {operatorNamesLabel}
                      </span>
                    )}
                  </td>
                  <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                    {formatCurrency(report.labourPayments.operatorsAmount)}
                  </td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="p-2 font-semibold text-slate-900">
                    {t("HCB Loading", "ብሎኬት መጫን")}
                  </td>
                  <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                    {formatCurrency(report.labourPayments.loadingAmount)}
                  </td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="p-2 font-semibold text-slate-900">
                    {t("Cement Unloading", "ሲሚንቶ ማውረድ")}
                  </td>
                  <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                    {formatCurrency(report.labourPayments.unloadingAmount)}
                  </td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="p-2 font-semibold text-slate-900">
                    {t("Panel Guy & Other Labour", "የፓኔል ሰራተኛ እና ሌላ ጉልበት")}
                  </td>
                  <td className="p-2 text-right font-mono font-bold tabular-nums text-slate-900">
                    {formatCurrency(report.labourPayments.otherAmount)}
                  </td>
                </tr>
              </tbody>
              <tfoot className="bg-slate-100 border-t border-slate-300 font-black">
                <tr>
                  <td className="p-2 text-slate-900">
                    {t("Total Labour", "ጠቅላላ የጉልበት ክፍያ")} ({report.labourPayments.paymentsCount}{" "}
                    {t("records", "መዝገቦች")})
                  </td>
                  <td className="p-2 text-right font-mono tabular-nums text-slate-900">
                    {formatCurrency(report.labourPayments.totalAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {labourByWorker.length > 0 && (
            <div className="pt-1 space-y-1">
              <p className="text-[10px] font-black uppercase text-slate-600">
                {t("Paid Workers / Operators by Name", "ክፍያ የተፈጸመላቸው ሰራተኞች / ኦፕሬተሮች (በስም)")}
              </p>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                {labourByWorker.map((w, idx) => (
                  <span
                    key={`${w.workerName}-${idx}`}
                    className="px-2 py-1 rounded border border-slate-200 bg-slate-50 text-slate-800"
                  >
                    <strong>{w.workerName}</strong> ({w.role}): {formatCurrency(w.totalAmount)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 11. Factory Expenses */}
        <section className="app-card p-4 sm:p-5 space-y-3 print:break-inside-avoid print:break-after-auto print:p-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-900">
              {t("11. Factory Expenses", "11. የፋብሪካ ወጪዎች")}
            </h3>
            <span className="text-sm font-mono font-black tabular-nums text-rose-700">
              {formatCurrency(report.expenses.totalAmount)}
            </span>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 uppercase font-black tracking-wider text-[10px] text-slate-600 border-b border-slate-300">
                <tr>
                  <th className="p-2">{t("Expense Category", "የወጪ ዓይነት")}</th>
                  <th className="p-2 text-right">{t("Entries", "ብዛት")}</th>
                  <th className="p-2 text-right">{t("Total (ETB)", "ድምር (ብር)")}</th>
                  <th className="p-2 text-right">{t("Share", "ድርሻ")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.expenses.byCategory.map((cat) => (
                  <tr key={cat.category} className="hover:bg-slate-50">
                    <td className="p-2 font-semibold text-slate-900">{cat.category}</td>
                    <td className="p-2 text-right font-mono tabular-nums text-slate-600">
                      {cat.count}
                    </td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums text-rose-700">
                      {formatCurrency(cat.total)}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-slate-700">
                      {cat.sharePct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
                {report.expenses.byCategory.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-slate-500">
                      {t(`No expenses recorded ${periodLabels.inThisPeriodPhrase}.`, `${periodLabels.thisPeriodPhrase} ምንም ወጪ አልተመዘገበም።`)}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="bg-slate-100 border-t border-slate-300 font-black">
                <tr>
                  <td className="p-2 text-slate-900">{t("Total Expenses", "ጠቅላላ ወጪዎች")}</td>
                  <td className="p-2 text-right font-mono tabular-nums text-slate-900">
                    {report.expenses.count}
                  </td>
                  <td className="p-2 text-right font-mono tabular-nums text-rose-700">
                    {formatCurrency(report.expenses.totalAmount)}
                  </td>
                  <td className="p-2 text-right font-mono tabular-nums text-slate-700">
                    {report.expenses.count > 0 ? "100%" : "—"}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>

      {/* PRINTABLE PDF PREVIEW MODAL */}
      {printModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-6 bg-black/60 print:bg-white print:p-0">
            <div className="print-modal-content glass-popup w-full max-w-4xl my-auto max-h-[92vh] flex flex-col bg-white text-slate-900 rounded border border-slate-400 overflow-hidden print:max-h-none print:border-none print:shadow-none print:w-full">
              {/* Modal Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4 border-b border-slate-300 bg-slate-100 shrink-0 print:hidden no-print">
                <div>
                  <h3 className="text-sm font-black uppercase text-slate-900 tracking-tight">
                    {periodLabels.printModalTitle}
                  </h3>
                  <p className="text-xs text-slate-600 font-mono">
                    {activePeriodHeadline}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <LanguageSwitcher />
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    {t("Export CSV", "CSV አውርድ")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copyReceiptText(
                        buildWeeklyReportText(),
                        periodLabels.summaryCopied
                      )
                    }
                    className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    {t("Copy Summary", "ማጠቃለያውን ቅዳ")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      document.body.classList.add("modal-print-active");
                      window.focus();
                      window.print();
                    }}
                    className="px-3 py-1.5 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
                  >
                    {t("Print / Save PDF", "አትም / PDF አስቀምጥ")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintModalOpen(false)}
                    className="px-2.5 py-1.5 rounded border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    {t("Close", "ዝጋ")}
                  </button>
                </div>
              </div>

              {/* Scrollable Printable Sheet */}
              <div className="p-4 sm:p-6 overflow-y-auto flex-1 print:p-0 print:overflow-visible">
                <div
                  id="printable-document-sheet"
                  className="printable-document printable-flow p-4 sm:p-6 bg-white text-slate-950 border border-slate-900 space-y-3.5 print:space-y-2.5 print:m-0 print:border-none"
                >
                  {/* Company & Period Header */}
                  <div className="border-b-2 border-slate-900 pb-2.5 space-y-1.5 print:break-inside-avoid">
                    <div className="text-center space-y-0.5">
                      {(lang === "am" && company?.company_name_am ? company.company_name_am : companyName) && (
                        <h1 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight font-serif">
                          {lang === "am" && company?.company_name_am ? company.company_name_am : companyName}
                        </h1>
                      )}
                      {(companyPhone || companyAddress) && (
                        <p className="text-xs sm:text-sm text-slate-900 font-bold">
                          {[companyPhone ? `${t("Tel", "ስልክ")}: ${companyPhone}` : "", companyAddress]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      {companyTin && (
                        <p className="text-xs font-mono font-bold text-slate-900">
                          {t("TIN", "የግብር ከፋይ መለያ ቁጥር")}: {companyTin}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2 border-t border-slate-400">
                      <div>
                        <p className="text-sm font-black uppercase tracking-wider text-slate-950">
                          {periodLabels.printReportUpper}
                        </p>
                        <p className="text-xs font-mono font-bold text-slate-800">
                          {periodLabels.periodWord}: {activePeriodHeadline} ({formatGregorianDate(periodRange.start)}{" "}
                          – {formatGregorianDate(periodRange.end)})
                        </p>
                      </div>
                      <div className="text-right text-xs font-mono">
                        <p className="font-bold text-slate-900">
                          {t("Printed", "የታተመበት ቀን")}: {formatGregorianDate(todayISO())}
                        </p>
                        <p className="text-slate-700">
                          {t("EC", "በኢ.አ")}: {formatDate(todayISO())}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 1. Profit or Loss Summary */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                        {periodLabels.s1Title}
                      </h2>
                      <span className="text-xs font-mono font-black text-slate-950">
                        {profitLoss.isProfit ? t("NET PROFIT", "ንጹህ ትርፍ") : t("NET LOSS", "ንጹህ ኪሳራ")}:{" "}
                        {profitLoss.netProfitLoss >= 0 ? "+" : "-"}
                        {formatExactCurrency(Math.abs(profitLoss.netProfitLoss))}
                        {profitLoss.marginPct !== null
                          ? ` (${profitLoss.marginPct.toFixed(1)}% ${t("margin", "የትርፍ መጠን")})`
                          : ""}
                      </span>
                    </div>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Item", "ዝርዝር")}
                          </th>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {periodLabels.activityCol}
                          </th>
                          <th className="p-1.5 text-right">{t("Amount (ETB)", "መጠን (ብር)")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Sales Revenue (+)", "የሽያጭ ገቢ (+)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {formatNumber(report.sales.blocksSold)} {t("blocks", "ብሎኬቶች")} (
                            {report.sales.invoicesCount} {t("sales", "ሽያጮች")})
                          </td>
                          <td className="p-1.5 text-right font-mono font-bold">
                            +{formatExactCurrency(profitLoss.blockSalesRevenue)}
                          </td>
                        </tr>
                        {profitLoss.manualVatRevenue > 0 && (
                          <tr>
                            <td className="p-1.5 font-bold border-r border-slate-300">
                              {t("Manual VAT Sales (+)", "ማኑዋል የቫት ሽያጭ (+)")}
                            </td>
                            <td className="p-1.5 font-mono border-r border-slate-300">
                              {report.manualVatSales.count} {t("VAT entries", "የቫት መዝገቦች")}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold">
                              +{formatExactCurrency(profitLoss.manualVatRevenue)}
                            </td>
                          </tr>
                        )}
                        <tr>
                          <td className="p-1.5 font-semibold border-r border-slate-300">
                            {t("Cement Purchases (-)", "የሲሚንቶ ግዢ (-)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {formatNumber(report.cementPurchases.totalBags)} {t("bags", "ከረጢት")} (
                            {report.cementPurchases.totalQuintals.toFixed(1)} {t("Qtl", "ኩንታል")})
                          </td>
                          <td className="p-1.5 text-right font-mono">
                            -{formatExactCurrency(profitLoss.cementPurchaseCost)}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-semibold border-r border-slate-300">
                            {t("Pumice Purchases (-)", "የፑምሚስ ግዢ (-)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {formatNumber(report.pumicePurchases.totalTrips)}{" "}
                            {report.pumicePurchases.totalTrips === 1
                              ? t("trip", "መኪና")
                              : t("trips", "መኪናዎች")}
                          </td>
                          <td className="p-1.5 text-right font-mono">
                            -{formatExactCurrency(profitLoss.pumicePurchaseCost)}
                          </td>
                        </tr>
                        {profitLoss.otherMaterialPurchaseCost > 0 && (
                          <tr>
                            <td className="p-1.5 font-semibold border-r border-slate-300">
                              {t("Other Materials (-)", "ሌሎች ጥሬ ዕቃዎች (-)")}
                            </td>
                            <td className="p-1.5 font-mono border-r border-slate-300">
                              {report.otherMaterialPurchases.deliveriesCount}{" "}
                              {t("deliveries", "ማድረሻዎች")}
                            </td>
                            <td className="p-1.5 text-right font-mono">
                              -{formatExactCurrency(profitLoss.otherMaterialPurchaseCost)}
                            </td>
                          </tr>
                        )}
                        <tr>
                          <td className="p-1.5 font-semibold border-r border-slate-300">
                            {t("Labour Payments (-)", "የጉልበት ክፍያ (-)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {report.labourPayments.paymentsCount} {t("payroll entries", "የክፍያ መዝገቦች")}
                          </td>
                          <td className="p-1.5 text-right font-mono">
                            -{formatExactCurrency(profitLoss.labourCost)}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-semibold border-r border-slate-300">
                            {t("Factory Expenses (-)", "የፋብሪካ ወጪዎች (-)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {report.expenses.count} {t("expense entries", "የወጪ መዝገቦች")}
                          </td>
                          <td className="p-1.5 text-right font-mono">
                            -{formatExactCurrency(profitLoss.expenseCost)}
                          </td>
                        </tr>
                        {profitLoss.vatPurchaseCost > 0 && (
                          <tr>
                            <td className="p-1.5 font-semibold border-r border-slate-300">
                              {t("VAT Purchases (-)", "የቫት ግዢዎች (-)")}
                            </td>
                            <td className="p-1.5 font-mono border-r border-slate-300">
                              {report.vatPurchases.paidCount} {t("paid VAT purchases", "የተከፈሉ የቫት ግዢዎች")}
                            </td>
                            <td className="p-1.5 text-right font-mono">
                              -{formatExactCurrency(profitLoss.vatPurchaseCost)}
                            </td>
                          </tr>
                        )}
                        <tr>
                          <td className="p-1.5 font-semibold border-r border-slate-300">
                            {t("Government Tax (-)", "የመንግስት ታክስ (-)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {report.taxSettlements.count} {t("tax payments", "የታክስ ክፍያዎች")}
                          </td>
                          <td className="p-1.5 text-right font-mono">
                            -{formatExactCurrency(profitLoss.taxCost)}
                          </td>
                        </tr>
                      </tbody>
                      <tfoot className="border-t-2 border-slate-900 font-black">
                        <tr>
                          <td colSpan={2} className="p-1.5 uppercase border-r border-slate-300">
                            {profitLoss.isProfit ? periodLabels.tfootProfit : periodLabels.tfootLoss}
                          </td>
                          <td className="p-1.5 text-right font-mono">
                            {profitLoss.netProfitLoss >= 0 ? "+" : "-"}
                            {formatExactCurrency(Math.abs(profitLoss.netProfitLoss))}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* 2. Company Outstanding Balances & Cash/Transfer Received */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {periodLabels.s2Title}
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <tbody>
                        <tr className="border-b border-slate-300">
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Customer Receivables", "የደንበኞች ቀሪ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {formatExactCurrency(outstandingTotal)}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Supplier Payables", "የአቅራቢዎች ዕዳ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {formatExactCurrency(totalSupplierPayablesAllTime)}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Cash Received", "በጥሬ ገንዘብ የተሰበሰበ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {formatExactCurrency(report.sales.cashCollected)}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Transfer Received", "በባንክ ዝውውር የተሰበሰበ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {formatExactCurrency(report.sales.transferCollected)} ({t("Total", "ድምር")}:{" "}
                            {formatExactCurrency(report.sales.totalCollected)})
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="grid grid-cols-2 gap-2">
                      {customerOutstandingList.length > 0 && (
                        <table className="w-full text-[11px] border border-slate-900">
                          <thead className="border-b border-slate-900 font-black uppercase text-[10px]">
                            <tr>
                              <th className="p-1.5 text-left border-r border-slate-300">
                                {t("Customer Name", "የደንበኛ ስም")}
                              </th>
                              <th className="p-1.5 text-right">{t("Total Balance", "ጠቅላላ ቀሪ ሒሳብ")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-300">
                            {customerOutstandingList.map((c) => (
                              <tr key={`p-cust-${c.id}`}>
                                <td className="p-1.5 font-bold border-r border-slate-300">
                                  {c.name}
                                </td>
                                <td className="p-1.5 text-right font-mono font-bold">
                                  {formatExactCurrency(c.balance)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}

                      {vendorOutstandingList.length > 0 && (
                        <table className="w-full text-[11px] border border-slate-900">
                          <thead className="border-b border-slate-900 font-black uppercase text-[10px]">
                            <tr>
                              <th className="p-1.5 text-left border-r border-slate-300">
                                {t("Supplier Name", "የአቅራቢ ስም")}
                              </th>
                              <th className="p-1.5 text-right">{t("Total Balance", "ጠቅላላ ቀሪ ዕዳ")}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-300">
                            {vendorOutstandingList.map((v, idx) => (
                              <tr key={`p-vend-${idx}`}>
                                <td className="p-1.5 font-bold border-r border-slate-300">{v.name}</td>
                                <td className="p-1.5 text-right font-mono font-bold">
                                  {formatExactCurrency(v.balance)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>

                  {/* 3. Unit Economics & Selling Price Profitability */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {t(
                        "3. Unit Economics, Cost / Block & Selling Price Check",
                        "3. የአንድ ብሎክ ወጪ እና የሽያጭ ዋጋ ትርፋማነት"
                      )}
                    </h2>
                    <div className="p-2 border border-slate-900 text-xs space-y-1">
                      <p className="font-black uppercase">
                        {t("Verdict", "ውጤት")}:{" "}
                        {unitEconomics.isSellingPriceProfitable === true
                          ? `${t("PROFITABLE", "አትራፊ ነው")} (+${formatExactCurrency(unitEconomics.profitPerBlock || 0)}/${blkUnit} · ${unitEconomics.sellingPriceMarginPct?.toFixed(1)}% ${t("margin", "ትርፍ")})`
                          : unitEconomics.isSellingPriceProfitable === false
                          ? `${t("NOT PROFITABLE", "አትራፊ አይደለም")} (-${formatExactCurrency(Math.abs(unitEconomics.profitPerBlock || 0))}/${blkUnit} ${t("below cost", "ከወጪ በታች")})`
                          : t("PENDING DATA", "መረጃ በመጠበቅ ላይ")}
                      </p>
                      <p className="font-mono">
                        {t("Avg Selling Price", "አማካይ የሽያጭ ዋጋ")}:{" "}
                        <strong>
                          {unitEconomics.avgSellingPrice !== null
                            ? formatExactCurrency(unitEconomics.avgSellingPrice)
                            : "—"}
                        </strong>{" "}
                        | {t("Total Cost / Block", "ጠቅላላ ወጪ / ብሎክ")}:{" "}
                        <strong>
                          {unitEconomics.totalCostPerBlock !== null
                            ? formatExactCurrency(unitEconomics.totalCostPerBlock)
                            : "—"}
                        </strong>{" "}
                        | {t("Break-Even", "ያለኪሳራ መሸጫ")}:{" "}
                        <strong>
                          {unitEconomics.breakEvenSellingPrice !== null
                            ? formatExactCurrency(unitEconomics.breakEvenSellingPrice)
                            : "—"}
                        </strong>{" "}
                        | {t("20% Target", "የ20% ትርፍ ዒላማ")}:{" "}
                        <strong>
                          {unitEconomics.targetPrice20PctMargin !== null
                            ? formatExactCurrency(unitEconomics.targetPrice20PctMargin)
                            : "—"}
                        </strong>
                      </p>
                    </div>
                    <table className="w-full text-xs border border-slate-900">
                      <tbody>
                        <tr className="border-b border-slate-300">
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("1 Trip Pumice Produces", "1 መኪና ፑምሚስ የሚያመርተው")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {unitEconomics.blocksPerPumiceTrip !== null
                              ? `${formatNumber(Math.round(unitEconomics.blocksPerPumiceTrip))} ${blkUnit}`
                              : "—"}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Pumice Cost / Block", "የፑምሚስ ወጪ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {unitEconomics.pumiceCostPerBlock !== null
                              ? formatExactCurrency(unitEconomics.pumiceCostPerBlock)
                              : "—"}
                          </td>
                        </tr>
                        <tr className="border-b border-slate-300">
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Cement Usage / Block", "የሲሚንቶ አጠቃቀም / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {unitEconomics.cementBagsPerBlock !== null
                              ? `${unitEconomics.cementBagsPerBlock.toFixed(3)} ${t("bags", "ከረጢት")} (${unitEconomics.cementKgPerBlock?.toFixed(2)} ${t("kg", "ኪ.ግ")})`
                              : "—"}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Cement Cost / Block", "የሲሚንቶ ወጪ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {unitEconomics.cementCostPerBlock !== null
                              ? formatExactCurrency(unitEconomics.cementCostPerBlock)
                              : "—"}
                          </td>
                        </tr>
                        <tr className="border-b border-slate-300">
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Labour / Block", "የጉልበት ወጪ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {unitEconomics.labourPerBlock !== null
                              ? formatExactCurrency(unitEconomics.labourPerBlock)
                              : "—"}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Salary / Block", "የቢሮ ደመወዝ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {unitEconomics.officeAdminSalaryPerBlock !== null
                              ? formatExactCurrency(unitEconomics.officeAdminSalaryPerBlock)
                              : "—"}
                          </td>
                        </tr>
                        <tr className="border-b border-slate-300">
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Electricity / Block", "የኤሌክትሪክ ወጪ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {unitEconomics.electricityPerBlock !== null
                              ? formatExactCurrency(unitEconomics.electricityPerBlock)
                              : "—"}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Land Rent / Block", "የመሬት ኪራይ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {unitEconomics.landRentPerBlock !== null
                              ? formatExactCurrency(unitEconomics.landRentPerBlock)
                              : "—"}
                          </td>
                        </tr>
                        <tr className="border-b border-slate-300">
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Expense / Block", "ሌላ ወጪ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {unitEconomics.expensePerBlock !== null
                              ? formatExactCurrency(unitEconomics.expensePerBlock)
                              : "—"}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Tax / Block", "ታክስ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {unitEconomics.taxPerBlock !== null
                              ? formatExactCurrency(unitEconomics.taxPerBlock)
                              : "—"}
                          </td>
                        </tr>
                        <tr className="border-b border-slate-300">
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Total Cost / Block", "ጠቅላላ ወጪ / ብሎክ")}
                          </td>
                          <td className="p-1.5 font-mono font-black border-r border-slate-400">
                            {unitEconomics.totalCostPerBlock !== null
                              ? formatExactCurrency(unitEconomics.totalCostPerBlock)
                              : "—"}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Avg Selling Price (Sales)", "አማካይ የሽያጭ ዋጋ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {unitEconomics.avgSellingPrice !== null
                              ? formatExactCurrency(unitEconomics.avgSellingPrice)
                              : "—"}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Break-Even Price", "ያለኪሳራ መሸጫ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold border-r border-slate-400">
                            {unitEconomics.breakEvenSellingPrice !== null
                              ? formatExactCurrency(unitEconomics.breakEvenSellingPrice)
                              : "—"}
                          </td>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Target Price (20% Margin)", "የ20% ትርፍ ዒላማ")}
                          </td>
                          <td className="p-1.5 font-mono font-bold">
                            {unitEconomics.targetPrice20PctMargin !== null
                              ? formatExactCurrency(unitEconomics.targetPrice20PctMargin)
                              : "—"}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* 4. Period-over-Period Comparison */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {periodLabels.s4Title} ({t("vs", "ከ")}{" "}
                      {formatDate(comparison.previousWeekStart)} –{" "}
                      {formatDate(comparison.previousWeekEnd)})
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Metric", "መለኪያ")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {periodLabels.thisCol}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {periodLabels.prevShort}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Change", "ልዩነት")}
                          </th>
                          <th className="p-1.5 text-center">{t("Status", "ሁኔታ")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {comparison.metrics.map((m) => (
                          <tr key={`print-wow-${m.key}`}>
                            <td className="p-1.5 font-bold border-r border-slate-300">
                              {lang === "am" ? m.labelAm || m.label : m.label}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold border-r border-slate-300">
                              {formatMetricValue(m.currentValue, m.unitKind)}
                            </td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {formatMetricValue(m.previousValue, m.unitKind)}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold border-r border-slate-300">
                              {formatMetricDelta(m)}
                            </td>
                            <td className="p-1.5 text-center font-black uppercase text-[10px]">
                              {statusBadgeLabel(m.status)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 5. Cost Minimization Methods */}
                  {report.costMinimization.tips.length > 0 && (
                    <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                      <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                        {t("5. Cost Minimization Methods", "5. ወጪን የመቀነሻ ዘዴዎች")}
                        {report.costMinimization.topCostDriver
                          ? ` (${t("Top Driver", "ዋናው የወጪ ምንጭ")}: ${
                              lang === "am"
                                ? report.costMinimization.topCostDriver.labelAm ||
                                  report.costMinimization.topCostDriver.label
                                : report.costMinimization.topCostDriver.label
                            } ${report.costMinimization.topCostDriver.sharePct.toFixed(1)}%)`
                          : ""}
                      </h2>
                      <div className="border border-slate-900 divide-y divide-slate-300 text-xs">
                        {report.costMinimization.tips.map((tip, idx) => (
                          <div key={`print-tip-${idx}`} className="p-1.5">
                            <span className="font-black uppercase">
                              {lang === "am" ? tip.titleAm || tip.title : tip.title}
                            </span>{" "}
                            <span className="font-mono font-bold">
                              ({lang === "am" ? tip.impactAm || tip.impact : tip.impact})
                            </span>
                            : {lang === "am" ? tip.actionAm || tip.action : tip.action}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 6. Production */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {t("6. Production", "6. ምርት")} ({formatNumber(report.production.goodBlocks)}{" "}
                      {t("good", "ጤናማ")} / {formatNumber(report.production.brokenBlocks)}{" "}
                      {t("broken", "የተሰበሩ")} · {formatNumber(report.production.cementBagsUsed)}{" "}
                      {t("cement bags", "ከረጢት ሲሚንቶ")})
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("HCB Type", "የብሎኬት ዓይነት")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Panels", "ፓኔል")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Good", "ጤናማ")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Broken", "የተሰበረ")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Cement (Bags)", "ሲሚንቶ (ከረጢት)")}
                          </th>
                          <th className="p-1.5 text-right">{t("Blk/Bag", "ብሎክ/ከረጢት")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {report.production.byType.map((row) => (
                          <tr key={`p-prod-${row.hcbTypeId}`}>
                            <td className="p-1.5 font-bold border-r border-slate-300">{row.code}</td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {formatNumber(row.panels)}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold border-r border-slate-300">
                              {formatNumber(row.goodBlocks)}
                            </td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {formatNumber(row.brokenBlocks)}
                            </td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {formatNumber(row.cementBagsUsed)}
                            </td>
                            <td className="p-1.5 text-right font-mono">
                              {row.blocksPerBag.toFixed(1)}
                            </td>
                          </tr>
                        ))}
                        {report.production.byType.length === 0 && (
                          <tr>
                            <td colSpan={6} className="p-2 text-center">
                              {t(
                                `No production batches recorded ${periodLabels.thisPeriodPhrase}.`,
                                `${periodLabels.thisPeriodPhrase} ምንም ምርት አልተመዘገበም።`
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* 7. Sales & Collections */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {t("7. Sales & Collections", "7. ሽያጭ እና የተሰበሰበ ገቢ")} (
                      {formatNumber(report.sales.blocksSold)} {t("blocks", "ብሎኬቶች")} ·{" "}
                      {formatExactCurrency(report.sales.totalRevenue)} · {t("Collected", "የተሰበሰበ")}:{" "}
                      {formatExactCurrency(report.sales.totalCollected)})
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("HCB Type", "የብሎኬት ዓይነት")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Blocks Sold", "የተሸጠ ብሎኬት")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Total Revenue", "ጠቅላላ ገቢ")}
                          </th>
                          <th className="p-1.5 text-right">
                            {t("Avg Price / Blk", "አማካይ ዋጋ / ብሎክ")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {report.sales.byType.map((row) => (
                          <tr key={`p-sale-${row.hcbTypeId}`}>
                            <td className="p-1.5 font-bold border-r border-slate-300">{row.code}</td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {formatNumber(row.blocksSold)}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold border-r border-slate-300">
                              {formatExactCurrency(row.revenue)}
                            </td>
                            <td className="p-1.5 text-right font-mono">
                              {formatExactCurrency(row.avgSellingPrice)}
                            </td>
                          </tr>
                        ))}
                        {report.sales.byType.length === 0 && (
                          <tr>
                            <td colSpan={4} className="p-2 text-center">
                              {t(
                                `No sales recorded ${periodLabels.thisPeriodPhrase}.`,
                                `${periodLabels.thisPeriodPhrase} ምንም ሽያጭ አልተመዘገበም።`
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* 8. Cement Purchases */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {t("8. Cement Purchases", "8. የሲሚንቶ ግዢ")} (
                      {formatNumber(report.cementPurchases.totalBags)} {t("bags", "ከረጢት")} ·{" "}
                      {formatExactCurrency(report.cementPurchases.totalCost)})
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Date", "ቀን")}
                          </th>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Supplier", "አቅራቢ")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Quantity", "መጠን")}
                          </th>
                          <th className="p-1.5 text-right">{t("Cost (ETB)", "ወጪ (ብር)")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {report.cementPurchases.records.map((m) => (
                          <tr key={`p-cem-${m.id}`}>
                            <td className="p-1.5 font-mono border-r border-slate-300">
                              {formatDateWithDay(m.date)}
                            </td>
                            <td className="p-1.5 font-bold border-r border-slate-300">
                              {m.supplier_name}
                            </td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {formatNumber(m.quantity)} {m.unit}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold">
                              {formatExactCurrency(m.total_price)}
                            </td>
                          </tr>
                        ))}
                        {report.cementPurchases.records.length === 0 && (
                          <tr>
                            <td colSpan={4} className="p-2 text-center">
                              {t(
                                `No cement purchases recorded ${periodLabels.thisPeriodPhrase}.`,
                                `${periodLabels.thisPeriodPhrase} ምንም የሲሚንቶ ግዢ አልተመዘገበም።`
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* 9. Pumice Purchases */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {t("9. Pumice Purchases", "9. የፑምሚስ ግዢ")} (
                      {formatNumber(report.pumicePurchases.totalTrips)}{" "}
                      {report.pumicePurchases.totalTrips === 1
                        ? t("trip", "መኪና")
                        : t("trips", "መኪናዎች")}{" "}
                      · {formatExactCurrency(report.pumicePurchases.totalCost)})
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Machine / Destination", "ማሽን / መድረሻ")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Trips", "መኪና")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Total Cost", "ጠቅላላ ወጪ")}
                          </th>
                          <th className="p-1.5 text-right">{t("Balance Due", "ቀሪ ዕዳ")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {report.pumicePurchases.byMachine.map((row) => (
                          <tr key={`p-pum-${row.machineId}`}>
                            <td className="p-1.5 font-bold border-r border-slate-300">{row.label}</td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {formatNumber(row.trips)}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold border-r border-slate-300">
                              {formatExactCurrency(row.totalCost)}
                            </td>
                            <td className="p-1.5 text-right font-mono">
                              {formatExactCurrency(row.balanceDue)}
                            </td>
                          </tr>
                        ))}
                        {report.pumicePurchases.byMachine.length === 0 && (
                          <tr>
                            <td colSpan={4} className="p-2 text-center">
                              {t(
                                `No pumice purchases recorded ${periodLabels.thisPeriodPhrase}.`,
                                `${periodLabels.thisPeriodPhrase} ምንም የፑምሚስ ግዢ አልተመዘገበም።`
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* 10. Labour Payments */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {t("10. Labour Payments", "10. የጉልበት ክፍያ")} (
                      {formatExactCurrency(report.labourPayments.totalAmount)})
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Labour Category", "የስራ መደብ")}
                          </th>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Details / Operator Names", "ዝርዝር / የኦፕሬተሮች ስም")}
                          </th>
                          <th className="p-1.5 text-right">{t("Amount (ETB)", "መጠን (ብር)")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Produce / Press Panels", "ብሎኬት ማምረት (ፓኔል)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">—</td>
                          <td className="p-1.5 text-right font-mono font-bold">
                            {formatExactCurrency(report.labourPayments.producePanelAmount)}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Operators (Machine & Mixer)", "ኦፕሬተሮች (ማሽን እና ሚክሰር)")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {operatorNamesLabel || "—"}
                          </td>
                          <td className="p-1.5 text-right font-mono font-bold">
                            {formatExactCurrency(report.labourPayments.operatorsAmount)}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("HCB Loading", "ብሎኬት መጫን")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">—</td>
                          <td className="p-1.5 text-right font-mono font-bold">
                            {formatExactCurrency(report.labourPayments.loadingAmount)}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Cement Unloading", "ሲሚንቶ ማውረድ")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">—</td>
                          <td className="p-1.5 text-right font-mono font-bold">
                            {formatExactCurrency(report.labourPayments.unloadingAmount)}
                          </td>
                        </tr>
                        <tr>
                          <td className="p-1.5 font-bold border-r border-slate-300">
                            {t("Panel Guy & Other Labour", "የፓኔል ሰራተኛ እና ሌላ ጉልበት")}
                          </td>
                          <td className="p-1.5 font-mono border-r border-slate-300">
                            {labourByWorker.length > 0
                              ? labourByWorker
                                  .map((w) => `${w.workerName}: ${formatExactCurrency(w.totalAmount)}`)
                                  .join(" · ")
                              : "—"}
                          </td>
                          <td className="p-1.5 text-right font-mono font-bold">
                            {formatExactCurrency(report.labourPayments.otherAmount)}
                          </td>
                        </tr>
                      </tbody>
                      <tfoot className="border-t-2 border-slate-900 font-black">
                        <tr>
                          <td colSpan={2} className="p-1.5 uppercase border-r border-slate-300">
                            {t("Total Labour", "ጠቅላላ የጉልበት ክፍያ")} (
                            {report.labourPayments.paymentsCount} {t("records", "መዝገቦች")})
                          </td>
                          <td className="p-1.5 text-right font-mono">
                            {formatExactCurrency(report.labourPayments.totalAmount)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* 11. Factory Expenses */}
                  <div className="space-y-1.5 print:break-inside-avoid print:break-after-auto">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-950">
                      {t("11. Factory Expenses", "11. የፋብሪካ ወጪዎች")} (
                      {formatExactCurrency(report.expenses.totalAmount)})
                    </h2>
                    <table className="w-full text-xs border border-slate-900">
                      <thead className="border-b-2 border-slate-900 font-black uppercase text-[10px]">
                        <tr>
                          <th className="p-1.5 text-left border-r border-slate-300">
                            {t("Expense Category", "የወጪ ዓይነት")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Entries", "ብዛት")}
                          </th>
                          <th className="p-1.5 text-right border-r border-slate-300">
                            {t("Total (ETB)", "ድምር (ብር)")}
                          </th>
                          <th className="p-1.5 text-right">{t("Share", "ድርሻ")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300">
                        {report.expenses.byCategory.map((cat) => (
                          <tr key={`p-exp-${cat.category}`}>
                            <td className="p-1.5 font-bold border-r border-slate-300">
                              {cat.category}
                            </td>
                            <td className="p-1.5 text-right font-mono border-r border-slate-300">
                              {cat.count}
                            </td>
                            <td className="p-1.5 text-right font-mono font-bold border-r border-slate-300">
                              {formatExactCurrency(cat.total)}
                            </td>
                            <td className="p-1.5 text-right font-mono">
                              {cat.sharePct.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                        {report.expenses.byCategory.length === 0 && (
                          <tr>
                            <td colSpan={4} className="p-2 text-center">
                              {t(
                                `No expenses recorded ${periodLabels.thisPeriodPhrase}.`,
                                `${periodLabels.thisPeriodPhrase} ምንም ወጪ አልተመዘገበም።`
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Signature Footer */}
                  <div className="pt-3 border-t-2 border-slate-900 grid grid-cols-2 gap-6 text-[11px] text-slate-800 print:break-inside-avoid">
                    <div>
                      <p className="font-bold text-slate-950 uppercase">
                        {t("Prepared By", "ያዘጋጀው")} (
                        {lang === "am" && company?.company_name_am ? company.company_name_am : companyName})
                      </p>
                      <div className="h-8 border-b border-dashed border-slate-600 w-full mt-2" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-950 uppercase">
                        {t("Approved / Reviewed By", "ያረጋገጠው / የፈቀደው")}
                      </p>
                      <div className="h-8 border-b border-dashed border-slate-600 w-full mt-2" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
