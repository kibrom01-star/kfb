import React, { useState, useMemo, useEffect, useCallback } from "react";
import { useData } from "../../context/DataContext";
import {
  formatCurrency,
  formatNumber,
  todayISO,
  isoDate,
  getShortDayName,
  normalizeEntityKey,
  normalizeEntityName,
  chooseBetterDisplayCase,
} from "../../lib/format";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { notifySuccess, notifyError } from "../../lib/notify";
import type { LabourPayment, LabourPaymentBreakdownItem, PaymentMethod } from "../../types";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import { Pagination } from "../common/Pagination";
import { useShortcutNew } from "../../lib/shortcuts";
import { sortByDateOrder, type DateSortOrder } from "../../lib/dateSort";
import { getNextLabourVoucherCode } from "../../lib/receiptOrder";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { formatEthiopianDate } from "../../lib/ethiopianCalendar";

export interface LoaderBreakdown {
  name: string;
  quantity: number;
}

export interface LabourRowItem {
  id: string;
  category:
    | "panel_production"
    | "panel_guy"
    | "machine_operator"
    | "mixer_operator"
    | "loading"
    | "cement_unloading"
    | "office_admin"
    | "other";
  machine_id?: string;
  type: string;
  quantity: number;
  unit: string;
  rate: number;
  autoPulled: boolean;
  isCustom?: boolean;
  subtext?: string;
  loadedBy?: string;
  loaderBreakdowns?: LoaderBreakdown[];
}

// Helper to get strict Sunday to Saturday range for any reference date
export function getSundayToSaturday(referenceDate: Date = new Date()): { start: string; end: string } {
  const d = new Date(referenceDate);
  const day = d.getDay(); // 0 is Sunday, 1 is Monday, ..., 6 is Saturday
  const sunday = new Date(d);
  sunday.setDate(d.getDate() - day);
  sunday.setHours(0, 0, 0, 0);

  const saturday = new Date(sunday);
  saturday.setDate(sunday.getDate() + 6);
  saturday.setHours(23, 59, 59, 999);

  return {
    start: isoDate(sunday),
    end: isoDate(saturday),
  };
}


export function LabourPayrollView() {
  const {
    labourPayments,
    addLabourPayment,
    deleteLabourPayment,
    productions,
    sales,
    orders = [],
    materialPurchases,
    machines,
    labourRates,
    updateLabourRate,
    addLabourRate,
    deleteLabourRate,
    resetLabourRatesToDefault,
    updateMachine,
  } = useData();

  // Strict Sunday to Saturday week range
  const currentWeek = useMemo(() => getSundayToSaturday(new Date()), []);
  const [weekStart, setWeekStart] = useState(currentWeek.start);
  const [weekEnd, setWeekEnd] = useState(currentWeek.end);

  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const nextAutoVoucherNo = useMemo(
    () => getNextLabourVoucherCode(labourPayments),
    [labourPayments]
  );
  const [voucherNoInput, setVoucherNoInput] = useState(nextAutoVoucherNo);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteRateId, setDeleteRateId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"payroll" | "rates">("payroll");
  const [payrollDateSortOrder, setPayrollDateSortOrder] = useState<DateSortOrder>("desc");
  const [pastPage, setPastPage] = useState(1);
  const pastPageSize = 50;

  useEffect(() => {
    setVoucherNoInput(nextAutoVoucherNo);
  }, [nextAutoVoucherNo]);

  const sortedLabourPayments = useMemo(
    () =>
      sortByDateOrder(
        labourPayments,
        (p) => p.week_start || p.date,
        payrollDateSortOrder,
        (p) => p.created_at
      ),
    [labourPayments, payrollDateSortOrder]
  );

  const pastTotalPages = Math.max(1, Math.ceil(sortedLabourPayments.length / pastPageSize));
  const safePastPage = Math.min(pastPage, pastTotalPages);
  const paginatedLabourPayments = sortedLabourPayments.slice(
    (safePastPage - 1) * pastPageSize,
    safePastPage * pastPageSize
  );

  // Popup state to view saved weekly payment details with the eye icon
  const [viewPayment, setViewPayment] = useState<LabourPayment | null>(null);

  // Allow unlocking for manual adjustments if needed (default locked since auto-pulled)
  const [isEditable, setIsEditable] = useState(false);

  // Standard rates tab editing
  const [rateEdits, setRateEdits] = useState<Record<string, number>>({});
  const [isAddingRateModal, setIsAddingRateModal] = useState(false);
  const [newCustomType, setNewCustomType] = useState("");
  const [newCustomUnit, setNewCustomUnit] = useState("");
  const [newCustomAmount, setNewCustomAmount] = useState("");
  const [newCustomDesc, setNewCustomDesc] = useState("");

  // Machine Operator rates editing state
  const [machineEdits, setMachineEdits] = useState<
    Record<
      string,
      {
        operator_name: string;
        machine_operator_rate: number;
        mixer_operator_name: string;
        mixer_operator_rate: number;
      }
    >
  >({});

  const getMachineEditState = useCallback(
    (m: (typeof machines)[0]) => {
      return (
        machineEdits[m.id] ?? {
          operator_name: m.operator_name || "",
          machine_operator_rate: m.machine_operator_rate ?? 2800,
          mixer_operator_name: m.mixer_operator_name || "",
          mixer_operator_rate: m.mixer_operator_rate ?? 2500,
        }
      );
    },
    [machineEdits]
  );

  const handleSaveMachineRates = (machineId: string) => {
    const m = machines.find((item) => item.id === machineId);
    if (!m) return;
    const current = getMachineEditState(m);
    updateMachine(machineId, {
      machine_operator_rate: Math.max(0, Number(current.machine_operator_rate) || 0),
      mixer_operator_rate: Math.max(0, Number(current.mixer_operator_rate) || 0),
      operator_name: current.operator_name.trim(),
      mixer_operator_name: current.mixer_operator_name.trim(),
    });
    notifySuccess(`Operator rates for ${m.code} (${m.name}) updated successfully.`);
  };

  // Lookup rate from LabourRates with fallback
  const getRate = useCallback(
    (keyword: string, fallback: number): number => {
      const found = labourRates.find((r) =>
        r.rate_type.toLowerCase().includes(keyword.toLowerCase())
      );
      return found ? Number(found.rate_amount) : fallback;
    },
    [labourRates]
  );

  // State of all rows in the Weekly Labour Summary table
  const [rows, setRows] = useState<LabourRowItem[]>([]);

  // Shift week by +/- 7 days (always Sunday to Saturday)
  const shiftWeek = (direction: -1 | 1) => {
    const currentSunday = new Date(weekStart + "T00:00:00");
    currentSunday.setDate(currentSunday.getDate() + direction * 7);
    const newRange = getSundayToSaturday(currentSunday);
    setWeekStart(newRange.start);
    setWeekEnd(newRange.end);
  };

  // Reset to this week (Sunday to Saturday)
  const resetToThisWeek = () => {
    const range = getSundayToSaturday(new Date());
    setWeekStart(range.start);
    setWeekEnd(range.end);
  };

  // When weekStart date picker changes, automatically align week to Sunday-Saturday
  const handleWeekStartChange = (val: string) => {
    if (!val) return;
    const pickedDate = new Date(val + "T00:00:00");
    const range = getSundayToSaturday(pickedDate);
    setWeekStart(range.start);
    setWeekEnd(range.end);
  };

  // Calculate and auto-pull all quantities and rates from their corresponding screens
  const calculateLabourData = useCallback(() => {
    // 1. Productions in the selected Sunday-to-Saturday week
    const weekProductions = productions.filter(
      (p) => p.date && p.date >= weekStart && p.date <= weekEnd
    );

    const producePanelRate = getRate("Produce Panel", 10.0);

    // 2. Machine 1 Panel Guy logic: "panel guy paid by worked days in the week for machine 1, with half-day deduction if daily M1 cement bags < 25"
    const m1 = machines.find((m) => m.code === "M1" || m.id === "m-1") || machines[0];
    const m1Productions = weekProductions.filter((p) => m1 && p.machine_id === m1.id);

    const m1DaysMap = new Map<string, number>();
    m1Productions.forEach((p) => {
      const dt = p.date;
      const bags = Number(p.cement_bags_used) || 0;
      m1DaysMap.set(dt, (m1DaysMap.get(dt) || 0) + bags);
    });

    const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const getShortDayLabel = (isoDate: string): string => {
      const parts = isoDate.split("-");
      if (parts.length === 3) {
        const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        if (!isNaN(d.getTime())) {
          return SHORT_DAYS[d.getDay()];
        }
      }
      return isoDate;
    };

    let panelGuyEffectiveDays = 0;
    const panelGuyDayNotes: string[] = [];
    Array.from(m1DaysMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([dt, bags]) => {
        const dayLabel = getShortDayLabel(dt);
        if (bags < 25) {
          panelGuyEffectiveDays += 0.5;
          panelGuyDayNotes.push(`${dayLabel}: ${bags} bags (<25 → 0.5d)`);
        } else {
          panelGuyEffectiveDays += 1.0;
          panelGuyDayNotes.push(`${dayLabel}: ${bags} bags (≥25 → 1.0d)`);
        }
      });
    const panelGuyDailyRate = getRate("Panel Guy", 350.0);

    // 3. HCB Loading: blocks sold in week where loading was by factory labour
    const weekSales = sales.filter((s) => s.date && s.date >= weekStart && s.date <= weekEnd);
    const loadedWeekSales = weekSales.filter((s) => s.loading_status !== "Not Loaded by Labour");
    const hcbLoadingRate = getRate("HCB Loading", 0.7);

    // Build per-loader breakdown by quantity (case-insensitive & space-normalized)
    const loaderQtyMap = new Map<string, { displayName: string; qty: number }>();
    const addLoaderQty = (rawName: string | undefined, qty: number) => {
      if (qty <= 0) return;
      const name = normalizeEntityName(rawName) || "By Crew";
      const key = normalizeEntityKey(name);
      const existing = loaderQtyMap.get(key);
      if (!existing) {
        loaderQtyMap.set(key, { displayName: name, qty });
      } else {
        existing.displayName = chooseBetterDisplayCase(existing.displayName, name);
        existing.qty += qty;
      }
    };

    loadedWeekSales.forEach((s) => {
      const qty = Number(s.quantity) || 0;
      let loaderName = s.loaded_by?.trim();
      if (!loaderName) {
        // Check if linked to an order dispatch with loaded_by
        for (const o of orders) {
          const matchedDisp = (o.dispatches || []).find(
            (d) => d.created_sale_id === s.id || d.sale_invoice_no === s.invoice_no
          );
          if (matchedDisp?.loaded_by?.trim()) {
            loaderName = matchedDisp.loaded_by.trim();
            break;
          }
        }
      }
      addLoaderQty(loaderName, qty);
    });

    // Also check any standalone dispatches in this week not already represented in sales
    let standaloneDispatchQty = 0;
    orders.forEach((o) => {
      (o.dispatches || []).forEach((d) => {
        if (d.date >= weekStart && d.date <= weekEnd && d.loading_status !== "Not Loaded by Labour") {
          const alreadyInSales = sales.some(
            (s) => s.id === d.created_sale_id || s.invoice_no === d.sale_invoice_no
          );
          if (!alreadyInSales) {
            const dQty = Number(d.quantity) || 0;
            standaloneDispatchQty += dQty;
            addLoaderQty(d.loaded_by, dQty);
          }
        }
      });
    });

    const totalLoadedBlocks =
      loadedWeekSales.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0) + standaloneDispatchQty;

    const loaderBreakdowns: LoaderBreakdown[] = Array.from(loaderQtyMap.values())
      .map(({ displayName, qty }) => ({ name: displayName, quantity: qty }))
      .sort((a, b) => b.quantity - a.quantity);

    const loadedByStr = loaderBreakdowns.map((lb) => lb.name).join(", ") || "By Crew";

    // 4. Cement Unloading: cement purchases in week with unloaded_by_labour !== false
    const weekCementPurchases = materialPurchases.filter(
      (m) =>
        m.date &&
        m.date >= weekStart &&
        m.date <= weekEnd &&
        m.material_name.toLowerCase().includes("cement") &&
        m.unloaded_by_labour !== false
    );
    // Calculate in Quintals (if logged in Bags: bags * 0.5)
    const cementQuintals = weekCementPurchases.reduce((sum, m) => {
      const q = Number(m.quantity) || 0;
      return sum + (m.unit === "Quintals" ? q : q * 0.5);
    }, 0);
    const cementUnloadingRate = getRate("Cement Unloading", 15.0);

    // Build fresh rows with clean Type names
    const generatedRows: LabourRowItem[] = [];

    // Rows: Produce Panel by Machine (M1, M2, M3, etc.)
    machines.forEach((m) => {
      const machinePanels = weekProductions
        .filter((p) => p.machine_id === m.id)
        .reduce((sum, p) => sum + (Number(p.total_panels) || 0), 0);

      generatedRows.push({
        id: `produce-panel-${m.id}`,
        category: "panel_production",
        machine_id: m.id,
        type: `${m.code} Produce Panel`,
        quantity: machinePanels,
        unit: "Panels",
        rate: producePanelRate,
        autoPulled: true,
      });
    });

    // Row: Panel Guy
    generatedRows.push({
      id: "panel-guy-m1",
      category: "panel_guy",
      machine_id: m1?.id,
      type: "Panel Guy",
      quantity: panelGuyEffectiveDays,
      unit: "Days",
      rate: panelGuyDailyRate,
      autoPulled: true,
      subtext: panelGuyDayNotes.length > 0 ? panelGuyDayNotes.join(" | ") : undefined,
    });

    // Rows: Machine Operator & Mixer Operator for each machine
    machines.forEach((m) => {
      const machineProds = weekProductions.filter((p) => p.machine_id === m.id);
      const prodDays = new Set(machineProds.map((p) => p.date)).size;
      const machineRan = prodDays > 0;
      const opRate = m.machine_operator_rate ?? 2800;
      const fullMixerRate = m.mixer_operator_rate ?? 2500;

      // Machine Operator: always full if machine ran (>= 1 day)
      const appliedOpRate = machineRan ? opRate : 0;
      
      // Mixer Operator rule: paid full if machine ran >= 3 days, half if ran < 3 days (1-2 days)
      let appliedMixerRate = 0;
      if (prodDays >= 3) {
        appliedMixerRate = fullMixerRate;
      } else if (prodDays > 0) {
        appliedMixerRate = fullMixerRate / 2;
      }
      
      const opUnitLabel = machineRan ? `Week (${prodDays}d Run)` : "0 Days";
      const mixerUnitLabel = machineRan ? `Week (${prodDays}d Run)` : "0 Days";

      const opName = m.operator_name?.trim() || `${m.code} Operator`;
      const mixerName = m.mixer_operator_name?.trim() || `${m.code} Mixer`;

      generatedRows.push({
        id: `machine-op-${m.id}`,
        category: "machine_operator",
        machine_id: m.id,
        type: `${m.code} Operator: ${opName}`,
        quantity: machineRan ? 1 : 0,
        unit: opUnitLabel,
        rate: appliedOpRate,
        autoPulled: true,
      });

      generatedRows.push({
        id: `mixer-op-${m.id}`,
        category: "mixer_operator",
        machine_id: m.id,
        type: `${m.code} Mixer: ${mixerName}`,
        quantity: machineRan ? 1 : 0,
        unit: mixerUnitLabel,
        rate: appliedMixerRate,
        autoPulled: true,
      });
    });

    // Row: HCB Loading
    generatedRows.push({
      id: "hcb-loading",
      category: "loading",
      type: "HCB Loading",
      quantity: totalLoadedBlocks,
      unit: "Blocks",
      rate: hcbLoadingRate,
      autoPulled: true,
      loadedBy: loadedByStr,
      subtext: loadedByStr,
      loaderBreakdowns,
    });

    // Row: Cement Unloading
    generatedRows.push({
      id: "cement-unloading",
      category: "cement_unloading",
      type: "Cement Unloading",
      quantity: cementQuintals,
      unit: "Quintals",
      rate: cementUnloadingRate,
      autoPulled: true,
    });

    // Row: Office Administration Salary (amount-only optional input)
    generatedRows.push({
      id: "office-admin-salary",
      category: "office_admin",
      type: "Office Administration Salary",
      quantity: 1,
      unit: "Amount",
      rate: 0,
      autoPulled: false,
    });

    // Row: Other / General Labour
    generatedRows.push({
      id: "other-labour",
      category: "other",
      type: "Other",
      quantity: 0,
      unit: "Shift/Days",
      rate: 0.0,
      autoPulled: false,
    });

    // Preserve any user-added custom rows
    setRows((prev) => {
      const customs = prev.filter((r) => r.isCustom);
      return [...generatedRows, ...customs];
    });
  }, [weekStart, weekEnd, productions, sales, orders, materialPurchases, machines, getRate]);

  // Recalculate whenever week range or context dependencies change
  useEffect(() => {
    calculateLabourData();
  }, [calculateLabourData]);

  // Update quantity inline when manual override enabled
  const handleQuantityChange = (id: string, val: number) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, quantity: Math.max(0, val) } : r))
    );
  };

  // Update rate inline when manual override enabled
  const handleRateChange = (id: string, val: number) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, rate: Math.max(0, val) } : r))
    );
  };

  // Update description/type for custom rows
  const handleTypeChange = (id: string, val: string) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, type: val } : r))
    );
  };

  // Add custom payment row
  const handleAddCustomPayment = () => {
    const newRow: LabourRowItem = {
      id: "custom-" + Math.random().toString(36).substring(2, 9),
      category: "other",
      type: "Custom Payment / Bonus",
      quantity: 1,
      unit: "Fix",
      rate: 0,
      autoPulled: false,
      isCustom: true,
    };
    setRows((prev) => [...prev, newRow]);
  };

  useShortcutNew(() => {
    if (activeTab === "rates") {
      setIsAddingRateModal(true);
    } else {
      handleAddCustomPayment();
    }
  });

  // Delete custom payment row
  const handleDeleteCustomRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  // Total Labour cost
  const totalLabour = useMemo(() => {
    return rows.reduce(
      (sum, r) => sum + (Number(r.quantity) || 0) * (Number(r.rate) || 0),
      0
    );
  }, [rows]);

  // Save payment as ONE single row for the week with itemized breakdown
  const handleSavePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentMethod) {
      notifyError("Please select a Payment Method.");
      return;
    }
    if (totalLabour <= 0) {
      notifyError("Total labour payment must be greater than ETB 0.00 to record.");
      return;
    }

    // Build itemized breakdown of items that have quantity or total > 0
    const breakdownItems: LabourPaymentBreakdownItem[] = rows
      .filter((r) => (Number(r.quantity) || 0) > 0 && (Number(r.rate) || 0) > 0)
      .map((r) => ({
        type: r.type,
        quantity: r.quantity,
        unit: r.unit,
        rate: r.rate,
        total: r.quantity * r.rate,
        notes:
          r.loaderBreakdowns && r.loaderBreakdowns.length > 0
            ? r.loaderBreakdowns
                .map((lb) => `${lb.name}: ${formatNumber(lb.quantity)} blks · ${formatCurrency(lb.quantity * r.rate)}`)
                .join(" | ")
            : r.loadedBy
            ? `Loaded By: ${r.loadedBy}`
            : undefined,
      }));

    // Record ONE single row into labourPayments with start & end day and full items
    const voucherNo = (voucherNoInput || "").trim() || nextAutoVoucherNo;
    const success = addLabourPayment({
      date: todayISO(),
      worker_name: "Weekly Factory Labour Payroll",
      labour_rate_id: "weekly-settlement",
      labour_rate_type: `Payroll for Week (${weekStart} to ${weekEnd})`,
      quantity_or_units: 1,
      unit_rate: totalLabour,
      total_amount: totalLabour,
      payment_method: paymentMethod,
      voucher_no: voucherNo,
      notes: notes.trim() || `Weekly labour settlement for Sunday ${weekStart} to Saturday ${weekEnd}`,
      week_start: weekStart,
      week_end: weekEnd,
      items: breakdownItems,
    });

    if (success) {
      setNotes("");
      setPaymentMethod("");
      setRows((prev) =>
        prev.map((r) => (r.category === "office_admin" ? { ...r, rate: 0 } : r))
      );
    }
  };

  // Export CSV
  const handleExportCSV = () => {
    const csvRows = [
      ["Labour Type", "Quantity/Days", "Unit", "Rate (ETB)", "Total (ETB)"],
      ...rows.map((r) => [
        r.type,
        r.quantity,
        r.unit,
        r.rate.toFixed(2),
        (r.quantity * r.rate).toFixed(2),
      ]),
      ["TOTAL LABOUR", "", "", "", totalLabour.toFixed(2)],
    ];
    const csvContent = "data:text/csv;charset=utf-8," + csvRows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `weekly_labour_summary_${weekStart}_to_${weekEnd}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Save base rate changes from Rates tab
  const handleSaveRateChange = (rateId: string, newRate: number) => {
    updateLabourRate(rateId, { rate_amount: newRate });
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Page Header with Tab Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
            Labour Payment
          </h1>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setActiveTab("payroll")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeTab === "payroll"
                ? "bg-white dark:bg-slate-800 text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Weekly Labour
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("rates")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeTab === "rates"
                ? "bg-white dark:bg-slate-800 text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Standard Rates
          </button>
        </div>
      </div>

      {activeTab === "payroll" ? (
        <>
          {/* Card 1: Select Week (Sunday to Saturday) */}
          <div className="app-card p-3.5 sm:p-5 bg-white/70 dark:bg-slate-900/60 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-bold text-foreground">
                Select Week (Sunday to Saturday)
              </h2>

              {/* Week Navigation Buttons */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftWeek(-1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border/80 bg-white hover:bg-slate-50 text-[11px] font-bold text-foreground cursor-pointer"
                  title="Previous Week"
                >
                  &lt; Prev Week
                </button>
                <button
                  type="button"
                  onClick={resetToThisWeek}
                  className="px-2.5 py-1 rounded bg-primary/10 hover:bg-primary/20 text-primary text-[11px] font-bold cursor-pointer"
                >
                  This Week
                </button>
                <button
                  type="button"
                  onClick={() => shiftWeek(1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border/80 bg-white hover:bg-slate-50 text-[11px] font-bold text-foreground cursor-pointer"
                  title="Next Week"
                >
                  Next Week &gt;
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 sm:gap-4">
              <div className="flex-1 sm:max-w-xs">
                <EthiopianDateInput
                  label="Week Start (Sunday / እሁድ)"
                  value={weekStart}
                  onChange={handleWeekStartChange}
                  compact
                />
              </div>

              <div className="flex-1 sm:max-w-xs">
                <label className="block text-[11px] sm:text-xs font-semibold text-foreground mb-1.5">
                  Week End (Saturday / ቅዳሜ)
                </label>
                <div className="app-input w-full text-xs font-bold flex items-center justify-between bg-muted/40 text-slate-800">
                  <span>{formatEthiopianDate(weekEnd, "en")} E.C.</span>
                  <span className="text-[10px] font-mono text-slate-500">{weekEnd}</span>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={calculateLabourData}
                  className="inline-flex items-center justify-center rounded bg-[#111827] hover:bg-black text-white px-3.5 py-2 sm:px-4 sm:py-2.5 text-xs font-bold cursor-pointer w-full sm:w-auto"
                >
                  Calculate
                </button>
              </div>
            </div>

            {/* Selected range display */}
            <div className="pt-2 border-t border-border/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>
                Active Week:{" "}
                <span className="font-bold text-foreground">
                  Sunday {formatEthiopianDate(weekStart, "en")} E.C. — Saturday {formatEthiopianDate(weekEnd, "en")} E.C.
                </span>
                <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                  ({weekStart} – {weekEnd})
                </span>
              </span>
              <span className="text-[10px] text-emerald-700 font-bold">
                Auto-pulled from screens
              </span>
            </div>
          </div>

          {/* Card 2: Weekly Labour Summary Table */}
          <div className="app-card p-3.5 sm:p-5 bg-white space-y-3 sm:space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xs sm:text-sm font-bold text-foreground">Weekly Labour Summary</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddCustomPayment}
                  className="inline-flex items-center rounded border border-primary/30 bg-primary/10 hover:bg-primary/20 px-2.5 py-1 text-[11px] font-bold text-primary cursor-pointer"
                  title="Add custom payment row"
                >
                  + Add Payment
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditable(!isEditable)}
                  className={`inline-flex items-center rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer border ${
                    isEditable
                      ? "bg-amber-500/10 text-amber-700 border-amber-500/30"
                      : "bg-white text-muted-foreground border-border/80"
                  }`}
                  title="Toggle manual edits"
                >
                  {isEditable ? "Editing Enabled" : "Locked (Auto-Pulled)"}
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="inline-flex items-center rounded border border-border/80 bg-white hover:bg-slate-50 px-2.5 py-1 sm:px-3 sm:py-1 text-[11px] sm:text-xs font-semibold text-foreground cursor-pointer"
                >
                  Export CSV
                </button>
              </div>
            </div>

            {/* Table matching Screenshot 4 without description from type */}
            <div className="overflow-x-auto rounded border border-border/60">
              <table className="w-full text-[11px] sm:text-xs text-left">
                <thead className="bg-slate-50/70 text-muted-foreground border-b border-border/60 font-semibold">
                  <tr>
                    <th className="py-2.5 px-3 sm:py-3 sm:px-4 font-semibold">
                      Labour Type
                    </th>
                    <th className="py-2.5 px-3 sm:py-3 sm:px-4 font-semibold whitespace-nowrap">
                      Quantity/Days
                    </th>
                    <th className="py-2.5 px-3 sm:py-3 sm:px-4 font-semibold whitespace-nowrap">
                      Rate
                    </th>
                    <th className="py-2.5 px-3 sm:py-3 sm:px-4 font-semibold text-right sm:text-left whitespace-nowrap">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 text-foreground">
                  {rows.map((r) => {
                    const rowTotal = (Number(r.quantity) || 0) * (Number(r.rate) || 0);
                    return (
                      <tr
                        key={r.id}
                        className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                      >
                        {/* Labour Type - editable if custom */}
                        <td className="py-2.5 sm:py-3 px-3 sm:px-4 font-bold text-foreground text-[11px] sm:text-xs">
                          {r.isCustom ? (
                            <input
                              type="text"
                              value={r.type}
                              onChange={(e) => handleTypeChange(r.id, e.target.value)}
                              placeholder="Description..."
                              className="app-input h-10 sm:h-8 py-1.5 sm:py-1 px-2 text-base sm:text-xs font-bold min-w-[165px] w-44 sm:w-56"
                            />
                          ) : (
                            <div>
                              <span className="whitespace-nowrap">{r.type}</span>
                              {r.category === "panel_guy" && r.subtext && (
                                <div className="text-[10px] font-medium text-amber-700 dark:text-amber-400 mt-0.5">
                                  {r.subtext}
                                </div>
                              )}
                              {r.category === "loading" && (
                                <div className="text-[10px] font-medium text-muted-foreground mt-0.5 space-y-0.5">
                                  {r.loaderBreakdowns && r.loaderBreakdowns.length > 0 ? (
                                    r.loaderBreakdowns.map((lb) => (
                                      <div key={lb.name} className="leading-tight">
                                        <span className="font-semibold text-foreground/85">{lb.name}</span>:{" "}
                                        <span className="tabular-nums">{formatNumber(lb.quantity)} blks</span>{" "}
                                        <span className="text-muted-foreground">·</span>{" "}
                                        <span className="font-bold text-foreground tabular-nums">
                                          {formatCurrency(lb.quantity * r.rate)}
                                        </span>
                                      </div>
                                    ))
                                  ) : (
                                    <div>
                                      Loaded By:{" "}
                                      <span className="font-semibold text-foreground/80">
                                        {r.loadedBy || "By Crew"}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Quantity / Days */}
                        <td className="py-2.5 sm:py-3 px-3 sm:px-4">
                          {r.category === "office_admin" ? (
                            <span className="text-[11px] font-semibold text-muted-foreground">—</span>
                          ) : isEditable || r.category === "other" || r.isCustom ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={r.quantity === 0 ? "" : r.quantity}
                                placeholder="1"
                                onChange={(e) => handleQuantityChange(r.id, e.target.value === "" ? 0 : Number(e.target.value))}
                                className="app-input h-10 sm:h-8 w-24 min-w-[96px] sm:w-24 py-1.5 sm:py-1 px-2 text-base sm:text-xs font-bold tabular-nums"
                              />
                              <span className="text-[9px] text-muted-foreground hidden sm:inline">
                                {r.unit}
                              </span>
                            </div>
                          ) : (
                            <span className="tabular-nums font-bold text-foreground text-[11px] sm:text-xs">
                              {formatNumber(r.quantity)}
                              <span className="text-[10px] text-muted-foreground font-normal ml-1">
                                {r.unit}
                              </span>
                            </span>
                          )}
                        </td>

                        {/* Rate / Amount */}
                        <td className="py-2.5 sm:py-3 px-3 sm:px-4">
                          {r.category === "office_admin" || isEditable || r.category === "other" || r.isCustom ? (
                            <div className="flex items-center gap-1 font-medium">
                              <span className="text-muted-foreground text-[10px] sm:text-xs">ETB</span>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={r.rate === 0 ? "" : r.rate}
                                placeholder={r.category === "office_admin" ? "Enter amount..." : "0.00"}
                                onChange={(e) => handleRateChange(r.id, e.target.value === "" ? 0 : Number(e.target.value))}
                                className="app-input h-10 sm:h-8 w-28 min-w-[116px] sm:w-28 py-1.5 sm:py-1 px-2 text-base sm:text-xs font-bold tabular-nums"
                              />
                            </div>
                          ) : (
                            <span className="tabular-nums font-bold text-foreground text-[11px] sm:text-xs">
                              {formatCurrency(r.rate)}
                            </span>
                          )}
                        </td>

                        {/* Total */}
                        <td className="py-2.5 sm:py-3 px-3 sm:px-4 font-bold tabular-nums text-right sm:text-left text-[11px] sm:text-xs text-foreground">
                          <div className="flex items-center justify-between gap-1">
                            <span>{formatCurrency(rowTotal)}</span>
                            {r.isCustom && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomRow(r.id)}
                                className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                                title="Remove payment row"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Full-width dark navy banner footer (matching Screenshot 4) */}
              <div className="bg-[#111827] dark:bg-slate-950 text-white px-3 sm:px-4 py-3 sm:py-3.5 flex items-center justify-between font-black text-xs sm:text-sm">
                <span className="tracking-wider uppercase text-[11px] sm:text-xs">TOTAL LABOUR</span>
                <span className="tabular-nums text-sm sm:text-base font-black">
                  {formatCurrency(totalLabour)}
                </span>
              </div>
            </div>
          </div>

          {/* Card 3: Save Payment Form */}
          <form
            onSubmit={handleSavePayment}
            className="app-card p-3.5 sm:p-5 bg-white/70 dark:bg-slate-900/60 shadow-xs space-y-3 sm:space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-bold text-foreground">Save Payment</h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <label className="text-[11px] sm:text-xs text-muted-foreground font-semibold whitespace-nowrap">
                    Payment #:
                  </label>
                  <input
                    type="text"
                    value={voucherNoInput}
                    onChange={(e) => setVoucherNoInput(e.target.value)}
                    placeholder={nextAutoVoucherNo}
                    className="app-input h-8 w-28 px-2 text-xs font-mono font-bold"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="text-[11px] sm:text-xs text-muted-foreground font-semibold whitespace-nowrap">
                    Payment Method:
                  </label>
                  <PaymentMethodSelect
                    required
                    value={paymentMethod}
                    paymentAmount={totalLabour}
                    onChange={(method) => setPaymentMethod(method)}
                    cashLabel="Cash (Factory Safe)"
                    className="app-input text-xs py-1 px-2 font-bold"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] sm:text-xs font-semibold text-foreground mb-1">
                Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional notes..."
                className="app-input w-full p-2.5 text-xs resize-none"
              />
            </div>

            <div>
              <button
                type="submit"
                className="inline-flex items-center justify-center rounded bg-[#059669] hover:bg-[#047857] text-white px-4 py-2 sm:px-4 sm:py-2.5 text-xs font-bold cursor-pointer"
              >
                Save Payment
              </button>
            </div>
          </form>

          {/* Card 4: Past Payments - 1 row per weekly payment with Eye icon */}
          <div className="app-card p-3.5 sm:p-5 bg-white/70 dark:bg-slate-900/60 shadow-xs space-y-3 sm:space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-bold text-foreground">Past Payments</h2>
              <div className="flex items-center gap-2">
                <span className="text-[10px] sm:text-xs text-muted-foreground font-semibold">
                  {sortedLabourPayments.length} recorded payments
                </span>
                <select
                  value={payrollDateSortOrder}
                  onChange={(e) => {
                    setPayrollDateSortOrder(e.target.value as DateSortOrder);
                    setPastPage(1);
                  }}
                  className="app-input h-8 text-xs w-36"
                >
                  <option value="desc">Newest First</option>
                  <option value="asc">Oldest First</option>
                </select>
              </div>
            </div>

            {sortedLabourPayments.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">
                No past labour payments recorded yet.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-border/60">
                  <table className="w-full text-[10px] sm:text-xs text-left">
                    <thead className="bg-slate-50/70 dark:bg-slate-800/60 text-muted-foreground border-b border-border/60 font-semibold">
                      <tr>
                        <th className="py-2.5 px-3 sm:px-4 whitespace-nowrap">#</th>
                        <th className="py-2.5 px-3 sm:px-4 whitespace-nowrap">Week Period (Start – End)</th>
                        <th className="py-2.5 px-3 sm:px-4 whitespace-nowrap">Amount</th>
                        <th className="py-2.5 px-3 sm:px-4 whitespace-nowrap">Method</th>
                        <th className="py-2.5 px-3 sm:px-4 whitespace-nowrap">Recorded Date</th>
                        <th className="py-2.5 px-3 sm:px-4">Notes</th>
                        <th className="py-2.5 px-3 sm:px-4 text-center whitespace-nowrap">Details</th>
                        <th className="py-2.5 px-3 sm:px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40 text-foreground">
                      {paginatedLabourPayments.map((p) => {
                        const startDay = getShortDayName(p.week_start) || "Sun";
                        const endDay = getShortDayName(p.week_end) || "Sat";
                        const displayPeriod = p.week_start && p.week_end
                          ? `${formatEthiopianDate(p.week_start, "en")} (${startDay}) → ${formatEthiopianDate(p.week_end, "en")} (${endDay}) E.C.`
                          : p.labour_rate_type || `${formatEthiopianDate(p.date, "en")} E.C.`;

                        return (
                          <tr
                            key={p.id}
                            className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                          >
                            {/* Payment # */}
                            <td className="py-2.5 px-3 sm:px-4 font-mono font-bold whitespace-nowrap text-slate-800">
                              {p.voucher_no || "—"}
                            </td>

                            {/* Week Start & End Day */}
                            <td className="py-2.5 px-3 sm:px-4 font-bold whitespace-nowrap text-foreground">
                              {displayPeriod}
                            </td>

                            {/* Total Amount */}
                            <td className="py-2.5 px-3 sm:px-4 font-black tabular-nums text-foreground">
                              {formatCurrency(p.total_amount)}
                            </td>

                            {/* Method */}
                            <td className="py-2.5 px-3 sm:px-4 text-muted-foreground whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded-md bg-black/5 dark:bg-white/5 font-semibold text-[10px]">
                                {p.payment_method || "Cash"}
                              </span>
                            </td>

                            {/* Date recorded */}
                            <td className="py-2.5 px-3 sm:px-4 text-muted-foreground whitespace-nowrap">
                              <div className="font-semibold text-foreground">{formatEthiopianDate(p.date, "en")} E.C.</div>
                              <div className="text-[10px] font-mono text-slate-400">{p.date}</div>
                            </td>

                            {/* Notes */}
                            <td className="py-2.5 px-3 sm:px-4 text-muted-foreground max-w-xs truncate">
                              {p.notes || "—"}
                            </td>

                            {/* View button to look in popup */}
                            <td className="py-2.5 px-3 sm:px-4 text-center">
                              <button
                                type="button"
                                onClick={() => setViewPayment(p)}
                                className="inline-flex items-center justify-center px-2.5 py-1 rounded border border-primary/30 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold cursor-pointer"
                                title="View Weekly Payroll Breakdown"
                              >
                                View
                              </button>
                            </td>

                            {/* Delete action */}
                            <td className="py-2.5 px-3 sm:px-4 text-right">
                              <button
                                type="button"
                                onClick={() => setDeleteId(p.id)}
                                className="px-2 py-1 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                                title="Delete voucher"
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  currentPage={safePastPage}
                  totalPages={pastTotalPages}
                  totalItems={sortedLabourPayments.length}
                  pageSize={pastPageSize}
                  onPageChange={setPastPage}
                />
              </>
            )}
          </div>
        </>
      ) : (
        /* Tab 2: Standard Rates Configuration */
        <div className="space-y-4">
          <div className="app-card p-4 sm:p-5 bg-white/70 dark:bg-slate-900/60 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Standard Factory Labour Rates
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  These rates are automatically used when calculating the weekly payroll summary
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetLabourRatesToDefault}
                  className="px-2.5 py-1.5 rounded border border-border/80 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-slate-100 cursor-pointer"
                  title="Ensure all 12 standard factory labour categories are available"
                >
                  Restore Standard Categories
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddingRateModal(true)}
                  className="px-3 py-1.5 rounded bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold cursor-pointer"
                >
                  + Add Category
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              {labourRates.map((r) => {
                const currentVal = rateEdits[r.id] ?? r.rate_amount;
                return (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-xl border border-border/80 bg-white/60 dark:bg-slate-800/40 space-y-2"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-xs font-bold text-foreground">{r.rate_type}</h3>
                        <p className="text-[10px] text-muted-foreground">{r.description || r.unit}</p>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                        {r.unit}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <div className="flex items-center gap-1 flex-1">
                        <span className="text-xs text-muted-foreground font-semibold">ETB</span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={currentVal}
                          onChange={(e) =>
                            setRateEdits({ ...rateEdits, [r.id]: e.target.value === "" ? 0 : Number(e.target.value) })
                          }
                          className="app-input w-full text-xs font-bold py-1.5 px-2"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveRateChange(r.id, currentVal)}
                        className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold transition cursor-pointer"
                      >
                        Update
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteRateId(r.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/50 text-xs font-bold transition cursor-pointer"
                        title="Delete labour rate category"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Machine Operator Rates editable card */}
          <div className="app-card p-4 sm:p-5 bg-white/70 dark:bg-slate-900/60 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Machine-Specific Operator Rates (Editable)
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Set weekly compensation for each machine's dedicated machine operator and mixer operator:
                </p>
              </div>
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-500/10 px-2 py-0.5 rounded w-fit">
                Auto-syncs with Weekly Payroll
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {machines.map((m) => {
                const edit = getMachineEditState(m);
                return (
                  <div
                    key={m.id}
                    className="p-4 rounded-xl bg-white/60 dark:bg-slate-800/50 border border-border/80 shadow-2xs space-y-3.5"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-border/50">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black px-2 py-0.5 rounded-md bg-primary/10 text-primary dark:text-blue-400">
                          {m.code}
                        </span>
                        <span className="text-xs font-bold text-foreground">{m.name}</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-black/5 dark:bg-white/5">
                        {m.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {/* Machine Operator Section */}
                      <div className="p-3 rounded-lg bg-black/[0.02] dark:bg-white/[0.02] border border-border/50 space-y-2">
                        <span className="block text-[10px] uppercase font-black text-primary tracking-wide">
                          Machine Operator
                        </span>

                        <div>
                          <label className="block text-[10px] text-muted-foreground font-semibold mb-0.5">
                            Operator Name
                          </label>
                          <input
                            type="text"
                            value={edit.operator_name}
                            placeholder="Operator name..."
                            onChange={(e) =>
                              setMachineEdits((prev) => ({
                                ...prev,
                                [m.id]: {
                                  ...edit,
                                  operator_name: e.target.value,
                                },
                              }))
                            }
                            className="app-input w-full text-xs font-semibold py-1 px-2"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] text-muted-foreground font-semibold mb-0.5">
                            Weekly Rate (ETB)
                          </label>
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-bold text-muted-foreground">ETB</span>
                            <input
                              type="number"
                              step="50"
                              min="0"
                              value={edit.machine_operator_rate}
                              onChange={(e) =>
                                setMachineEdits((prev) => ({
                                  ...prev,
                                  [m.id]: {
                                    ...edit,
                                    machine_operator_rate: Number(e.target.value) || 0,
                                  },
                                }))
                              }
                              className="app-input w-full text-xs font-bold py-1 px-2 tabular-nums"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Mixer Operator Section */}
                      <div className="p-3 rounded-lg bg-black/[0.02] dark:bg-white/[0.02] border border-border/50 space-y-2">
                        <span className="block text-[10px] uppercase font-black text-amber-600 dark:text-amber-400 tracking-wide">
                          Mixer Operator
                        </span>

                        <div>
                          <label className="block text-[10px] text-muted-foreground font-semibold mb-0.5">
                            Mixer Operator Name
                          </label>
                          <input
                            type="text"
                            value={edit.mixer_operator_name}
                            placeholder="Mixer operator name..."
                            onChange={(e) =>
                              setMachineEdits((prev) => ({
                                ...prev,
                                [m.id]: {
                                  ...edit,
                                  mixer_operator_name: e.target.value,
                                },
                              }))
                            }
                            className="app-input w-full text-xs font-semibold py-1 px-2"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] text-muted-foreground font-semibold mb-0.5">
                            Weekly Rate (ETB)
                          </label>
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-bold text-muted-foreground">ETB</span>
                            <input
                              type="number"
                              step="50"
                              min="0"
                              value={edit.mixer_operator_rate}
                              onChange={(e) =>
                                setMachineEdits((prev) => ({
                                  ...prev,
                                  [m.id]: {
                                    ...edit,
                                    mixer_operator_rate: Number(e.target.value) || 0,
                                  },
                                }))
                              }
                              className="app-input w-full text-xs font-bold py-1 px-2 tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="pt-1 flex items-center justify-between">
                      <span className="text-[10px] text-muted-foreground">
                        Current: {formatCurrency(m.machine_operator_rate ?? 2800)} &amp; {formatCurrency(m.mixer_operator_rate ?? 2500)} / wk
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSaveMachineRates(m.id)}
                        className="inline-flex items-center px-3 py-1.5 rounded bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold cursor-pointer"
                      >
                        Save {m.code} Rates
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* POPUP MODAL: View Payment Details */}
      {viewPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50">
          <div
            className="glass-popup w-full max-w-xl rounded p-4 sm:p-6 max-h-[90vh] flex flex-col border border-slate-400"
            role="dialog"
            aria-modal="true"
          >
            {/* Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-300">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                  Weekly Labour Voucher
                </span>
                <h3 className="text-base sm:text-lg font-black text-foreground">
                  {viewPayment.week_start && viewPayment.week_end
                    ? `Week: ${getShortDayName(viewPayment.week_start) || "Sun"} ${formatEthiopianDate(viewPayment.week_start, "en")} — ${getShortDayName(viewPayment.week_end) || "Sat"} ${formatEthiopianDate(viewPayment.week_end, "en")} E.C.`
                    : viewPayment.labour_rate_type || "Labour Settlement Details"}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Voucher: <span className="font-mono font-bold text-foreground">{viewPayment.voucher_no || viewPayment.id}</span> • Method: <span className="font-bold text-foreground">{viewPayment.payment_method}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewPayment(null)}
                className="rounded px-2 py-1 border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            {/* Content: Itemized breakdown table */}
            <div className="py-4 overflow-y-auto space-y-3 flex-1">
              <div className="rounded-xl border border-border/60 overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50/80 dark:bg-slate-800/80 text-muted-foreground font-semibold border-b border-border/60">
                    <tr>
                      <th className="py-2 px-3">Labour Type</th>
                      <th className="py-2 px-3">Quantity/Days</th>
                      <th className="py-2 px-3">Rate</th>
                      <th className="py-2 px-3 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-foreground">
                    {viewPayment.items && viewPayment.items.length > 0 ? (
                      viewPayment.items.map((item, idx) => (
                        <tr key={idx} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                          <td className="py-2 px-3 font-semibold text-foreground">
                            <div>{item.type}</div>
                            {item.notes && (
                              <div className="text-[10px] font-normal text-muted-foreground mt-0.5">
                                {item.notes}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 tabular-nums">
                            {formatNumber(item.quantity)}{" "}
                            {item.unit && (
                              <span className="text-[10px] text-muted-foreground">{item.unit}</span>
                            )}
                          </td>
                          <td className="py-2 px-3 tabular-nums">
                            {formatCurrency(item.rate)}
                          </td>
                          <td className="py-2 px-3 font-bold tabular-nums text-right text-foreground">
                            {formatCurrency(item.total)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className="py-2 px-3 font-semibold">
                          {viewPayment.worker_name} ({viewPayment.labour_rate_type})
                        </td>
                        <td className="py-2 px-3 tabular-nums">
                          {viewPayment.quantity_or_units}
                        </td>
                        <td className="py-2 px-3 tabular-nums">
                          {formatCurrency(viewPayment.unit_rate)}
                        </td>
                        <td className="py-2 px-3 font-bold tabular-nums text-right">
                          {formatCurrency(viewPayment.total_amount)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                {/* Total banner in modal */}
                <div className="bg-[#111827] dark:bg-slate-950 text-white px-3 py-2.5 flex items-center justify-between font-black text-xs sm:text-sm">
                  <span className="tracking-wider uppercase text-xs">TOTAL PAID</span>
                  <span className="tabular-nums text-base">
                    {formatCurrency(viewPayment.total_amount)}
                  </span>
                </div>
              </div>

              {/* Notes */}
              {viewPayment.notes && (
                <div className="p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-border/40 text-xs">
                  <span className="font-bold text-foreground block mb-0.5">Notes:</span>
                  <p className="text-muted-foreground">{viewPayment.notes}</p>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="pt-3 border-t border-border/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setViewPayment(null)}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Custom Labour Category Modal */}
      {isAddingRateModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 flex items-center justify-center p-4">
          <div className="glass-popup max-w-md w-full p-5 rounded border border-slate-400 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <div>
                <h3 className="text-lg font-black text-foreground">Add Labour Category</h3>
                <p className="text-xs text-muted-foreground">
                  Define custom factory labour or piece-rate category
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddingRateModal(false)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newCustomType.trim() || !newCustomUnit.trim()) return;
                const amt = Math.max(0, Number(newCustomAmount) || 0);
                addLabourRate({
                  rate_type: newCustomType.trim(),
                  unit: newCustomUnit.trim(),
                  rate_amount: amt,
                  description: newCustomDesc.trim() || undefined,
                  effective_date: todayISO(),
                });
                setNewCustomType("");
                setNewCustomUnit("");
                setNewCustomAmount("");
                setNewCustomDesc("");
                setIsAddingRateModal(false);
              }}
              className="space-y-4 pt-1"
            >
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Category Name / Title <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Night Shift Overtime, Stacking & Curing"
                  value={newCustomType}
                  onChange={(e) => setNewCustomType(e.target.value)}
                  className="app-input h-9 text-xs font-bold"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Rate Unit <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={newCustomUnit}
                    onChange={(e) => setNewCustomUnit(e.target.value)}
                    className="app-input h-9 text-xs"
                    required
                  >
                    <option value="">-- Select Rate Unit --</option>
                    <option value="Per Panel">Per Panel</option>
                    <option value="Per Block">Per Block</option>
                    <option value="Per Day">Per Day</option>
                    <option value="Weekly">Weekly</option>
                    <option value="Per Quintal">Per Quintal</option>
                    <option value="Per Bag">Per Bag</option>
                    <option value="Per Trip">Per Trip</option>
                    <option value="Per Hour">Per Hour</option>
                    <option value="Fixed">Fixed</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Rate Amount (ETB) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    placeholder="e.g. 15.0"
                    value={newCustomAmount}
                    onChange={(e) => setNewCustomAmount(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Description / Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. Standard piece-rate or daily rate"
                  value={newCustomDesc}
                  onChange={(e) => setNewCustomDesc(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => setIsAddingRateModal(false)}
                  className="px-3 py-1.5 rounded-lg border border-border/80 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold cursor-pointer"
                >
                  Save Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Payment Record"
        description="Are you sure you want to delete this recorded labour disbursement? This will adjust your financial cost summaries."
        confirmLabel="Delete Voucher"
        variant="destructive"
        onConfirm={() => {
          if (deleteId) {
            deleteLabourPayment(deleteId);
            setDeleteId(null);
          }
        }}
      />

      {/* Delete Standard Labour Rate Confirmation Modal */}
      <ConfirmDialog
        open={Boolean(deleteRateId)}
        onOpenChange={(open) => !open && setDeleteRateId(null)}
        title="Delete Standard Labour Rate?"
        description="Are you sure you want to delete this standard labour rate category? You can restore standard defaults later if needed."
        confirmLabel="Delete Rate"
        variant="destructive"
        onConfirm={() => {
          if (deleteRateId) {
            deleteLabourRate(deleteRateId);
            setDeleteRateId(null);
          }
        }}
      />
    </div>
  );
}
